package product

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

type Repo struct{ db *db.DB }

func NewRepo(d *db.DB) *Repo { return &Repo{db: d} }

// queryer is satisfied by both *sql.DB and *sql.Tx.
type queryer interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// ComingSQL counts how many of product p are in China orders that are not in stock yet. Items get their
// product when the order is received, so before that they are matched by name.
const ComingSQL = `COALESCE((SELECT sum(i.qty)
	                 FROM china_order_items i JOIN china_orders o ON o.id = i.order_id
	                 WHERE i.deleted_at IS NULL AND o.deleted_at IS NULL AND o.status <> 'stock'
	                   AND (i.product_id = p.id OR (i.product_id IS NULL AND lower(btrim(i.name)) = lower(p.name)))), 0)`

const productSelect = `
	SELECT p.id, p.code, p.name, p.brand, p.barcode, c.code, c.name, p.sell_price, p.warranty_months,
	       p.details, p.photo_url, p.stock_qty, p.broken_qty, p.last_cost, p.min_stock,
	       ` + ComingSQL + `,
	       p.version, p.created_at, p.updated_at
	FROM products p
	LEFT JOIN product_categories c ON c.id = p.category_id`

func scanProduct(row interface{ Scan(...any) error }) (Product, error) {
	var p Product
	var cat, catName sql.NullString
	err := row.Scan(&p.ID, &p.Code, &p.Name, &p.Brand, &p.Barcode, &cat, &catName, &p.SellPrice, &p.WarrantyMonths,
		&p.Details, &p.PhotoURL, &p.StockQty, &p.BrokenQty, &p.LastCost, &p.MinStock, &p.Coming,
		&p.Version, &p.CreatedAt, &p.UpdatedAt)
	if cat.Valid {
		p.CategoryCode = &cat.String
		p.CategoryName = &catName.String
	}
	return p, err
}

// List returns up to limit products after the cursor (a product code), sorted by code.
// With a barcode it is only the product with exactly this barcode.
func (r *Repo) List(ctx context.Context, categoryCode, barcode, cursor string, limit int) ([]Product, error) {
	rows, err := r.db.QueryContext(ctx, productSelect+`
		WHERE p.deleted_at IS NULL
		  AND p.code > $1
		  AND ($2 = '' OR c.code = $2)
		  AND ($3 = '' OR p.barcode = $3)
		ORDER BY p.code
		LIMIT $4`, cursor, categoryCode, barcode, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Product{}
	for rows.Next() {
		p, err := scanProduct(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, p)
	}
	return items, rows.Err()
}

func (r *Repo) Get(ctx context.Context, q queryer, code string) (Product, error) {
	p, err := scanProduct(q.QueryRowContext(ctx, productSelect+`
		WHERE p.code = $1 AND p.deleted_at IS NULL`, code))
	if errors.Is(err, sql.ErrNoRows) {
		return Product{}, httpx.NotFound("Product " + code + " not found")
	}
	return p, err
}

// Create adds a product. With no code, the next free P-number is used.
// startStock and cost are for products added by hand (not from a China order).
func (r *Repo) Create(ctx context.Context, actorID string, p Product, startStock int, cost int64) (Product, error) {
	var out Product
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		catID, err := categoryID(ctx, tx, p.CategoryCode)
		if err != nil {
			return err
		}
		if p.Code == "" {
			if p.Code, err = NextCode(ctx, tx); err != nil {
				return err
			}
		}
		var id string
		err = tx.QueryRowContext(ctx, `
			INSERT INTO products (code, name, brand, category_id, sell_price, warranty_months, details, photo_url,
			                      min_stock, stock_qty, last_cost, barcode)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
			p.Code, p.Name, p.Brand, catID, p.SellPrice, p.WarrantyMonths, p.Details, p.PhotoURL,
			p.MinStock, startStock, cost, p.Barcode).Scan(&id)
		if db.SQLState(err) == db.UniqueViolation {
			return alreadyUsed(err, p.Code)
		}
		if err != nil {
			return err
		}
		if startStock > 0 {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO stock_moves (product_id, change, stock_after, reason, note)
				VALUES ($1, $2, $2, 'start', 'Added by hand')`, id, startStock); err != nil {
				return err
			}
		}
		out, err = r.Get(ctx, tx, p.Code)
		return err
	})
	return out, err
}

// NextCode gives the next free P-number (P-001, P-002 …).
func NextCode(ctx context.Context, tx *sql.Tx) (string, error) {
	for range 1000 {
		var code string
		var taken bool
		err := tx.QueryRowContext(ctx, `
			SELECT c, EXISTS (SELECT 1 FROM products WHERE code = c AND deleted_at IS NULL)
			FROM (SELECT next_code('P-', 'product_code_seq', 3) AS c) x`).Scan(&code, &taken)
		if err != nil {
			return "", err
		}
		if !taken {
			return code, nil
		}
	}
	return "", errors.New("no free product code found")
}

// Update changes a product only if its version is still the one the client saw.
// If someone else saved in between, the client gets 409 Conflict.
func (r *Repo) Update(ctx context.Context, actorID, code string, version int, in ProductInput) (Product, error) {
	var out Product
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		p, err := r.Get(ctx, tx, code)
		if err != nil {
			return err
		}
		if p.Version != version {
			return errStale
		}
		in.apply(&p)
		if p.Code == "" {
			return httpx.BadRequest("Code is required")
		}
		if err := p.validate(); err != nil {
			return err
		}
		catID, err := categoryID(ctx, tx, p.CategoryCode)
		if err != nil {
			return err
		}
		res, err := tx.ExecContext(ctx, `
			UPDATE products
			SET code = $1, name = $2, brand = $3, category_id = $4, sell_price = $5,
			    warranty_months = $6, details = $7, photo_url = $8, min_stock = $9, barcode = $10
			WHERE id = $11 AND version = $12 AND deleted_at IS NULL`,
			p.Code, p.Name, p.Brand, catID, p.SellPrice, p.WarrantyMonths, p.Details, p.PhotoURL,
			p.MinStock, p.Barcode, p.ID, version)
		if db.SQLState(err) == db.UniqueViolation {
			return alreadyUsed(err, p.Code)
		}
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return errStale
		}
		out, err = r.Get(ctx, tx, p.Code)
		return err
	})
	return out, err
}

// Delete is a soft delete: the row stays (for history) but is hidden everywhere.
func (r *Repo) Delete(ctx context.Context, actorID, code string) error {
	return r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx,
			`UPDATE products SET deleted_at = now() WHERE code = $1 AND deleted_at IS NULL`, code)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Product " + code + " not found")
		}
		return nil
	})
}

var (
	errStale        = httpx.Conflict("Someone else changed this product. Reload it and try again.")
	errBarcodeTaken = httpx.NewError(http.StatusConflict, "barcode_taken", "Another product already has this barcode")
)

// alreadyUsed says which of the two unique things another product already has.
func alreadyUsed(err error, code string) error {
	if strings.Contains(err.Error(), "products_barcode_uq") {
		return errBarcodeTaken
	}
	return httpx.Conflict("Product code " + code + " already exists")
}

func categoryID(ctx context.Context, q queryer, code *string) (*string, error) {
	if code == nil {
		return nil, nil
	}
	var id string
	err := q.QueryRowContext(ctx,
		`SELECT id FROM product_categories WHERE code = $1 AND deleted_at IS NULL`, *code).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.BadRequest("Unknown category: " + *code)
	}
	if err != nil {
		return nil, err
	}
	return &id, nil
}

const categorySelect = `
	SELECT c.id, c.code, c.name, c.examples, c.needs_license, c.has_batteries, c.notes,
	       COALESCE(p.cnt, 0), COALESCE(p.stock, 0), c.version, c.created_at
	FROM product_categories c
	LEFT JOIN (SELECT category_id, count(*) AS cnt, sum(stock_qty) AS stock
	           FROM products WHERE deleted_at IS NULL GROUP BY category_id) p ON p.category_id = c.id
	WHERE c.deleted_at IS NULL`

func scanCategory(row interface{ Scan(...any) error }) (Category, error) {
	var c Category
	err := row.Scan(&c.ID, &c.Code, &c.Name, &c.Examples, &c.NeedsLicense, &c.HasBatteries, &c.Notes,
		&c.Products, &c.InStock, &c.Version, &c.CreatedAt)
	return c, err
}

func (r *Repo) ListCategories(ctx context.Context) ([]Category, error) {
	rows, err := r.db.QueryContext(ctx, categorySelect+` ORDER BY c.code`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Category{}
	for rows.Next() {
		c, err := scanCategory(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, c)
	}
	return items, rows.Err()
}

// CreateCategory adds a category. With no code, the next C-number is used.
func (r *Repo) CreateCategory(ctx context.Context, actorID string, c Category) (Category, error) {
	var id string
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		if c.Code == "" {
			if err := tx.QueryRowContext(ctx, `
				SELECT 'C-' || lpad(n, greatest(2, length(n)), '0')
				FROM (SELECT (COALESCE(max(substring(code FROM '^C-(\d+)$')::int), 0) + 1)::text AS n
				      FROM product_categories) x`).Scan(&c.Code); err != nil {
				return err
			}
		}
		err := tx.QueryRowContext(ctx, `
			INSERT INTO product_categories (code, name, examples, needs_license, has_batteries, notes)
			VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
			c.Code, c.Name, c.Examples, c.NeedsLicense, c.HasBatteries, c.Notes).Scan(&id)
		if db.SQLState(err) == db.UniqueViolation {
			return httpx.Conflict("Category code " + c.Code + " already exists")
		}
		return err
	})
	if err != nil {
		return c, err
	}
	return scanCategory(r.db.QueryRowContext(ctx, categorySelect+` AND c.id = $1`, id))
}

// UpdateCategory changes a category's name, examples, warnings and rules.
func (r *Repo) UpdateCategory(ctx context.Context, actorID, code string, c Category) (Category, error) {
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `
			UPDATE product_categories SET name = $2, examples = $3, needs_license = $4, has_batteries = $5, notes = $6
			WHERE code = $1 AND deleted_at IS NULL`,
			code, c.Name, c.Examples, c.NeedsLicense, c.HasBatteries, c.Notes)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Category not found")
		}
		return nil
	})
	if err != nil {
		return c, err
	}
	return scanCategory(r.db.QueryRowContext(ctx, categorySelect+` AND c.code = $1`, code))
}

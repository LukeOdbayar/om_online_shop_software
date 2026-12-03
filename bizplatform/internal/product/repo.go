package product

import (
	"context"
	"database/sql"
	"errors"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

type Repo struct{ db *db.DB }

func NewRepo(d *db.DB) *Repo { return &Repo{db: d} }

// queryer is satisfied by both *sql.DB and *sql.Tx.
type queryer interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

const productSelect = `
	SELECT p.id, p.code, p.name, p.brand, c.code, p.sell_price, p.warranty_months,
	       p.details, p.photo_url, p.version, p.created_at, p.updated_at
	FROM products p
	LEFT JOIN product_categories c ON c.id = p.category_id`

func scanProduct(row interface{ Scan(...any) error }) (Product, error) {
	var p Product
	var cat sql.NullString
	err := row.Scan(&p.ID, &p.Code, &p.Name, &p.Brand, &cat, &p.SellPrice, &p.WarrantyMonths,
		&p.Details, &p.PhotoURL, &p.Version, &p.CreatedAt, &p.UpdatedAt)
	if cat.Valid {
		p.CategoryCode = &cat.String
	}
	return p, err
}

// List returns up to limit products after the cursor (a product code), sorted by code.
func (r *Repo) List(ctx context.Context, categoryCode, cursor string, limit int) ([]Product, error) {
	rows, err := r.db.QueryContext(ctx, productSelect+`
		WHERE p.deleted_at IS NULL
		  AND p.code > $1
		  AND ($2 = '' OR c.code = $2)
		ORDER BY p.code
		LIMIT $3`, cursor, categoryCode, limit)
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

func (r *Repo) Create(ctx context.Context, actorID string, p Product) (Product, error) {
	var out Product
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		catID, err := categoryID(ctx, tx, p.CategoryCode)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO products (code, name, brand, category_id, sell_price, warranty_months, details, photo_url)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
			p.Code, p.Name, p.Brand, catID, p.SellPrice, p.WarrantyMonths, p.Details, p.PhotoURL)
		if db.SQLState(err) == db.UniqueViolation {
			return httpx.Conflict("Product code " + p.Code + " already exists")
		}
		if err != nil {
			return err
		}
		out, err = r.Get(ctx, tx, p.Code)
		return err
	})
	return out, err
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
			    warranty_months = $6, details = $7, photo_url = $8
			WHERE id = $9 AND version = $10 AND deleted_at IS NULL`,
			p.Code, p.Name, p.Brand, catID, p.SellPrice, p.WarrantyMonths, p.Details, p.PhotoURL,
			p.ID, version)
		if db.SQLState(err) == db.UniqueViolation {
			return httpx.Conflict("Product code " + p.Code + " already exists")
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

var errStale = httpx.Conflict("Someone else changed this product. Reload it and try again.")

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

func (r *Repo) ListCategories(ctx context.Context) ([]Category, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, code, name, needs_license, has_batteries, notes, version, created_at
		FROM product_categories WHERE deleted_at IS NULL ORDER BY code`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Category{}
	for rows.Next() {
		var c Category
		if err := rows.Scan(&c.ID, &c.Code, &c.Name, &c.NeedsLicense, &c.HasBatteries,
			&c.Notes, &c.Version, &c.CreatedAt); err != nil {
			return nil, err
		}
		items = append(items, c)
	}
	return items, rows.Err()
}

func (r *Repo) CreateCategory(ctx context.Context, actorID string, c Category) (Category, error) {
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(ctx, `
			INSERT INTO product_categories (code, name, needs_license, has_batteries, notes)
			VALUES ($1, $2, $3, $4, $5)
			RETURNING id, version, created_at`,
			c.Code, c.Name, c.NeedsLicense, c.HasBatteries, c.Notes).Scan(&c.ID, &c.Version, &c.CreatedAt)
		if db.SQLState(err) == db.UniqueViolation {
			return httpx.Conflict("Category code " + c.Code + " already exists")
		}
		return err
	})
	return c, err
}

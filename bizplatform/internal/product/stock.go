package product

// The Products page: price, stock changes and the history of one product.

import (
	"context"
	"database/sql"
	"net/http"
	"strconv"
	"strings"
	"time"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Move struct {
	ID         string    `json:"id"`
	At         time.Time `json:"at"`
	Reason     string    `json:"reason"` // start, china, sale, count, broken, lost, used, returned, swap
	Change     int       `json:"change"`
	StockAfter int       `json:"stock_after"`
	Note       string    `json:"note"`
	OrderID    *string   `json:"order_id"`
	OrderCode  *string   `json:"order_code"`
	SaleID     *string   `json:"sale_id"`
	SaleCode   *string   `json:"sale_code"`
	JobID      *string   `json:"job_id"` // the sale came from a service job
	JobCode    *string   `json:"job_code"`
	ReturnID   *string   `json:"return_id"` // swap, or a broken one that came back (change 0)
	ReturnCode *string   `json:"return_code"`
	Who        string    `json:"who"`
}

type PriceChange struct {
	Price int64     `json:"price"`
	At    time.Time `json:"at"`
	Who   string    `json:"who"`
}

type Bought struct {
	OrderID   string `json:"order_id"`
	OrderCode string `json:"order_code"`
	Store     string `json:"store"`
	OrderedOn string `json:"ordered_on"` // 2026-11-18
	Status    string `json:"status"`
	Qty       int    `json:"qty"`
	GoodQty   *int   `json:"good_qty"`
	UnitCost  *int64 `json:"unit_cost"`
}

type Test struct {
	Code      string `json:"code"`
	TestedOn  string `json:"tested_on"`
	Tested    int    `json:"tested"`
	Passed    int    `json:"passed"`
	Tool      string `json:"tool"`
	Notes     string `json:"notes"`
	OrderCode string `json:"order_code"`
}

type History struct {
	Product Product       `json:"product"`
	Moves   []Move        `json:"moves"`
	Prices  []PriceChange `json:"prices"`
	Bought  []Bought      `json:"bought"`
	Tests   []Test        `json:"tests"`
}

// GET /api/v1/products/{code}/history
func (h *Handler) history(w http.ResponseWriter, r *http.Request) error {
	out, err := h.repo.History(r.Context(), r.PathValue("code"))
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, out)
}

// PUT /api/v1/products/{code}/price   {"sell_price": 159000}
func (h *Handler) setPrice(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		SellPrice int64 `json:"sell_price"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.SellPrice <= 0 || in.SellPrice > 1_000_000_000 {
		return httpx.BadRequest("Enter a price above 0")
	}
	p, err := h.repo.SetPrice(r.Context(), security.UserID(r.Context()), r.PathValue("code"), in.SellPrice)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, p)
}

// PUT /api/v1/products/{code}/min-stock   {"min_stock": 5}   (0 = no warning)
func (h *Handler) setMinStock(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		MinStock int `json:"min_stock"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.MinStock < 0 || in.MinStock > 100000 {
		return httpx.BadRequest("Low-stock warning must be 0 to 100000")
	}
	p, err := h.repo.SetMinStock(r.Context(), security.UserID(r.Context()), r.PathValue("code"), in.MinStock)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, p)
}

// How each reason changes the count. "count" means: amount is the real count.
var reasonSign = map[string]int{"count": 0, "broken": -1, "lost": -1, "used": -1, "returned": 1}

// POST /api/v1/products/{code}/stock   {"reason": "broken", "amount": 1, "note": "..."}
// Sales and China orders change stock by themselves; this is for everything else.
func (h *Handler) changeStock(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Reason string `json:"reason"`
		Amount int    `json:"amount"`
		Note   string `json:"note"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	sign, ok := reasonSign[in.Reason]
	note := strings.TrimSpace(in.Note)
	switch {
	case !ok:
		return httpx.BadRequest("Pick a reason")
	case in.Amount < 0 || in.Amount > 1_000_000 || (sign != 0 && in.Amount == 0):
		return httpx.BadRequest("Enter how many")
	case len(note) > 500:
		return httpx.BadRequest("The note is too long")
	}
	p, err := h.repo.ChangeStock(r.Context(), security.UserID(r.Context()), r.PathValue("code"), in.Reason, sign, in.Amount, note)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, p)
}

func (r *Repo) SetPrice(ctx context.Context, actorID, code string, price int64) (Product, error) {
	var out Product
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx,
			`UPDATE products SET sell_price = $2 WHERE code = $1 AND deleted_at IS NULL`, code, price)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Product " + code + " not found")
		}
		out, err = r.Get(ctx, tx, code)
		return err
	})
	return out, err
}

func (r *Repo) SetMinStock(ctx context.Context, actorID, code string, min int) (Product, error) {
	var out Product
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx,
			`UPDATE products SET min_stock = $2 WHERE code = $1 AND deleted_at IS NULL`, code, min)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Product " + code + " not found")
		}
		out, err = r.Get(ctx, tx, code)
		return err
	})
	return out, err
}

func (r *Repo) ChangeStock(ctx context.Context, actorID, code, reason string, sign, amount int, note string) (Product, error) {
	var out Product
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		var id string
		var stock int
		err := tx.QueryRowContext(ctx,
			`SELECT id, stock_qty FROM products WHERE code = $1 AND deleted_at IS NULL FOR UPDATE`, code).Scan(&id, &stock)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Product " + code + " not found")
		}
		if err != nil {
			return err
		}
		after := amount
		if sign != 0 {
			after = stock + sign*amount
		}
		if after < 0 {
			return httpx.NewError(http.StatusConflict, "not_enough", "Only "+strconv.Itoa(stock)+" in stock")
		}
		if after == stock {
			return httpx.NewError(http.StatusBadRequest, "no_change", "The count stays the same")
		}
		if _, err := tx.ExecContext(ctx, `UPDATE products SET stock_qty = $2 WHERE id = $1`, id, after); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO stock_moves (product_id, change, stock_after, reason, note) VALUES ($1, $2, $3, $4, $5)`,
			id, after-stock, after, reason, note); err != nil {
			return err
		}
		out, err = r.Get(ctx, tx, code)
		return err
	})
	return out, err
}

func (r *Repo) History(ctx context.Context, code string) (History, error) {
	var out History
	p, err := r.Get(ctx, r.db, code)
	if err != nil {
		return out, err
	}
	out.Product = p
	out.Moves, out.Prices, out.Bought, out.Tests = []Move{}, []PriceChange{}, []Bought{}, []Test{}

	rows, err := r.db.QueryContext(ctx, `
		SELECT m.id, m.created_at, m.reason, m.change, m.stock_after, m.note, m.order_id, o.code, m.sale_id, s.code,
		       j.id, j.code, m.return_id, t.code, COALESCE(u.full_name, '')
		FROM stock_moves m
		LEFT JOIN china_orders o ON o.id = m.order_id
		LEFT JOIN sales s ON s.id = m.sale_id
		LEFT JOIN jobs j ON j.sale_id = m.sale_id
		LEFT JOIN returns t ON t.id = m.return_id
		LEFT JOIN users u ON u.id = m.created_by
		WHERE m.product_id = $1 AND m.deleted_at IS NULL
		ORDER BY m.created_at DESC, m.id
		LIMIT 200`, p.ID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var m Move
		if err := rows.Scan(&m.ID, &m.At, &m.Reason, &m.Change, &m.StockAfter, &m.Note, &m.OrderID, &m.OrderCode,
			&m.SaleID, &m.SaleCode, &m.JobID, &m.JobCode, &m.ReturnID, &m.ReturnCode, &m.Who); err != nil {
			return out, err
		}
		out.Moves = append(out.Moves, m)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}

	prices, err := r.db.QueryContext(ctx, `
		SELECT x.price, x.changed_at, COALESCE(u.full_name, '')
		FROM product_prices x LEFT JOIN users u ON u.id = x.changed_by
		WHERE x.product_id = $1 ORDER BY x.id DESC LIMIT 20`, p.ID)
	if err != nil {
		return out, err
	}
	defer prices.Close()
	for prices.Next() {
		var c PriceChange
		if err := prices.Scan(&c.Price, &c.At, &c.Who); err != nil {
			return out, err
		}
		out.Prices = append(out.Prices, c)
	}
	if err := prices.Err(); err != nil {
		return out, err
	}

	// Same name match as "coming" in productSelect.
	bought, err := r.db.QueryContext(ctx, `
		SELECT o.id, o.code, COALESCE(s.name, ''), to_char(o.ordered_on, 'YYYY-MM-DD'), o.status, i.qty, i.good_qty, i.unit_cost
		FROM china_order_items i
		JOIN china_orders o ON o.id = i.order_id AND o.deleted_at IS NULL
		LEFT JOIN china_stores s ON s.id = o.store_id
		WHERE i.deleted_at IS NULL
		  AND (i.product_id = $1 OR (i.product_id IS NULL AND lower(btrim(i.name)) = lower($2)))
		ORDER BY o.ordered_on DESC, o.code DESC
		LIMIT 50`, p.ID, p.Name)
	if err != nil {
		return out, err
	}
	defer bought.Close()
	for bought.Next() {
		var b Bought
		if err := bought.Scan(&b.OrderID, &b.OrderCode, &b.Store, &b.OrderedOn, &b.Status, &b.Qty, &b.GoodQty, &b.UnitCost); err != nil {
			return out, err
		}
		out.Bought = append(out.Bought, b)
	}
	if err := bought.Err(); err != nil {
		return out, err
	}

	tests, err := r.db.QueryContext(ctx, `
		SELECT t.code, to_char(t.tested_on, 'YYYY-MM-DD'), t.tested, t.passed, t.tool, t.notes, COALESCE(o.code, '')
		FROM product_tests t LEFT JOIN china_orders o ON o.id = t.order_id
		WHERE t.product_id = $1 AND t.deleted_at IS NULL
		ORDER BY t.tested_on DESC, t.code DESC LIMIT 20`, p.ID)
	if err != nil {
		return out, err
	}
	defer tests.Close()
	for tests.Next() {
		var t Test
		if err := tests.Scan(&t.Code, &t.TestedOn, &t.Tested, &t.Passed, &t.Tool, &t.Notes, &t.OrderCode); err != nil {
			return out, err
		}
		out.Tests = append(out.Tests, t)
	}
	return out, tests.Err()
}

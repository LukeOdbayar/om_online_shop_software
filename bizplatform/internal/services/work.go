package services

import (
	"context"
	"database/sql"
	"net/http"
	"strings"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/sales"
)

// Steps where the work price and the parts can still change.
var notFinished = []string{"booked", "working"}

// ShopProduct is what can be added to a job. Without the cost: that is not for everyone.
type ShopProduct struct {
	ID    string `json:"id"`
	Code  string `json:"code"`
	Name  string `json:"name"`
	Price int64  `json:"price"` // 0 = no sell price yet
	Stock int    `json:"stock"`
}

// GET /api/v1/jobs/products
func (h *Handler) listProducts(w http.ResponseWriter, r *http.Request) error {
	rows, err := h.db.QueryContext(r.Context(), `
		SELECT id, code, name, sell_price, stock_qty FROM products WHERE deleted_at IS NULL ORDER BY lower(name), code`)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []ShopProduct{}
	for rows.Next() {
		var p ShopProduct
		if err := rows.Scan(&p.ID, &p.Code, &p.Name, &p.Price, &p.Stock); err != nil {
			return err
		}
		items = append(items, p)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) startJob(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	err = h.inJob(r, id, []string{"booked"}, func(ctx context.Context, tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `UPDATE jobs SET status = 'working', started_at = now() WHERE id = $1`, id)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeJob(w, r, http.StatusOK, id)
}

// PUT /api/v1/jobs/{id}/checks/{checkId}   {"done": true}
func (h *Handler) tick(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	checkID, err := pathID(r, "checkId")
	if err != nil {
		return err
	}
	var in struct {
		Done bool `json:"done"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	err = h.inJob(r, id, []string{"working"}, func(ctx context.Context, tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `
			UPDATE job_checks SET done = $3, done_at = CASE WHEN $3 THEN now() END, done_by = CASE WHEN $3 THEN $4::uuid END
			WHERE id = $2 AND job_id = $1`, id, checkID, in.Done, actor(r))
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Step not found")
		}
		return nil
	})
	if err != nil {
		return err
	}
	return h.writeJob(w, r, http.StatusOK, id)
}

// PUT /api/v1/jobs/{id}/parts   [{"product_id": "…", "qty": 2}]
// The whole list is sent each time. Stock only goes down when the job is finished.
func (h *Handler) saveParts(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in []struct {
		ProductID string `json:"product_id"`
		Qty       int    `json:"qty"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if len(in) > 99 { // a sale has at most 100 lines, one is the work
		return httpx.BadRequest("Too many parts")
	}
	want := map[string]int{}
	for i := range in {
		in[i].ProductID = strings.ToLower(in[i].ProductID)
		p := in[i]
		if !isUUID(p.ProductID) || p.Qty <= 0 || p.Qty > 100_000 || want[p.ProductID] != 0 {
			return httpx.BadRequest("Each part once, with how many")
		}
		want[p.ProductID] = p.Qty
	}
	err = h.inJob(r, id, notFinished, func(ctx context.Context, tx *sql.Tx) error {
		have, err := loadParts(ctx, tx, id)
		if err != nil {
			return err
		}
		had := map[string]int{}
		for _, l := range have {
			had[*l.ProductID] = l.Qty
			if want[*l.ProductID] != 0 {
				continue
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE job_parts SET deleted_at = now()
				WHERE job_id = $1 AND product_id = $2 AND deleted_at IS NULL`, id, *l.ProductID); err != nil {
				return err
			}
		}
		for _, p := range in {
			if had[p.ProductID] == p.Qty {
				continue
			}
			var stock int
			var price int64
			err := tx.QueryRowContext(ctx,
				`SELECT stock_qty, sell_price FROM products WHERE id = $1 AND deleted_at IS NULL`, p.ProductID).Scan(&stock, &price)
			if err == sql.ErrNoRows {
				return httpx.NotFound("Product not found")
			}
			if err != nil {
				return err
			}
			// Taking less is always fine, also when the shop sold some in the meantime.
			if p.Qty > stock && p.Qty > had[p.ProductID] {
				return sales.ErrNotEnough
			}
			if price <= 0 {
				return sales.ErrNoPrice
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO job_parts (job_id, product_id, qty) VALUES ($1, $2, $3)
				ON CONFLICT (job_id, product_id) WHERE deleted_at IS NULL DO UPDATE SET qty = EXCLUDED.qty`,
				id, p.ProductID, p.Qty); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	return h.writeJob(w, r, http.StatusOK, id)
}

// loadParts gives the parts as lines of a sale. Price 0 = the product's sell price at that moment.
func loadParts(ctx context.Context, tx *sql.Tx, jobID string) ([]sales.Line, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT p.product_id, p.qty FROM job_parts p JOIN products pr ON pr.id = p.product_id
		WHERE p.job_id = $1 AND p.deleted_at IS NULL ORDER BY pr.name, pr.code`, jobID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []sales.Line
	for rows.Next() {
		var pid string
		l := sales.Line{ProductID: &pid}
		if err := rows.Scan(&pid, &l.Qty); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// PUT /api/v1/jobs/{id}/price   {"work_price": 180000}
func (h *Handler) savePrice(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		WorkPrice int64 `json:"work_price"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.WorkPrice <= 0 || in.WorkPrice > maxPrice {
		return httpx.BadRequest("Enter a price above 0")
	}
	err = h.inJob(r, id, notFinished, func(ctx context.Context, tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `UPDATE jobs SET work_price = $2 WHERE id = $1 AND work_price <> $2`, id, in.WorkPrice)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeJob(w, r, http.StatusOK, id)
}

// POST /api/v1/jobs/{id}/finish   {"method": "cash", "paid": 330000}, or {} when the customer pays later.
// All in one go: the sale with the work and the parts, less stock, the payment, and the job is done.
// "client_key" is optional. When the job was already finished with this key, the answer is that job (200).
func (h *Handler) finishJob(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Method    string `json:"method"`
		Paid      int64  `json:"paid"`
		ClientKey string `json:"client_key"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Paid == 0 && in.Method == "" {
		in.Method = "cash" // a sale always has a method; what was really paid is in its payments
	}
	if in.Paid < 0 || !sales.ValidMethod(in.Method) {
		return httpx.BadRequest("Choose how it was paid")
	}
	if len(in.ClientKey) > sales.MaxClientKey {
		return httpx.BadRequest("The client_key is too long")
	}
	err = h.inJob(r, id, []string{"working", "done"}, func(ctx context.Context, tx *sql.Tx) error {
		// Already done: fine when it is the same finish, sent again because the answer got lost.
		var done, same bool
		if err := tx.QueryRowContext(ctx, `
			SELECT j.sale_id IS NOT NULL, COALESCE(s.client_key = $2, false)
			FROM jobs j LEFT JOIN sales s ON s.id = j.sale_id WHERE j.id = $1`, id, in.ClientKey).Scan(&done, &same); err != nil {
			return err
		}
		if same {
			return nil
		}
		if done {
			return errWrongStep
		}
		var code, customerID string
		work := sales.Line{Qty: 1}
		if err := tx.QueryRowContext(ctx, `
			SELECT j.code, j.customer_id, sv.name, j.work_price, sv.warranty_months
			FROM jobs j JOIN services sv ON sv.id = j.service_id WHERE j.id = $1`, id).Scan(
			&code, &customerID, &work.Name, &work.Price, &work.Warranty); err != nil {
			return err
		}
		parts, err := loadParts(ctx, tx, id)
		if err != nil {
			return err
		}
		made, err := sales.Create(ctx, tx, sales.NewSale{
			CustomerID: &customerID,
			Method:     in.Method,
			Paid:       in.Paid,
			Lines:      append([]sales.Line{work}, parts...),
			StockNote:  code,
			ClientKey:  in.ClientKey,
		})
		if err != nil {
			return err
		}
		if in.Paid > made.Total { // no change is given here, so it must be a mistake
			return sales.ErrTooMuch
		}
		_, err = tx.ExecContext(ctx,
			`UPDATE jobs SET status = 'done', finished_at = now(), sale_id = $2 WHERE id = $1`, id, made.ID)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeJob(w, r, http.StatusOK, id)
}

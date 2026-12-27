package sales

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"bizplatform/internal/platform/httpx"
)

// Line is one thing being sold. Without a product it is a service or something else.
type Line struct {
	ProductID *string `json:"product_id"`
	Name      string  `json:"name"`
	Qty       int     `json:"qty"`
	Price     int64   `json:"price"` // of one. Create takes the product's sell price when it is 0
	Warranty  int     `json:"-"`     // months, for services (a product has its own)
}

// NewSale is everything Create needs.
type NewSale struct {
	CustomerID *string // nil = walk-in
	Method     string
	Paid       int64 // money received
	Lines      []Line
	StockNote  string // on the stock moves. Empty = the receipt number
	ClientKey  string // made by the phone, so a sale that is sent twice is saved once. Empty = no key
}

// Created is what Create made.
type Created struct {
	ID    string
	Total int64
	Stock []Changed
}

// Changed is a product's count before and after a sale.
type Changed struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Before int    `json:"before"`
	After  int    `json:"after"`
}

// lockedProduct is a product row nobody else can sell until this sale is saved.
type lockedProduct struct {
	Changed
	price    int64
	cost     int64
	warranty int
}

// ValidMethod says if m is a way to pay.
func ValidMethod(m string) bool { return slices.Contains(methods, m) }

// Create saves a sale inside tx: the receipt with its lines, less stock, and the first payment.
// The till, finished service jobs and paid repairs all use it.
func Create(ctx context.Context, tx *sql.Tx, in NewSale) (Created, error) {
	out := Created{Stock: []Changed{}}
	if in.CustomerID != nil {
		var found bool
		if err := tx.QueryRowContext(ctx,
			`SELECT EXISTS (SELECT 1 FROM customers WHERE id = $1 AND deleted_at IS NULL)`, *in.CustomerID).Scan(&found); err != nil {
			return out, err
		}
		if !found {
			return out, httpx.NotFound("Customer not found")
		}
	}

	var productIDs []string
	wanted := map[string]int{} // how many of each product, over all lines
	for _, l := range in.Lines {
		if l.ProductID != nil {
			productIDs = append(productIDs, *l.ProductID)
			wanted[*l.ProductID] += l.Qty
		}
	}
	// Always lock in the same order, so two sales at the same time never block each other for ever.
	slices.Sort(productIDs)
	productIDs = slices.Compact(productIDs)
	products := map[string]*lockedProduct{}
	for _, pid := range productIDs {
		var p lockedProduct
		err := tx.QueryRowContext(ctx, `
			SELECT code, name, stock_qty, sell_price, last_cost, warranty_months
			FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, pid).Scan(
			&p.Code, &p.Name, &p.Before, &p.price, &p.cost, &p.warranty)
		if err == sql.ErrNoRows {
			return out, httpx.NotFound("Product not found")
		}
		if err != nil {
			return out, err
		}
		if p.price <= 0 {
			return out, ErrNoPrice
		}
		// Checked before the sale gets its number, so a refused sale leaves no gap in the numbers.
		if wanted[pid] > p.Before {
			return out, ErrNotEnough
		}
		p.After = p.Before
		products[pid] = &p
	}

	for i := range in.Lines {
		l := &in.Lines[i]
		if l.ProductID != nil && l.Price == 0 {
			l.Price = products[*l.ProductID].price
		}
		out.Total += int64(l.Qty) * l.Price
	}
	switch {
	case out.Total > maxAmount:
		return out, httpx.BadRequest("The total is too big")
	case in.Paid < out.Total && in.CustomerID == nil:
		return out, errWalkIn
	case in.Paid > out.Total && in.Method != "cash":
		return out, ErrTooMuch
	}

	var code string
	if err := tx.QueryRowContext(ctx,
		`INSERT INTO sales (customer_id, method, total, client_key) VALUES ($1, $2, $3, NULLIF($4, '')) RETURNING id, code`,
		in.CustomerID, in.Method, out.Total, in.ClientKey).Scan(&out.ID, &code); err != nil {
		return out, err
	}
	note := in.StockNote
	if note == "" {
		note = code
	}
	for i, l := range in.Lines {
		name, cost, warranty := l.Name, int64(0), l.Warranty
		if l.ProductID != nil {
			p := products[*l.ProductID]
			p.After -= l.Qty
			name, cost, warranty = p.Name, p.cost, p.warranty
			if _, err := tx.ExecContext(ctx,
				`UPDATE products SET stock_qty = $2 WHERE id = $1`, *l.ProductID, p.After); err != nil {
				return out, err
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO stock_moves (product_id, change, stock_after, reason, note, sale_id)
				VALUES ($1, $2, $3, 'sale', $4, $5)`, *l.ProductID, -l.Qty, p.After, note, out.ID); err != nil {
				return out, err
			}
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO sale_items (sale_id, line, product_id, name, qty, price, cost, warranty_months)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
			out.ID, i+1, l.ProductID, name, l.Qty, l.Price, cost, warranty); err != nil {
			return out, err
		}
	}
	for _, pid := range productIDs {
		out.Stock = append(out.Stock, products[pid].Changed)
	}
	if first := min(in.Paid, out.Total); first > 0 {
		return out, addPayment(ctx, tx, out.ID, in.Method, first, in.ClientKey)
	}
	return out, nil
}

// POST /api/v1/sales
// "paid" is the money received. Cash can be more than the total: the answer has the change to give.
// "client_key" is optional. When a sale with this key is already saved, the answer is that sale (200, not 201).
func (h *Handler) createSale(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		CustomerID *string `json:"customer_id"`
		Method     string  `json:"method"`
		Paid       int64   `json:"paid"`
		Items      []Line  `json:"items"`
		ClientKey  string  `json:"client_key"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	switch {
	case len(in.ClientKey) > MaxClientKey:
		return httpx.BadRequest("The client_key is too long")
	case in.CustomerID != nil && !isUUID(*in.CustomerID):
		return httpx.BadRequest("Choose a customer")
	case !ValidMethod(in.Method):
		return httpx.BadRequest("Choose how it was paid")
	case in.Paid < 0 || in.Paid > maxAmount:
		return httpx.BadRequest("Check the money received")
	case len(in.Items) == 0 || len(in.Items) > 100:
		return httpx.BadRequest("Add at least one item")
	}
	for i := range in.Items {
		it := &in.Items[i]
		it.Name = clean(it.Name, 200)
		if it.Qty <= 0 || it.Qty > 100_000 || it.Price <= 0 || it.Price > 1_000_000_000 || (it.ProductID == nil && it.Name == "") {
			return httpx.BadRequest(fmt.Sprintf("Item %d needs a name, how many, and a price", i+1))
		}
		if it.ProductID != nil {
			if !isUUID(*it.ProductID) {
				return httpx.BadRequest("Choose a product")
			}
			*it.ProductID = strings.ToLower(*it.ProductID)
		}
	}

	ctx := r.Context()
	status := http.StatusCreated
	var made Created
	err := h.db.Tx(ctx, actor(r), func(tx *sql.Tx) (err error) {
		if in.ClientKey != "" {
			// Both sendings can arrive at the same moment: the second one waits here for the first.
			if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, in.ClientKey); err != nil {
				return err
			}
			err := tx.QueryRowContext(ctx, `SELECT id, total FROM sales WHERE client_key = $1 AND created_by = $2`,
				in.ClientKey, actor(r)).Scan(&made.ID, &made.Total)
			if err == nil {
				status, made.Stock = http.StatusOK, []Changed{}
				return nil
			}
			if err != sql.ErrNoRows {
				return err
			}
		}
		made, err = Create(ctx, tx, NewSale{CustomerID: in.CustomerID, Method: in.Method, Paid: in.Paid, Lines: in.Items, ClientKey: in.ClientKey})
		return err
	})
	if err != nil {
		return err
	}
	s, err := loadReceipt(ctx, h.db, made.ID)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, status, map[string]any{
		"sale":   s,
		"change": max(in.Paid-made.Total, 0),
		"stock":  made.Stock,
	})
}

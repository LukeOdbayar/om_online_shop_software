package sales

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"bizplatform/internal/platform/httpx"
)

// Row is one sale in a list.
type Row struct {
	ID           string    `json:"id"`
	Code         string    `json:"code"`
	SoldAt       time.Time `json:"sold_at"`
	CustomerID   *string   `json:"customer_id"`
	CustomerName *string   `json:"customer_name"` // null = walk-in
	Seller       string    `json:"seller"`
	What         string    `json:"what"`
	Total        int64     `json:"total"`
	Method       string    `json:"method"`
	PaidBy       []string  `json:"paid_by"` // every way it was really paid, empty = nothing paid yet
	Paid         int64     `json:"paid"`
	Owes         int64     `json:"owes"`
}

type KPIs struct {
	TodayTotal    int64 `json:"today_total"`
	TodayCount    int   `json:"today_count"`
	MonthTotal    int64 `json:"month_total"`
	MonthCount    int   `json:"month_count"`
	MonthProfit   int64 `json:"month_profit"`  // without items whose cost is not known
	MonthNoCost   int   `json:"month_no_cost"` // how many such items were sold
	OwedTotal     int64 `json:"owed_total"`
	OwedCustomers int   `json:"owed_customers"`
}

type Receipt struct {
	ID            string        `json:"id"`
	Code          string        `json:"code"`
	SoldAt        time.Time     `json:"sold_at"`
	CustomerID    *string       `json:"customer_id"`
	CustomerName  *string       `json:"customer_name"`
	CustomerPhone *string       `json:"customer_phone"`
	Seller        string        `json:"seller"`
	Method        string        `json:"method"`
	Total         int64         `json:"total"`
	Paid          int64         `json:"paid"`
	Owes          int64         `json:"owes"`
	Items         []ReceiptItem `json:"items"`
	Payments      []Paid        `json:"payments"`
	Shop          Shop          `json:"shop"`
}

type ReceiptItem struct {
	ID             string  `json:"id"`
	ProductID      *string `json:"product_id"`
	Name           string  `json:"name"`
	Qty            int     `json:"qty"`
	Price          int64   `json:"price"`
	WarrantyMonths int     `json:"warranty_months"`
	WarrantyUntil  *string `json:"warranty_until"` // 2027-12-24, null = no warranty
}

type Paid struct {
	At     time.Time `json:"at"`
	Method string    `json:"method"`
	Amount int64     `json:"amount"`
}

// Shop is printed at the top of the receipt. It is sent with the receipt,
// because sellers may not open the settings.
type Shop struct {
	Name    string `json:"name"`
	Address string `json:"address"`
	Phone   string `json:"phone"`
}

// Changed is a product's count before and after a sale.
type Changed struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Before int    `json:"before"`
	After  int    `json:"after"`
}

const rowSelect = `
	SELECT s.id, s.code, s.sold_at, s.customer_id, c.name, COALESCE(u.full_name, ''),
	       COALESCE((SELECT string_agg(i.name || ' ×' || i.qty, ', ' ORDER BY i.line)
	                 FROM sale_items i WHERE i.sale_id = s.id AND i.deleted_at IS NULL), ''),
	       t.total, s.method,
	       COALESCE((SELECT string_agg(DISTINCT p.method, ',')
	                 FROM sale_payments p WHERE p.sale_id = s.id AND p.deleted_at IS NULL), ''),
	       t.paid, t.owes
	FROM sales s
	JOIN sale_totals t ON t.id = s.id
	LEFT JOIN customers c ON c.id = s.customer_id
	LEFT JOIN users u ON u.id = s.created_by`

func queryRows(ctx context.Context, q queryer, query string, args ...any) ([]Row, error) {
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Row{}
	for rows.Next() {
		var s Row
		var paidBy string
		if err := rows.Scan(&s.ID, &s.Code, &s.SoldAt, &s.CustomerID, &s.CustomerName, &s.Seller, &s.What,
			&s.Total, &s.Method, &paidBy, &s.Paid, &s.Owes); err != nil {
			return nil, err
		}
		s.PaidBy = []string{}
		if paidBy != "" {
			s.PaidBy = strings.Split(paidBy, ",")
		}
		items = append(items, s)
	}
	return items, rows.Err()
}

// GET /api/v1/sales?filter=today|week|month|owes&q=
func (h *Handler) listSales(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	filter := r.URL.Query().Get("filter")
	switch filter {
	case "":
		filter = "month"
	case "today", "week", "month", "owes":
	default:
		return httpx.BadRequest("filter must be today, week, month or owes")
	}

	// date_trunc knows "day", "week" (from Monday) and "month".
	unit := filter
	if filter == "today" {
		unit = "day"
	}
	where := `
		WHERE s.sold_at >= date_trunc($2, now() AT TIME ZONE $3) AT TIME ZONE $3`
	args := []any{searchText(r), unit, timeZone}
	if filter == "owes" {
		where = `
		WHERE t.owes > 0`
		args = args[:1]
	}
	items, err := queryRows(ctx, h.db, rowSelect+where+`
		  AND ($1::text IS NULL OR s.code ILIKE $1 OR c.name ILIKE $1 OR c.phone ILIKE $1 OR EXISTS (
		        SELECT 1 FROM sale_items i WHERE i.sale_id = s.id AND i.deleted_at IS NULL AND i.name ILIKE $1))
		ORDER BY s.sold_at DESC, s.code DESC`, args...)
	if err != nil {
		return err
	}

	// The cards always count everything, whatever the filter is.
	var k KPIs
	err = h.db.QueryRowContext(ctx, `
		WITH start AS (
		  SELECT date_trunc('day',   now() AT TIME ZONE $1) AT TIME ZONE $1 AS today,
		         date_trunc('month', now() AT TIME ZONE $1) AT TIME ZONE $1 AS month
		)
		SELECT COALESCE(sum(t.total) FILTER (WHERE t.sold_at >= start.today), 0)::bigint,
		       count(*) FILTER (WHERE t.sold_at >= start.today),
		       COALESCE(sum(t.total) FILTER (WHERE t.sold_at >= start.month), 0)::bigint,
		       count(*) FILTER (WHERE t.sold_at >= start.month),
		       COALESCE(sum(t.profit) FILTER (WHERE t.sold_at >= start.month), 0)::bigint,
		       COALESCE(sum(t.no_cost) FILTER (WHERE t.sold_at >= start.month), 0)::bigint,
		       COALESCE(sum(t.owes), 0)::bigint,
		       count(DISTINCT t.customer_id) FILTER (WHERE t.owes > 0)
		FROM sale_totals t CROSS JOIN start`, timeZone).Scan(
		&k.TodayTotal, &k.TodayCount, &k.MonthTotal, &k.MonthCount, &k.MonthProfit, &k.MonthNoCost,
		&k.OwedTotal, &k.OwedCustomers)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "kpis": k})
}

func loadReceipt(ctx context.Context, q queryer, id string) (Receipt, error) {
	var s Receipt
	err := q.QueryRowContext(ctx, `
		SELECT s.id, s.code, s.sold_at, s.customer_id, c.name, c.phone, COALESCE(u.full_name, ''), s.method,
		       t.total, t.paid, t.owes
		FROM sales s
		JOIN sale_totals t ON t.id = s.id
		LEFT JOIN customers c ON c.id = s.customer_id
		LEFT JOIN users u ON u.id = s.created_by
		WHERE s.id = $1`, id).Scan(
		&s.ID, &s.Code, &s.SoldAt, &s.CustomerID, &s.CustomerName, &s.CustomerPhone, &s.Seller, &s.Method,
		&s.Total, &s.Paid, &s.Owes)
	if err == sql.ErrNoRows {
		return s, httpx.NotFound("Sale not found")
	}
	if err != nil {
		return s, err
	}

	// Warranty until = the day it was sold (in Mongolia) + the months.
	items, err := q.QueryContext(ctx, `
		SELECT i.id, i.product_id, i.name, i.qty, i.price, i.warranty_months,
		       CASE WHEN i.warranty_months > 0 THEN
		         to_char((s.sold_at AT TIME ZONE $2)::date + make_interval(months => i.warranty_months), 'YYYY-MM-DD')
		       END
		FROM sale_items i JOIN sales s ON s.id = i.sale_id
		WHERE i.sale_id = $1 AND i.deleted_at IS NULL
		ORDER BY i.line`, id, timeZone)
	if err != nil {
		return s, err
	}
	defer items.Close()
	s.Items = []ReceiptItem{}
	for items.Next() {
		var it ReceiptItem
		if err := items.Scan(&it.ID, &it.ProductID, &it.Name, &it.Qty, &it.Price, &it.WarrantyMonths, &it.WarrantyUntil); err != nil {
			return s, err
		}
		s.Items = append(s.Items, it)
	}
	if err := items.Err(); err != nil {
		return s, err
	}

	payments, err := q.QueryContext(ctx, `
		SELECT paid_at, method, amount FROM sale_payments
		WHERE sale_id = $1 AND deleted_at IS NULL ORDER BY paid_at`, id)
	if err != nil {
		return s, err
	}
	defer payments.Close()
	s.Payments = []Paid{}
	for payments.Next() {
		var p Paid
		if err := payments.Scan(&p.At, &p.Method, &p.Amount); err != nil {
			return s, err
		}
		s.Payments = append(s.Payments, p)
	}
	if err := payments.Err(); err != nil {
		return s, err
	}

	err = q.QueryRowContext(ctx, `
		SELECT COALESCE(NULLIF(shop_name, ''), company_name),
		       COALESCE(NULLIF(shop_address, ''), address),
		       COALESCE(NULLIF(shop_phone, ''), phone)
		FROM company_settings ORDER BY created_at LIMIT 1`).Scan(&s.Shop.Name, &s.Shop.Address, &s.Shop.Phone)
	if err == sql.ErrNoRows {
		err = nil
	}
	return s, err
}

func (h *Handler) getSale(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	s, err := loadReceipt(r.Context(), h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, s)
}

// saleLine is one thing being sold. Without a product it is a service or something else.
type saleLine struct {
	ProductID *string `json:"product_id"`
	Name      string  `json:"name"`
	Qty       int     `json:"qty"`
	Price     int64   `json:"price"`
}

// lockedProduct is a product row nobody else can sell until this sale is saved.
type lockedProduct struct {
	Changed
	cost     int64
	warranty int
}

// POST /api/v1/sales
// "paid" is the money received. Cash can be more than the total: the answer has the change to give.
func (h *Handler) createSale(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		CustomerID *string    `json:"customer_id"`
		Method     string     `json:"method"`
		Paid       int64      `json:"paid"`
		Items      []saleLine `json:"items"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	switch {
	case in.CustomerID != nil && !isUUID(*in.CustomerID):
		return httpx.BadRequest("Choose a customer")
	case !slices.Contains(methods, in.Method):
		return httpx.BadRequest("Choose how it was paid")
	case in.Paid < 0 || in.Paid > maxAmount:
		return httpx.BadRequest("Check the money received")
	case len(in.Items) == 0 || len(in.Items) > 100:
		return httpx.BadRequest("Add at least one item")
	}
	var total int64
	var productIDs []string
	wanted := map[string]int{} // how many of each product, over all lines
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
			productIDs = append(productIDs, *it.ProductID)
			wanted[*it.ProductID] += it.Qty
		}
		total += int64(it.Qty) * it.Price
	}
	switch {
	case total > maxAmount:
		return httpx.BadRequest("The total is too big")
	case in.Paid < total && in.CustomerID == nil:
		return errWalkIn
	case in.Paid > total && in.Method != "cash":
		return errTooMuch
	}
	// Always lock in the same order, so two sales at the same time never block each other for ever.
	slices.Sort(productIDs)
	productIDs = slices.Compact(productIDs)

	ctx := r.Context()
	var id string
	products := map[string]*lockedProduct{}
	err := h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		if in.CustomerID != nil {
			var found bool
			if err := tx.QueryRowContext(ctx,
				`SELECT EXISTS (SELECT 1 FROM customers WHERE id = $1 AND deleted_at IS NULL)`, *in.CustomerID).Scan(&found); err != nil {
				return err
			}
			if !found {
				return httpx.NotFound("Customer not found")
			}
		}

		for _, pid := range productIDs {
			var p lockedProduct
			var sellPrice int64
			err := tx.QueryRowContext(ctx, `
				SELECT code, name, stock_qty, sell_price, last_cost, warranty_months
				FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, pid).Scan(
				&p.Code, &p.Name, &p.Before, &sellPrice, &p.cost, &p.warranty)
			if err == sql.ErrNoRows {
				return httpx.NotFound("Product not found")
			}
			if err != nil {
				return err
			}
			if sellPrice <= 0 {
				return errNoPrice
			}
			// Checked before the sale gets its number, so a refused sale leaves no gap in the numbers.
			if wanted[pid] > p.Before {
				return errNotEnough
			}
			p.After = p.Before
			products[pid] = &p
		}

		var code string
		if err := tx.QueryRowContext(ctx,
			`INSERT INTO sales (customer_id, method, total) VALUES ($1, $2, $3) RETURNING id, code`,
			in.CustomerID, in.Method, total).Scan(&id, &code); err != nil {
			return err
		}

		for i, it := range in.Items {
			name, cost, warranty := it.Name, int64(0), 0
			if it.ProductID != nil {
				p := products[*it.ProductID]
				p.After -= it.Qty
				name, cost, warranty = p.Name, p.cost, p.warranty
				if _, err := tx.ExecContext(ctx,
					`UPDATE products SET stock_qty = $2 WHERE id = $1`, *it.ProductID, p.After); err != nil {
					return err
				}
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO stock_moves (product_id, change, stock_after, reason, note, sale_id)
					VALUES ($1, $2, $3, 'sale', $4, $5)`, *it.ProductID, -it.Qty, p.After, code, id); err != nil {
					return err
				}
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO sale_items (sale_id, line, product_id, name, qty, price, cost, warranty_months)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
				id, i+1, it.ProductID, name, it.Qty, it.Price, cost, warranty); err != nil {
				return err
			}
		}

		if first := min(in.Paid, total); first > 0 {
			return addPayment(ctx, tx, id, in.Method, first)
		}
		return nil
	})
	if err != nil {
		return err
	}

	s, err := loadReceipt(ctx, h.db, id)
	if err != nil {
		return err
	}
	stock := []Changed{}
	for _, pid := range productIDs {
		stock = append(stock, products[pid].Changed)
	}
	return httpx.WriteJSON(w, http.StatusCreated, map[string]any{
		"sale":   s,
		"change": max(in.Paid-total, 0),
		"stock":  stock,
	})
}

// POST /api/v1/sales/{id}/payments   {"amount": 50000, "method": "cash"}
func (h *Handler) paySale(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	in, err := readPayment(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		// Lock the sale first, then look at what is owed: two payments at once can't pay too much.
		var locked string
		err := tx.QueryRowContext(ctx,
			`SELECT id FROM sales WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).Scan(&locked)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Sale not found")
		}
		if err != nil {
			return err
		}
		var owes int64
		if err := tx.QueryRowContext(ctx, `SELECT owes FROM sale_totals WHERE id = $1`, id).Scan(&owes); err != nil {
			return err
		}
		if in.Amount > owes {
			return errTooMuch
		}
		return addPayment(ctx, tx, id, in.Method, in.Amount)
	})
	if err != nil {
		return err
	}
	s, err := loadReceipt(ctx, h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, s)
}

package sales

import (
	"context"
	"database/sql"
	"net/http"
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
	Refunded       int64   `json:"refunded"`       // money given back when it was returned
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

	k, err := LoadKPIs(ctx, h.db)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "kpis": k})
}

// LoadKPIs counts everything, whatever the filter is. The Home page shows the same numbers.
func LoadKPIs(ctx context.Context, q queryer) (KPIs, error) {
	var k KPIs
	err := q.QueryRowContext(ctx, `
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
	return k, err
}

// Latest gives the newest n sales.
func Latest(ctx context.Context, q queryer, n int) ([]Row, error) {
	return queryRows(ctx, q, rowSelect+`
		WHERE s.deleted_at IS NULL ORDER BY s.sold_at DESC, s.code DESC LIMIT $1`, n)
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
		       END,
		       COALESCE((SELECT sum(amount) FROM sale_refunds WHERE sale_item_id = i.id AND deleted_at IS NULL), 0)::bigint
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
		if err := items.Scan(&it.ID, &it.ProductID, &it.Name, &it.Qty, &it.Price, &it.WarrantyMonths, &it.WarrantyUntil, &it.Refunded); err != nil {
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

	s.Shop, err = LoadShop(ctx, q)
	return s, err
}

// LoadShop gives what is printed at the top of receipts and repair tickets.
func LoadShop(ctx context.Context, q queryer) (Shop, error) {
	var s Shop
	err := q.QueryRowContext(ctx, `
		SELECT COALESCE(NULLIF(shop_name, ''), company_name),
		       COALESCE(NULLIF(shop_address, ''), address),
		       COALESCE(NULLIF(shop_phone, ''), phone)
		FROM company_settings ORDER BY created_at LIMIT 1`).Scan(&s.Name, &s.Address, &s.Phone)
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
			return ErrTooMuch
		}
		return addPayment(ctx, tx, id, in.Method, in.Amount, "")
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

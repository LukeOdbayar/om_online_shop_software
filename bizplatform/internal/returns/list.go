package returns

import (
	"context"
	"database/sql"
	"net/http"
	"strings"
	"time"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/sales"
)

// Row is one ticket in a list.
type Row struct {
	ID            string    `json:"id"`
	Code          string    `json:"code"` // R-0001
	TakenIn       time.Time `json:"taken_in"`
	CustomerID    *string   `json:"customer_id"`
	Customer      string    `json:"customer"` // empty = walk-in who left no name
	Phone         string    `json:"phone"`
	Item          string    `json:"item"`
	ProblemType   string    `json:"problem_type"`
	Problem       string    `json:"problem"`
	BoughtHere    bool      `json:"bought_here"`
	WarrantyUntil *string   `json:"warranty_until"` // 2027-12-24, null = no warranty
	UnderWarranty bool      `json:"under_warranty"` // on the day it was taken in
	Status        string    `json:"status"`         // checking, waiting, ready, done
	Outcome       *string   `json:"outcome"`        // repair, swap, refund, china, paid, cantfix. null = not decided
	RefundAmount  *int64    `json:"refund_amount"`
	RepairPrice   *int64    `json:"repair_price"`
}

type KPIs struct {
	WithUs       int   `json:"with_us"`
	Ready        int   `json:"ready"`
	WarrantyCost int64 `json:"warranty_cost"` // this month: refunds + swaps + parts
	PaidRepairs  int64 `json:"paid_repairs"`  // this month
}

const rowSelect = `
	SELECT t.id, t.code, t.created_at, t.customer_id,
	       COALESCE(NULLIF(t.customer_name, ''), c.name, ''), COALESCE(NULLIF(t.customer_phone, ''), c.phone, ''),
	       t.item_name, t.problem_type, t.problem, t.sale_item_id IS NOT NULL,
	       to_char(t.warranty_until, 'YYYY-MM-DD'), t.under_warranty, t.status, t.outcome, t.refund_amount, t.repair_price
	FROM returns t LEFT JOIN customers c ON c.id = t.customer_id
	WHERE t.deleted_at IS NULL`

func scanRow(row interface{ Scan(...any) error }) (Row, error) {
	var t Row
	err := row.Scan(&t.ID, &t.Code, &t.TakenIn, &t.CustomerID, &t.Customer, &t.Phone, &t.Item, &t.ProblemType, &t.Problem,
		&t.BoughtHere, &t.WarrantyUntil, &t.UnderWarranty, &t.Status, &t.Outcome, &t.RefundAmount, &t.RepairPrice)
	return t, err
}

// GET /api/v1/returns?filter=open|ready|waiting|all&q=&customer=<id>
// open = everything that is still with us.
func (h *Handler) listReturns(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	where := ""
	switch r.URL.Query().Get("filter") {
	case "", "open":
		where = ` AND t.status <> 'done'`
	case "ready":
		where = ` AND t.status = 'ready'`
	case "waiting":
		where = ` AND t.status = 'waiting'`
	case "all":
	default:
		return httpx.BadRequest("filter must be open, ready, waiting or all")
	}
	customer := r.URL.Query().Get("customer")
	if customer != "" && !isUUID(customer) {
		return httpx.BadRequest("customer must be a customer id")
	}
	rows, err := h.db.QueryContext(ctx, rowSelect+where+`
		  AND ($1::text IS NULL OR t.code ILIKE $1 OR t.item_name ILIKE $1 OR t.serial ILIKE $1 OR t.problem ILIKE $1
		       OR t.customer_name ILIKE $1 OR t.customer_phone ILIKE $1 OR c.name ILIKE $1 OR c.phone ILIKE $1)
		  AND ($2::uuid IS NULL OR t.customer_id = $2)
		ORDER BY t.created_at DESC, t.code DESC`, searchText(r), sql.NullString{String: customer, Valid: customer != ""})
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []Row{}
	for rows.Next() {
		t, err := scanRow(rows)
		if err != nil {
			return err
		}
		items = append(items, t)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	// The cards always count everything, whatever the filter is.
	var k KPIs
	err = h.db.QueryRowContext(ctx, `
		WITH start AS (SELECT date_trunc('month', now() AT TIME ZONE $1) AT TIME ZONE $1 AS month)
		SELECT (SELECT count(*) FROM returns WHERE deleted_at IS NULL AND status <> 'done'),
		       (SELECT count(*) FROM returns WHERE deleted_at IS NULL AND status = 'ready'),
		       (SELECT COALESCE(sum(refund + warranty), 0)::bigint FROM return_costs, start WHERE at >= start.month),
		       (SELECT COALESCE(sum(s.total), 0)::bigint FROM returns t JOIN sale_totals s ON s.id = t.repair_sale_id, start
		        WHERE t.deleted_at IS NULL AND s.sold_at >= start.month)`, timeZone).Scan(
		&k.WithUs, &k.Ready, &k.WarrantyCost, &k.PaidRepairs)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "kpis": k})
}

// FoundSale is a receipt on the "Find the sale" step.
type FoundSale struct {
	ID       string      `json:"id"`
	Code     string      `json:"code"`
	SoldAt   time.Time   `json:"sold_at"`
	Customer string      `json:"customer"` // empty = walk-in
	Phone    string      `json:"phone"`
	Seller   string      `json:"seller"`
	Method   string      `json:"method"` // cash, card, transfer, qpay
	Lines    []FoundLine `json:"lines"`
}

type FoundLine struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	IsProduct     bool    `json:"is_product"` // false = a service
	Qty           int     `json:"qty"`
	Price         int64   `json:"price"`          // of one
	WarrantyUntil *string `json:"warranty_until"` // null = no warranty
	UnderWarranty bool    `json:"under_warranty"` // today
	Free          bool    `json:"free"`           // false = all of them are already with us, or refunded
}

// lineSelect gives sale lines with their warranty ($1 = the time zone) and how many can still be brought back.
// Items that are with us now can't be brought in again, and neither can refunded products: we kept them.
const lineSelect = `
	SELECT i.id, i.name, i.product_id IS NOT NULL AS is_product, i.qty, i.price,
	       to_char(w.until, 'YYYY-MM-DD') AS warranty_until,
	       COALESCE(w.until >= (now() AT TIME ZONE $1)::date, false) AS under_warranty,
	       i.qty > (SELECT count(*) FROM returns t
	                WHERE t.sale_item_id = i.id AND t.deleted_at IS NULL
	                  AND (t.status <> 'done' OR (t.outcome = 'refund' AND i.product_id IS NOT NULL))) AS free,
	       i.sale_id, i.line
	FROM sale_items i
	JOIN sales s ON s.id = i.sale_id AND s.deleted_at IS NULL
	CROSS JOIN LATERAL (SELECT CASE WHEN i.warranty_months > 0 THEN
	  ((s.sold_at AT TIME ZONE $1)::date + make_interval(months => i.warranty_months))::date END AS until) w
	WHERE i.deleted_at IS NULL`

// GET /api/v1/returns/find-sale?q=        The newest 20 receipts with this number, customer name or phone.
// GET /api/v1/returns/find-sale?code=S-0012   Only this one: the QR code on the receipt holds the number.
func (h *Handler) findSale(w http.ResponseWriter, r *http.Request) error {
	code := strings.TrimSpace(r.URL.Query().Get("code"))
	rows, err := h.db.QueryContext(r.Context(), `
		WITH found AS (
		  SELECT s.id, s.code, s.sold_at, COALESCE(c.name, '') AS customer, COALESCE(c.phone, '') AS phone,
		         COALESCE(u.full_name, '') AS seller, s.method
		  FROM sales s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN users u ON u.id = s.created_by
		  WHERE s.deleted_at IS NULL AND ($2::text IS NULL OR s.code ILIKE $2 OR c.name ILIKE $2 OR c.phone ILIKE $2)
		    AND ($3 = '' OR s.code = upper($3))
		  ORDER BY s.sold_at DESC, s.code DESC LIMIT 20
		)
		SELECT f.id, f.code, f.sold_at, f.customer, f.phone, f.seller, f.method,
		       l.id, l.name, l.is_product, l.qty, l.price, l.warranty_until, l.under_warranty, l.free
		FROM found f JOIN (`+lineSelect+`) l ON l.sale_id = f.id
		ORDER BY f.sold_at DESC, f.code DESC, l.line`, timeZone, searchText(r), code)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []FoundSale{}
	for rows.Next() {
		var s FoundSale
		var l FoundLine
		if err := rows.Scan(&s.ID, &s.Code, &s.SoldAt, &s.Customer, &s.Phone, &s.Seller, &s.Method,
			&l.ID, &l.Name, &l.IsProduct, &l.Qty, &l.Price, &l.WarrantyUntil, &l.UnderWarranty, &l.Free); err != nil {
			return err
		}
		if n := len(items); n == 0 || items[n-1].ID != s.ID {
			items = append(items, s)
		}
		last := &items[len(items)-1]
		last.Lines = append(last.Lines, l)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

// Choice is an account or a China store to choose from.
type Choice struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// GET /api/v1/returns/options – where a refund can be paid from, and the stores an item can go back to.
// Only names: the person deciding may not have the right to see money or China orders.
func (h *Handler) options(w http.ResponseWriter, r *http.Request) error {
	accounts, err := h.choices(r.Context(), `SELECT id, name FROM money_accounts WHERE active AND deleted_at IS NULL ORDER BY sort, created_at, name`)
	if err != nil {
		return err
	}
	stores, err := h.choices(r.Context(), `SELECT id, name FROM china_stores WHERE deleted_at IS NULL ORDER BY lower(name), code`)
	if err != nil {
		return err
	}
	shop, err := sales.LoadShop(r.Context(), h.db) // for the ticket shown before saving
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"accounts": accounts, "stores": stores, "shop": shop})
}

func (h *Handler) choices(ctx context.Context, query string) ([]Choice, error) {
	rows, err := h.db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Choice{}
	for rows.Next() {
		var c Choice
		if err := rows.Scan(&c.ID, &c.Name); err != nil {
			return nil, err
		}
		items = append(items, c)
	}
	return items, rows.Err()
}

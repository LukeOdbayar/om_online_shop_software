package sales

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"strings"
	"time"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

// Customer is a person or company that buys from the shop. What they bought and owe is counted.
type Customer struct {
	ID         string     `json:"id"`
	Code       string     `json:"code"`
	Type       string     `json:"type"` // person, company
	Name       string     `json:"name"`
	Phone      string     `json:"phone"`
	RegisterNo string     `json:"register_no"`
	Notes      string     `json:"notes"`
	Purchases  int        `json:"purchases"`
	Spent      int64      `json:"spent"`
	Owes       int64      `json:"owes"`
	LastBought *time.Time `json:"last_bought"`
}

type CustomerDetail struct {
	Customer
	Sales []Row `json:"sales"`
}

type CustomerKPIs struct {
	Customers   int   `json:"customers"`
	BoughtMonth int   `json:"bought_month"` // customers who bought this month
	OwedTotal   int64 `json:"owed_total"`
	OwedCount   int   `json:"owed_count"`
}

type customerInput struct {
	Type       string `json:"type"`
	Name       string `json:"name"`
	Phone      string `json:"phone"`
	RegisterNo string `json:"register_no"`
	Notes      string `json:"notes"`
}

var phoneRe = regexp.MustCompile(`^[0-9]{8}$`)

func (in *customerInput) check() error {
	in.Name, in.RegisterNo, in.Notes = clean(in.Name, 200), clean(in.RegisterNo, 20), clean(in.Notes, 1000)
	in.Phone = strings.NewReplacer(" ", "", "-", "").Replace(in.Phone)
	switch {
	case in.Type != "person" && in.Type != "company":
		return httpx.BadRequest("Choose person or company")
	case in.Name == "":
		return httpx.BadRequest("Enter the customer's name")
	case !phoneRe.MatchString(in.Phone):
		return httpx.BadRequest("The phone number must have 8 digits")
	}
	if in.Type == "person" {
		in.RegisterNo = ""
	}
	return nil
}

const customerSelect = `
	SELECT c.id, c.code, c.type, c.name, c.phone, c.register_no, c.notes,
	       COALESCE(t.cnt, 0), COALESCE(t.spent, 0)::bigint, COALESCE(t.owes, 0)::bigint, t.last_bought
	FROM customers c
	LEFT JOIN (SELECT customer_id, count(*) AS cnt, sum(total) AS spent, sum(owes) AS owes, max(sold_at) AS last_bought
	           FROM sale_totals GROUP BY customer_id) t ON t.customer_id = c.id
	WHERE c.deleted_at IS NULL`

func scanCustomer(row interface{ Scan(...any) error }) (Customer, error) {
	var c Customer
	err := row.Scan(&c.ID, &c.Code, &c.Type, &c.Name, &c.Phone, &c.RegisterNo, &c.Notes,
		&c.Purchases, &c.Spent, &c.Owes, &c.LastBought)
	return c, err
}

// GET /api/v1/customers?filter=all|owes|company|person&q=
func (h *Handler) listCustomers(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	where := ""
	switch r.URL.Query().Get("filter") {
	case "", "all":
	case "owes":
		where = ` AND t.owes > 0`
	case "company":
		where = ` AND c.type = 'company'`
	case "person":
		where = ` AND c.type = 'person'`
	default:
		return httpx.BadRequest("filter must be all, owes, company or person")
	}
	rows, err := h.db.QueryContext(ctx, customerSelect+where+`
		  AND ($1::text IS NULL OR c.name ILIKE $1 OR c.phone ILIKE $1 OR c.code ILIKE $1)
		ORDER BY lower(c.name), c.code`, searchText(r))
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []Customer{}
	for rows.Next() {
		c, err := scanCustomer(rows)
		if err != nil {
			return err
		}
		items = append(items, c)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	var k CustomerKPIs
	err = h.db.QueryRowContext(ctx, `
		SELECT (SELECT count(*) FROM customers WHERE deleted_at IS NULL),
		       count(DISTINCT customer_id) FILTER (WHERE sold_at >= date_trunc('month', now() AT TIME ZONE $1) AT TIME ZONE $1),
		       COALESCE(sum(owes), 0)::bigint,
		       count(DISTINCT customer_id) FILTER (WHERE owes > 0)
		FROM sale_totals WHERE customer_id IS NOT NULL`, timeZone).Scan(
		&k.Customers, &k.BoughtMonth, &k.OwedTotal, &k.OwedCount)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "kpis": k})
}

func loadCustomer(ctx context.Context, q queryer, id string) (CustomerDetail, error) {
	var out CustomerDetail
	c, err := scanCustomer(q.QueryRowContext(ctx, customerSelect+` AND c.id = $1`, id))
	if err == sql.ErrNoRows {
		return out, httpx.NotFound("Customer not found")
	}
	if err != nil {
		return out, err
	}
	out.Customer = c
	out.Sales, err = queryRows(ctx, q, rowSelect+`
		WHERE s.customer_id = $1
		ORDER BY s.sold_at DESC, s.code DESC
		LIMIT 200`, id)
	return out, err
}

// writeCustomer answers with the customer as it is now.
func (h *Handler) writeCustomer(w http.ResponseWriter, r *http.Request, status int, id string) error {
	c, err := loadCustomer(r.Context(), h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, status, c)
}

func (h *Handler) getCustomer(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	return h.writeCustomer(w, r, http.StatusOK, id)
}

func (h *Handler) createCustomer(w http.ResponseWriter, r *http.Request) error {
	var in customerInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	var id string
	err := h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		return tx.QueryRowContext(r.Context(), `
			INSERT INTO customers (type, name, phone, register_no, notes)
			VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			in.Type, in.Name, in.Phone, in.RegisterNo, in.Notes).Scan(&id)
	})
	if db.SQLState(err) == db.UniqueViolation {
		return errPhoneTaken
	}
	if err != nil {
		return err
	}
	return h.writeCustomer(w, r, http.StatusCreated, id)
}

func (h *Handler) updateCustomer(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in customerInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(r.Context(), `
			UPDATE customers SET type = $2, name = $3, phone = $4, register_no = $5, notes = $6
			WHERE id = $1 AND deleted_at IS NULL`,
			id, in.Type, in.Name, in.Phone, in.RegisterNo, in.Notes)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Customer not found")
		}
		return nil
	})
	if db.SQLState(err) == db.UniqueViolation {
		return errPhoneTaken
	}
	if err != nil {
		return err
	}
	return h.writeCustomer(w, r, http.StatusOK, id)
}

// POST /api/v1/customers/{id}/payments   {"amount": 50000, "method": "cash"}
// The oldest unpaid sale is paid first, then the next one.
func (h *Handler) payCustomer(w http.ResponseWriter, r *http.Request) error {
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
		// Lock all their sales first, so two payments at once can't pay too much.
		if _, err := tx.ExecContext(ctx, `
			SELECT id FROM sales WHERE customer_id = $1 AND deleted_at IS NULL ORDER BY sold_at, id FOR UPDATE`, id); err != nil {
			return err
		}
		unpaid, err := unpaidSales(ctx, tx, id)
		if err != nil {
			return err
		}
		left := in.Amount
		for _, s := range unpaid {
			if left == 0 {
				break
			}
			part := min(left, s.owes)
			if err := addPayment(ctx, tx, s.id, in.Method, part, ""); err != nil {
				return err
			}
			left -= part
		}
		if left > 0 {
			return ErrTooMuch // nothing is saved
		}
		return nil
	})
	if err != nil {
		return err
	}
	return h.writeCustomer(w, r, http.StatusOK, id)
}

type unpaidSale struct {
	id   string
	owes int64
}

func unpaidSales(ctx context.Context, q queryer, customerID string) ([]unpaidSale, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT id, owes FROM sale_totals WHERE customer_id = $1 AND owes > 0 ORDER BY sold_at, id`, customerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []unpaidSale
	for rows.Next() {
		var s unpaidSale
		if err := rows.Scan(&s.id, &s.owes); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

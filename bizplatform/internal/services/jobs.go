package services

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"bizplatform/internal/platform/httpx"
)

// Row is one job in a list.
type Row struct {
	ID          string    `json:"id"`
	Code        string    `json:"code"` // J-0001
	ServiceID   string    `json:"service_id"`
	Service     string    `json:"service"`
	Kind        string    `json:"kind"`
	Unit        string    `json:"unit"`
	Qty         int       `json:"qty"`
	CustomerID  string    `json:"customer_id"`
	Customer    string    `json:"customer"`
	Phone       string    `json:"phone"`
	Address     string    `json:"address"`
	ScheduledAt time.Time `json:"scheduled_at"`
	AssigneeID  string    `json:"assignee_id"`
	Assignee    string    `json:"assignee"` // who goes
	Status      string    `json:"status"`   // booked, working, done, cancelled
	WorkPrice   int64     `json:"work_price"`
	Total       int64     `json:"total"` // work + parts
	Owes        int64     `json:"owes"`  // of a finished job: 0 = paid
}

type KPIs struct {
	Booked      int   `json:"booked"`
	Working     int   `json:"working"`
	UnpaidTotal int64 `json:"unpaid_total"` // still owed for finished jobs
	UnpaidCount int   `json:"unpaid_count"`
	EarnedMonth int64 `json:"earned_month"` // only work, of jobs that became fully paid this month
}

// Job is everything about one job.
type Job struct {
	Row
	Note           string     `json:"note"`
	WarrantyMonths int        `json:"warranty_months"` // on the work
	BookedBy       string     `json:"booked_by"`
	CreatedAt      time.Time  `json:"created_at"`
	StartedAt      *time.Time `json:"started_at"`
	FinishedAt     *time.Time `json:"finished_at"`
	CancelReason   string     `json:"cancel_reason"`
	Checks         []Check    `json:"checks"`
	Parts          []Part     `json:"parts"`
	Photos         []Photo    `json:"photos"`
	Sale           *JobSale   `json:"sale"` // null until the job is finished
}

type Check struct {
	ID   string `json:"id"`
	Text string `json:"text"`
	Done bool   `json:"done"`
}

type Part struct {
	ProductID string `json:"product_id"`
	Code      string `json:"code"`
	Name      string `json:"name"`
	Qty       int    `json:"qty"`
	Price     int64  `json:"price"` // of one: today's sell price, or what it was sold for
	Stock     int    `json:"stock"` // how many are left in the shop
}

type Photo struct {
	ID string    `json:"id"`
	At time.Time `json:"at"`
}

type JobSale struct {
	ID     string     `json:"id"`
	Code   string     `json:"code"`
	Total  int64      `json:"total"`
	Paid   int64      `json:"paid"`
	Owes   int64      `json:"owes"`
	PaidAt *time.Time `json:"paid_at"` // the last payment
}

const jobSelect = `
	SELECT j.id, j.code, j.service_id, sv.name, sv.kind, sv.unit, j.qty, j.customer_id, c.name, c.phone, j.address,
	       j.scheduled_at, j.assignee_id, u.full_name, j.status, j.work_price,
	       COALESCE(t.total, j.work_price + COALESCE((
	         SELECT sum(p.qty * pr.sell_price) FROM job_parts p JOIN products pr ON pr.id = p.product_id
	         WHERE p.job_id = j.id AND p.deleted_at IS NULL), 0))::bigint,
	       COALESCE(t.owes, 0)::bigint
	FROM jobs j
	JOIN services sv ON sv.id = j.service_id
	JOIN customers c ON c.id = j.customer_id
	JOIN users u ON u.id = j.assignee_id
	LEFT JOIN sale_totals t ON t.id = j.sale_id
	WHERE j.deleted_at IS NULL`

func scanRow(row interface{ Scan(...any) error }) (Row, error) {
	var j Row
	err := row.Scan(&j.ID, &j.Code, &j.ServiceID, &j.Service, &j.Kind, &j.Unit, &j.Qty, &j.CustomerID, &j.Customer, &j.Phone,
		&j.Address, &j.ScheduledAt, &j.AssigneeID, &j.Assignee, &j.Status, &j.WorkPrice, &j.Total, &j.Owes)
	return j, err
}

// GET /api/v1/jobs?filter=open|mine|unpaid|all&customer=<id>
// open = not finished yet, and everything of today. Jobs of one day come in the order of the day.
// mine = the same, but only the jobs of the person who asks, and without the cards.
func (h *Handler) listJobs(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	const open = ` AND (j.status IN ('booked', 'working')
		       OR (j.status = 'done' AND (j.scheduled_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date))`
	const byDay = ` ORDER BY (j.scheduled_at AT TIME ZONE $1)::date, j.scheduled_at, j.code`
	where, args := "", []any{timeZone}
	filter := r.URL.Query().Get("filter")
	switch filter {
	case "", "open":
		where = open + byDay
	case "mine":
		where = open + ` AND j.assignee_id = $2` + byDay
		args = append(args, actor(r))
	case "unpaid":
		where = ` AND t.owes > 0` + byDay
	case "all":
		where = ` AND ($2::uuid IS NULL OR j.customer_id = $2)
		ORDER BY (j.scheduled_at AT TIME ZONE $1)::date DESC, j.scheduled_at, j.code LIMIT 500`
		customer := r.URL.Query().Get("customer")
		if customer != "" && !isUUID(customer) {
			return httpx.BadRequest("customer must be a customer id")
		}
		args = append(args, sql.NullString{String: customer, Valid: customer != ""})
	default:
		return httpx.BadRequest("filter must be open, mine, unpaid or all")
	}
	rows, err := h.db.QueryContext(ctx, jobSelect+where, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []Row{}
	for rows.Next() {
		j, err := scanRow(rows)
		if err != nil {
			return err
		}
		items = append(items, j)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if filter == "mine" {
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
	}

	// The cards always count everything, whatever the filter is.
	// A job is earned on the day its last payment came in, so every paid job counts in exactly one month.
	var k KPIs
	err = h.db.QueryRowContext(ctx, `
		SELECT count(*) FILTER (WHERE j.status = 'booked'),
		       count(*) FILTER (WHERE j.status = 'working'),
		       COALESCE(sum(t.owes) FILTER (WHERE t.owes > 0), 0)::bigint,
		       count(*) FILTER (WHERE t.owes > 0),
		       COALESCE(sum(j.work_price) FILTER (
		         WHERE t.owes = 0 AND p.last >= date_trunc('month', now() AT TIME ZONE $1) AT TIME ZONE $1), 0)::bigint
		FROM jobs j
		LEFT JOIN sale_totals t ON t.id = j.sale_id
		LEFT JOIN LATERAL (SELECT max(paid_at) AS last FROM sale_payments
		                   WHERE sale_id = j.sale_id AND deleted_at IS NULL) p ON true
		WHERE j.deleted_at IS NULL`, timeZone).Scan(&k.Booked, &k.Working, &k.UnpaidTotal, &k.UnpaidCount, &k.EarnedMonth)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "kpis": k})
}

func loadJob(ctx context.Context, q queryer, id string) (Job, error) {
	var j Job
	row, err := scanRow(q.QueryRowContext(ctx, jobSelect+` AND j.id = $1`, id))
	if err == sql.ErrNoRows {
		return j, httpx.NotFound("Job not found")
	}
	if err != nil {
		return j, err
	}
	j.Row = row

	// A finished job keeps the warranty it was sold with, also when the service changes later.
	var sale JobSale
	var saleID, saleCode *string
	err = q.QueryRowContext(ctx, `
		SELECT j.note, COALESCE(i.warranty_months, sv.warranty_months), COALESCE(b.full_name, ''), j.created_at,
		       j.started_at, j.finished_at, j.cancel_reason,
		       s.id, s.code, COALESCE(t.total, 0), COALESCE(t.paid, 0), COALESCE(t.owes, 0),
		       (SELECT max(paid_at) FROM sale_payments WHERE sale_id = s.id AND deleted_at IS NULL)
		FROM jobs j
		JOIN services sv ON sv.id = j.service_id
		LEFT JOIN users b ON b.id = j.created_by
		LEFT JOIN sales s ON s.id = j.sale_id
		LEFT JOIN sale_totals t ON t.id = s.id
		LEFT JOIN sale_items i ON i.sale_id = s.id AND i.line = 1 AND i.deleted_at IS NULL
		WHERE j.id = $1`, id).Scan(&j.Note, &j.WarrantyMonths, &j.BookedBy, &j.CreatedAt,
		&j.StartedAt, &j.FinishedAt, &j.CancelReason, &saleID, &saleCode, &sale.Total, &sale.Paid, &sale.Owes, &sale.PaidAt)
	if err != nil {
		return j, err
	}
	if saleID != nil && saleCode != nil {
		sale.ID, sale.Code = *saleID, *saleCode
		j.Sale = &sale
	}

	j.Checks, j.Parts, j.Photos = []Check{}, []Part{}, []Photo{}
	checks, err := q.QueryContext(ctx, `SELECT id, text, done FROM job_checks WHERE job_id = $1 ORDER BY sort`, id)
	if err != nil {
		return j, err
	}
	defer checks.Close()
	for checks.Next() {
		var c Check
		if err := checks.Scan(&c.ID, &c.Text, &c.Done); err != nil {
			return j, err
		}
		j.Checks = append(j.Checks, c)
	}
	if err := checks.Err(); err != nil {
		return j, err
	}

	parts, err := q.QueryContext(ctx, `
		SELECT p.product_id, pr.code, pr.name, p.qty, COALESCE(i.price, pr.sell_price), pr.stock_qty
		FROM job_parts p
		JOIN jobs j ON j.id = p.job_id
		JOIN products pr ON pr.id = p.product_id
		LEFT JOIN sale_items i ON i.sale_id = j.sale_id AND i.product_id = p.product_id AND i.deleted_at IS NULL
		WHERE p.job_id = $1 AND p.deleted_at IS NULL
		ORDER BY pr.name, pr.code`, id)
	if err != nil {
		return j, err
	}
	defer parts.Close()
	for parts.Next() {
		var p Part
		if err := parts.Scan(&p.ProductID, &p.Code, &p.Name, &p.Qty, &p.Price, &p.Stock); err != nil {
			return j, err
		}
		j.Parts = append(j.Parts, p)
	}
	if err := parts.Err(); err != nil {
		return j, err
	}

	photos, err := q.QueryContext(ctx, `SELECT id, created_at FROM job_photos WHERE job_id = $1 ORDER BY created_at, id`, id)
	if err != nil {
		return j, err
	}
	defer photos.Close()
	for photos.Next() {
		var p Photo
		if err := photos.Scan(&p.ID, &p.At); err != nil {
			return j, err
		}
		j.Photos = append(j.Photos, p)
	}
	return j, photos.Err()
}

// writeJob answers with the job as it is now.
func (h *Handler) writeJob(w http.ResponseWriter, r *http.Request, status int, id string) error {
	j, err := loadJob(r.Context(), h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, status, j)
}

func (h *Handler) getJob(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	return h.writeJob(w, r, http.StatusOK, id)
}

// canWork picks the people who may do jobs. The owner role always has every permission.
const canWork = `
	SELECT DISTINCT u.id, u.full_name
	FROM users u
	JOIN user_roles ur ON ur.user_id = u.id
	JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
	LEFT JOIN role_permissions rp ON rp.role_id = r.id AND rp.permission_code = 'services:work'
	WHERE u.is_active AND u.deleted_at IS NULL AND (r.code = 'owner' OR rp.role_id IS NOT NULL)`

type Person struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Busy is a job that is not finished: its person can't be somewhere else at that time.
type Busy struct {
	AssigneeID  string    `json:"assignee_id"`
	Code        string    `json:"code"`
	Customer    string    `json:"customer"`
	ScheduledAt time.Time `json:"scheduled_at"`
}

const busySelect = `
	SELECT j.assignee_id, j.code, c.name, j.scheduled_at
	FROM jobs j JOIN customers c ON c.id = j.customer_id
	WHERE j.deleted_at IS NULL AND j.status IN ('booked', 'working')`

// GET /api/v1/jobs/options – for the "Book a job" window: who can go, and when they are busy.
func (h *Handler) bookOptions(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	rows, err := h.db.QueryContext(ctx, canWork+` ORDER BY u.full_name, u.id`)
	if err != nil {
		return err
	}
	defer rows.Close()
	people := []Person{}
	for rows.Next() {
		var p Person
		if err := rows.Scan(&p.ID, &p.Name); err != nil {
			return err
		}
		people = append(people, p)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	jobs, err := h.db.QueryContext(ctx, busySelect+` ORDER BY j.scheduled_at`)
	if err != nil {
		return err
	}
	defer jobs.Close()
	busy := []Busy{}
	for jobs.Next() {
		var b Busy
		if err := jobs.Scan(&b.AssigneeID, &b.Code, &b.Customer, &b.ScheduledAt); err != nil {
			return err
		}
		busy = append(busy, b)
	}
	if err := jobs.Err(); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"people": people, "busy": busy})
}

// POST /api/v1/jobs
// The answer has "clash": another job of the same person within 1 hour, or null. It is only a warning.
func (h *Handler) bookJob(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		ServiceID   string    `json:"service_id"`
		CustomerID  string    `json:"customer_id"`
		Qty         int       `json:"qty"` // only for "unit" services
		Address     string    `json:"address"`
		ScheduledAt time.Time `json:"scheduled_at"` // 2026-12-25T14:00:00+08:00
		AssigneeID  string    `json:"assignee_id"`
		Note        string    `json:"note"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Address, in.Note = clean(in.Address, 500), clean(in.Note, 1000)
	switch now := time.Now(); {
	case !isUUID(in.ServiceID):
		return httpx.BadRequest("Choose a service")
	case !isUUID(in.CustomerID):
		return httpx.BadRequest("Choose a customer")
	case !isUUID(in.AssigneeID):
		return httpx.BadRequest("Choose who goes")
	case in.ScheduledAt.Before(now.AddDate(-1, 0, 0)) || in.ScheduledAt.After(now.AddDate(2, 0, 0)):
		return httpx.BadRequest("Choose the day and time")
	}
	ctx := r.Context()
	var id string
	var clash *Busy
	err := h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var kind string
		var price int64
		err := tx.QueryRowContext(ctx, `
			SELECT kind, price FROM services WHERE id = $1 AND active AND deleted_at IS NULL FOR SHARE`, in.ServiceID).Scan(&kind, &price)
		if err == sql.ErrNoRows {
			return httpx.BadRequest("Choose a service from the list")
		}
		if err != nil {
			return err
		}
		if kind != "unit" {
			in.Qty = 1
		}
		if in.Qty < 1 || in.Qty > 1000 || price*int64(in.Qty) > maxPrice {
			return httpx.BadRequest("Enter how many")
		}
		var customerOK, personOK bool
		if err := tx.QueryRowContext(ctx, `
			SELECT EXISTS (SELECT 1 FROM customers WHERE id = $1 AND deleted_at IS NULL),
			       EXISTS (`+canWork+` AND u.id = $2)`, in.CustomerID, in.AssigneeID).Scan(&customerOK, &personOK); err != nil {
			return err
		}
		if !customerOK {
			return httpx.NotFound("Customer not found")
		}
		if !personOK {
			return httpx.BadRequest("This person can't do jobs")
		}

		var b Busy
		err = tx.QueryRowContext(ctx, busySelect+`
			  AND j.assignee_id = $1
			  AND j.scheduled_at BETWEEN $2::timestamptz - interval '1 hour' AND $2::timestamptz + interval '1 hour'
			ORDER BY abs(extract(epoch FROM j.scheduled_at - $2::timestamptz)) LIMIT 1`, in.AssigneeID, in.ScheduledAt).Scan(
			&b.AssigneeID, &b.Code, &b.Customer, &b.ScheduledAt)
		if err == nil {
			clash = &b
		} else if err != sql.ErrNoRows {
			return err
		}

		if err := tx.QueryRowContext(ctx, `
			INSERT INTO jobs (service_id, customer_id, qty, address, note, scheduled_at, assignee_id, work_price)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
			in.ServiceID, in.CustomerID, in.Qty, in.Address, in.Note, in.ScheduledAt, in.AssigneeID, price*int64(in.Qty)).Scan(&id); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO job_checks (job_id, sort, text)
			SELECT $1, sort, text FROM service_steps WHERE service_id = $2`, id, in.ServiceID)
		return err
	})
	if err != nil {
		return err
	}
	j, err := loadJob(ctx, h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, map[string]any{"job": j, "clash": clash})
}

// POST /api/v1/jobs/{id}/cancel   {"reason": "The customer is away"}   Only before the work starts.
func (h *Handler) cancelJob(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Reason string `json:"reason"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Reason = clean(in.Reason, 500); in.Reason == "" {
		return httpx.BadRequest("Write why it is cancelled")
	}
	err = h.inJob(r, id, []string{"booked"}, func(ctx context.Context, tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `UPDATE jobs SET status = 'cancelled', cancel_reason = $2 WHERE id = $1`, id, in.Reason)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeJob(w, r, http.StatusOK, id)
}

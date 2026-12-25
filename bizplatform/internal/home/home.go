// Package home gives the first page after login in one call: today's numbers, what needs doing,
// jobs, China orders on the way and the latest sales. Everyone gets only what their permissions allow.
package home

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"time"

	"bizplatform/internal/money"
	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
	"bizplatform/internal/sales"
)

const timeZone = "Asia/Ulaanbaatar" // "today" means today in Mongolia

type Handler struct{ db *db.DB }

func NewHandler(d *db.DB) *Handler { return &Handler{db: d} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	mux.Handle("GET /api/v1/home", requireAuth(httpx.Handle(h.home)))
	mux.Handle("PUT /api/v1/home/done", requireAuth(httpx.Handle(h.setDone)))
}

// Home is the whole page. A part that is null is a part this person may not see.
type Home struct {
	Can         Can         `json:"can"`
	Today       Today       `json:"today"`
	Todos       []Todo      `json:"todos"`
	MoreTodos   int         `json:"more_todos"` // not done yet, but not in the list: it holds only 10
	Jobs        []Job       `json:"jobs"`
	NextJobID   *string     `json:"next_job_id"` // installers only
	OnTheWay    []Order     `json:"china_on_the_way"`
	LatestSales []sales.Row `json:"latest_sales"`
}

// Can says which quick buttons to show.
type Can struct {
	Sell       bool `json:"sell"`
	TakeIn     bool `json:"take_in"`
	Book       bool `json:"book"`
	AddExpense bool `json:"add_expense"`
	OnlyMyJobs bool `json:"only_my_jobs"` // an installer: only their own jobs, and no money
}

type Today struct {
	Sales  *Sum    `json:"sales"`
	Profit *Profit `json:"profit"`
	Owed   *Sum    `json:"owed"` // count = customers
	Jobs   *Jobs   `json:"jobs"`
}

type Sum struct {
	Total int64 `json:"total"`
	Count int   `json:"count"`
}

type Profit struct {
	Today int64 `json:"today"`
	Month int64 `json:"month"` // this month so far
}

type Jobs struct {
	Today int `json:"today"`
	Next  int `json:"next"` // in the 7 days after today
}

type Job struct {
	ID          string    `json:"id"`
	ScheduledAt time.Time `json:"scheduled_at"`
	Service     string    `json:"service"`
	Kind        string    `json:"kind"`
	Qty         int       `json:"qty"`
	Customer    string    `json:"customer"`
	Assignee    string    `json:"assignee"`
	Status      string    `json:"status"` // booked, working, done
	Paid        *bool     `json:"paid"`   // of a finished job. Always null for installers
}

type Order struct {
	ID     string `json:"id"`
	Code   string `json:"code"`
	Store  string `json:"store"`
	Status string `json:"status"` // shipped, cargo, arrived
	What   string `json:"what"`
}

// onlyMyJobs: someone who does jobs but does not book them (an installer) sees only their own.
func onlyMyJobs(c security.Claims) bool {
	return c.Has("services:read") && c.Has("services:work") && !c.Has("services:write")
}

// GET /api/v1/home
func (h *Handler) home(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, _ := security.ClaimsFrom(ctx)
	mine := onlyMyJobs(c)
	out := Home{Can: Can{
		Sell:       c.Has("sales:write"),
		TakeIn:     c.Has("returns:write"),
		Book:       c.Has("services:write") && c.Has("customers:read"), // the same rule as the Services page
		AddExpense: c.Has("money:read") && c.Has("money:write"),
		OnlyMyJobs: mine,
	}}
	var err error

	if c.Has("sales:read") {
		k, err := sales.LoadKPIs(ctx, h.db)
		if err != nil {
			return err
		}
		out.Today.Sales = &Sum{k.TodayTotal, k.TodayCount}
		out.Today.Owed = &Sum{k.OwedTotal, k.OwedCustomers}
		if out.LatestSales, err = sales.Latest(ctx, h.db, 5); err != nil {
			return err
		}
	}
	if c.Has("money:read") {
		var p Profit
		if p.Today, p.Month, err = money.ProfitNow(ctx, h.db); err != nil {
			return err
		}
		out.Today.Profit = &p
	}
	if c.Has("services:read") {
		who := sql.NullString{String: c.UserID, Valid: mine}
		if out.Today.Jobs, err = h.countJobs(ctx, who); err != nil {
			return err
		}
		if out.Jobs, err = h.jobs(ctx, who); err != nil {
			return err
		}
		if mine {
			if out.NextJobID, err = h.nextJob(ctx, c.UserID); err != nil {
				return err
			}
		}
	}
	if c.Has("orders:read") {
		if out.OnTheWay, err = h.onTheWay(ctx); err != nil {
			return err
		}
	}
	if out.Todos, out.MoreTodos, err = h.todos(ctx, c); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, out)
}

// countJobs and jobs: who is empty for everyone's jobs, or one person's id.
func (h *Handler) countJobs(ctx context.Context, who sql.NullString) (*Jobs, error) {
	var n Jobs
	err := h.db.QueryRowContext(ctx, `
		WITH d AS (SELECT (now() AT TIME ZONE $1)::date AS today)
		SELECT count(*) FILTER (WHERE x.day = d.today AND x.status <> 'cancelled'),
		       count(*) FILTER (WHERE x.day > d.today AND x.day <= d.today + 7 AND x.status IN ('booked', 'working'))
		FROM d LEFT JOIN (SELECT (scheduled_at AT TIME ZONE $1)::date AS day, status FROM jobs
		                  WHERE deleted_at IS NULL AND ($2::uuid IS NULL OR assignee_id = $2)) x ON true`,
		timeZone, who).Scan(&n.Today, &n.Next)
	return &n, err
}

// jobs gives all of today's jobs and the next 3 after today.
func (h *Handler) jobs(ctx context.Context, who sql.NullString) ([]Job, error) {
	const cols = `
		SELECT j.id, j.scheduled_at, sv.name, sv.kind, j.qty, c.name, u.full_name, j.status,
		       CASE WHEN $2::uuid IS NULL THEN t.owes = 0 END
		FROM jobs j
		JOIN services sv ON sv.id = j.service_id
		JOIN customers c ON c.id = j.customer_id
		JOIN users u ON u.id = j.assignee_id
		LEFT JOIN sale_totals t ON t.id = j.sale_id
		WHERE j.deleted_at IS NULL AND ($2::uuid IS NULL OR j.assignee_id = $2)`
	rows, err := h.db.QueryContext(ctx, `
		(`+cols+` AND j.status <> 'cancelled' AND (j.scheduled_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date)
		UNION ALL
		(`+cols+` AND j.status IN ('booked', 'working') AND (j.scheduled_at AT TIME ZONE $1)::date > (now() AT TIME ZONE $1)::date
		 ORDER BY j.scheduled_at, j.code LIMIT 3)
		ORDER BY 2, 1`, timeZone, who)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Job{}
	for rows.Next() {
		var j Job
		if err := rows.Scan(&j.ID, &j.ScheduledAt, &j.Service, &j.Kind, &j.Qty, &j.Customer, &j.Assignee, &j.Status, &j.Paid); err != nil {
			return nil, err
		}
		items = append(items, j)
	}
	return items, rows.Err()
}

// nextJob is the job someone is working on now, or else their first booked one from today on.
func (h *Handler) nextJob(ctx context.Context, userID string) (*string, error) {
	var id string
	err := h.db.QueryRowContext(ctx, `
		SELECT id FROM jobs
		WHERE deleted_at IS NULL AND assignee_id = $2
		  AND (status = 'working' OR (status = 'booked' AND (scheduled_at AT TIME ZONE $1)::date >= (now() AT TIME ZONE $1)::date))
		ORDER BY status = 'working' DESC, scheduled_at, code LIMIT 1`, timeZone, userID).Scan(&id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func (h *Handler) onTheWay(ctx context.Context) ([]Order, error) {
	rows, err := h.db.QueryContext(ctx, `
		SELECT o.id, o.code, s.name, o.status,
		       COALESCE((SELECT string_agg(i.name || ' ×' || i.qty, ', ' ORDER BY i.created_at)
		                 FROM china_order_items i WHERE i.order_id = o.id AND i.deleted_at IS NULL), '')
		FROM china_orders o JOIN china_stores s ON s.id = o.store_id
		WHERE o.deleted_at IS NULL AND o.status IN ('shipped', 'cargo', 'arrived')
		ORDER BY array_position(ARRAY['arrived', 'cargo', 'shipped'], o.status), o.ordered_on, o.code`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Order{}
	for rows.Next() {
		var o Order
		if err := rows.Scan(&o.ID, &o.Code, &o.Store, &o.Status, &o.What); err != nil {
			return nil, err
		}
		items = append(items, o)
	}
	return items, rows.Err()
}

var keyRe = regexp.MustCompile(`^(return|job|jobpay|bill|debt|price|stock|order):[0-9a-f-]{36}(:20[0-9]{2}-[0-9]{2})?$`)

// PUT /api/v1/home/done   {"key": "return:<id>", "done": true}   Only for this person and only for today.
func (h *Handler) setDone(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Key  string `json:"key"`
		Done bool   `json:"done"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !keyRe.MatchString(in.Key) {
		return httpx.BadRequest("Wrong key")
	}
	ctx := r.Context()
	user := security.UserID(ctx)
	err := h.db.Tx(ctx, user, func(tx *sql.Tx) error {
		// Ticks of earlier days mean nothing any more.
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM home_done
			WHERE user_id = $1 AND (day < (now() AT TIME ZONE $3)::date OR (todo_key = $2 AND NOT $4::boolean))`,
			user, in.Key, timeZone, in.Done); err != nil {
			return err
		}
		if !in.Done {
			return nil
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO home_done (user_id, todo_key, day) VALUES ($1, $2, (now() AT TIME ZONE $3)::date)
			ON CONFLICT DO NOTHING`, user, in.Key, timeZone)
		return err
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

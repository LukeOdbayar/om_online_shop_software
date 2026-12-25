package home

import (
	"context"
	"database/sql"
	"net/url"
	"time"

	"bizplatform/internal/money"
	"bizplatform/internal/platform/security"
	"bizplatform/internal/product"
)

const maxTodos = 10

// Todo is one row of "Needs you today". It has no text: the website makes the words from type + data.
// It is never saved. It is here while it is true, and gone by itself when it is fixed.
type Todo struct {
	Key  string         `json:"key"` // always the same for the same thing, so a tick finds it again
	Type string         `json:"type"`
	Data map[string]any `json:"data"`
	Href string         `json:"href"`
	Done bool           `json:"done"` // ticked today by this person
}

// todos collects everything this person can do something about, most urgent first.
func (h *Handler) todos(ctx context.Context, c security.Claims) ([]Todo, int, error) {
	mine := onlyMyJobs(c)
	jobs := c.Has("services:read")
	var late, due []Todo
	if c.Has("money:read") {
		var err error
		if late, due, err = h.bills(ctx); err != nil {
			return nil, 0, err
		}
	}

	var all []Todo
	for _, part := range []struct {
		show bool
		load func(context.Context) ([]Todo, error)
	}{
		{jobs, func(ctx context.Context) ([]Todo, error) { return h.jobsToday(ctx, c.UserID, mine) }},
		{true, ready(late)},
		{c.Has("returns:read"), h.returnsReady},
		{c.Has("orders:write"), h.ordersArrived},
		{true, ready(due)},
		{jobs && !mine, h.jobsUnpaid}, // money, so not for installers
		// A job that is not paid is already in the list above: don't show the same money twice.
		{c.Has("money:read"), func(ctx context.Context) ([]Todo, error) { return h.debts(ctx, jobs && !mine) }},
		{c.Has("products:write"), h.noPrice},
		{c.Has("products:read"), h.lowStock},
	} {
		if !part.show {
			continue
		}
		items, err := part.load(ctx)
		if err != nil {
			return nil, 0, err
		}
		all = append(all, items...)
	}

	done, err := h.doneToday(ctx, c.UserID)
	if err != nil {
		return nil, 0, err
	}
	for i := range all {
		all[i].Done = done[all[i].Key]
	}
	items, more := pick(all, maxTodos)
	return items, more, nil
}

func ready(items []Todo) func(context.Context) ([]Todo, error) {
	return func(context.Context) ([]Todo, error) { return items, nil }
}

// pick keeps at most limit todos, in the same order. The ones still to do go first, so ticked ones
// never hide something that waits. more = how many are still to do but did not fit.
func pick(all []Todo, limit int) (items []Todo, more int) {
	open := 0
	for _, t := range all {
		if !t.Done {
			open++
		}
	}
	more = max(open-limit, 0)
	openLeft, doneLeft := open-more, max(limit-open, 0)
	items = []Todo{}
	for _, t := range all {
		left := &openLeft
		if t.Done {
			left = &doneLeft
		}
		if *left > 0 {
			*left--
			items = append(items, t)
		}
	}
	return items, more
}

func (h *Handler) doneToday(ctx context.Context, userID string) (map[string]bool, error) {
	rows, err := h.db.QueryContext(ctx, `
		SELECT todo_key FROM home_done WHERE user_id = $1 AND day = (now() AT TIME ZONE $2)::date`, userID, timeZone)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	done := map[string]bool{}
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		done[key] = true
	}
	return done, rows.Err()
}

// query makes one todo from every row.
func (h *Handler) query(ctx context.Context, scan func(*sql.Rows) (Todo, error), query string, args ...any) ([]Todo, error) {
	rows, err := h.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []Todo
	for rows.Next() {
		t, err := scan(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, t)
	}
	return items, rows.Err()
}

// jobsToday: today's jobs that are not finished. An installer gets only their own, and also tomorrow's,
// to pack the parts in time.
func (h *Handler) jobsToday(ctx context.Context, userID string, mine bool) ([]Todo, error) {
	days := 0
	if mine {
		days = 1
	}
	return h.query(ctx, func(rows *sql.Rows) (Todo, error) {
		var id, service, kind, customer, phone, address, assignee, parts string
		var qty int
		var at time.Time
		err := rows.Scan(&id, &at, &service, &kind, &qty, &customer, &phone, &address, &assignee, &parts)
		return Todo{Key: "job:" + id, Type: "job_today", Href: "/services/jobs/" + id, Data: map[string]any{
			"scheduled_at": at, "service": service, "kind": kind, "qty": qty, "customer": customer, "phone": phone,
			"address": address, "assignee": assignee, "parts": parts}}, err
	}, `
		SELECT j.id, j.scheduled_at, sv.name, sv.kind, j.qty, c.name, c.phone, j.address, u.full_name,
		       COALESCE((SELECT string_agg(pr.name || ' ×' || p.qty, ', ' ORDER BY pr.name, pr.code)
		                 FROM job_parts p JOIN products pr ON pr.id = p.product_id
		                 WHERE p.job_id = j.id AND p.deleted_at IS NULL), '')
		FROM jobs j
		JOIN services sv ON sv.id = j.service_id
		JOIN customers c ON c.id = j.customer_id
		JOIN users u ON u.id = j.assignee_id
		WHERE j.deleted_at IS NULL AND j.status IN ('booked', 'working') AND ($2::uuid IS NULL OR j.assignee_id = $2)
		  AND (j.scheduled_at AT TIME ZONE $1)::date - (now() AT TIME ZONE $1)::date BETWEEN 0 AND $3::int
		ORDER BY j.scheduled_at, j.code`, timeZone, sql.NullString{String: userID, Valid: mine}, days)
}

// bills: monthly bills of this month that are late, and the ones due within 7 days.
func (h *Handler) bills(ctx context.Context) (late, due []Todo, err error) {
	bills, month, err := money.BillsNow(ctx, h.db)
	if err != nil {
		return nil, nil, err
	}
	for _, b := range bills {
		t := Todo{Key: "bill:" + b.ID + ":" + month, Type: "bill_due", Href: "/expenses", Data: map[string]any{
			"name": b.Name, "amount": b.Amount, "due_on": b.DueOn, "status": b.Status, "days_to": b.DaysTo}}
		switch {
		case b.Status == "late":
			late = append(late, t)
		case b.Status == "due" && b.DaysTo <= 7:
			due = append(due, t)
		}
	}
	return late, due, nil
}

func (h *Handler) returnsReady(ctx context.Context) ([]Todo, error) {
	return h.query(ctx, func(rows *sql.Rows) (Todo, error) {
		var id, code, item, customer, phone string
		err := rows.Scan(&id, &code, &item, &customer, &phone)
		return Todo{Key: "return:" + id, Type: "return_ready", Href: "/returns/" + id,
			Data: map[string]any{"code": code, "item": item, "customer": customer, "phone": phone}}, err
	}, `
		SELECT t.id, t.code, t.item_name, COALESCE(NULLIF(t.customer_name, ''), c.name, ''), COALESCE(NULLIF(t.customer_phone, ''), c.phone, '')
		FROM returns t LEFT JOIN customers c ON c.id = t.customer_id
		WHERE t.deleted_at IS NULL AND t.status = 'ready'
		ORDER BY t.updated_at DESC, t.code DESC`)
}

func (h *Handler) ordersArrived(ctx context.Context) ([]Todo, error) {
	orders, err := h.onTheWay(ctx)
	var items []Todo
	for _, o := range orders {
		if o.Status == "arrived" {
			items = append(items, Todo{Key: "order:" + o.ID, Type: "order_arrived", Href: "/orders/" + o.ID,
				Data: map[string]any{"code": o.Code, "store": o.Store, "what": o.What}})
		}
	}
	return items, err
}

func (h *Handler) jobsUnpaid(ctx context.Context) ([]Todo, error) {
	return h.query(ctx, func(rows *sql.Rows) (Todo, error) {
		var id, code, service, kind, customer, phone string
		var qty int
		var owes int64
		err := rows.Scan(&id, &code, &service, &kind, &qty, &customer, &phone, &owes)
		return Todo{Key: "jobpay:" + id, Type: "job_unpaid", Href: "/services/jobs/" + id, Data: map[string]any{
			"code": code, "service": service, "kind": kind, "qty": qty, "customer": customer, "phone": phone, "owes": owes}}, err
	}, `
		SELECT j.id, j.code, sv.name, sv.kind, j.qty, c.name, c.phone, t.owes
		FROM jobs j
		JOIN services sv ON sv.id = j.service_id
		JOIN customers c ON c.id = j.customer_id
		JOIN sale_totals t ON t.id = j.sale_id
		WHERE j.deleted_at IS NULL AND j.status = 'done' AND t.owes > 0
		ORDER BY j.finished_at DESC, j.code DESC`)
}

// debts: the 3 biggest sales that are owed for more than 14 days.
func (h *Handler) debts(ctx context.Context, skipJobs bool) ([]Todo, error) {
	return h.query(ctx, func(rows *sql.Rows) (Todo, error) {
		var id, code, customer, phone string
		var at time.Time
		var owes int64
		err := rows.Scan(&id, &code, &at, &customer, &phone, &owes)
		return Todo{Key: "debt:" + id, Type: "customer_debt", Href: "/sales?filter=owes&open=" + id, Data: map[string]any{
			"code": code, "sold_at": at, "customer": customer, "phone": phone, "owes": owes}}, err
	}, `
		SELECT s.id, s.code, s.sold_at, COALESCE(c.name, ''), COALESCE(c.phone, ''), t.owes
		FROM sale_totals t
		JOIN sales s ON s.id = t.id
		LEFT JOIN customers c ON c.id = s.customer_id
		WHERE t.owes > 0 AND s.sold_at < now() - interval '14 days'
		  AND NOT ($1::boolean AND EXISTS (SELECT 1 FROM jobs j WHERE j.sale_id = s.id AND j.deleted_at IS NULL))
		ORDER BY t.owes DESC, s.sold_at, s.code LIMIT 3`, skipJobs)
}

func productHref(code string) string { return "/products/" + url.PathEscape(code) }

func (h *Handler) noPrice(ctx context.Context) ([]Todo, error) {
	return h.query(ctx, func(rows *sql.Rows) (Todo, error) {
		var id, code, name string
		var stock int
		err := rows.Scan(&id, &code, &name, &stock)
		return Todo{Key: "price:" + id, Type: "no_price", Href: productHref(code),
			Data: map[string]any{"code": code, "name": name, "stock": stock}}, err
	}, `
		SELECT id, code, name, stock_qty FROM products
		WHERE deleted_at IS NULL AND stock_qty > 0 AND sell_price = 0
		ORDER BY updated_at DESC, code`)
}

func (h *Handler) lowStock(ctx context.Context) ([]Todo, error) {
	return h.query(ctx, func(rows *sql.Rows) (Todo, error) {
		var id, code, name string
		var stock, min, coming int
		err := rows.Scan(&id, &code, &name, &stock, &min, &coming)
		return Todo{Key: "stock:" + id, Type: "low_stock", Href: productHref(code),
			Data: map[string]any{"code": code, "name": name, "stock": stock, "min_stock": min, "coming": coming}}, err
	}, `
		SELECT p.id, p.code, p.name, p.stock_qty, p.min_stock, `+product.ComingSQL+`
		FROM products p
		WHERE p.deleted_at IS NULL AND p.min_stock > 0 AND p.stock_qty < p.min_stock
		ORDER BY p.stock_qty, p.name, p.code`)
}

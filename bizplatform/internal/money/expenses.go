package money

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"bizplatform/internal/platform/httpx"
)

type Expense struct {
	ID        string `json:"id"`
	Code      string `json:"code"`     // E-001
	SpentOn   string `json:"spent_on"` // 2026-12-24
	What      string `json:"what"`
	TypeID    string `json:"expense_type_id"`
	Type      string `json:"type"`
	AccountID string `json:"account_id"`
	Account   string `json:"account"`
	Amount    int64  `json:"amount"`
	Note      string `json:"note"`
	HasPhoto  bool   `json:"has_photo"`
	IsMonthly bool   `json:"is_monthly"` // its bill still repeats every month
	BillDay   *int   `json:"bill_day"`   // the day the bill has to be paid
}

type ExpenseTotals struct {
	Total         int64  `json:"total"`
	Count         int    `json:"count"`
	BiggestWhat   string `json:"biggest_what"`
	BiggestAmount int64  `json:"biggest_amount"`
	MissingPhoto  int    `json:"missing_photo"`
}

const hasPhoto = `EXISTS (SELECT 1 FROM expense_photos f WHERE f.expense_id = e.id)`

const expenseSelect = `
	SELECT e.id, e.code, to_char(e.spent_on, 'YYYY-MM-DD'), e.what, e.expense_type_id, t.name, e.account_id, a.name,
	       e.amount, e.note, ` + hasPhoto + `, COALESCE(b.active, false), b.day_of_month
	FROM expenses e
	JOIN expense_types t ON t.id = e.expense_type_id
	JOIN money_accounts a ON a.id = e.account_id
	LEFT JOIN monthly_bills b ON b.id = e.bill_id
	WHERE e.deleted_at IS NULL`

func scanExpense(row interface{ Scan(...any) error }) (Expense, error) {
	var e Expense
	err := row.Scan(&e.ID, &e.Code, &e.SpentOn, &e.What, &e.TypeID, &e.Type, &e.AccountID, &e.Account,
		&e.Amount, &e.Note, &e.HasPhoto, &e.IsMonthly, &e.BillDay)
	return e, err
}

// GET /api/v1/expenses?month=2026-12|all&type=<id>&q=
func (h *Handler) listExpenses(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	from, to, err := monthRange(r)
	if err != nil {
		return err
	}
	var typeID any
	if s := r.URL.Query().Get("type"); s != "" {
		if !isUUID(s) {
			return httpx.BadRequest("type must be an id")
		}
		typeID = s
	}
	rows, err := h.db.QueryContext(ctx, expenseSelect+`
		  AND ($1::date IS NULL OR (e.spent_on >= $1 AND e.spent_on < $2::date))
		  AND ($3::uuid IS NULL OR e.expense_type_id = $3)
		  AND ($4::text IS NULL OR e.what ILIKE $4 OR e.code ILIKE $4 OR e.note ILIKE $4 OR t.name ILIKE $4 OR a.name ILIKE $4)
		ORDER BY e.spent_on DESC, e.created_at DESC`, from, to, typeID, searchText(r))
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []Expense{}
	for rows.Next() {
		e, err := scanExpense(rows)
		if err != nil {
			return err
		}
		items = append(items, e)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	// The cards count the whole month, whatever type or search was chosen.
	var s ExpenseTotals
	err = h.db.QueryRowContext(ctx, `
		SELECT COALESCE(sum(e.amount), 0)::bigint, count(*),
		       COALESCE((array_agg(e.what ORDER BY e.amount DESC, e.created_at))[1], ''), COALESCE(max(e.amount), 0),
		       count(*) FILTER (WHERE NOT `+hasPhoto+`)
		FROM expenses e
		WHERE e.deleted_at IS NULL AND ($1::date IS NULL OR (e.spent_on >= $1 AND e.spent_on < $2::date))`, from, to).Scan(
		&s.Total, &s.Count, &s.BiggestWhat, &s.BiggestAmount, &s.MissingPhoto)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "totals": s})
}

type expenseInput struct {
	SpentOn   string `json:"spent_on"`
	What      string `json:"what"`
	TypeID    string `json:"expense_type_id"`
	AccountID string `json:"account_id"`
	Amount    int64  `json:"amount"`
	Note      string `json:"note"`
	Repeats   bool   `json:"repeats_monthly"`
	BillDay   *int   `json:"bill_day"` // empty = the day of spent_on (at most 28)
}

func readExpense(r *http.Request) (entry, expenseInput, error) {
	var in expenseInput
	if err := httpx.Decode(r, &in); err != nil {
		return entry{}, in, err
	}
	e := entry{day: in.SpentOn, what: in.What, typeID: in.TypeID, accountID: in.AccountID, amount: in.Amount, note: in.Note}
	if err := e.check(); err != nil {
		return e, in, err
	}
	if in.BillDay != nil && (*in.BillDay < 1 || *in.BillDay > 28) {
		return e, in, httpx.BadRequest("The day must be 1 to 28")
	}
	return e, in, nil
}

func (h *Handler) writeExpense(w http.ResponseWriter, r *http.Request, status int, id string) error {
	e, err := scanExpense(h.db.QueryRowContext(r.Context(), expenseSelect+` AND e.id = $1`, id))
	if err == sql.ErrNoRows {
		return httpx.NotFound("Expense not found")
	}
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, status, e)
}

func (h *Handler) createExpense(w http.ResponseWriter, r *http.Request) error {
	e, in, err := readExpense(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	var id string
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		if err := checkChoice(ctx, tx, "expense_types", e.typeID, ""); err != nil {
			return err
		}
		if err := checkChoice(ctx, tx, "money_accounts", e.accountID, ""); err != nil {
			return err
		}
		billID, err := saveBill(ctx, tx, e, in, nil, nil)
		if err != nil {
			return err
		}
		id, err = insertExpense(ctx, tx, e, billID)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeExpense(w, r, http.StatusCreated, id)
}

func insertExpense(ctx context.Context, tx *sql.Tx, e entry, billID *string) (string, error) {
	var id string
	err := tx.QueryRowContext(ctx, `
		INSERT INTO expenses (spent_on, what, expense_type_id, account_id, amount, note, bill_id)
		VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
		e.day, e.what, e.typeID, e.accountID, e.amount, e.note, billID).Scan(&id)
	return id, err
}

func (h *Handler) updateExpense(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	e, in, err := readExpense(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var oldType, oldAccount string
		var billID *string
		err := tx.QueryRowContext(ctx, `
			SELECT expense_type_id, account_id, bill_id FROM expenses
			WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).Scan(&oldType, &oldAccount, &billID)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Expense not found")
		}
		if err != nil {
			return err
		}
		if err := checkChoice(ctx, tx, "expense_types", e.typeID, oldType); err != nil {
			return err
		}
		if err := checkChoice(ctx, tx, "money_accounts", e.accountID, oldAccount); err != nil {
			return err
		}
		if billID, err = saveBill(ctx, tx, e, in, billID, &id); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `
			UPDATE expenses SET spent_on = $2, what = $3, expense_type_id = $4, account_id = $5, amount = $6, note = $7, bill_id = $8
			WHERE id = $1`, id, e.day, e.what, e.typeID, e.accountID, e.amount, e.note, billID)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeExpense(w, r, http.StatusOK, id)
}

// saveBill keeps the monthly bill of an expense up to date and returns the bill to link.
// Not ticked: the bill stops repeating (the expense stays linked, so old months still show "paid").
// Ticked: the expense's own bill, or one with the same name, or a new one.
func saveBill(ctx context.Context, tx *sql.Tx, e entry, in expenseInput, billID, expenseID *string) (*string, error) {
	if !in.Repeats {
		if billID != nil {
			if _, err := tx.ExecContext(ctx, `UPDATE monthly_bills SET active = false WHERE id = $1 AND active`, *billID); err != nil {
				return nil, err
			}
		}
		return billID, nil
	}
	if billID == nil {
		var found string
		err := tx.QueryRowContext(ctx, `
			SELECT id FROM monthly_bills WHERE lower(name) = lower($1) AND deleted_at IS NULL
			ORDER BY active DESC, created_at DESC LIMIT 1`, e.what).Scan(&found)
		switch {
		case err == nil:
			billID = &found
		case err != sql.ErrNoRows:
			return nil, err
		}
	}
	if billID == nil {
		day := in.BillDay
		if day == nil {
			t, err := time.Parse(dayFormat, e.day)
			if err != nil {
				return nil, err
			}
			d := min(t.Day(), 28)
			day = &d
		}
		var id string
		err := tx.QueryRowContext(ctx, `
			INSERT INTO monthly_bills (name, expense_type_id, amount, day_of_month, account_id)
			VALUES ($1, $2, $3, $4, $5) RETURNING id`, e.what, e.typeID, e.amount, *day, e.accountID).Scan(&id)
		return &id, err
	}
	// Correcting an old month must not change what the bill costs now: only its newest expense does that.
	var newest bool
	if err := tx.QueryRowContext(ctx, `
		SELECT NOT EXISTS (SELECT 1 FROM expenses
		                   WHERE bill_id = $1 AND deleted_at IS NULL AND spent_on > $2::date AND id IS DISTINCT FROM $3::uuid)`,
		*billID, e.day, expenseID).Scan(&newest); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE monthly_bills SET active = true, day_of_month = COALESCE($2::int, day_of_month)
		WHERE id = $1 AND (NOT active OR day_of_month <> $2::int)`, // only real changes go to the activity log
		*billID, in.BillDay); err != nil {
		return nil, err
	}
	if newest {
		if _, err := tx.ExecContext(ctx, `
			UPDATE monthly_bills SET name = $2, expense_type_id = $3, amount = $4, account_id = $5
			WHERE id = $1 AND (name, expense_type_id, amount, account_id) IS DISTINCT FROM ($2, $3::uuid, $4::bigint, $5::uuid)`,
			*billID, e.what, e.typeID, e.amount, e.accountID); err != nil {
			return nil, err
		}
	}
	return billID, nil
}

// deleteExpense is a soft delete. If it was the only expense of its monthly bill, the bill stops too:
// otherwise a bill added by mistake would stay for ever.
func (h *Handler) deleteExpense(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var billID *string
		err := tx.QueryRowContext(ctx, `
			UPDATE expenses SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING bill_id`, id).Scan(&billID)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Expense not found")
		}
		if err != nil || billID == nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `
			UPDATE monthly_bills SET active = false
			WHERE id = $1 AND active AND NOT EXISTS (SELECT 1 FROM expenses WHERE bill_id = $1 AND deleted_at IS NULL)`, *billID)
		return err
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

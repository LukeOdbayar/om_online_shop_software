package money

// The short lists people choose from: accounts, expense types and income types.

import (
	"context"
	"database/sql"
	"net/http"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

// Choice is one account or type.
type Choice struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Kind   string `json:"kind,omitempty"` // accounts only: cash, bank
	Sort   int    `json:"sort"`
	Active bool   `json:"active"`
	Used   bool   `json:"used"` // used ones can be turned off, but not deleted
}

// list says which table a list is in and where its rows are used.
type list struct {
	table string
	kind  string // the SQL for "kind"
	used  string // the SQL for "used"
}

var lists = map[string]list{
	"accounts": {"money_accounts", "x.kind", `
		EXISTS (SELECT 1 FROM expenses WHERE account_id = x.id) OR
		EXISTS (SELECT 1 FROM other_income WHERE account_id = x.id) OR
		EXISTS (SELECT 1 FROM monthly_bills WHERE account_id = x.id) OR
		EXISTS (SELECT 1 FROM sale_refunds WHERE account_id = x.id)`},
	"expense-types": {"expense_types", "''", `
		EXISTS (SELECT 1 FROM expenses WHERE expense_type_id = x.id) OR
		EXISTS (SELECT 1 FROM monthly_bills WHERE expense_type_id = x.id)`},
	"income-types": {"income_types", "''", `
		EXISTS (SELECT 1 FROM other_income WHERE income_type_id = x.id)`},
}

func (h *Handler) choices(ctx context.Context, name string, onlyActive bool) ([]Choice, error) {
	l := lists[name]
	rows, err := h.db.QueryContext(ctx, `
		SELECT x.id, x.name, `+l.kind+`, x.sort, x.active, `+l.used+`
		FROM `+l.table+` x
		WHERE x.deleted_at IS NULL AND (x.active OR NOT $1)
		ORDER BY x.sort, x.created_at, x.name`, onlyActive)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Choice{}
	for rows.Next() {
		var c Choice
		if err := rows.Scan(&c.ID, &c.Name, &c.Kind, &c.Sort, &c.Active, &c.Used); err != nil {
			return nil, err
		}
		items = append(items, c)
	}
	return items, rows.Err()
}

func (h *Handler) writeLists(w http.ResponseWriter, r *http.Request, onlyActive bool) error {
	out := map[string]any{}
	for name, key := range map[string]string{"accounts": "accounts", "expense-types": "expense_types", "income-types": "income_types"} {
		items, err := h.choices(r.Context(), name, onlyActive)
		if err != nil {
			return err
		}
		out[key] = items
	}
	return httpx.WriteJSON(w, http.StatusOK, out)
}

// GET /api/v1/money/options – only what can be chosen now.
func (h *Handler) options(w http.ResponseWriter, r *http.Request) error {
	return h.writeLists(w, r, true)
}

// GET /api/v1/money/settings – everything, for the Settings page.
func (h *Handler) settings(w http.ResponseWriter, r *http.Request) error {
	return h.writeLists(w, r, false)
}

type choiceInput struct {
	Name   string `json:"name"`
	Kind   string `json:"kind"` // accounts only
	Sort   *int   `json:"sort"` // empty = at the end (new) or unchanged
	Active *bool  `json:"active"`
}

func readChoice(r *http.Request) (list, string, choiceInput, error) {
	var in choiceInput
	name := r.PathValue("list")
	l, ok := lists[name]
	if !ok {
		return l, name, in, httpx.NotFound("Not found")
	}
	if err := httpx.Decode(r, &in); err != nil {
		return l, name, in, err
	}
	in.Name = clean(in.Name, 100)
	if in.Name == "" {
		return l, name, in, httpx.BadRequest("Enter a name")
	}
	if name == "accounts" && in.Kind != "cash" && in.Kind != "bank" {
		return l, name, in, httpx.BadRequest("Choose cash or bank")
	}
	if in.Sort != nil && (*in.Sort < 0 || *in.Sort > 10000) {
		return l, name, in, httpx.BadRequest("Wrong order number")
	}
	return l, name, in, nil
}

// POST /api/v1/money/accounts | expense-types | income-types
func (h *Handler) createChoice(w http.ResponseWriter, r *http.Request) error {
	l, name, in, err := readChoice(r)
	if err != nil {
		return err
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		var id string
		if err := tx.QueryRowContext(r.Context(), `
			INSERT INTO `+l.table+` (name, active, sort)
			VALUES ($1, COALESCE($2, true),
			        COALESCE($3, (SELECT COALESCE(max(sort), 0) + 1 FROM `+l.table+` WHERE deleted_at IS NULL)))
			RETURNING id`, in.Name, in.Active, in.Sort).Scan(&id); err != nil {
			return err
		}
		return setKind(r.Context(), tx, name, id, in.Kind)
	})
	if db.SQLState(err) == db.UniqueViolation {
		return errNameTaken
	}
	if err != nil {
		return err
	}
	return h.writeLists(w, r, false)
}

func setKind(ctx context.Context, tx *sql.Tx, name, id, kind string) error {
	if name != "accounts" {
		return nil
	}
	_, err := tx.ExecContext(ctx, `UPDATE money_accounts SET kind = $2 WHERE id = $1 AND kind <> $2`, id, kind)
	return err
}

// PUT /api/v1/money/{list}/{id}
func (h *Handler) updateChoice(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	l, name, in, err := readChoice(r)
	if err != nil {
		return err
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		if err := lockList(r.Context(), tx, l); err != nil {
			return err
		}
		res, err := tx.ExecContext(r.Context(), `
			UPDATE `+l.table+` SET name = $2, active = COALESCE($3, active), sort = COALESCE($4, sort)
			WHERE id = $1 AND deleted_at IS NULL`, id, in.Name, in.Active, in.Sort)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Not found")
		}
		if err := setKind(r.Context(), tx, name, id, in.Kind); err != nil {
			return err
		}
		return oneActive(r.Context(), tx, l)
	})
	if db.SQLState(err) == db.UniqueViolation {
		return errNameTaken
	}
	if err != nil {
		return err
	}
	return h.writeLists(w, r, false)
}

// DELETE /api/v1/money/{list}/{id} – only when nothing uses it. Used ones can be turned off.
func (h *Handler) deleteChoice(w http.ResponseWriter, r *http.Request) error {
	l, ok := lists[r.PathValue("list")]
	if !ok {
		return httpx.NotFound("Not found")
	}
	id, err := pathID(r)
	if err != nil {
		return err
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		if err := lockList(r.Context(), tx, l); err != nil {
			return err
		}
		var used bool
		err := tx.QueryRowContext(r.Context(),
			`SELECT `+l.used+` FROM `+l.table+` x WHERE x.id = $1 AND x.deleted_at IS NULL`, id).Scan(&used)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Not found")
		}
		if err != nil {
			return err
		}
		if used {
			return errInUse
		}
		if _, err := tx.ExecContext(r.Context(), `UPDATE `+l.table+` SET deleted_at = now() WHERE id = $1`, id); err != nil {
			return err
		}
		return oneActive(r.Context(), tx, l)
	})
	if err != nil {
		return err
	}
	return h.writeLists(w, r, false)
}

// lockList makes changes to one list wait for each other, so two people can't turn off the last two at once.
func lockList(ctx context.Context, tx *sql.Tx, l list) error {
	_, err := tx.ExecContext(ctx, `SELECT id FROM `+l.table+` WHERE deleted_at IS NULL ORDER BY id FOR UPDATE`)
	return err
}

func oneActive(ctx context.Context, tx *sql.Tx, l list) error {
	var ok bool
	if err := tx.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM `+l.table+` WHERE active AND deleted_at IS NULL)`).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return errLastOne
	}
	return nil
}

package money

import (
	"database/sql"
	"net/http"

	"bizplatform/internal/platform/httpx"
)

// Income is money that came in, but not from a sale.
type Income struct {
	ID         string `json:"id"`
	Code       string `json:"code"` // I-001
	ReceivedOn string `json:"received_on"`
	What       string `json:"what"`
	TypeID     string `json:"income_type_id"`
	Type       string `json:"type"`
	AccountID  string `json:"account_id"`
	Account    string `json:"account"`
	Amount     int64  `json:"amount"`
	Note       string `json:"note"`
}

const incomeSelect = `
	SELECT i.id, i.code, to_char(i.received_on, 'YYYY-MM-DD'), i.what, i.income_type_id, t.name, i.account_id, a.name,
	       i.amount, i.note
	FROM other_income i
	JOIN income_types t ON t.id = i.income_type_id
	JOIN money_accounts a ON a.id = i.account_id
	WHERE i.deleted_at IS NULL`

func scanIncome(row interface{ Scan(...any) error }) (Income, error) {
	var i Income
	err := row.Scan(&i.ID, &i.Code, &i.ReceivedOn, &i.What, &i.TypeID, &i.Type, &i.AccountID, &i.Account, &i.Amount, &i.Note)
	return i, err
}

// GET /api/v1/other-income?month=2026-12|all
// Also gives the sales of the same time, which come in by themselves.
func (h *Handler) listIncome(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	from, to, err := monthRange(r)
	if err != nil {
		return err
	}
	rows, err := h.db.QueryContext(ctx, incomeSelect+`
		  AND ($1::date IS NULL OR (i.received_on >= $1 AND i.received_on < $2::date))
		ORDER BY i.received_on DESC, i.created_at DESC`, from, to)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []Income{}
	var total int64
	for rows.Next() {
		i, err := scanIncome(rows)
		if err != nil {
			return err
		}
		total += i.Amount
		items = append(items, i)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	var salesTotal int64
	var salesCount int
	if err := h.db.QueryRowContext(ctx, `
		SELECT COALESCE(sum(total), 0)::bigint, count(*) FROM sale_totals
		WHERE $1::date IS NULL OR ((sold_at AT TIME ZONE $3)::date >= $1 AND (sold_at AT TIME ZONE $3)::date < $2::date)`,
		from, to, timeZone).Scan(&salesTotal, &salesCount); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"items": items, "total": total, "sales_total": salesTotal, "sales_count": salesCount,
	})
}

func readIncome(r *http.Request) (entry, error) {
	var in struct {
		ReceivedOn string `json:"received_on"`
		What       string `json:"what"`
		TypeID     string `json:"income_type_id"`
		AccountID  string `json:"account_id"`
		Amount     int64  `json:"amount"`
		Note       string `json:"note"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return entry{}, err
	}
	e := entry{day: in.ReceivedOn, what: in.What, typeID: in.TypeID, accountID: in.AccountID, amount: in.Amount, note: in.Note}
	return e, e.check()
}

func (h *Handler) writeIncome(w http.ResponseWriter, r *http.Request, status int, id string) error {
	i, err := scanIncome(h.db.QueryRowContext(r.Context(), incomeSelect+` AND i.id = $1`, id))
	if err == sql.ErrNoRows {
		return httpx.NotFound("Income not found")
	}
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, status, i)
}

func (h *Handler) createIncome(w http.ResponseWriter, r *http.Request) error {
	e, err := readIncome(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	var id string
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		if err := checkChoice(ctx, tx, "income_types", e.typeID, ""); err != nil {
			return err
		}
		if err := checkChoice(ctx, tx, "money_accounts", e.accountID, ""); err != nil {
			return err
		}
		return tx.QueryRowContext(ctx, `
			INSERT INTO other_income (received_on, what, income_type_id, account_id, amount, note)
			VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
			e.day, e.what, e.typeID, e.accountID, e.amount, e.note).Scan(&id)
	})
	if err != nil {
		return err
	}
	return h.writeIncome(w, r, http.StatusCreated, id)
}

func (h *Handler) updateIncome(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	e, err := readIncome(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var oldType, oldAccount string
		err := tx.QueryRowContext(ctx, `
			SELECT income_type_id, account_id FROM other_income
			WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).Scan(&oldType, &oldAccount)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Income not found")
		}
		if err != nil {
			return err
		}
		if err := checkChoice(ctx, tx, "income_types", e.typeID, oldType); err != nil {
			return err
		}
		if err := checkChoice(ctx, tx, "money_accounts", e.accountID, oldAccount); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `
			UPDATE other_income SET received_on = $2, what = $3, income_type_id = $4, account_id = $5, amount = $6, note = $7
			WHERE id = $1`, id, e.day, e.what, e.typeID, e.accountID, e.amount, e.note)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeIncome(w, r, http.StatusOK, id)
}

func (h *Handler) deleteIncome(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(r.Context(),
			`UPDATE other_income SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL`, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Income not found")
		}
		return nil
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

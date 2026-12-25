package money

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"bizplatform/internal/platform/httpx"
)

// Bill is a monthly bill and how it stands in one month.
type Bill struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	Type    string  `json:"type"`
	Account string  `json:"account"`
	Amount  int64   `json:"amount"` // what was paid, or what has to be paid
	DueOn   string  `json:"due_on"` // 2026-12-28
	Status  string  `json:"status"` // paid, due, late
	PaidOn  *string `json:"paid_on"`
	DaysTo  int     `json:"days_to"` // only for "due": 0 = today
}

// billStatus says how an unpaid bill stands: due (and in how many days) or late.
func billStatus(due, today time.Time) (string, int) {
	if due.Before(today) {
		return "late", 0
	}
	return "due", int(due.Sub(today).Hours() / 24)
}

// loadBills gives the bills of one month. A bill counts from the month of its first expense
// (or when it was made), so older months never show it as late. A stopped bill only shows where it was paid.
func loadBills(ctx context.Context, q queryer, month time.Time) ([]Bill, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT b.id, b.name, t.name, a.name, COALESCE(p.amount, b.amount), b.day_of_month, to_char(p.spent_on, 'YYYY-MM-DD')
		FROM monthly_bills b
		JOIN expense_types t ON t.id = b.expense_type_id
		JOIN money_accounts a ON a.id = b.account_id
		LEFT JOIN (SELECT bill_id, max(spent_on) AS spent_on, sum(amount)::bigint AS amount
		           FROM expenses
		           WHERE deleted_at IS NULL AND spent_on >= $1::date AND spent_on < $2::date
		           GROUP BY bill_id) p ON p.bill_id = b.id
		WHERE b.deleted_at IS NULL
		  AND (p.bill_id IS NOT NULL OR (b.active AND
		       LEAST((b.created_at AT TIME ZONE $3)::date,
		             (SELECT min(e.spent_on) FROM expenses e WHERE e.bill_id = b.id AND e.deleted_at IS NULL)) < $2::date))
		ORDER BY b.day_of_month, b.name`,
		month.Format(dayFormat), month.AddDate(0, 1, 0).Format(dayFormat), timeZone)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	now := today()
	items := []Bill{}
	for rows.Next() {
		var b Bill
		var day int
		if err := rows.Scan(&b.ID, &b.Name, &b.Type, &b.Account, &b.Amount, &day, &b.PaidOn); err != nil {
			return nil, err
		}
		due := month.AddDate(0, 0, day-1)
		b.DueOn = due.Format(dayFormat)
		if b.PaidOn != nil {
			b.Status = "paid"
		} else {
			b.Status, b.DaysTo = billStatus(due, now)
		}
		items = append(items, b)
	}
	return items, rows.Err()
}

// BillsNow gives this month's bills, and the month they are for: "2026-12".
func BillsNow(ctx context.Context, q queryer) ([]Bill, string, error) {
	month := monthOf(today())
	bills, err := loadBills(ctx, q, month)
	return bills, month.Format("2006-01"), err
}

// GET /api/v1/monthly-bills?month=2026-12
func (h *Handler) listBills(w http.ResponseWriter, r *http.Request) error {
	month, err := readMonth(r.URL.Query().Get("month"), today())
	if err != nil {
		return err
	}
	items, err := loadBills(r.Context(), h.db, month)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

// POST /api/v1/monthly-bills/{id}/pay – makes today's expense from the bill.
func (h *Handler) payBill(w http.ResponseWriter, r *http.Request) error {
	billID, err := pathID(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	now := today()
	var id string
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		// Lock the bill first: pressing the button twice must not pay it twice.
		e := entry{day: now.Format(dayFormat)}
		err := tx.QueryRowContext(ctx, `
			SELECT name, expense_type_id, account_id, amount FROM monthly_bills
			WHERE id = $1 AND active AND deleted_at IS NULL FOR UPDATE`, billID).Scan(&e.what, &e.typeID, &e.accountID, &e.amount)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Bill not found")
		}
		if err != nil {
			return err
		}
		var paid bool
		if err := tx.QueryRowContext(ctx, `
			SELECT EXISTS (SELECT 1 FROM expenses WHERE bill_id = $1 AND deleted_at IS NULL AND spent_on >= $2::date)`,
			billID, monthOf(now).Format(dayFormat)).Scan(&paid); err != nil {
			return err
		}
		if paid {
			return errAlreadyPaid
		}
		id, err = insertExpense(ctx, tx, e, &billID)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeExpense(w, r, http.StatusCreated, id)
}

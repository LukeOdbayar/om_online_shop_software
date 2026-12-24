// Package money is the money module: expenses with receipt photos, monthly bills, other income and profit.
// China orders are not expenses here: what a product cost counts in the month it is sold.
package money

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"strings"
	"time"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Handler struct{ db *db.DB }

func NewHandler(d *db.DB) *Handler { return &Handler{db: d} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	read := func(f httpx.HandlerFunc) http.Handler {
		return requireAuth(security.Require("money:read", httpx.Handle(f)))
	}
	write := func(f httpx.HandlerFunc) http.Handler {
		return requireAuth(security.Require("money:write", httpx.Handle(f)))
	}

	// lists.go: accounts and types
	mux.Handle("GET /api/v1/money/options", read(h.options))
	mux.Handle("GET /api/v1/money/settings", read(h.settings))
	mux.Handle("POST /api/v1/money/{list}", write(h.createChoice))
	mux.Handle("PUT /api/v1/money/{list}/{id}", write(h.updateChoice))
	mux.Handle("DELETE /api/v1/money/{list}/{id}", write(h.deleteChoice))

	// expenses.go and photos.go
	mux.Handle("GET /api/v1/expenses", read(h.listExpenses))
	mux.Handle("POST /api/v1/expenses", write(h.createExpense))
	mux.Handle("PUT /api/v1/expenses/{id}", write(h.updateExpense))
	mux.Handle("DELETE /api/v1/expenses/{id}", write(h.deleteExpense))
	mux.Handle("GET /api/v1/expenses/{id}/photo", read(h.getPhoto))
	mux.Handle("POST /api/v1/expenses/{id}/photo", write(h.savePhoto))

	// bills.go
	mux.Handle("GET /api/v1/monthly-bills", read(h.listBills))
	mux.Handle("POST /api/v1/monthly-bills/{id}/pay", write(h.payBill))

	// income.go
	mux.Handle("GET /api/v1/other-income", read(h.listIncome))
	mux.Handle("POST /api/v1/other-income", write(h.createIncome))
	mux.Handle("PUT /api/v1/other-income/{id}", write(h.updateIncome))
	mux.Handle("DELETE /api/v1/other-income/{id}", write(h.deleteIncome))

	// profit.go
	mux.Handle("GET /api/v1/profit", read(h.profit))
}

const (
	timeZone  = "Asia/Ulaanbaatar"
	maxAmount = 1_000_000_000_000
	dayFormat = "2006-01-02"
)

// ub is Mongolia time, for "today" and "this month".
var ub = time.FixedZone(timeZone, 8*60*60)

var (
	errFuture      = httpx.NewError(http.StatusBadRequest, "future_date", "The date can't be in the future")
	errAlreadyPaid = httpx.NewError(http.StatusConflict, "already_paid", "This bill is already paid this month")
	errPhotoTooBig = httpx.NewError(http.StatusRequestEntityTooLarge, "photo_too_big", "The photo must be 5 MB or smaller")
	errPhotoType   = httpx.NewError(http.StatusUnsupportedMediaType, "photo_type", "Only JPG, PNG or PDF")
	errInUse       = httpx.NewError(http.StatusConflict, "in_use", "It is used, so it can't be deleted. Turn it off instead")
	errNameTaken   = httpx.NewError(http.StatusConflict, "name_taken", "This name is already in the list")
	errLastOne     = httpx.NewError(http.StatusConflict, "last_one", "At least one must stay on")
)

type queryer interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func isUUID(s string) bool { return uuidRe.MatchString(s) }

func pathID(r *http.Request) (string, error) {
	id := r.PathValue("id")
	if !isUUID(id) {
		return "", httpx.NotFound("Not found")
	}
	return id, nil
}

func actor(r *http.Request) string { return security.UserID(r.Context()) }

// clean trims s and keeps at most max letters (whole letters, so Cyrillic is never cut in half).
func clean(s string, max int) string {
	s = strings.TrimSpace(s)
	if letters := []rune(s); len(letters) > max {
		s = strings.TrimSpace(string(letters[:max]))
	}
	return s
}

// searchText turns ?q= into an ILIKE pattern, or nil when nothing was typed.
func searchText(r *http.Request) any {
	s := strings.TrimSpace(r.URL.Query().Get("q"))
	if s == "" {
		return nil
	}
	return "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(s) + "%"
}

// today is midnight of today's date in Mongolia, written as UTC so dates can be compared.
func today() time.Time { return dayOf(time.Now()) }

func dayOf(t time.Time) time.Time {
	y, m, d := t.In(ub).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func monthOf(day time.Time) time.Time {
	return time.Date(day.Year(), day.Month(), 1, 0, 0, 0, 0, time.UTC)
}

// readMonth reads "2026-12" (empty = this month) and gives the first day of that month.
func readMonth(s string, now time.Time) (time.Time, error) {
	if s == "" {
		return monthOf(now), nil
	}
	m, err := time.Parse("2006-01", s)
	if err != nil || m.Year() < 2000 || m.After(now) {
		return m, httpx.BadRequest("month must look like 2026-12 and can't be in the future")
	}
	return m, nil
}

// monthRange gives the first day of ?month= and of the month after it. For "all" both are nil.
func monthRange(r *http.Request) (from, to any, err error) {
	s := r.URL.Query().Get("month")
	if s == "all" {
		return nil, nil, nil
	}
	m, err := readMonth(s, today())
	if err != nil {
		return nil, nil, err
	}
	return m.Format(dayFormat), m.AddDate(0, 1, 0).Format(dayFormat), nil
}

// entry is what an expense and other income have in common.
type entry struct {
	day       string // 2026-12-24
	what      string
	typeID    string
	accountID string
	amount    int64
	note      string
}

func (e *entry) check() error {
	e.what, e.note = clean(e.what, 200), clean(e.note, 1000)
	day, err := time.Parse(dayFormat, e.day)
	switch {
	case e.what == "":
		return httpx.BadRequest("Write what it was")
	case e.amount <= 0 || e.amount > maxAmount:
		return httpx.BadRequest("Enter an amount above 0")
	case err != nil || day.Year() < 2000:
		return httpx.BadRequest("Choose a date")
	case day.After(today()):
		return errFuture
	case !isUUID(e.typeID):
		return httpx.BadRequest("Choose a type")
	case !isUUID(e.accountID):
		return httpx.BadRequest("Choose an account")
	}
	return nil
}

// checkChoice makes sure an account or type can be chosen. One that is turned off
// is only allowed when the row already had it (old).
func checkChoice(ctx context.Context, tx *sql.Tx, table, id, old string) error {
	var ok bool
	err := tx.QueryRowContext(ctx, `
		SELECT EXISTS (SELECT 1 FROM `+table+`
		               WHERE id = $1 AND deleted_at IS NULL AND (active OR id::text = lower($2)))`, id, old).Scan(&ok)
	if err != nil {
		return err
	}
	if !ok {
		return httpx.BadRequest("Choose one from the list")
	}
	return nil
}

// Package sales is the sales module: the till, receipts, payments, and customers with what they owe.
package sales

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Handler struct{ db *db.DB }

func NewHandler(d *db.DB) *Handler { return &Handler{db: d} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	need := func(perm string, f httpx.HandlerFunc) http.Handler {
		return requireAuth(security.Require(perm, httpx.Handle(f)))
	}

	// receipts.go
	mux.Handle("GET /api/v1/sales", need("sales:read", h.listSales))
	mux.Handle("GET /api/v1/sales/{id}", need("sales:read", h.getSale))
	// create.go
	mux.Handle("POST /api/v1/sales", need("sales:write", h.createSale))
	mux.Handle("POST /api/v1/sales/{id}/payments", need("sales:write", h.paySale))

	// customers.go
	mux.Handle("GET /api/v1/customers", need("customers:read", h.listCustomers))
	mux.Handle("GET /api/v1/customers/{id}", need("customers:read", h.getCustomer))
	mux.Handle("POST /api/v1/customers", need("customers:write", h.createCustomer))
	mux.Handle("PUT /api/v1/customers/{id}", need("customers:write", h.updateCustomer))
	mux.Handle("POST /api/v1/customers/{id}/payments", need("sales:write", h.payCustomer)) // money, so a sales permission
}

const (
	timeZone  = "Asia/Ulaanbaatar" // "today" means today in Mongolia
	maxAmount = 1_000_000_000_000  // no single amount is bigger than this

	MaxClientKey = 64 // letters in a client_key (the phone sends a UUID: 36)
)

var methods = []string{"cash", "card", "transfer", "qpay"}

var (
	ErrNotEnough  = httpx.NewError(http.StatusConflict, "not_enough", "There aren't that many in stock")
	ErrNoPrice    = httpx.NewError(http.StatusConflict, "no_price", "This product has no sell price yet")
	errWalkIn     = httpx.NewError(http.StatusBadRequest, "walkin_must_pay", "A walk-in customer must pay everything now")
	ErrTooMuch    = httpx.NewError(http.StatusBadRequest, "too_much", "That is more than what is owed")
	errPhoneTaken = httpx.NewError(http.StatusConflict, "phone_taken", "Another customer has this phone number")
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

// payment is the body of both "take payment" calls.
type payment struct {
	Amount int64  `json:"amount"`
	Method string `json:"method"`
}

func readPayment(r *http.Request) (payment, error) {
	var in payment
	if err := httpx.Decode(r, &in); err != nil {
		return in, err
	}
	if in.Amount <= 0 || in.Amount > maxAmount {
		return in, httpx.BadRequest("Enter how much was paid")
	}
	if !slices.Contains(methods, in.Method) {
		return in, httpx.BadRequest("Choose how it was paid")
	}
	return in, nil
}

// clientKey is the one of the sale it is saved with, or "".
func addPayment(ctx context.Context, tx *sql.Tx, saleID, method string, amount int64, clientKey string) error {
	_, err := tx.ExecContext(ctx,
		`INSERT INTO sale_payments (sale_id, method, amount, client_key) VALUES ($1, $2, $3, NULLIF($4, ''))`,
		saleID, method, amount, clientKey)
	return err
}

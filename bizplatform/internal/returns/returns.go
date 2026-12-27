// Package returns is the returns module: items customers bring back under warranty, and paid repairs.
// A collected paid repair makes a normal sale, so its money counts the same as in the shop.
package returns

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

	// list.go
	mux.Handle("GET /api/v1/returns", need("returns:read", h.listReturns))
	mux.Handle("GET /api/v1/returns/find-sale", need("returns:write", h.findSale))
	mux.Handle("GET /api/v1/returns/options", need("returns:write", h.options))

	// ticket.go
	mux.Handle("GET /api/v1/returns/{id}", need("returns:read", h.getTicket))
	mux.Handle("POST /api/v1/returns", need("returns:write", h.takeIn))

	// photos.go
	mux.Handle("POST /api/v1/returns/{id}/photos", need("returns:write", h.savePhoto))
	mux.Handle("GET /api/v1/returns/{id}/photos/{photoId}", need("returns:read", h.getPhoto))

	// steps.go
	mux.Handle("POST /api/v1/returns/{id}/decide", need("returns:write", h.decide))
	mux.Handle("POST /api/v1/returns/{id}/arrived", need("returns:write", h.arrived))
	mux.Handle("POST /api/v1/returns/{id}/collect", need("returns:write", h.collect))
}

const (
	timeZone = "Asia/Ulaanbaatar" // "today" means today in Mongolia
	maxPrice = 1_000_000_000
)

var (
	errWrongStep = httpx.NewError(http.StatusConflict, "wrong_step", "This can't be done at this step")
	errAlreadyIn = httpx.NewError(http.StatusConflict, "already_in", "This item is already with us, or was refunded")
	errTooMuch   = httpx.NewError(http.StatusBadRequest, "too_much", "That is more than what was paid for this item")
)

var (
	problemTypes = []string{"no_power", "not_detected", "slow", "broken", "noise", "other"}
	leftThings   = []string{"box", "cable", "bag"}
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

// inTicket locks the ticket, checks that it is at the step it must be, and runs fn.
// Two people at once can't both decide or hand it over.
func (h *Handler) inTicket(r *http.Request, id, step string, fn func(ctx context.Context, tx *sql.Tx) error) error {
	ctx := r.Context()
	return h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var status string
		err := tx.QueryRowContext(ctx, `SELECT status FROM returns WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).Scan(&status)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Ticket not found")
		}
		if err != nil {
			return err
		}
		if status != step {
			return errWrongStep
		}
		return fn(ctx, tx)
	})
}

// addEvent writes one line of the ticket's history.
func addEvent(ctx context.Context, tx *sql.Tx, id, what string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO return_events (return_id, what) VALUES ($1, $2)`, id, what)
	return err
}

// onlyFrom says if every one of list is in allowed.
func onlyFrom(list, allowed []string) bool {
	return !slices.ContainsFunc(list, func(s string) bool { return !slices.Contains(allowed, s) })
}

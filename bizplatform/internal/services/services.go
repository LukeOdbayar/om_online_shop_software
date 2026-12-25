// Package services is the services module: the service list, and jobs at the customer's place.
// A finished job makes a normal sale, so paying and debts work the same as in the shop.
package services

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"strings"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Handler struct{ db *db.DB }

func NewHandler(d *db.DB) *Handler { return &Handler{db: d} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	need := func(f httpx.HandlerFunc, perms ...string) http.Handler {
		return requireAuth(security.RequireAny(perms, httpx.Handle(f)))
	}
	const read, write, work = "services:read", "services:write", "services:work"

	// list.go
	mux.Handle("GET /api/v1/services", need(h.listServices, read))
	mux.Handle("POST /api/v1/services", need(h.createService, write))
	mux.Handle("PUT /api/v1/services/{id}", need(h.updateService, write))

	// jobs.go: see and book
	mux.Handle("GET /api/v1/jobs", need(h.listJobs, read))
	mux.Handle("GET /api/v1/jobs/{id}", need(h.getJob, read))
	mux.Handle("GET /api/v1/jobs/options", need(h.bookOptions, write))
	mux.Handle("POST /api/v1/jobs", need(h.bookJob, write))
	mux.Handle("POST /api/v1/jobs/{id}/cancel", need(h.cancelJob, write))

	// work.go: do the job
	mux.Handle("GET /api/v1/jobs/products", need(h.listProducts, work))
	mux.Handle("POST /api/v1/jobs/{id}/start", need(h.startJob, work))
	mux.Handle("PUT /api/v1/jobs/{id}/checks/{checkId}", need(h.tick, work))
	mux.Handle("PUT /api/v1/jobs/{id}/parts", need(h.saveParts, work))
	mux.Handle("PUT /api/v1/jobs/{id}/price", need(h.savePrice, write, work)) // a "from" price is agreed on the spot
	mux.Handle("POST /api/v1/jobs/{id}/finish", need(h.finishJob, work))

	// photos.go
	mux.Handle("POST /api/v1/jobs/{id}/photos", need(h.savePhoto, write, work))
	mux.Handle("GET /api/v1/jobs/{id}/photos/{photoId}", need(h.getPhoto, read))
}

const (
	timeZone = "Asia/Ulaanbaatar" // "today" means today in Mongolia
	maxPrice = 1_000_000_000      // the same limit as one line of a sale
)

var (
	errWrongStep = httpx.NewError(http.StatusConflict, "wrong_step", "This can't be done at this step")
	errNameTaken = httpx.NewError(http.StatusConflict, "name_taken", "This name is already in the list")
)

type queryer interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func isUUID(s string) bool { return uuidRe.MatchString(s) }

// pathID reads an id from the address, like {id} or {checkId}.
func pathID(r *http.Request, name string) (string, error) {
	id := r.PathValue(name)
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

// inJob locks the job, checks that it is at one of the steps in allowed, and runs fn.
// Two people at once can't both start, finish or cancel it.
func (h *Handler) inJob(r *http.Request, id string, allowed []string, fn func(ctx context.Context, tx *sql.Tx) error) error {
	ctx := r.Context()
	return h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var status string
		err := tx.QueryRowContext(ctx, `SELECT status FROM jobs WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).Scan(&status)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Job not found")
		}
		if err != nil {
			return err
		}
		for _, s := range allowed {
			if s == status {
				return fn(ctx, tx)
			}
		}
		return errWrongStep
	})
}

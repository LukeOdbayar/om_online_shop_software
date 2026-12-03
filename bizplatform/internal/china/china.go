// Package china is the China orders module: stores, cargo companies and prices,
// orders with their items and real costs, and product tests.
package china

import (
	"database/sql"
	"math"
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
		return requireAuth(security.Require("orders:read", httpx.Handle(f)))
	}
	write := func(f httpx.HandlerFunc) http.Handler {
		return requireAuth(security.Require("orders:write", httpx.Handle(f)))
	}

	mux.Handle("GET /api/v1/china-stores", read(h.listStores))
	mux.Handle("POST /api/v1/china-stores", write(h.createStore))
	mux.Handle("PUT /api/v1/china-stores/{id}", write(h.updateStore))

	mux.Handle("GET /api/v1/cargo", read(h.listCargo))
	mux.Handle("POST /api/v1/cargo", write(h.createCargo))
	mux.Handle("PUT /api/v1/cargo/{id}", write(h.updateCargo))
	mux.Handle("POST /api/v1/cargo/{id}/prices", write(h.addPrice))
	mux.Handle("DELETE /api/v1/cargo-prices/{id}", write(h.deletePrice))

	mux.Handle("GET /api/v1/china-orders", read(h.listOrders))
	mux.Handle("POST /api/v1/china-orders", write(h.createOrder))
	mux.Handle("GET /api/v1/china-orders/{id}", read(h.getOrder))
	mux.Handle("PUT /api/v1/china-orders/{id}/costs", write(h.updateCosts))
	mux.Handle("POST /api/v1/china-orders/{id}/advance", write(h.advance))
	mux.Handle("POST /api/v1/china-orders/{id}/receive", write(h.receive))

	mux.Handle("GET /api/v1/product-tests", read(h.listTests))
	mux.Handle("POST /api/v1/product-tests", write(h.createTest))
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

// ub is Mongolia time, for "today".
var ub = time.FixedZone("Asia/Ulaanbaatar", 8*60*60)

func today() string { return time.Now().In(ub).Format("2006-01-02") }

func dateText(t sql.NullTime) *string {
	if !t.Valid {
		return nil
	}
	s := t.Time.Format("2006-01-02")
	return &s
}

func clean(s string, max int) string {
	s = strings.TrimSpace(s)
	if len(s) > max {
		s = s[:max]
	}
	return s
}

func round(f float64) int64 { return int64(math.Round(f)) }

// nullIfEmpty turns "" into SQL NULL.
func nullIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

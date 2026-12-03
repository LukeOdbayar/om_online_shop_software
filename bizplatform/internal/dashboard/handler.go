// Package dashboard gives the numbers on the first page.
// Sales, profit and stock numbers will be added when those modules exist.
package dashboard

import (
	"net/http"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

// "Today" means today in Mongolia, not in UTC.
const timeZone = "Asia/Ulaanbaatar"

type Summary struct {
	Products     int `json:"products"`
	ActiveUsers  int `json:"active_users"`
	ChangesToday int `json:"changes_today"`
	LoginsToday  int `json:"logins_today"`
}

type Handler struct{ db *db.DB }

func NewHandler(d *db.DB) *Handler { return &Handler{db: d} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	mux.Handle("GET /api/v1/dashboard", requireAuth(security.Require("dashboard:read", httpx.Handle(h.summary))))
}

func (h *Handler) summary(w http.ResponseWriter, r *http.Request) error {
	var s Summary
	err := h.db.QueryRowContext(r.Context(), `
		WITH day AS (SELECT date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1 AS start)
		SELECT
		  (SELECT count(*) FROM products WHERE deleted_at IS NULL),
		  (SELECT count(*) FROM users WHERE deleted_at IS NULL AND is_active),
		  (SELECT count(*) FROM audit_log, day WHERE action <> 'LOGIN' AND changed_at >= day.start),
		  (SELECT count(*) FROM audit_log, day WHERE action = 'LOGIN' AND changed_at >= day.start)`,
		timeZone).Scan(&s.Products, &s.ActiveUsers, &s.ChangesToday, &s.LoginsToday)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, s)
}

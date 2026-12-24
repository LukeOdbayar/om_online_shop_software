// Package settings keeps the company details and the login safety rules.
// There is always exactly one row in company_settings.
package settings

import (
	"context"
	"database/sql"
	"net/http"
	"slices"
	"strings"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Settings struct {
	CompanyName       string `json:"company_name"`
	RegisterNumber    string `json:"register_number"`
	Phone             string `json:"phone"`
	Email             string `json:"email"`
	Address           string `json:"address"`
	BankName          string `json:"bank_name"`
	BankAccount       string `json:"bank_account"`
	VATPayer          bool   `json:"vat_payer"`
	IdleMinutes       int    `json:"idle_minutes"`        // 15, 60 or 480
	KeepDays          int    `json:"keep_days"`           // 7, 30 or 90
	MinPasswordLength int    `json:"min_password_length"` // 8, 10 or 12
	Lockout           bool   `json:"lockout"`             // 5 wrong passwords → wait 15 minutes
	FastLogin         bool   `json:"fast_login"`          // fingerprint / face in the phone app
	ShopName          string `json:"shop_name"`           // on the receipt; empty = the company name
	ShopAddress       string `json:"shop_address"`        // empty = the company address
	ShopPhone         string `json:"shop_phone"`          // empty = the company phone
}

// Defaults are used only if the row can't be read.
var Defaults = Settings{IdleMinutes: 60, KeepDays: 30, MinPasswordLength: 10, Lockout: true, FastLogin: true}

type Repo struct{ db *db.DB }

func NewRepo(d *db.DB) *Repo { return &Repo{db: d} }

const cols = `company_name, register_number, phone, email, address, bank_name, bank_account,
	vat_payer, idle_minutes, keep_days, min_password_length, lockout, fast_login,
	shop_name, shop_address, shop_phone`

func (r *Repo) Get(ctx context.Context) (Settings, error) {
	var s Settings
	err := r.db.QueryRowContext(ctx, `SELECT `+cols+` FROM company_settings ORDER BY created_at LIMIT 1`).Scan(
		&s.CompanyName, &s.RegisterNumber, &s.Phone, &s.Email, &s.Address, &s.BankName, &s.BankAccount,
		&s.VATPayer, &s.IdleMinutes, &s.KeepDays, &s.MinPasswordLength, &s.Lockout, &s.FastLogin,
		&s.ShopName, &s.ShopAddress, &s.ShopPhone)
	if err == sql.ErrNoRows {
		return Defaults, nil
	}
	return s, err
}

func (r *Repo) Update(ctx context.Context, actorID string, s Settings) error {
	return r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `
			UPDATE company_settings SET
			  company_name = $1, register_number = $2, phone = $3, email = $4, address = $5,
			  bank_name = $6, bank_account = $7, vat_payer = $8, idle_minutes = $9, keep_days = $10,
			  min_password_length = $11, lockout = $12, fast_login = $13,
			  shop_name = $14, shop_address = $15, shop_phone = $16
			WHERE id = (SELECT id FROM company_settings ORDER BY created_at LIMIT 1)`,
			s.CompanyName, s.RegisterNumber, s.Phone, s.Email, s.Address, s.BankName, s.BankAccount,
			s.VATPayer, s.IdleMinutes, s.KeepDays, s.MinPasswordLength, s.Lockout, s.FastLogin,
			s.ShopName, s.ShopAddress, s.ShopPhone)
		return err
	})
}

type Handler struct{ repo *Repo }

func NewHandler(repo *Repo) *Handler { return &Handler{repo: repo} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	mux.Handle("GET /api/v1/settings", requireAuth(security.Require("settings:read", httpx.Handle(h.get))))
	mux.Handle("PUT /api/v1/settings", requireAuth(security.Require("settings:write", httpx.Handle(h.put))))
	// Every logged-in person may read the login rules (the apps need them).
	mux.Handle("GET /api/v1/auth/policy", requireAuth(httpx.Handle(h.policy)))
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) error {
	s, err := h.repo.Get(r.Context())
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, s)
}

func (h *Handler) put(w http.ResponseWriter, r *http.Request) error {
	var s Settings
	if err := httpx.Decode(r, &s); err != nil {
		return err
	}
	for _, f := range []*string{&s.CompanyName, &s.RegisterNumber, &s.Phone, &s.Email, &s.Address, &s.BankName, &s.BankAccount,
		&s.ShopName, &s.ShopAddress, &s.ShopPhone} {
		*f = strings.TrimSpace(*f)
		if len(*f) > 300 {
			return httpx.BadRequest("A field is too long")
		}
	}
	switch {
	case !slices.Contains([]int{15, 60, 480}, s.IdleMinutes):
		return httpx.BadRequest("idle_minutes must be 15, 60 or 480")
	case !slices.Contains([]int{7, 30, 90}, s.KeepDays):
		return httpx.BadRequest("keep_days must be 7, 30 or 90")
	case !slices.Contains([]int{8, 10, 12}, s.MinPasswordLength):
		return httpx.BadRequest("min_password_length must be 8, 10 or 12")
	}
	if err := h.repo.Update(r.Context(), security.UserID(r.Context()), s); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, s)
}

func (h *Handler) policy(w http.ResponseWriter, r *http.Request) error {
	s, err := h.repo.Get(r.Context())
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"idle_minutes":        s.IdleMinutes,
		"fast_login":          s.FastLogin,
		"min_password_length": s.MinPasswordLength,
	})
}

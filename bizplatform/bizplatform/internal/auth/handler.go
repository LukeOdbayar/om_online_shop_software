package auth

import (
	"net/http"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Handler struct{ svc *Service }

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	mux.Handle("POST /api/v1/auth/login", httpx.Handle(h.login))
	mux.Handle("POST /api/v1/auth/refresh", httpx.Handle(h.refresh))
	mux.Handle("POST /api/v1/auth/logout", httpx.Handle(h.logout))
	mux.Handle("GET /api/v1/auth/me", requireAuth(httpx.Handle(h.me)))

	mux.Handle("GET /api/v1/users", requireAuth(security.Require("users:read", httpx.Handle(h.listUsers))))
	mux.Handle("POST /api/v1/users", requireAuth(security.Require("users:write", httpx.Handle(h.createUser))))
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	pair, err := h.svc.Login(r.Context(), in.Email, in.Password)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, pair)
}

type refreshBody struct {
	RefreshToken string `json:"refresh_token"`
}

func (h *Handler) refresh(w http.ResponseWriter, r *http.Request) error {
	var in refreshBody
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	pair, err := h.svc.Refresh(r.Context(), in.RefreshToken)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, pair)
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) error {
	var in refreshBody
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := h.svc.Logout(r.Context(), in.RefreshToken); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) error {
	c, _ := security.ClaimsFrom(r.Context())
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"id":          c.UserID,
		"name":        c.Name,
		"permissions": c.Perms,
	})
}

func (h *Handler) listUsers(w http.ResponseWriter, r *http.Request) error {
	users, err := h.svc.ListUsers(r.Context())
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": users})
}

func (h *Handler) createUser(w http.ResponseWriter, r *http.Request) error {
	var in NewUser
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	u, err := h.svc.CreateUser(r.Context(), security.UserID(r.Context()), in)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, u)
}

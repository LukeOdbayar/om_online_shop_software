package auth

import (
	"net/http"
	"regexp"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Handler struct{ svc *Service }

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	need := func(perm string, f httpx.HandlerFunc) http.Handler {
		return requireAuth(security.Require(perm, httpx.Handle(f)))
	}

	mux.Handle("POST /api/v1/auth/login", httpx.Handle(h.login))
	mux.Handle("POST /api/v1/auth/refresh", httpx.Handle(h.refresh))
	mux.Handle("POST /api/v1/auth/logout", httpx.Handle(h.logout))
	mux.Handle("GET /api/v1/auth/me", requireAuth(httpx.Handle(h.me)))
	mux.Handle("POST /api/v1/auth/change-password", requireAuth(httpx.Handle(h.changePassword)))
	mux.Handle("POST /api/v1/auth/logout-all", need("settings:write", h.logoutAll))

	mux.Handle("GET /api/v1/users", need("users:read", h.listUsers))
	mux.Handle("POST /api/v1/users", need("users:write", h.createUser))
	mux.Handle("PATCH /api/v1/users/{id}", need("users:write", h.updateUser))
	mux.Handle("POST /api/v1/users/{id}/reset-password", need("users:write", h.resetPassword))

	// The Users page needs the role names too, so users:read is enough to list them.
	mux.Handle("GET /api/v1/roles", requireAuth(security.RequireAny([]string{"roles:read", "users:read"}, httpx.Handle(h.listRoles))))
	mux.Handle("POST /api/v1/roles", need("roles:write", h.createRole))
	mux.Handle("PUT /api/v1/roles/{id}/permissions", need("roles:write", h.setRolePermissions))
	mux.Handle("DELETE /api/v1/roles/{id}", need("roles:write", h.deleteRole))
}

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// pathID reads {id} from the URL and checks it looks like a uuid.
func pathID(r *http.Request) (string, error) {
	id := r.PathValue("id")
	if !uuidRe.MatchString(id) {
		return "", httpx.NotFound("Not found")
	}
	return id, nil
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

func (h *Handler) logoutAll(w http.ResponseWriter, r *http.Request) error {
	n, err := h.svc.LogoutEveryoneElse(r.Context(), security.UserID(r.Context()))
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"sessions_ended": n})
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) error {
	c, _ := security.ClaimsFrom(r.Context())
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"id":          c.UserID,
		"name":        c.Name,
		"permissions": c.Perms,
	})
}

func (h *Handler) changePassword(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := h.svc.ChangePassword(r.Context(), security.UserID(r.Context()), in.CurrentPassword, in.NewPassword); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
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
	u, made, err := h.svc.CreateUser(r.Context(), security.UserID(r.Context()), in)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, struct {
		User
		TempPassword string `json:"temp_password,omitempty"` // shown once, never stored
	}{u, made})
}

func (h *Handler) updateUser(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var ch UserChanges
	if err := httpx.Decode(r, &ch); err != nil {
		return err
	}
	u, err := h.svc.UpdateUser(r.Context(), security.UserID(r.Context()), id, ch)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, u)
}

func (h *Handler) resetPassword(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	pw, err := h.svc.ResetPassword(r.Context(), security.UserID(r.Context()), id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]string{"password": pw})
}

func (h *Handler) listRoles(w http.ResponseWriter, r *http.Request) error {
	roles, err := h.svc.ListRoles(r.Context())
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": roles})
}

func (h *Handler) createRole(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name     string `json:"name"`
		CopyFrom string `json:"copy_from"` // a role id, or "" for none
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.CopyFrom != "" && !uuidRe.MatchString(in.CopyFrom) {
		return httpx.BadRequest("copy_from must be a role id")
	}
	role, err := h.svc.CreateRole(r.Context(), security.UserID(r.Context()), in.Name, in.CopyFrom)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, role)
}

func (h *Handler) setRolePermissions(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in struct {
		Permissions []string `json:"permissions"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	role, err := h.svc.SetRolePermissions(r.Context(), security.UserID(r.Context()), id, in.Permissions)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, role)
}

func (h *Handler) deleteRole(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	if err := h.svc.DeleteRole(r.Context(), security.UserID(r.Context()), id); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

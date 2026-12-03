package security

import (
	"context"
	"net/http"
	"strings"
	"time"

	"bizplatform/internal/platform/httpx"
)

type ctxKey int

const claimsKey ctxKey = 0

func ClaimsFrom(ctx context.Context) (Claims, bool) {
	c, ok := ctx.Value(claimsKey).(Claims)
	return c, ok
}

// UserID returns the logged-in user's id, or "".
func UserID(ctx context.Context) string {
	c, _ := ClaimsFrom(ctx)
	return c.UserID
}

// RequireAuth checks the "Authorization: Bearer <token>" header.
func RequireAuth(t *Tokens) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			if !ok {
				httpx.WriteError(w, r, httpx.ErrUnauthorized)
				return
			}
			c, err := t.Verify(raw, time.Now())
			if err != nil {
				httpx.WriteError(w, r, httpx.ErrUnauthorized)
				return
			}
			httpx.SetUserID(r.Context(), c.UserID) // so the request log shows who it was
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), claimsKey, c)))
		})
	}
}

// Require lets the request through only if the user has the permission,
// for example Require("products:write", handler).
func Require(perm string, next http.Handler) http.Handler {
	return RequireAny([]string{perm}, next)
}

// RequireAny lets the request through if the user has at least one of the permissions.
func RequireAny(perms []string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, ok := ClaimsFrom(r.Context())
		if !ok {
			httpx.WriteError(w, r, httpx.ErrUnauthorized)
			return
		}
		for _, p := range perms {
			if c.Has(p) {
				next.ServeHTTP(w, r)
				return
			}
		}
		httpx.WriteError(w, r, httpx.ErrForbidden)
	})
}

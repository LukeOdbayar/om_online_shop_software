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
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), claimsKey, c)))
		})
	}
}

// Require lets the request through only if the user has the permission,
// for example Require("products:write", handler).
func Require(perm string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, ok := ClaimsFrom(r.Context())
		if !ok {
			httpx.WriteError(w, r, httpx.ErrUnauthorized)
			return
		}
		if !c.Has(perm) {
			httpx.WriteError(w, r, httpx.ErrForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

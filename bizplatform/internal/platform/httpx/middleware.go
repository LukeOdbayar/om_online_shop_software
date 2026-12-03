package httpx

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"
	"sync"
	"time"
)

type ctxKey int

const (
	requestIDKey ctxKey = iota
	infoKey
)

func RequestIDFrom(ctx context.Context) string {
	id, _ := ctx.Value(requestIDKey).(string)
	return id
}

// requestInfo is filled in while the request runs (for example the user,
// after login is checked), so the request log line can show it at the end.
type requestInfo struct {
	mu     sync.Mutex
	userID string
}

// SetUserID remembers who made this request, for the logs.
func SetUserID(ctx context.Context, id string) {
	if info, ok := ctx.Value(infoKey).(*requestInfo); ok {
		info.mu.Lock()
		info.userID = id
		info.mu.Unlock()
	}
}

// UserIDFrom returns the user set with SetUserID, or "".
func UserIDFrom(ctx context.Context) string {
	if info, ok := ctx.Value(infoKey).(*requestInfo); ok {
		info.mu.Lock()
		defer info.mu.Unlock()
		return info.userID
	}
	return ""
}

// Chain wraps h with middleware. The first one listed runs first.
func Chain(h http.Handler, mw ...func(http.Handler) http.Handler) http.Handler {
	for i := len(mw) - 1; i >= 0; i-- {
		h = mw[i](h)
	}
	return h
}

// RequestID gives every request an id. It is returned in the X-Request-ID
// header and in error bodies, so a user's error can be found in the logs.
func RequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-ID")
		if id == "" || len(id) > 64 {
			b := make([]byte, 8)
			_, _ = rand.Read(b)
			id = hex.EncodeToString(b)
		}
		w.Header().Set("X-Request-ID", id)
		ctx := context.WithValue(r.Context(), requestIDKey, id)
		ctx = context.WithValue(ctx, infoKey, &requestInfo{})
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

// SlowRequest: requests slower than this are saved to the error log as a warning.
const SlowRequest = 2 * time.Second

// Logger writes one line per request: method, path, status, time taken, user.
func Logger(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/healthz" { // checked often; not worth a line
				next.ServeHTTP(w, r)
				return
			}
			start := time.Now()
			sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(sw, r)
			took := time.Since(start)
			level, msg := slog.LevelInfo, "request"
			if took > SlowRequest {
				level, msg = slog.LevelWarn, "slow request"
			}
			log.Log(r.Context(), level, msg,
				"method", r.Method,
				"path", r.URL.Path,
				"status", sw.status,
				"duration_ms", took.Milliseconds(),
				"request_id", RequestIDFrom(r.Context()),
				"user_id", UserIDFrom(r.Context()),
			)
		})
	}
}

// Recover turns a panic into a 500 response instead of crashing the server.
func Recover(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if v := recover(); v != nil {
					log.Error("crash in request (panic)",
						"err", fmt.Sprint(v),
						"stack", string(debug.Stack()),
						"method", r.Method,
						"path", r.URL.Path,
						"status", http.StatusInternalServerError,
						"request_id", RequestIDFrom(r.Context()),
						"user_id", UserIDFrom(r.Context()))
					WriteError(w, r, NewError(http.StatusInternalServerError, "internal", "Something went wrong"))
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}

// CORS lets your web app (one origin) call the API from the browser.
func CORS(allowedOrigin string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if origin := r.Header.Get("Origin"); origin != "" && origin == allowedOrigin {
				h := w.Header()
				h.Set("Access-Control-Allow-Origin", origin)
				h.Set("Vary", "Origin")
				h.Set("Access-Control-Allow-Credentials", "true")
				h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, If-Match, Idempotency-Key, X-Request-ID")
				h.Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
				h.Set("Access-Control-Expose-Headers", "ETag, X-Request-ID")
			}
			if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

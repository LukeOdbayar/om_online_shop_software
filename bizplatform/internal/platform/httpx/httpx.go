// Package httpx holds the small HTTP helpers every module uses:
// JSON in and out, one error format, and handlers that return errors.
package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
)

// Error is an error the client is allowed to see.
type Error struct {
	Status  int
	Code    string
	Message string
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

func NewError(status int, code, message string) *Error {
	return &Error{Status: status, Code: code, Message: message}
}

func BadRequest(msg string) *Error { return NewError(http.StatusBadRequest, "bad_request", msg) }
func NotFound(msg string) *Error   { return NewError(http.StatusNotFound, "not_found", msg) }
func Conflict(msg string) *Error   { return NewError(http.StatusConflict, "conflict", msg) }

var (
	ErrUnauthorized = NewError(http.StatusUnauthorized, "unauthorized", "Please log in")
	ErrForbidden    = NewError(http.StatusForbidden, "forbidden", "You don't have permission to do this")
)

// HandlerFunc is an HTTP handler that can return an error.
type HandlerFunc func(w http.ResponseWriter, r *http.Request) error

// Handle turns a HandlerFunc into a normal http.Handler.
// Returned errors are written in the standard error format.
func Handle(f HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := f(w, r); err != nil {
			WriteError(w, r, err)
		}
	})
}

func WriteJSON(w http.ResponseWriter, status int, v any) error {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v == nil {
		return nil
	}
	return json.NewEncoder(w).Encode(v)
}

// WriteError writes {"error":{"code","message","request_id"}}.
// Unknown errors are logged and shown to the client as a plain 500.
func WriteError(w http.ResponseWriter, r *http.Request, err error) {
	var e *Error
	if !errors.As(err, &e) {
		// The details go to the log; the person only sees a plain message and the request id.
		slog.ErrorContext(r.Context(), "request failed",
			"err", err,
			"method", r.Method,
			"path", r.URL.Path,
			"status", http.StatusInternalServerError,
			"request_id", RequestIDFrom(r.Context()),
			"user_id", UserIDFrom(r.Context()))
		e = NewError(http.StatusInternalServerError, "internal", "Something went wrong")
	}
	_ = WriteJSON(w, e.Status, map[string]any{
		"error": map[string]string{
			"code":       e.Code,
			"message":    e.Message,
			"request_id": RequestIDFrom(r.Context()),
		},
	})
}

// Decode reads a JSON body (max 1 MB) and rejects unknown fields.
func Decode(r *http.Request, v any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return BadRequest("Invalid JSON: " + err.Error())
	}
	return nil
}

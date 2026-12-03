// Package logs lets the owner read the error log, and lets the website send its errors.
package logs

import (
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/logx"
	"bizplatform/internal/platform/security"
)

type Item struct {
	ID        int64           `json:"id"`
	At        time.Time       `json:"at"`
	Level     string          `json:"level"`
	Source    string          `json:"source"`
	Message   string          `json:"message"`
	RequestID string          `json:"request_id"`
	UserID    *string         `json:"user_id"`
	UserName  string          `json:"user_name"`
	Method    string          `json:"method"`
	Path      string          `json:"path"`
	Status    *int            `json:"status"`
	Details   json.RawMessage `json:"details"`
	Stack     string          `json:"stack"`
}

type Handler struct {
	db     *db.DB
	store  *logx.Store
	logKey string
}

func NewHandler(d *db.DB, store *logx.Store, logKey string) *Handler {
	return &Handler{db: d, store: store, logKey: logKey}
}

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	mux.Handle("GET /api/v1/logs", requireAuth(security.Require("logs:read", httpx.Handle(h.list))))
	mux.Handle("POST /api/v1/logs", httpx.Handle(h.fromWeb))
}

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// GET /api/v1/logs?level=error&source=web&since=2026-12-01T00:00:00Z&q=text&before=<id>&limit=50
func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	var level, source, before, search, since any
	if v := q.Get("level"); v != "" {
		if v != "error" && v != "warn" && v != "info" {
			return httpx.BadRequest("level must be error, warn or info")
		}
		level = v
	}
	if v := q.Get("source"); v != "" {
		source = v
	}
	if v := q.Get("before"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil {
			return httpx.BadRequest("before must be a number")
		}
		before = n
	}
	if v := q.Get("since"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return httpx.BadRequest("since must be a date like 2026-12-01T00:00:00Z")
		}
		since = t
	}
	if v := strings.TrimSpace(q.Get("q")); v != "" {
		search = "%" + strings.NewReplacer("%", `\%`, "_", `\_`).Replace(v) + "%"
	}

	rows, err := h.db.QueryContext(r.Context(), `
		SELECT e.id, e.at, e.level, e.source, e.message, e.request_id, e.user_id::text,
		       COALESCE(u.full_name, ''), e.method, e.path, e.status, e.details, e.stack
		FROM error_log e
		LEFT JOIN users u ON u.id = e.user_id
		WHERE ($1::text IS NULL OR e.level = $1)
		  AND ($2::text IS NULL OR e.source = $2)
		  AND ($3::bigint IS NULL OR e.id < $3)
		  AND ($4::timestamptz IS NULL OR e.at >= $4)
		  AND ($5::text IS NULL OR e.message ILIKE $5 OR e.request_id ILIKE $5
		       OR e.path ILIKE $5 OR e.details::text ILIKE $5)
		ORDER BY e.id DESC
		LIMIT $6`, level, source, before, since, search, limit)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []Item{}
	for rows.Next() {
		var it Item
		var userID sql.NullString
		var status sql.NullInt64
		var details []byte
		if err := rows.Scan(&it.ID, &it.At, &it.Level, &it.Source, &it.Message, &it.RequestID, &userID,
			&it.UserName, &it.Method, &it.Path, &status, &details, &it.Stack); err != nil {
			return err
		}
		if userID.Valid {
			it.UserID = &userID.String
		}
		if status.Valid {
			s := int(status.Int64)
			it.Status = &s
		}
		it.Details = details
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

// POST /api/v1/logs  — only the website server, which knows LOG_KEY (header X-Log-Key).
func (h *Handler) fromWeb(w http.ResponseWriter, r *http.Request) error {
	if h.logKey == "" {
		return httpx.NotFound("Not found")
	}
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Log-Key")), []byte(h.logKey)) != 1 {
		return httpx.ErrUnauthorized
	}
	var in struct {
		Level     string         `json:"level"`
		Message   string         `json:"message"`
		RequestID string         `json:"request_id"`
		UserID    string         `json:"user_id"`
		Method    string         `json:"method"`
		Path      string         `json:"path"`
		Status    int            `json:"status"`
		Stack     string         `json:"stack"`
		Details   map[string]any `json:"details"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Level != "error" && in.Level != "warn" && in.Level != "info" {
		in.Level = "error"
	}
	if strings.TrimSpace(in.Message) == "" {
		return httpx.BadRequest("message is required")
	}
	if !uuidRe.MatchString(in.UserID) {
		in.UserID = ""
	}
	h.store.Add(logx.Entry{
		At: time.Now(), Level: in.Level, Source: "web", Message: in.Message,
		RequestID: in.RequestID, UserID: in.UserID, Method: in.Method, Path: in.Path,
		Status: in.Status, Stack: in.Stack, Details: in.Details,
	})
	w.WriteHeader(http.StatusAccepted)
	return nil
}

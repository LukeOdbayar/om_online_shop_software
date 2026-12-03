// Package audit shows the change history the database triggers record.
package audit

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Entry struct {
	ID          int64           `json:"id"`
	Table       string          `json:"table"`
	RecordID    string          `json:"record_id"`
	Action      string          `json:"action"`
	Old         json.RawMessage `json:"old"`
	New         json.RawMessage `json:"new"`
	ChangedBy   *string         `json:"changed_by"`
	ChangedName string          `json:"changed_by_name"`
	ChangedAt   time.Time       `json:"changed_at"`
}

type Handler struct{ db *db.DB }

func NewHandler(d *db.DB) *Handler { return &Handler{db: d} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	mux.Handle("GET /api/v1/audit", requireAuth(security.Require("audit:read", httpx.Handle(h.list))))
}

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// GET /api/v1/audit?table=products&record_id=<uuid>&user=<uuid>&action=LOGIN
//
//	&since=2026-12-01T00:00:00Z&before=<id>&limit=50
func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	for _, k := range []string{"record_id", "user"} {
		if v := q.Get(k); v != "" && !uuidRe.MatchString(v) {
			return httpx.BadRequest(k + " must be an id")
		}
	}
	if v := q.Get("before"); v != "" {
		if _, err := strconv.ParseInt(v, 10, 64); err != nil {
			return httpx.BadRequest("before must be a number")
		}
	}
	var since any
	if v := q.Get("since"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return httpx.BadRequest("since must be a date like 2026-12-01T00:00:00Z")
		}
		since = t
	}

	rows, err := h.db.QueryContext(r.Context(), `
		SELECT a.id, a.table_name, a.record_id, a.action, a.old_data, a.new_data,
		       a.changed_by, COALESCE(u.full_name, ''), a.changed_at
		FROM audit_log a
		LEFT JOIN users u ON u.id = a.changed_by
		WHERE ($1::text        IS NULL OR a.table_name = $1)
		  AND ($2::uuid        IS NULL OR a.record_id  = $2)
		  AND ($3::bigint      IS NULL OR a.id < $3)
		  AND ($5::uuid        IS NULL OR a.changed_by = $5)
		  AND ($6::timestamptz IS NULL OR a.changed_at >= $6)
		  AND ($7::text        IS NULL OR a.action = $7)
		ORDER BY a.id DESC
		LIMIT $4`,
		nullIfEmpty(q.Get("table")), nullIfEmpty(q.Get("record_id")), nullIfEmpty(q.Get("before")), limit,
		nullIfEmpty(q.Get("user")), since, nullIfEmpty(q.Get("action")))
	if err != nil {
		return err
	}
	defer rows.Close()

	items := []Entry{}
	for rows.Next() {
		var e Entry
		var oldData, newData []byte
		var by sql.NullString
		if err := rows.Scan(&e.ID, &e.Table, &e.RecordID, &e.Action, &oldData, &newData,
			&by, &e.ChangedName, &e.ChangedAt); err != nil {
			return err
		}
		e.Old, e.New = oldData, newData
		if by.Valid {
			e.ChangedBy = &by.String
		}
		items = append(items, e)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func nullIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

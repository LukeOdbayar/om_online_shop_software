// Package logx sets up logging.
//
// Every log line goes to the console (see it with "docker compose logs -f app").
// Warnings, errors and events marked with logx.Save are also written to the
// error_log table, so the owner can read them later in the admin panel.
//
// Settings (environment variables):
//
//	LOG_LEVEL   debug | info | warn | error   (default info)
//	LOG_FORMAT  text | json                   (default text, easy to read)
package logx

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Save marks an info line to be kept in the error log too,
// for example: log.Info("server started", logx.Save).
var Save = slog.Bool(saveKey, true)

const saveKey = "save"

// Entry is one row of the error_log table.
type Entry struct {
	At        time.Time
	Level     string // info, warn, error
	Source    string // api or web
	Message   string
	RequestID string
	UserID    string
	Method    string
	Path      string
	Status    int
	Details   map[string]any
	Stack     string
}

// Store writes entries to the database in the background.
// Logging never waits for the database and never makes a request fail.
type Store struct {
	ch      chan Entry
	console *slog.Logger // for the store's own problems (never saved, so no loop)
	dropped atomic.Int64
	started atomic.Bool
	done    chan struct{}
	once    sync.Once
}

// FromEnv reads LOG_LEVEL and LOG_FORMAT.
func FromEnv() (slog.Level, bool) {
	level := slog.LevelInfo
	switch strings.ToLower(os.Getenv("LOG_LEVEL")) {
	case "debug":
		level = slog.LevelDebug
	case "warn":
		level = slog.LevelWarn
	case "error":
		level = slog.LevelError
	}
	return level, strings.ToLower(os.Getenv("LOG_FORMAT")) == "json"
}

// New makes the logger. Entries wait in memory until Start gives the store a database.
func New(w io.Writer, level slog.Level, asJSON bool) (*slog.Logger, *Store) {
	opts := &slog.HandlerOptions{
		Level: level,
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == saveKey {
				return slog.Attr{} // only a marker, not shown
			}
			return a
		},
	}
	var console slog.Handler = slog.NewTextHandler(w, opts)
	if asJSON {
		console = slog.NewJSONHandler(w, opts)
	}
	store := &Store{ch: make(chan Entry, 1000), console: slog.New(console), done: make(chan struct{})}
	return slog.New(&teeHandler{next: console, store: store}), store
}

// Start begins writing to the database, and once a day deletes entries older than 90 days.
func (s *Store) Start(ctx context.Context, db *sql.DB) {
	if !s.started.CompareAndSwap(false, true) {
		return
	}
	go func() {
		defer close(s.done)
		cleanup := time.NewTicker(24 * time.Hour)
		defer cleanup.Stop()
		s.deleteOld(db)
		for {
			select {
			case e, ok := <-s.ch:
				if !ok {
					return
				}
				s.write(db, e)
			case <-cleanup.C:
				s.deleteOld(db)
			}
		}
	}()
}

// Close writes what is still waiting (up to the timeout). Call it before closing the database.
func (s *Store) Close(timeout time.Duration) {
	s.once.Do(func() { close(s.ch) })
	if !s.started.Load() {
		return
	}
	select {
	case <-s.done:
	case <-time.After(timeout):
	}
	if n := s.dropped.Load(); n > 0 {
		s.console.Warn("some log entries were not saved (too many at once)", "count", n)
	}
}

// Add queues an entry. If the queue is full the entry is skipped (it is still on the console).
func (s *Store) Add(e Entry) {
	defer func() { recover() }() //nolint:errcheck // channel closed during shutdown
	select {
	case s.ch <- e:
	default:
		s.dropped.Add(1)
	}
}

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func (s *Store) write(db *sql.DB, e Entry) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	details, err := json.Marshal(e.Details)
	if err != nil || e.Details == nil {
		details = []byte("{}")
	}
	var userID any
	if uuidRe.MatchString(e.UserID) {
		userID = e.UserID
	}
	var status any
	if e.Status > 0 {
		status = e.Status
	}
	_, err = db.ExecContext(ctx, `
		INSERT INTO error_log (at, level, source, message, request_id, user_id, method, path, status, details, stack)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)`,
		e.At, e.Level, e.Source, cut(e.Message, 2000), cut(e.RequestID, 64), userID,
		cut(e.Method, 10), cut(e.Path, 500), status, string(details), cut(e.Stack, 20000))
	if err != nil {
		s.console.Error("cannot save log entry", "err", err, "message", e.Message)
	}
}

func (s *Store) deleteOld(db *sql.DB) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if _, err := db.ExecContext(ctx, `DELETE FROM error_log WHERE at < now() - interval '90 days'`); err != nil {
		s.console.Error("cannot delete old log entries", "err", err)
	}
}

func cut(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}

// teeHandler prints every line and saves the important ones.
type teeHandler struct {
	next  slog.Handler
	store *Store
	attrs []slog.Attr
}

func (h *teeHandler) Enabled(ctx context.Context, l slog.Level) bool { return h.next.Enabled(ctx, l) }

func (h *teeHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return &teeHandler{next: h.next.WithAttrs(attrs), store: h.store, attrs: append(append([]slog.Attr{}, h.attrs...), attrs...)}
}

func (h *teeHandler) WithGroup(name string) slog.Handler {
	return &teeHandler{next: h.next.WithGroup(name), store: h.store, attrs: h.attrs}
}

func (h *teeHandler) Handle(ctx context.Context, r slog.Record) error {
	err := h.next.Handle(ctx, r)
	save := r.Level >= slog.LevelWarn
	e := Entry{At: r.Time, Message: r.Message, Source: "api", Details: map[string]any{}}
	switch {
	case r.Level >= slog.LevelError:
		e.Level = "error"
	case r.Level >= slog.LevelWarn:
		e.Level = "warn"
	default:
		e.Level = "info"
	}
	collect := func(a slog.Attr) bool {
		v := a.Value.Resolve()
		switch a.Key {
		case saveKey:
			save = save || v.Bool()
		case "request_id":
			e.RequestID = v.String()
		case "user_id":
			e.UserID = v.String()
		case "method":
			e.Method = v.String()
		case "path":
			e.Path = v.String()
		case "status":
			e.Status = int(v.Int64())
		case "stack":
			e.Stack = v.String()
		case "source":
			e.Source = v.String()
		case "":
		default:
			e.Details[a.Key] = plain(v)
		}
		return true
	}
	for _, a := range h.attrs {
		collect(a)
	}
	r.Attrs(collect)
	if save {
		h.store.Add(e)
	}
	return err
}

// plain turns a log value into something JSON can hold.
func plain(v slog.Value) any {
	switch v.Kind() {
	case slog.KindString:
		return v.String()
	case slog.KindInt64:
		return v.Int64()
	case slog.KindUint64:
		return v.Uint64()
	case slog.KindFloat64:
		return v.Float64()
	case slog.KindBool:
		return v.Bool()
	case slog.KindDuration:
		return v.Duration().String()
	case slog.KindTime:
		return v.Time().Format(time.RFC3339)
	case slog.KindGroup:
		m := map[string]any{}
		for _, a := range v.Group() {
			m[a.Key] = plain(a.Value.Resolve())
		}
		return m
	default:
		if e, ok := v.Any().(error); ok {
			return e.Error()
		}
		return fmt.Sprint(v.Any())
	}
}

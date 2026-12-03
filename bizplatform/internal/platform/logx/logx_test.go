package logx

import (
	"bytes"
	"errors"
	"log/slog"
	"strings"
	"testing"
)

func TestSavesOnlyImportantLines(t *testing.T) {
	var out bytes.Buffer
	log, store := New(&out, slog.LevelInfo, false)

	log.Info("request", "path", "/x")                           // not saved
	log.Info("server started", "url", "http://localhost", Save) // saved
	log.Warn("slow request", "path", "/slow", "duration_ms", 2500)
	log.With("request_id", "abc").Error("request failed", "err", errors.New("boom"),
		"method", "GET", "path", "/api/v1/users", "status", 500, "user_id", "u1")

	var got []Entry
	for len(store.ch) > 0 {
		got = append(got, <-store.ch)
	}
	if len(got) != 3 {
		t.Fatalf("want 3 saved, got %d: %+v", len(got), got)
	}
	if got[0].Level != "info" || got[0].Message != "server started" || got[0].Details["url"] != "http://localhost" {
		t.Errorf("startup entry wrong: %+v", got[0])
	}
	if got[1].Level != "warn" || got[1].Path != "/slow" {
		t.Errorf("warn entry wrong: %+v", got[1])
	}
	e := got[2]
	if e.Level != "error" || e.RequestID != "abc" || e.Status != 500 || e.Method != "GET" ||
		e.Details["err"] != "boom" || e.UserID != "u1" || e.Source != "api" {
		t.Errorf("error entry wrong: %+v", e)
	}
	if strings.Contains(out.String(), "save=") {
		t.Error("the save marker must not be printed")
	}
	if !strings.Contains(out.String(), "msg=request") {
		t.Error("normal lines must still be printed")
	}
}

func TestFullQueueNeverBlocks(t *testing.T) {
	log, store := New(&bytes.Buffer{}, slog.LevelInfo, false)
	for i := 0; i < 1500; i++ {
		log.Error("x")
	}
	if store.dropped.Load() != 500 {
		t.Fatalf("want 500 dropped, got %d", store.dropped.Load())
	}
	store.Close(0)
	log.Error("after close") // must not panic
}

// The server: one Go program with all modules inside (modular monolith).
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"syscall"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // PostgreSQL driver, registered as "pgx"

	"bizplatform/internal/audit"
	"bizplatform/internal/auth"
	"bizplatform/internal/china"
	"bizplatform/internal/dashboard"
	"bizplatform/internal/logs"
	"bizplatform/internal/money"
	"bizplatform/internal/platform/config"
	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/logx"
	"bizplatform/internal/platform/security"
	"bizplatform/internal/product"
	"bizplatform/internal/returns"
	"bizplatform/internal/sales"
	"bizplatform/internal/services"
	"bizplatform/internal/settings"
	"bizplatform/migrations"
)

// version is set when building: go build -ldflags "-X main.version=1.2.0"
var version = "dev"

func main() {
	started := time.Now()
	level, asJSON := logx.FromEnv()
	log, store := logx.New(os.Stdout, level, asJSON)
	slog.SetDefault(log)

	log.Info("starting BizPlatform API", "version", version, "go", runtime.Version(), "pid", os.Getpid())
	if err := run(log, store, started); err != nil {
		log.Error("server could not start", "err", err)
		store.Close(2 * time.Second)
		os.Exit(1)
	}
}

func run(log *slog.Logger, store *logx.Store, started time.Time) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log.Info("settings loaded",
		"port", cfg.Port,
		"database", cfg.SafeDatabaseURL(),
		"cors_origin", cfg.CORSOrigin,
		"login_token", cfg.AccessTTL.String(),
		"website_error_logging", cfg.LogKey != "")

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	database, err := connect(ctx, log, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer database.Close()
	applied, total, err := db.Migrate(ctx, database.DB, migrations.FS, log)
	if err != nil {
		return err
	}
	// Only now: the error_log table is made by a migration. Lines logged before this wait in the queue.
	store.Start(ctx, database.DB)
	defer store.Close(5 * time.Second) // runs before database.Close (defers run last-in, first-out)
	log.Info("database is up to date", "new_migrations", applied, "migrations", total)

	for _, w := range cfg.Warnings() {
		log.Warn("setting needs attention", "problem", w)
	}

	tokens := security.NewTokens(cfg.JWTSecret)
	requireAuth := security.RequireAuth(tokens)

	settingsRepo := settings.NewRepo(database)
	authSvc := auth.NewService(auth.NewRepo(database), settingsRepo, tokens, cfg.AccessTTL, cfg.RefreshTTL)
	if err := authSvc.BootstrapOwner(ctx, cfg.AdminEmail, cfg.AdminPassword); err != nil {
		return err
	}

	// Every module adds its own routes here.
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := database.PingContext(r.Context()); err != nil {
			http.Error(w, "database down", http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte("ok")) //nolint:errcheck
	})
	auth.NewHandler(authSvc).Routes(mux, requireAuth)
	product.NewHandler(product.NewRepo(database)).Routes(mux, requireAuth)
	audit.NewHandler(database).Routes(mux, requireAuth)
	settings.NewHandler(settingsRepo).Routes(mux, requireAuth)
	dashboard.NewHandler(database).Routes(mux, requireAuth)
	china.NewHandler(database).Routes(mux, requireAuth)
	sales.NewHandler(database).Routes(mux, requireAuth)
	money.NewHandler(database).Routes(mux, requireAuth)
	returns.NewHandler(database).Routes(mux, requireAuth)
	services.NewHandler(database).Routes(mux, requireAuth)
	logs.NewHandler(database, store, cfg.LogKey).Routes(mux, requireAuth)

	handler := httpx.Chain(mux,
		httpx.RequestID,
		httpx.Logger(log),
		httpx.Recover(log),
		httpx.CORS(cfg.CORSOrigin),
	)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
		ErrorLog:          slog.NewLogLogger(log.Handler(), slog.LevelWarn),
	}

	// Stop cleanly on Ctrl+C or "docker stop": finish requests in progress first.
	go func() {
		<-ctx.Done()
		log.Info("stopping server (finishing open requests)")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Warn("some requests were cut off while stopping", "err", err)
		}
	}()

	log.Info("server started",
		"url", "http://localhost:"+cfg.Port,
		"version", version,
		"startup_ms", time.Since(started).Milliseconds(),
		logx.Save)

	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err // for example: the port is already in use
	}
	log.Info("server stopped", "ran_for", time.Since(started).Round(time.Second).String(), logx.Save)
	return nil
}

// connect waits for the database (it may still be starting in Docker): 10 tries, 2 seconds apart.
func connect(ctx context.Context, log *slog.Logger, url string) (*db.DB, error) {
	var lastErr error
	for try := 1; try <= 10; try++ {
		start := time.Now()
		database, err := db.Open(ctx, "pgx", url)
		if err == nil {
			var serverVersion string
			_ = database.QueryRowContext(ctx, `SHOW server_version`).Scan(&serverVersion)
			log.Info("database connected", "postgres", serverVersion, "took_ms", time.Since(start).Milliseconds())
			return database, nil
		}
		lastErr = err
		log.Info("database not ready yet, trying again", "try", try, "of", 10, "err", err)
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
	return nil, errors.New("cannot reach the database after 10 tries: " + lastErr.Error() +
		". Is PostgreSQL running? (docker compose up)")
}

// The server: one Go program with all modules inside (modular monolith).
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // PostgreSQL driver, registered as "pgx"

	"bizplatform/internal/audit"
	"bizplatform/internal/auth"
	"bizplatform/internal/dashboard"
	"bizplatform/internal/platform/config"
	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
	"bizplatform/internal/product"
	"bizplatform/internal/settings"
	"bizplatform/migrations"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(log)
	if err := run(log); err != nil {
		log.Error("server stopped", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	database, err := db.Open(ctx, "pgx", cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer database.Close()

	if err := db.Migrate(ctx, database.DB, migrations.FS, log); err != nil {
		return err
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
	}

	// Stop cleanly on Ctrl+C or "docker stop": finish requests in progress first.
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		srv.Shutdown(shutdownCtx) //nolint:errcheck
	}()

	log.Info("listening", "port", cfg.Port)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

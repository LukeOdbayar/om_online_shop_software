package db

import (
	"context"
	"database/sql"
	"fmt"
	"io/fs"
	"log/slog"
	"sort"
)

// Migrate runs every *.sql file in fsys that has not run yet, in file-name order.
// It returns how many files ran now and how many there are in total.
// Each file runs in its own transaction. Never edit a file after it has run:
// add a new numbered file instead (0004_..., 0005_...).
func Migrate(ctx context.Context, sqlDB *sql.DB, fsys fs.FS, log *slog.Logger) (applied, total int, err error) {
	conn, err := sqlDB.Conn(ctx)
	if err != nil {
		return 0, 0, err
	}
	defer conn.Close()

	// Only one server instance migrates at a time.
	if _, err := conn.ExecContext(ctx, `SELECT pg_advisory_lock(727272)`); err != nil {
		return 0, 0, err
	}
	defer conn.ExecContext(context.Background(), `SELECT pg_advisory_unlock(727272)`) //nolint:errcheck

	if _, err := conn.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		version    text PRIMARY KEY,
		applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return 0, 0, err
	}

	names, err := fs.Glob(fsys, "*.sql")
	if err != nil {
		return 0, 0, err
	}
	sort.Strings(names)

	for _, name := range names {
		var done bool
		if err := conn.QueryRowContext(ctx,
			`SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1)`, name).Scan(&done); err != nil {
			return applied, len(names), err
		}
		if done {
			continue
		}

		body, err := fs.ReadFile(fsys, name)
		if err != nil {
			return applied, len(names), err
		}
		tx, err := conn.BeginTx(ctx, nil)
		if err != nil {
			return applied, len(names), err
		}
		if _, err := tx.ExecContext(ctx, string(body)); err != nil {
			tx.Rollback() //nolint:errcheck
			return applied, len(names), fmt.Errorf("migration %s failed: %w", name, err)
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO schema_migrations (version) VALUES ($1)`, name); err != nil {
			tx.Rollback() //nolint:errcheck
			return applied, len(names), err
		}
		if err := tx.Commit(); err != nil {
			return applied, len(names), err
		}
		applied++
		log.Info("migration applied", "file", name)
	}
	return applied, len(names), nil
}

// Package db opens the PostgreSQL connection pool and runs write transactions.
package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// PostgreSQL error codes we react to.
const (
	UniqueViolation     = "23505"
	ForeignKeyViolation = "23503"
	CheckViolation      = "23514"
)

type DB struct{ *sql.DB }

// Open creates the connection pool. driver is "pgx" (registered in cmd/server).
func Open(ctx context.Context, driver, url string) (*DB, error) {
	sqlDB, err := sql.Open(driver, url)
	if err != nil {
		return nil, err
	}
	sqlDB.SetMaxOpenConns(25)
	sqlDB.SetMaxIdleConns(25)
	sqlDB.SetConnMaxLifetime(30 * time.Minute)

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := sqlDB.PingContext(pingCtx); err != nil {
		sqlDB.Close()
		return nil, fmt.Errorf("cannot reach database: %w", err)
	}
	return &DB{sqlDB}, nil
}

// Tx runs fn inside one transaction. It first tells PostgreSQL who is making
// the change, so the triggers can fill created_by, updated_by and the audit log.
func (d *DB) Tx(ctx context.Context, userID string, fn func(*sql.Tx) error) error {
	tx, err := d.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // no-op after Commit

	if userID != "" {
		if _, err := tx.ExecContext(ctx, `SELECT set_config('app.user_id', $1, true)`, userID); err != nil {
			return err
		}
	}
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// SQLState returns the PostgreSQL error code of err, or "" if there is none.
func SQLState(err error) string {
	var pgErr interface{ SQLState() string }
	if errors.As(err, &pgErr) {
		return pgErr.SQLState()
	}
	return ""
}

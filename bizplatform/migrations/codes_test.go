package migrations

import (
	"context"
	"database/sql"
	"os"
	"strings"
	"testing"

	_ "github.com/jackc/pgx/v5/stdlib"
)

// Codes above 999 must keep every digit. Needs a database where all migrations have run:
//
//	TEST_DATABASE_URL=postgres://... go test ./migrations
//
// It changes nothing there: it counts with its own temporary sequence.
func TestCodesKeepAllDigits(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	pool, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	conn, err := pool.Conn(ctx) // one connection: a temporary sequence is only seen there
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()

	for _, c := range []struct {
		start int
		want  string
	}{{7, "CO-007"}, {999, "CO-999"}, {1000, "CO-1000"}, {12345, "CO-12345"}} {
		if _, err := conn.ExecContext(ctx, `CREATE TEMP SEQUENCE IF NOT EXISTS test_code_seq`); err != nil {
			t.Fatal(err)
		}
		var got string
		if _, err := conn.ExecContext(ctx, `SELECT setval('pg_temp.test_code_seq', $1, false)`, c.start); err != nil {
			t.Fatal(err)
		}
		if err := conn.QueryRowContext(ctx, `SELECT next_code('CO-', 'pg_temp.test_code_seq', 3)`).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != c.want {
			t.Errorf("number %d gives %s, want %s", c.start, got, c.want)
		}
	}

	for _, table := range []string{"china_stores", "cargo_companies", "china_orders", "product_tests", "customers", "sales", "expenses", "other_income", "jobs", "returns"} {
		var def string
		if err := conn.QueryRowContext(ctx, `
			SELECT column_default FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'code'`, table).Scan(&def); err != nil {
			t.Fatal(table, err)
		}
		if !strings.HasPrefix(def, "next_code(") {
			t.Errorf("%s.code does not use next_code: %s", table, def)
		}
	}
}

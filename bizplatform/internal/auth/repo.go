// Package auth is the auth module: login, tokens, users and roles.
package auth

import (
	"context"
	"database/sql"
	"slices"
	"strings"
	"time"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

type User struct {
	ID           string    `json:"id"`
	Email        string    `json:"email"`
	FullName     string    `json:"full_name"`
	IsActive     bool      `json:"is_active"`
	Roles        []string  `json:"roles"`
	CreatedAt    time.Time `json:"created_at"`
	passwordHash string
}

type NewUser struct {
	Email    string   `json:"email"`
	FullName string   `json:"full_name"`
	Password string   `json:"password"`
	Roles    []string `json:"roles"`
}

type Repo struct{ db *db.DB }

func NewRepo(d *db.DB) *Repo { return &Repo{db: d} }

const userCols = `u.id, u.email, u.full_name, u.is_active, u.password_hash, u.created_at,
	COALESCE((SELECT string_agg(r.code, ',' ORDER BY r.code)
	          FROM user_roles ur JOIN roles r ON r.id = ur.role_id
	          WHERE ur.user_id = u.id), '')`

func scanUser(row interface{ Scan(...any) error }) (User, error) {
	var u User
	var roles string
	if err := row.Scan(&u.ID, &u.Email, &u.FullName, &u.IsActive, &u.passwordHash, &u.CreatedAt, &roles); err != nil {
		return User{}, err
	}
	u.Roles = []string{}
	if roles != "" {
		u.Roles = strings.Split(roles, ",")
	}
	return u, nil
}

func (r *Repo) userByEmail(ctx context.Context, email string) (User, error) {
	return scanUser(r.db.QueryRowContext(ctx,
		`SELECT `+userCols+` FROM users u WHERE lower(u.email) = lower($1) AND u.deleted_at IS NULL`, email))
}

func (r *Repo) userByID(ctx context.Context, id string) (User, error) {
	return scanUser(r.db.QueryRowContext(ctx,
		`SELECT `+userCols+` FROM users u WHERE u.id = $1 AND u.deleted_at IS NULL`, id))
}

func (r *Repo) listUsers(ctx context.Context) ([]User, error) {
	rows, err := r.db.QueryContext(ctx,
		`SELECT `+userCols+` FROM users u WHERE u.deleted_at IS NULL ORDER BY u.created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	users := []User{}
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func (r *Repo) countUsers(ctx context.Context) (int, error) {
	var n int
	err := r.db.QueryRowContext(ctx, `SELECT count(*) FROM users WHERE deleted_at IS NULL`).Scan(&n)
	return n, err
}

// permissions returns every permission the user has through their roles.
func (r *Repo) permissions(ctx context.Context, userID string) ([]string, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT DISTINCT rp.permission_code
		FROM user_roles ur
		JOIN role_permissions rp ON rp.role_id = ur.role_id
		WHERE ur.user_id = $1
		ORDER BY 1`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	perms := []string{}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		perms = append(perms, p)
	}
	return perms, rows.Err()
}

func (r *Repo) createUser(ctx context.Context, actorID string, in NewUser, hash string) (string, error) {
	roles := slices.Clone(in.Roles)
	slices.Sort(roles)
	roles = slices.Compact(roles)

	var id string
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(ctx,
			`INSERT INTO users (email, full_name, password_hash) VALUES ($1, $2, $3) RETURNING id`,
			in.Email, in.FullName, hash).Scan(&id)
		if db.SQLState(err) == db.UniqueViolation {
			return httpx.Conflict("A user with this email already exists")
		}
		if err != nil {
			return err
		}
		for _, role := range roles {
			res, err := tx.ExecContext(ctx, `
				INSERT INTO user_roles (user_id, role_id)
				SELECT $1, id FROM roles WHERE code = $2 AND deleted_at IS NULL`, id, role)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n == 0 {
				return httpx.BadRequest("Unknown role: " + role)
			}
		}
		return nil
	})
	return id, err
}

func (r *Repo) saveRefresh(ctx context.Context, userID, hash string, expires time.Time) error {
	_, err := r.db.ExecContext(ctx,
		`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
		userID, hash, expires)
	return err
}

// useRefresh marks a refresh token as used and returns its user.
// Each refresh token works once (rotation).
func (r *Repo) useRefresh(ctx context.Context, hash string) (string, error) {
	var userID string
	err := r.db.QueryRowContext(ctx, `
		UPDATE refresh_tokens SET revoked_at = now()
		WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
		RETURNING user_id`, hash).Scan(&userID)
	return userID, err
}

func (r *Repo) revokeRefresh(ctx context.Context, hash string) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`, hash)
	return err
}

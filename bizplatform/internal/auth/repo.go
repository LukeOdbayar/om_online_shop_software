// Package auth is the auth module: login, tokens, users and roles.
package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

type User struct {
	ID          string     `json:"id"`
	Email       string     `json:"email"`
	FullName    string     `json:"full_name"`
	Phone       string     `json:"phone"`
	IsActive    bool       `json:"is_active"`
	Roles       []string   `json:"roles"`
	LastLoginAt *time.Time `json:"last_login_at"`
	CreatedAt   time.Time  `json:"created_at"`

	passwordHash string
}

type NewUser struct {
	Email    string   `json:"email"`
	FullName string   `json:"full_name"`
	Phone    string   `json:"phone"`
	Password string   `json:"password"` // empty → the server makes one
	Roles    []string `json:"roles"`
}

// UserChanges: only the fields that are sent are changed.
type UserChanges struct {
	Email    *string  `json:"email"`
	FullName *string  `json:"full_name"`
	Phone    *string  `json:"phone"`
	Roles    []string `json:"roles"`
	IsActive *bool    `json:"is_active"`
}

type Repo struct{ db *db.DB }

func NewRepo(d *db.DB) *Repo { return &Repo{db: d} }

const userCols = `u.id, u.email, u.full_name, u.phone, u.is_active, u.password_hash, u.created_at,
	COALESCE((SELECT string_agg(r.code, ',' ORDER BY r.code)
	          FROM user_roles ur JOIN roles r ON r.id = ur.role_id
	          WHERE ur.user_id = u.id AND r.deleted_at IS NULL), ''),
	(SELECT l.last_login_at FROM user_logins l WHERE l.user_id = u.id)`

func scanUser(row interface{ Scan(...any) error }) (User, error) {
	var u User
	var roles string
	var last sql.NullTime
	if err := row.Scan(&u.ID, &u.Email, &u.FullName, &u.Phone, &u.IsActive, &u.passwordHash, &u.CreatedAt, &roles, &last); err != nil {
		return User{}, err
	}
	u.Roles = []string{}
	if roles != "" {
		u.Roles = strings.Split(roles, ",")
	}
	if last.Valid {
		u.LastLoginAt = &last.Time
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

// countOtherActiveOwners counts active owners other than userID.
func (r *Repo) countOtherActiveOwners(ctx context.Context, userID string) (int, error) {
	var n int
	err := r.db.QueryRowContext(ctx, `
		SELECT count(DISTINCT u.id)
		FROM users u
		JOIN user_roles ur ON ur.user_id = u.id
		JOIN roles r ON r.id = ur.role_id
		WHERE r.code = 'owner' AND u.is_active AND u.deleted_at IS NULL AND u.id <> $1`, userID).Scan(&n)
	return n, err
}

// permissions returns every permission the user has through their roles.
// The owner role always has every permission.
func (r *Repo) permissions(ctx context.Context, userID string) ([]string, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT p.code FROM permissions p
		WHERE EXISTS (
		        SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
		        WHERE ur.user_id = $1 AND r.code = 'owner' AND r.deleted_at IS NULL)
		   OR p.code IN (
		        SELECT rp.permission_code
		        FROM user_roles ur
		        JOIN roles r ON r.id = ur.role_id
		        JOIN role_permissions rp ON rp.role_id = r.id
		        WHERE ur.user_id = $1 AND r.deleted_at IS NULL)
		ORDER BY 1`, userID)
	if err != nil {
		return nil, err
	}
	return scanStrings(rows)
}

func scanStrings(rows *sql.Rows) ([]string, error) {
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func cleanRoles(roles []string) []string {
	out := slices.Clone(roles)
	slices.Sort(out)
	return slices.Compact(out)
}

func setUserRoles(ctx context.Context, tx *sql.Tx, userID string, roles []string) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM user_roles WHERE user_id = $1`, userID); err != nil {
		return err
	}
	for _, role := range roles {
		res, err := tx.ExecContext(ctx, `
			INSERT INTO user_roles (user_id, role_id)
			SELECT $1, id FROM roles WHERE code = $2 AND deleted_at IS NULL`, userID, role)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.BadRequest("Unknown role: " + role)
		}
	}
	return nil
}

func (r *Repo) createUser(ctx context.Context, actorID string, in NewUser, hash string) (string, error) {
	var id string
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(ctx,
			`INSERT INTO users (email, full_name, phone, password_hash) VALUES ($1, $2, $3, $4) RETURNING id`,
			in.Email, in.FullName, in.Phone, hash).Scan(&id)
		if db.SQLState(err) == db.UniqueViolation {
			return errEmailTaken
		}
		if err != nil {
			return err
		}
		return setUserRoles(ctx, tx, id, cleanRoles(in.Roles))
	})
	return id, err
}

// updateUser saves the changes. before is the user as it was.
func (r *Repo) updateUser(ctx context.Context, actorID string, before User, ch UserChanges) error {
	return r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		if ch.Email != nil || ch.FullName != nil || ch.Phone != nil || ch.IsActive != nil {
			_, err := tx.ExecContext(ctx, `
				UPDATE users SET
				  email     = COALESCE($2, email),
				  full_name = COALESCE($3, full_name),
				  phone     = COALESCE($4, phone),
				  is_active = COALESCE($5, is_active)
				WHERE id = $1 AND deleted_at IS NULL`,
				before.ID, ch.Email, ch.FullName, ch.Phone, ch.IsActive)
			if db.SQLState(err) == db.UniqueViolation {
				return errEmailTaken
			}
			if err != nil {
				return err
			}
		}

		if ch.Roles != nil && !slices.Equal(cleanRoles(ch.Roles), cleanRoles(before.Roles)) {
			if err := setUserRoles(ctx, tx, before.ID, cleanRoles(ch.Roles)); err != nil {
				return err
			}
			// user_roles has no audit trigger, so write the history row here.
			name := before.FullName
			if ch.FullName != nil {
				name = *ch.FullName
			}
			oldJSON, _ := json.Marshal(map[string]any{"full_name": name, "roles": cleanRoles(before.Roles)})
			newJSON, _ := json.Marshal(map[string]any{"full_name": name, "roles": cleanRoles(ch.Roles)})
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, changed_by)
				VALUES ('users', $1, 'UPDATE', $2::jsonb, $3::jsonb, app_user_id())`,
				before.ID, string(oldJSON), string(newJSON)); err != nil {
				return err
			}
		}

		// Disabled → log them out everywhere.
		if ch.IsActive != nil && !*ch.IsActive {
			if _, err := tx.ExecContext(ctx,
				`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, before.ID); err != nil {
				return err
			}
		}
		return nil
	})
}

// setPassword saves a new password. logOut also ends every session of that user.
func (r *Repo) setPassword(ctx context.Context, actorID, userID, hash string, logOut bool) error {
	return r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx,
			`UPDATE users SET password_hash = $2 WHERE id = $1 AND deleted_at IS NULL`, userID, hash)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("User not found")
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE user_logins SET failures = 0, locked_until = NULL WHERE user_id = $1`, userID); err != nil {
			return err
		}
		if logOut {
			_, err = tx.ExecContext(ctx,
				`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, userID)
		}
		return err
	})
}

// ---- Login tracking ----

func (r *Repo) lockedUntil(ctx context.Context, userID string) (time.Time, error) {
	var t sql.NullTime
	err := r.db.QueryRowContext(ctx, `SELECT locked_until FROM user_logins WHERE user_id = $1`, userID).Scan(&t)
	if errors.Is(err, sql.ErrNoRows) {
		return time.Time{}, nil
	}
	return t.Time, err
}

// loginFailed counts a wrong password. With lockout on, the 5th one
// blocks the account for 15 minutes.
func (r *Repo) loginFailed(ctx context.Context, userID string, lockout bool) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO user_logins AS l (user_id, failures) VALUES ($1, 1)
		ON CONFLICT (user_id) DO UPDATE SET
		  failures     = CASE WHEN $2 AND l.failures + 1 >= 5 THEN 0 ELSE l.failures + 1 END,
		  locked_until = CASE WHEN $2 AND l.failures + 1 >= 5 THEN now() + interval '15 minutes' ELSE l.locked_until END`,
		userID, lockout)
	return err
}

// loginOK resets the wrong-password count and writes "logged in" to the history.
func (r *Repo) loginOK(ctx context.Context, userID string) error {
	return r.db.Tx(ctx, "", func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO user_logins (user_id, failures, last_login_at) VALUES ($1, 0, now())
			ON CONFLICT (user_id) DO UPDATE SET failures = 0, locked_until = NULL, last_login_at = now()`,
			userID); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO audit_log (table_name, record_id, action, changed_by)
			VALUES ('users', $1, 'LOGIN', $1)`, userID)
		return err
	})
}

// ---- Refresh tokens ----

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

// revokeOthers logs out everyone except keepUserID. Returns how many sessions ended.
func (r *Repo) revokeOthers(ctx context.Context, keepUserID string) (int64, error) {
	res, err := r.db.ExecContext(ctx,
		`UPDATE refresh_tokens SET revoked_at = now() WHERE revoked_at IS NULL AND user_id <> $1`, keepUserID)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

package auth

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"strings"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

// Role is a job, like Seller. Its permissions say what people in that job may do.
type Role struct {
	ID          string   `json:"id"`
	Code        string   `json:"code"`
	Name        string   `json:"name"`
	IsSystem    bool     `json:"is_system"` // the owner role: always every permission
	People      int      `json:"people"`
	Permissions []string `json:"permissions"`
}

const ownerRole = "owner"

func (r *Repo) listRoles(ctx context.Context) ([]Role, error) {
	all, err := r.allPermissionCodes(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT r.id, r.code, r.name,
		  (SELECT count(*) FROM user_roles ur JOIN users u ON u.id = ur.user_id
		   WHERE ur.role_id = r.id AND u.deleted_at IS NULL),
		  COALESCE((SELECT string_agg(rp.permission_code, ',' ORDER BY rp.permission_code)
		            FROM role_permissions rp WHERE rp.role_id = r.id), '')
		FROM roles r
		WHERE r.deleted_at IS NULL
		ORDER BY (r.code = 'owner') DESC, r.created_at, r.name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	roles := []Role{}
	for rows.Next() {
		var ro Role
		var perms string
		if err := rows.Scan(&ro.ID, &ro.Code, &ro.Name, &ro.People, &perms); err != nil {
			return nil, err
		}
		ro.Permissions = []string{}
		if perms != "" {
			ro.Permissions = strings.Split(perms, ",")
		}
		if ro.Code == ownerRole {
			ro.IsSystem = true
			ro.Permissions = all
		}
		roles = append(roles, ro)
	}
	return roles, rows.Err()
}

func (r *Repo) roleByID(ctx context.Context, id string) (Role, error) {
	roles, err := r.listRoles(ctx)
	if err != nil {
		return Role{}, err
	}
	for _, ro := range roles {
		if ro.ID == id {
			return ro, nil
		}
	}
	return Role{}, httpx.NotFound("Role not found")
}

func (r *Repo) allPermissionCodes(ctx context.Context) ([]string, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT code FROM permissions ORDER BY code`)
	if err != nil {
		return nil, err
	}
	return scanStrings(rows)
}

func (r *Repo) createRole(ctx context.Context, actorID, name string, copyPerms []string) (string, error) {
	b := make([]byte, 4)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	code := "custom_" + hex.EncodeToString(b)

	var id string
	err := r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		var exists bool
		if err := tx.QueryRowContext(ctx,
			`SELECT EXISTS (SELECT 1 FROM roles WHERE lower(name) = lower($1) AND deleted_at IS NULL)`, name).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return errRoleExists
		}
		if err := tx.QueryRowContext(ctx,
			`INSERT INTO roles (code, name) VALUES ($1, $2) RETURNING id`, code, name).Scan(&id); err != nil {
			return err
		}
		return insertRolePermissions(ctx, tx, id, copyPerms)
	})
	return id, err
}

func insertRolePermissions(ctx context.Context, tx *sql.Tx, roleID string, perms []string) error {
	for _, p := range cleanRoles(perms) {
		_, err := tx.ExecContext(ctx,
			`INSERT INTO role_permissions (role_id, permission_code) VALUES ($1, $2)`, roleID, p)
		if db.SQLState(err) == db.ForeignKeyViolation {
			return httpx.BadRequest("Unknown permission: " + p)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// setRolePermissions replaces the role's permissions and writes the history row
// (role_permissions has no audit trigger of its own).
func (r *Repo) setRolePermissions(ctx context.Context, actorID string, role Role, perms []string) error {
	return r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM role_permissions WHERE role_id = $1`, role.ID); err != nil {
			return err
		}
		if err := insertRolePermissions(ctx, tx, role.ID, perms); err != nil {
			return err
		}
		oldJSON, _ := json.Marshal(map[string]any{"name": role.Name, "code": role.Code, "permissions": cleanRoles(role.Permissions)})
		newJSON, _ := json.Marshal(map[string]any{"name": role.Name, "code": role.Code, "permissions": cleanRoles(perms)})
		_, err := tx.ExecContext(ctx, `
			INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, changed_by)
			VALUES ('roles', $1, 'UPDATE', $2::jsonb, $3::jsonb, app_user_id())`,
			role.ID, string(oldJSON), string(newJSON))
		return err
	})
}

func (r *Repo) deleteRole(ctx context.Context, actorID, roleID string) error {
	return r.db.Tx(ctx, actorID, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `UPDATE roles SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL`, roleID)
		return err
	})
}

// ---- Service ----

func (s *Service) ListRoles(ctx context.Context) ([]Role, error) { return s.repo.listRoles(ctx) }

func (s *Service) CreateRole(ctx context.Context, actorID, name, copyFrom string) (Role, error) {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 60 {
		return Role{}, httpx.BadRequest("Enter a role name (up to 60 characters)")
	}
	var perms []string
	if copyFrom != "" {
		src, err := s.repo.roleByID(ctx, copyFrom)
		if err != nil {
			return Role{}, err
		}
		perms = src.Permissions
	}
	id, err := s.repo.createRole(ctx, actorID, name, perms)
	if err != nil {
		return Role{}, err
	}
	return s.repo.roleByID(ctx, id)
}

func (s *Service) SetRolePermissions(ctx context.Context, actorID, roleID string, perms []string) (Role, error) {
	role, err := s.repo.roleByID(ctx, roleID)
	if err != nil {
		return Role{}, err
	}
	if role.IsSystem {
		return Role{}, errSystemRole
	}
	if perms == nil {
		perms = []string{}
	}
	if err := s.repo.setRolePermissions(ctx, actorID, role, perms); err != nil {
		return Role{}, err
	}
	return s.repo.roleByID(ctx, roleID)
}

func (s *Service) DeleteRole(ctx context.Context, actorID, roleID string) error {
	role, err := s.repo.roleByID(ctx, roleID)
	if err != nil {
		return err
	}
	switch {
	case role.IsSystem:
		return errSystemRole
	case role.People > 0:
		return errRoleInUse
	}
	return s.repo.deleteRole(ctx, actorID, roleID)
}

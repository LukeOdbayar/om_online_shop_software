-- Users, roles and permissions (RBAC).

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text        NOT NULL,
  full_name     text        NOT NULL,
  password_hash text        NOT NULL,
  is_active     boolean     NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_by    uuid,
  deleted_at    timestamptz,
  version       int         NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email)) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('users');

CREATE TABLE roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text        NOT NULL UNIQUE,      -- owner, technician, accountant
  name        text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid,
  updated_by  uuid,
  deleted_at  timestamptz,
  version     int         NOT NULL DEFAULT 1
);
SELECT add_standard_triggers('roles');

CREATE TABLE permissions (
  code        text PRIMARY KEY,                 -- "products:write"
  description text NOT NULL
);

CREATE TABLE role_permissions (
  role_id         uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_code text NOT NULL REFERENCES permissions(code) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_code)
);

CREATE TABLE user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

-- Only a SHA-256 hash of each refresh token is stored, never the token itself.
CREATE TABLE refresh_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text        NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

-- Starting permissions and roles. Add more in new migration files.
INSERT INTO permissions (code, description) VALUES
  ('users:read',     'See users'),
  ('users:write',    'Create and change users'),
  ('products:read',  'See products and categories'),
  ('products:write', 'Create and change products and categories'),
  ('audit:read',     'See change history');

INSERT INTO roles (code, name) VALUES
  ('owner',      'Owner'),
  ('technician', 'Technician'),
  ('accountant', 'Accountant');

-- Owner gets everything.
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN permissions p WHERE r.code = 'owner';

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p FROM roles r CROSS JOIN unnest(ARRAY['products:read']) AS p
WHERE r.code = 'technician';

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p FROM roles r CROSS JOIN unnest(ARRAY['products:read', 'audit:read']) AS p
WHERE r.code = 'accountant';

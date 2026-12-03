-- Admin panel: phone numbers, login tracking, more permissions,
-- the Seller role and company settings.

ALTER TABLE users ADD COLUMN phone text NOT NULL DEFAULT '';

-- Wrong passwords and last login are kept here, not in "users",
-- so they don't fill the change history.
CREATE TABLE user_logins (
  user_id       uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  failures      int  NOT NULL DEFAULT 0,
  locked_until  timestamptz,
  last_login_at timestamptz
);

-- Faster Activity log filters.
CREATE INDEX audit_log_changed_at_idx ON audit_log (changed_at DESC);
CREATE INDEX audit_log_changed_by_idx ON audit_log (changed_by, id DESC);

-- One permission per area and action: <area>:read | :write | :delete
INSERT INTO permissions (code, description) VALUES
  ('dashboard:read',   'See the dashboard numbers'),
  ('products:delete',  'Delete products'),
  ('orders:read',      'See China orders'),
  ('orders:write',     'Add and change China orders'),
  ('orders:delete',    'Delete China orders'),
  ('sales:read',       'See sales and invoices'),
  ('sales:write',      'Add and change sales and invoices'),
  ('sales:delete',     'Delete sales and invoices'),
  ('customers:read',   'See customers'),
  ('customers:write',  'Add and change customers'),
  ('customers:delete', 'Delete customers'),
  ('services:read',    'See services and repairs'),
  ('services:write',   'Add and change services and repairs'),
  ('services:delete',  'Delete services and repairs'),
  ('expenses:read',    'See expenses'),
  ('expenses:write',   'Add and change expenses'),
  ('expenses:delete',  'Delete expenses'),
  ('reports:read',     'See reports and profit'),
  ('roles:read',       'See roles and permissions'),
  ('roles:write',      'Change roles and permissions'),
  ('settings:read',    'See company settings'),
  ('settings:write',   'Change company settings')
ON CONFLICT (code) DO NOTHING;

-- The owner keeps rows for every permission too (the app also treats
-- the owner role as "has everything", so new permissions never lock it out).
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN permissions p WHERE r.code = 'owner'
ON CONFLICT DO NOTHING;

INSERT INTO roles (code, name) VALUES ('seller', 'Seller') ON CONFLICT (code) DO NOTHING;

-- Starting permissions. The owner can change them on the Roles page.
DELETE FROM role_permissions
WHERE role_id IN (SELECT id FROM roles WHERE code IN ('accountant', 'technician', 'seller'));

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p
FROM roles r
CROSS JOIN LATERAL unnest(CASE r.code
  WHEN 'accountant' THEN ARRAY['dashboard:read', 'products:read', 'orders:read', 'orders:write',
                               'sales:read', 'sales:write', 'customers:read', 'customers:write',
                               'services:read', 'expenses:read', 'expenses:write', 'expenses:delete',
                               'reports:read', 'audit:read', 'settings:read']
  WHEN 'technician' THEN ARRAY['products:read', 'customers:read', 'services:read', 'services:write']
  WHEN 'seller'     THEN ARRAY['products:read', 'sales:read', 'sales:write', 'customers:read',
                               'customers:write', 'services:read', 'services:write']
END) AS p
WHERE r.code IN ('accountant', 'technician', 'seller');

-- Company details and login safety. Always exactly one row.
CREATE TABLE company_settings (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name        text    NOT NULL DEFAULT '',
  register_number     text    NOT NULL DEFAULT '',
  phone               text    NOT NULL DEFAULT '',
  email               text    NOT NULL DEFAULT '',
  address             text    NOT NULL DEFAULT '',
  bank_name           text    NOT NULL DEFAULT '',
  bank_account        text    NOT NULL DEFAULT '',
  vat_payer           boolean NOT NULL DEFAULT false,
  idle_minutes        int     NOT NULL DEFAULT 60 CHECK (idle_minutes IN (15, 60, 480)),
  keep_days           int     NOT NULL DEFAULT 30 CHECK (keep_days IN (7, 30, 90)),
  min_password_length int     NOT NULL DEFAULT 10 CHECK (min_password_length IN (8, 10, 12)),
  lockout             boolean NOT NULL DEFAULT true,
  fast_login          boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid,
  updated_by          uuid,
  deleted_at          timestamptz,
  version             int NOT NULL DEFAULT 1
);
SELECT add_standard_triggers('company_settings');
INSERT INTO company_settings DEFAULT VALUES;

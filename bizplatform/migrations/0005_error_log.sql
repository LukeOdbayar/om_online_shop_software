-- Error log: API and website errors, warnings, and server start/stop.
-- Written by the logger in the background. Entries older than 90 days are deleted.
CREATE TABLE error_log (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  level      text NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  source     text NOT NULL DEFAULT 'api', -- api or web
  message    text NOT NULL,
  request_id text NOT NULL DEFAULT '',
  user_id    uuid,                         -- no foreign key: saving a log must never fail
  method     text NOT NULL DEFAULT '',
  path       text NOT NULL DEFAULT '',
  status     int,
  details    jsonb NOT NULL DEFAULT '{}',
  stack      text NOT NULL DEFAULT ''
);

CREATE INDEX error_log_at_idx    ON error_log (at DESC);
CREATE INDEX error_log_level_idx ON error_log (level, id DESC);

INSERT INTO permissions (code, description) VALUES ('logs:read', 'See the error log')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_code)
SELECT id, 'logs:read' FROM roles WHERE code = 'owner'
ON CONFLICT DO NOTHING;

-- Shared helpers used by every table.
--
-- Who is making a change: the app runs
--   SELECT set_config('app.user_id', '<user uuid>', true)
-- at the start of each write transaction. The triggers below read it.

CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$ LANGUAGE sql STABLE;

-- Fills created_at / created_by / updated_at / updated_by / version.
-- The app never sets these columns itself.
CREATE OR REPLACE FUNCTION set_row_meta() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.created_by := app_user_id();
    NEW.version    := 1;
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.version    := OLD.version + 1;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := app_user_id();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Change history: one row for every insert, update and delete.
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  table_name  text        NOT NULL,
  record_id   uuid        NOT NULL,
  action      text        NOT NULL,          -- INSERT, UPDATE, DELETE
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid,
  changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_record_idx ON audit_log (table_name, record_id, id DESC);

CREATE OR REPLACE FUNCTION audit_row() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO audit_log (table_name, record_id, action, old_data, changed_by)
    VALUES (TG_TABLE_NAME, OLD.id, TG_OP, to_jsonb(OLD) - 'password_hash', app_user_id());
    RETURN OLD;
  END IF;

  INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    TG_TABLE_NAME, NEW.id, TG_OP,
    CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) - 'password_hash' END,
    to_jsonb(NEW) - 'password_hash',
    app_user_id()
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Call this once for every new table:  SELECT add_standard_triggers('my_table');
CREATE OR REPLACE FUNCTION add_standard_triggers(tbl regclass) RETURNS void AS $$
BEGIN
  EXECUTE format('CREATE TRIGGER trg_meta BEFORE INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION set_row_meta()', tbl);
  EXECUTE format('CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION audit_row()', tbl);
END;
$$ LANGUAGE plpgsql;

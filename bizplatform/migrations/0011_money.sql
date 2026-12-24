-- Money: accounts, expenses (with receipt photos), bills that repeat every month, and other income.
-- China orders are NOT expenses: what a product cost only counts when it is sold (sale_items.cost).
-- Money is whole tögrög (bigint).

-- ---------- Where money is kept ----------
CREATE TABLE money_accounts (
  id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name   text    NOT NULL,
  kind   text    NOT NULL DEFAULT 'bank' CHECK (kind IN ('cash', 'bank')),
  sort   int     NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true, -- off = hidden when adding, old rows keep it
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX money_accounts_name_uq ON money_accounts (lower(name)) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('money_accounts');
INSERT INTO money_accounts (name, kind, sort) VALUES
  ('Cash box', 'cash', 1), ('Khan Bank', 'bank', 2), ('Golomt Bank', 'bank', 3);

-- ---------- Types ----------
CREATE TABLE expense_types (
  id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name   text    NOT NULL,
  sort   int     NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX expense_types_name_uq ON expense_types (lower(name)) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('expense_types');
INSERT INTO expense_types (name, sort) VALUES
  ('Rent', 1), ('Electricity & heating', 2), ('Internet & phone', 3), ('Ads', 4), ('Delivery & taxi', 5),
  ('Tools & supplies', 6), ('Salaries', 7), ('Bank fees', 8), ('Taxes', 9), ('Other', 10);

CREATE TABLE income_types (
  id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name   text    NOT NULL,
  sort   int     NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX income_types_name_uq ON income_types (lower(name)) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('income_types');
INSERT INTO income_types (name, sort) VALUES
  ('Refund', 1), ('Commission', 2), ('Bank interest', 3), ('Sold shop equipment', 4), ('Other', 5);

-- ---------- Bills that repeat every month ----------
CREATE TABLE monthly_bills (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text    NOT NULL,
  expense_type_id uuid    NOT NULL REFERENCES expense_types(id),
  amount          bigint  NOT NULL CHECK (amount > 0),
  day_of_month    int     NOT NULL CHECK (day_of_month BETWEEN 1 AND 28), -- every month has these days
  account_id      uuid    NOT NULL REFERENCES money_accounts(id),
  active          boolean NOT NULL DEFAULT true, -- off = does not repeat any more
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
SELECT add_standard_triggers('monthly_bills');

-- ---------- Expenses ----------
CREATE SEQUENCE expense_code_seq;
CREATE TABLE expenses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text   NOT NULL DEFAULT next_code('E-', 'expense_code_seq', 3),
  spent_on        date   NOT NULL,
  what            text   NOT NULL,
  expense_type_id uuid   NOT NULL REFERENCES expense_types(id),
  account_id      uuid   NOT NULL REFERENCES money_accounts(id),
  amount          bigint NOT NULL CHECK (amount > 0),
  bill_id         uuid   REFERENCES monthly_bills(id), -- filled when it is a monthly bill
  note            text   NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX expenses_code_uq      ON expenses (code);
CREATE INDEX        expenses_spent_on_idx ON expenses (spent_on DESC) WHERE deleted_at IS NULL;
CREATE INDEX        expenses_bill_idx     ON expenses (bill_id)       WHERE deleted_at IS NULL;
SELECT add_standard_triggers('expenses');

-- Receipt photos are kept here so the nightly database backup has them too.
-- The newest one is shown. No audit trigger: the history must not hold whole pictures.
CREATE TABLE expense_photos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id   uuid  NOT NULL REFERENCES expenses(id),
  content_type text  NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'application/pdf')),
  bytes        bytea NOT NULL CHECK (octet_length(bytes) <= 5242880), -- 5 MB
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expense_photos_expense_idx ON expense_photos (expense_id, created_at DESC);

-- ---------- Other income (not sales) ----------
CREATE SEQUENCE other_income_code_seq;
CREATE TABLE other_income (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code           text   NOT NULL DEFAULT next_code('I-', 'other_income_code_seq', 3),
  received_on    date   NOT NULL,
  what           text   NOT NULL,
  income_type_id uuid   NOT NULL REFERENCES income_types(id),
  account_id     uuid   NOT NULL REFERENCES money_accounts(id),
  amount         bigint NOT NULL CHECK (amount > 0),
  note           text   NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX other_income_code_uq        ON other_income (code);
CREATE INDEX        other_income_received_on_idx ON other_income (received_on DESC) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('other_income');

-- ---------- Permissions: only the owner ----------
INSERT INTO permissions (code, description) VALUES
  ('money:read',  'See profit, expenses and other income'),
  ('money:write', 'Add and change expenses and other income')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p FROM roles r CROSS JOIN unnest(ARRAY['money:read', 'money:write']) AS p
WHERE r.code = 'owner'
ON CONFLICT DO NOTHING;

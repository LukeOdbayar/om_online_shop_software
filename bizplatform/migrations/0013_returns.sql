-- Returns and repairs: every item a customer brings back gets a ticket (R-0001).
-- A paid repair becomes a normal sale when it is collected, so money and debts stay in one place.
-- Money is whole tögrög (bigint).

-- ---------- Tickets ----------
CREATE SEQUENCE return_code_seq;
CREATE TABLE returns (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code              text NOT NULL DEFAULT next_code('R-', 'return_code_seq', 4),
  customer_id       uuid REFERENCES customers(id),  -- empty = walk-in, or not in the customer list
  customer_name     text NOT NULL DEFAULT '',       -- typed at the desk, when the receipt has no customer
  customer_phone    text NOT NULL DEFAULT '' CHECK (customer_phone ~ '^([0-9]{8})?$'),
  sale_id           uuid REFERENCES sales(id),      -- empty = not bought here
  sale_item_id      uuid REFERENCES sale_items(id),
  item_name         text NOT NULL,
  serial            text NOT NULL DEFAULT '',
  problem_type      text NOT NULL CHECK (problem_type IN ('no_power', 'not_detected', 'slow', 'broken', 'noise', 'other')),
  problem           text NOT NULL DEFAULT '',       -- in the customer's words
  left_with_us      text[] NOT NULL DEFAULT '{}' CHECK (left_with_us <@ ARRAY['box', 'cable', 'bag']),
  looks             text NOT NULL DEFAULT '',
  warranty_until    date,                           -- empty = no warranty
  under_warranty    boolean NOT NULL DEFAULT false, -- on the day it was taken in
  status            text NOT NULL DEFAULT 'checking' CHECK (status IN ('checking', 'waiting', 'ready', 'done')),
  outcome           text CHECK (outcome IN ('repair', 'swap', 'refund', 'china', 'paid', 'cantfix')),
  found             text NOT NULL DEFAULT '',
  decided_at        timestamptz,
  parts_cost        bigint NOT NULL DEFAULT 0 CHECK (parts_cost >= 0), -- free repair only
  swap_cost         bigint NOT NULL DEFAULT 0 CHECK (swap_cost >= 0),  -- what the new one cost us, swap only
  refund_amount     bigint CHECK (refund_amount > 0),
  refund_account_id uuid REFERENCES money_accounts(id),
  repair_price      bigint CHECK (repair_price > 0),
  china_store_id    uuid REFERENCES china_stores(id),
  repair_sale_id    uuid REFERENCES sales(id),      -- the sale of a paid repair, filled when it is collected
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1, -- created_by = who took it in
  CHECK ((sale_id IS NULL) = (sale_item_id IS NULL)),
  CHECK ((status = 'checking') = (outcome IS NULL)),
  CHECK ((outcome IS NULL) = (decided_at IS NULL))
);
CREATE UNIQUE INDEX returns_code_uq        ON returns (code);
CREATE UNIQUE INDEX returns_repair_sale_uq ON returns (repair_sale_id) WHERE repair_sale_id IS NOT NULL;
CREATE INDEX        returns_status_idx     ON returns (status)       WHERE deleted_at IS NULL;
CREATE INDEX        returns_customer_idx   ON returns (customer_id)  WHERE deleted_at IS NULL;
CREATE INDEX        returns_sale_item_idx  ON returns (sale_item_id) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('returns');

-- The history of a ticket. "what" is a short code, so the website can show it in both languages.
-- No audit trigger: this already is the history.
CREATE TABLE return_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id  uuid NOT NULL REFERENCES returns(id),
  at         timestamptz NOT NULL DEFAULT now(),
  what       text NOT NULL, -- taken_in, then the outcome, then arrived, collected
  created_by uuid DEFAULT app_user_id()
);
CREATE INDEX return_events_return_idx ON return_events (return_id, at);

-- ---------- Money given back ----------
CREATE TABLE sale_refunds (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id      uuid   NOT NULL REFERENCES sales(id),
  sale_item_id uuid   NOT NULL REFERENCES sale_items(id),
  return_id    uuid   NOT NULL REFERENCES returns(id),
  amount       bigint NOT NULL CHECK (amount > 0),
  account_id   uuid   NOT NULL REFERENCES money_accounts(id),
  refunded_at  timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX sale_refunds_return_uq ON sale_refunds (return_id) WHERE deleted_at IS NULL;
CREATE INDEX        sale_refunds_sale_idx  ON sale_refunds (sale_id)   WHERE deleted_at IS NULL;
SELECT add_standard_triggers('sale_refunds');

-- What returns cost the shop. The Returns page and Profit both add up this view, so they always agree.
CREATE VIEW return_costs AS
SELECT refunded_at AS at, amount AS refund, 0::bigint AS warranty FROM sale_refunds WHERE deleted_at IS NULL
UNION ALL
SELECT decided_at, 0, swap_cost + parts_cost FROM returns WHERE deleted_at IS NULL AND swap_cost + parts_cost > 0;

-- ---------- Stock ----------
-- Broken ones that came back are kept apart: they are not in stock_qty and can't be sold.
ALTER TABLE products ADD COLUMN broken_qty int NOT NULL DEFAULT 0 CHECK (broken_qty >= 0);

-- 'swap' = a new one given to a customer. 'broken' with a ticket = a broken one came back: the stock
-- stays the same, so its change is 0.
ALTER TABLE stock_moves ADD COLUMN return_id uuid REFERENCES returns(id);
ALTER TABLE stock_moves DROP CONSTRAINT stock_moves_reason_check;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_reason_check
  CHECK (reason IN ('start', 'china', 'sale', 'count', 'broken', 'lost', 'used', 'returned', 'swap'));
ALTER TABLE stock_moves DROP CONSTRAINT stock_moves_change_check;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_change_check
  CHECK (change <> 0 OR (reason = 'broken' AND return_id IS NOT NULL));

-- ---------- Permissions ----------
INSERT INTO permissions (code, description) VALUES
  ('returns:read',  'See returns and repairs'),
  ('returns:write', 'Take in returns and repairs, and decide what to do')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p FROM roles r CROSS JOIN unnest(ARRAY['returns:read', 'returns:write']) AS p
WHERE r.code IN ('owner', 'seller')
ON CONFLICT DO NOTHING;

-- Sales and customers: receipts with lines, payments (also later ones for debts), and what is still owed.
-- Money is whole tögrög (bigint).

-- Next number for a code: S-0001, S-0002 … S-9999, S-10000 (never cut short).
CREATE FUNCTION next_code(prefix text, seq regclass, digits int) RETURNS text AS $$
  SELECT prefix || lpad(n, greatest(digits, length(n)), '0') FROM (SELECT nextval(seq)::text AS n) x
$$ LANGUAGE sql VOLATILE;

-- ---------- Customers ----------
CREATE SEQUENCE customer_code_seq;
CREATE TABLE customers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL DEFAULT next_code('C-', 'customer_code_seq', 4),
  type        text NOT NULL DEFAULT 'person' CHECK (type IN ('person', 'company')),
  name        text NOT NULL,
  phone       text NOT NULL CHECK (phone ~ '^[0-9]{8}$'),
  register_no text NOT NULL DEFAULT '', -- companies only
  notes       text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX customers_code_uq  ON customers (code);
CREATE UNIQUE INDEX customers_phone_uq ON customers (phone) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('customers');

-- ---------- Sales ----------
CREATE SEQUENCE sale_code_seq;
CREATE TABLE sales (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL DEFAULT next_code('S-', 'sale_code_seq', 4),
  customer_id uuid REFERENCES customers(id), -- empty = walk-in
  sold_at     timestamptz NOT NULL DEFAULT now(),
  method      text   NOT NULL CHECK (method IN ('cash', 'card', 'transfer', 'qpay')),
  total       bigint NOT NULL CHECK (total > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1 -- created_by = the seller
);
CREATE UNIQUE INDEX sales_code_uq      ON sales (code);
CREATE INDEX        sales_sold_at_idx  ON sales (sold_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX        sales_customer_idx ON sales (customer_id)  WHERE deleted_at IS NULL;
SELECT add_standard_triggers('sales');

CREATE TABLE sale_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id         uuid   NOT NULL REFERENCES sales(id),
  line            int    NOT NULL,                 -- order on the receipt
  product_id      uuid   REFERENCES products(id),  -- empty = a service or something else
  name            text   NOT NULL,
  qty             int    NOT NULL CHECK (qty > 0),
  price           bigint NOT NULL CHECK (price > 0),            -- price of one
  cost            bigint NOT NULL DEFAULT 0 CHECK (cost >= 0),  -- cost of one when it was sold
  warranty_months int    NOT NULL DEFAULT 0 CHECK (warranty_months >= 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE INDEX sale_items_sale_idx ON sale_items (sale_id) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('sale_items');

-- The first payment is saved with the sale. Paying a debt later adds more rows.
CREATE TABLE sale_payments (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES sales(id),
  paid_at timestamptz NOT NULL DEFAULT now(),
  method  text   NOT NULL CHECK (method IN ('cash', 'card', 'transfer', 'qpay')),
  amount  bigint NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE INDEX sale_payments_sale_idx ON sale_payments (sale_id) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('sale_payments');

-- Money of each sale: total, paid so far, still owed, and profit.
CREATE VIEW sale_totals AS
SELECT s.id, s.customer_id, s.sold_at, s.total,
       COALESCE(p.paid, 0)::bigint             AS paid,
       (s.total - COALESCE(p.paid, 0))::bigint AS owes,
       COALESCE(i.profit, 0)::bigint           AS profit
FROM sales s
LEFT JOIN (SELECT sale_id, sum(amount) AS paid
           FROM sale_payments WHERE deleted_at IS NULL GROUP BY sale_id) p ON p.sale_id = s.id
LEFT JOIN (SELECT sale_id, sum((price - cost) * qty) AS profit
           FROM sale_items WHERE deleted_at IS NULL GROUP BY sale_id) i ON i.sale_id = s.id
WHERE s.deleted_at IS NULL;

-- A product's stock history can show the receipt.
ALTER TABLE stock_moves ADD COLUMN sale_id uuid REFERENCES sales(id);

-- ---------- Permissions (the codes were made in 0004) ----------
INSERT INTO permissions (code, description) VALUES
  ('sales:read',      'See sales and invoices'),
  ('sales:write',     'Add and change sales and invoices'),
  ('customers:read',  'See customers'),
  ('customers:write', 'Add and change customers')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p
FROM roles r CROSS JOIN unnest(ARRAY['sales:read', 'sales:write', 'customers:read', 'customers:write']) AS p
WHERE r.code IN ('owner', 'seller')
ON CONFLICT DO NOTHING;

-- ---------- Shop details on the receipt (empty = the company name, address and phone are used) ----------
ALTER TABLE company_settings
  ADD COLUMN shop_name    text NOT NULL DEFAULT '',
  ADD COLUMN shop_address text NOT NULL DEFAULT '',
  ADD COLUMN shop_phone   text NOT NULL DEFAULT '';

-- China orders: stores, cargo companies and their prices, orders with items, tests.
-- Also: product categories get "examples", products get a stock count and last cost.
-- Money in tögrög is a whole number (bigint). Yuan prices and rates keep 2 decimals.

ALTER TABLE product_categories ADD COLUMN examples text NOT NULL DEFAULT '';

ALTER TABLE products
  ADD COLUMN stock_qty int    NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  ADD COLUMN last_cost bigint NOT NULL DEFAULT 0 CHECK (last_cost >= 0); -- real cost of one, from the last China order

-- New products made when an order goes into stock get the next P-number.
CREATE SEQUENCE product_code_seq;
SELECT setval('product_code_seq',
  COALESCE((SELECT max(substring(code FROM '^P-(\d+)$')::int) FROM products), 0) + 1, false);

-- Your categories from the workbook (skipped if the code is already used).
INSERT INTO product_categories (code, name, examples, needs_license, has_batteries, notes) VALUES
  ('C-01', 'Storage', 'SSD, HDD, USB flash, SD cards', false, false, 'Test every unit with H2testw – fake size is common'),
  ('C-02', 'Memory (RAM)', 'Desktop and laptop RAM', false, false, 'Check DDR4 / DDR5 and laptop / desktop before ordering'),
  ('C-03', 'Cameras', 'IP / WiFi security cameras', false, false, 'Check the phone app works in English and in Mongolia'),
  ('C-04', 'PC accessories', 'Mouse, keyboard, headset, webcam', false, false, 'Light and low risk'),
  ('C-05', 'Phone accessories', 'Cases, cables, chargers, screen protectors', false, false, 'Light, cheap cargo, good margin. Buy chargers from well-reviewed sellers'),
  ('C-06', 'Power banks & batteries', 'Power banks, spare batteries', false, true, 'Many cargo companies limit batteries – ask first. Fake capacity is common'),
  ('C-07', 'Networking', 'Routers, switches, WiFi extenders', false, false, 'Check plug type and English settings page'),
  ('C-08', 'Toys', 'Kids'' toys, puzzles, RC cars', false, false, 'Bulky – often charged by size. Check small parts. Avoid fake brands'),
  ('C-09', 'Sports supplements', 'Creatine, whey protein', true, false, 'Registration / license rules may apply – check first. Check expiry dates'),
  ('C-10', 'Medicine', 'Any human or animal medicine', true, false, 'Needs import and sales licenses – do not sell without them')
ON CONFLICT (code) WHERE deleted_at IS NULL DO NOTHING;

-- ---------- China stores ----------
CREATE SEQUENCE china_store_code_seq;
CREATE TABLE china_stores (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL DEFAULT ('ST-' || lpad(nextval('china_store_code_seq')::text, 3, '0')),
  name            text NOT NULL,
  platform        text NOT NULL DEFAULT 'Taobao',
  link            text NOT NULL DEFAULT '',
  wechat          text NOT NULL DEFAULT '',
  rating          int  NOT NULL DEFAULT 4 CHECK (rating BETWEEN 1 AND 5),
  return_days     int  NOT NULL DEFAULT 7 CHECK (return_days BETWEEN 0 AND 365),
  warranty_months int  NOT NULL DEFAULT 0 CHECK (warranty_months BETWEEN 0 AND 120),
  notes           text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
SELECT add_standard_triggers('china_stores');

-- ---------- Cargo companies and prices ----------
CREATE SEQUENCE cargo_code_seq;
CREATE TABLE cargo_companies (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL DEFAULT ('CG-' || lpad(nextval('cargo_code_seq')::text, 3, '0')),
  name             text NOT NULL,
  contact          text NOT NULL DEFAULT '',
  address_mn       text NOT NULL DEFAULT '', -- pick-up place in Mongolia
  address_cn       text NOT NULL DEFAULT '', -- warehouse in China (send orders here)
  promised_days    text NOT NULL DEFAULT '', -- like "7–10"
  delivers_dornod  boolean NOT NULL DEFAULT false,
  customs_included boolean NOT NULL DEFAULT false,
  pays_sellers     boolean NOT NULL DEFAULT false,
  notes            text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
SELECT add_standard_triggers('cargo_companies');

CREATE TABLE cargo_prices (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cargo_id   uuid NOT NULL REFERENCES cargo_companies(id),
  goods_type text NOT NULL CHECK (goods_type IN ('General', 'Electronics', 'Batteries', 'Fragile', 'Large / bulky', 'Any')),
  charged_by text NOT NULL CHECK (charged_by IN ('per kg', 'per m³', 'per item', 'minimum charge')),
  price      bigint CHECK (price >= 0), -- empty = this cargo does not carry it
  notes      text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE INDEX cargo_prices_cargo_idx ON cargo_prices (cargo_id) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('cargo_prices');

-- ---------- China orders ----------
CREATE SEQUENCE china_order_code_seq;
CREATE TABLE china_orders (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                text NOT NULL DEFAULT ('CO-' || lpad(nextval('china_order_code_seq')::text, 3, '0')),
  store_id            uuid NOT NULL REFERENCES china_stores(id),
  cargo_id            uuid REFERENCES cargo_companies(id),
  status              text NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'shipped', 'cargo', 'arrived', 'stock')),
  ordered_on          date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Ulaanbaatar')::date,
  shipped_on          date,
  cargo_on            date,
  arrived_on          date,
  stocked_on          date,
  yuan_rate           numeric(10,2) NOT NULL CHECK (yuan_rate > 0),  -- 1 yuan = ? tögrög
  china_shipping_yuan numeric(12,2) NOT NULL DEFAULT 0 CHECK (china_shipping_yuan >= 0),
  bank_fee            bigint        NOT NULL DEFAULT 0 CHECK (bank_fee >= 0),
  card_fee_pct        numeric(5,2)  NOT NULL DEFAULT 0 CHECK (card_fee_pct BETWEEN 0 AND 20),
  cargo_kg            numeric(8,2)  NOT NULL DEFAULT 0 CHECK (cargo_kg >= 0),
  cargo_price_per_kg  bigint        NOT NULL DEFAULT 0 CHECK (cargo_price_per_kg >= 0),
  customs             bigint        NOT NULL DEFAULT 0 CHECK (customs >= 0),
  tracking_no         text NOT NULL DEFAULT '',
  notes               text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE INDEX china_orders_status_idx ON china_orders (status) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('china_orders');

CREATE TABLE china_order_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id   uuid NOT NULL REFERENCES china_orders(id),
  product_id uuid REFERENCES products(id), -- filled when it goes into stock
  name       text NOT NULL,
  qty        int  NOT NULL CHECK (qty > 0),
  price_yuan numeric(12,2) NOT NULL CHECK (price_yuan >= 0), -- price of one
  good_qty   int CHECK (good_qty BETWEEN 0 AND qty),         -- after testing
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE INDEX china_order_items_order_idx ON china_order_items (order_id) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('china_order_items');

-- ---------- Tests ----------
CREATE SEQUENCE product_test_code_seq;
CREATE TABLE product_tests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL DEFAULT ('T-' || lpad(nextval('product_test_code_seq')::text, 3, '0')),
  order_id     uuid REFERENCES china_orders(id),
  product_id   uuid REFERENCES products(id),
  product_name text NOT NULL,
  tested       int  NOT NULL CHECK (tested > 0),
  passed       int  NOT NULL CHECK (passed BETWEEN 0 AND tested),
  tool         text NOT NULL DEFAULT '', -- how it was tested
  notes        text NOT NULL DEFAULT '', -- what was found
  tested_on    date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Ulaanbaatar')::date,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
SELECT add_standard_triggers('product_tests');

-- The real cost of each order in tögrög (same formula as the order page):
-- (products + China delivery) × rate × (1 + card fee %) + bank fee + cargo kg × price + customs
CREATE VIEW china_order_totals AS
SELECT o.id, o.store_id, o.cargo_id,
       COALESCE(i.goods_yuan, 0) AS goods_yuan,
       round((COALESCE(i.goods_yuan, 0) + o.china_shipping_yuan) * o.yuan_rate * (1 + o.card_fee_pct / 100)
             + o.bank_fee + o.cargo_kg * o.cargo_price_per_kg + o.customs)::bigint AS total,
       round(o.cargo_kg * o.cargo_price_per_kg)::bigint AS cargo_cost
FROM china_orders o
LEFT JOIN (
  SELECT order_id, sum(qty * price_yuan) AS goods_yuan
  FROM china_order_items WHERE deleted_at IS NULL GROUP BY order_id
) i ON i.order_id = o.id
WHERE o.deleted_at IS NULL;

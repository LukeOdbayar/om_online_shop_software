-- Products page: low-stock warning, every stock change with a reason, price history.

ALTER TABLE products ADD COLUMN min_stock int NOT NULL DEFAULT 0 CHECK (min_stock >= 0); -- warn below this

-- The real cost of one item, saved when a China order goes into stock.
ALTER TABLE china_order_items ADD COLUMN unit_cost bigint CHECK (unit_cost >= 0);

-- ---------- Stock moves: every change to a product's count ----------
-- reason: start (first count), china (from a China order), sale, count (counted, fixed),
--         broken, lost, used (used in the shop), returned (customer brought back)
CREATE TABLE stock_moves (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES products(id),
  change      int  NOT NULL CHECK (change <> 0),
  stock_after int  NOT NULL CHECK (stock_after >= 0),
  reason      text NOT NULL CHECK (reason IN ('start', 'china', 'sale', 'count', 'broken', 'lost', 'used', 'returned')),
  note        text NOT NULL DEFAULT '',
  order_id    uuid REFERENCES china_orders(id),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE INDEX stock_moves_product_idx ON stock_moves (product_id, created_at DESC);
SELECT add_standard_triggers('stock_moves');

-- ---------- Price history: one row each time the sell price changes ----------
CREATE TABLE product_prices (
  id         bigserial PRIMARY KEY,
  product_id uuid   NOT NULL REFERENCES products(id),
  price      bigint NOT NULL CHECK (price >= 0),
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_prices_product_idx ON product_prices (product_id, id DESC);

-- Filled by the database itself, so every way of changing a price is kept.
CREATE OR REPLACE FUNCTION keep_price_history() RETURNS trigger AS $$
BEGIN
  IF NEW.sell_price > 0 AND (TG_OP = 'INSERT' OR NEW.sell_price IS DISTINCT FROM OLD.sell_price) THEN
    INSERT INTO product_prices (product_id, price, changed_by) VALUES (NEW.id, NEW.sell_price, app_user_id());
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_price_history AFTER INSERT OR UPDATE OF sell_price ON products
  FOR EACH ROW EXECUTE FUNCTION keep_price_history();

-- Products that already have stock or a price get a first line.
INSERT INTO stock_moves (product_id, change, stock_after, reason, note)
SELECT id, stock_qty, stock_qty, 'start', 'Stock before moves were kept'
FROM products WHERE stock_qty > 0 AND deleted_at IS NULL;

INSERT INTO product_prices (product_id, price, changed_at)
SELECT id, sell_price, updated_at FROM products WHERE sell_price > 0 AND deleted_at IS NULL;

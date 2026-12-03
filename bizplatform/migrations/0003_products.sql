-- Products and product categories (the "Products" and "Product categories" tabs).
-- Money is stored as whole tögrög in bigint, never as float.

CREATE TABLE product_categories (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text        NOT NULL,           -- C-01
  name          text        NOT NULL,
  needs_license boolean     NOT NULL DEFAULT false,
  has_batteries boolean     NOT NULL DEFAULT false,
  notes         text        NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_by    uuid,
  deleted_at    timestamptz,
  version       int         NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX product_categories_code_uq ON product_categories (code) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('product_categories');

CREATE TABLE products (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text        NOT NULL,         -- P-001
  name            text        NOT NULL,
  brand           text        NOT NULL DEFAULT '',
  category_id     uuid        REFERENCES product_categories(id),
  sell_price      bigint      NOT NULL DEFAULT 0 CHECK (sell_price >= 0),
  warranty_months int         NOT NULL DEFAULT 0 CHECK (warranty_months BETWEEN 0 AND 120),
  details         text        NOT NULL DEFAULT '',
  photo_url       text        NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  updated_by      uuid,
  deleted_at      timestamptz,
  version         int         NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX products_code_uq     ON products (code)        WHERE deleted_at IS NULL;
CREATE INDEX        products_category_idx ON products (category_id) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('products');

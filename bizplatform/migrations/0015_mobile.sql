-- Staff phone app: barcodes on products, photos on return tickets, and no double sales on bad internet.

-- ---------- Barcodes ----------
ALTER TABLE products ADD COLUMN barcode text CHECK (barcode <> '');
CREATE UNIQUE INDEX products_barcode_uq ON products (barcode) WHERE deleted_at IS NULL AND barcode IS NOT NULL;

-- ---------- Photos of an item that was brought in ----------
CREATE TABLE return_photos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id    uuid  NOT NULL REFERENCES returns(id),
  content_type text  NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
  bytes        bytea NOT NULL CHECK (octet_length(bytes) <= 5242880), -- 5 MB
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX return_photos_return_idx ON return_photos (return_id, created_at);

-- ---------- The same sale sent twice ----------
-- When the phone loses the internet before the answer comes, it sends the sale again with the same key.
-- The second one finds the first sale instead of selling everything twice.
ALTER TABLE sales ADD COLUMN client_key text;
CREATE UNIQUE INDEX sales_client_key_uq ON sales (client_key) WHERE client_key IS NOT NULL;

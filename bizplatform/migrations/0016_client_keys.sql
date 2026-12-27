-- A sale or a payment that is sent twice is saved once.
-- The phone makes a random ID when the Pay screen opens and sends it as client_key, the same one on every try.

-- The sale of the till, and of a finished job. 0015 already made this one, so here it changes nothing.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS client_key text;
CREATE UNIQUE INDEX IF NOT EXISTS sales_client_key_uq ON sales (client_key) WHERE client_key IS NOT NULL;

-- The payment that is saved together with the sale: here goes the money of the job's "Paid" button.
ALTER TABLE sale_payments ADD COLUMN client_key text;
CREATE UNIQUE INDEX sale_payments_client_key_uq ON sale_payments (client_key) WHERE client_key IS NOT NULL;

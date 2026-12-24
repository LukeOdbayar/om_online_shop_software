-- Two fixes: codes above 999 are kept whole, and sold items with no known cost don't count as profit.

-- lpad(…, 3) cut 1000 to "100". next_code (from 0009) keeps every digit: CO-999, CO-1000.
ALTER TABLE china_stores    ALTER COLUMN code SET DEFAULT next_code('ST-', 'china_store_code_seq', 3);
ALTER TABLE cargo_companies ALTER COLUMN code SET DEFAULT next_code('CG-', 'cargo_code_seq', 3);
ALTER TABLE china_orders    ALTER COLUMN code SET DEFAULT next_code('CO-', 'china_order_code_seq', 3);
ALTER TABLE product_tests   ALTER COLUMN code SET DEFAULT next_code('T-', 'product_test_code_seq', 3);

-- A product sold with cost 0 = its cost was not known. Its profit is not known either, so it is left out
-- of profit and counted in no_cost. A service has no product and really costs 0, so it is all profit.
CREATE OR REPLACE VIEW sale_totals AS
SELECT s.id, s.customer_id, s.sold_at, s.total,
       COALESCE(p.paid, 0)::bigint             AS paid,
       (s.total - COALESCE(p.paid, 0))::bigint AS owes,
       COALESCE(i.profit, 0)::bigint           AS profit,
       COALESCE(i.no_cost, 0)::bigint          AS no_cost
FROM sales s
LEFT JOIN (SELECT sale_id, sum(amount) AS paid
           FROM sale_payments WHERE deleted_at IS NULL GROUP BY sale_id) p ON p.sale_id = s.id
LEFT JOIN (SELECT sale_id,
                  sum((price - cost) * qty) FILTER (WHERE product_id IS NULL OR cost > 0) AS profit,
                  sum(qty) FILTER (WHERE product_id IS NOT NULL AND cost = 0)             AS no_cost
           FROM sale_items WHERE deleted_at IS NULL GROUP BY sale_id) i ON i.sale_id = s.id
WHERE s.deleted_at IS NULL;

package china

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strings"

	"bizplatform/internal/platform/httpx"
)

// Statuses in order. An order moves one step at a time.
var steps = []string{"ordered", "shipped", "cargo", "arrived", "stock"}

type OrderRow struct {
	ID        string  `json:"id"`
	Code      string  `json:"code"`
	Status    string  `json:"status"`
	OrderedOn string  `json:"ordered_on"`
	StoreName string  `json:"store_name"`
	Platform  string  `json:"platform"`
	CargoName *string `json:"cargo_name"`
	What      string  `json:"what"`
	GoodsYuan float64 `json:"goods_yuan"`
	YuanRate  float64 `json:"yuan_rate"`
	Total     int64   `json:"total"`
}

type Order struct {
	ID                string  `json:"id"`
	Code              string  `json:"code"`
	Status            string  `json:"status"`
	OrderedOn         string  `json:"ordered_on"`
	ShippedOn         *string `json:"shipped_on"`
	CargoOn           *string `json:"cargo_on"`
	ArrivedOn         *string `json:"arrived_on"`
	StockedOn         *string `json:"stocked_on"`
	StoreID           string  `json:"store_id"`
	StoreName         string  `json:"store_name"`
	Platform          string  `json:"platform"`
	StoreLink         string  `json:"store_link"`
	CargoID           *string `json:"cargo_id"`
	CargoName         string  `json:"cargo_name"`
	CargoContact      string  `json:"cargo_contact"`
	CargoAddressMN    string  `json:"cargo_address_mn"`
	CargoAddressCN    string  `json:"cargo_address_cn"`
	CargoAddressLatin string  `json:"cargo_address_cn_latin"`
	YuanRate          float64 `json:"yuan_rate"`
	ChinaShippingYuan float64 `json:"china_shipping_yuan"`
	BankFee           int64   `json:"bank_fee"`
	CardFeePct        float64 `json:"card_fee_pct"`
	CargoKg           float64 `json:"cargo_kg"`
	CargoPricePerKg   int64   `json:"cargo_price_per_kg"`
	Customs           int64   `json:"customs"`
	TrackingNo        string  `json:"tracking_no"`
	Notes             string  `json:"notes"`
	Items             []Item  `json:"items"`
	Costs             Costs   `json:"costs"`
}

type Item struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	ProductID *string `json:"product_id"`
	Qty       int     `json:"qty"`
	PriceYuan float64 `json:"price_yuan"`
	GoodQty   *int    `json:"good_qty"`
	SellPrice *int64  `json:"sell_price"` // from the product, if linked
	UnitCost  int64   `json:"unit_cost"`  // real cost of one, all fees included
}

// Costs in tögrög. The same formula as the china_order_totals view.
type Costs struct {
	GoodsYuan float64 `json:"goods_yuan"`
	Goods     int64   `json:"goods"`
	Shipping  int64   `json:"shipping"`
	BankFee   int64   `json:"bank_fee"`
	CardFee   int64   `json:"card_fee"`
	Cargo     int64   `json:"cargo"`
	Customs   int64   `json:"customs"`
	Total     int64   `json:"total"`
}

// calc fills o.Costs and each item's unit cost.
// Fees are shared between items by price: a dearer item carries more of them.
func (o *Order) calc() {
	var goodsYuan float64
	for _, it := range o.Items {
		goodsYuan += float64(it.Qty) * it.PriceYuan
	}
	goods := goodsYuan * o.YuanRate
	ship := o.ChinaShippingYuan * o.YuanRate
	card := (goods + ship) * o.CardFeePct / 100
	cargo := o.CargoKg * float64(o.CargoPricePerKg)
	total := goods + ship + float64(o.BankFee) + card + cargo + float64(o.Customs)
	o.Costs = Costs{
		GoodsYuan: goodsYuan, Goods: round(goods), Shipping: round(ship), BankFee: o.BankFee,
		CardFee: round(card), Cargo: round(cargo), Customs: o.Customs, Total: round(total),
	}
	for i, it := range o.Items {
		if goodsYuan > 0 && it.Qty > 0 {
			share := float64(it.Qty) * it.PriceYuan / goodsYuan
			o.Items[i].UnitCost = round(total * share / float64(it.Qty))
		}
	}
}

func (h *Handler) listOrders(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	var status, search any
	if s := q.Get("status"); s != "" {
		status = s
	}
	if s := strings.TrimSpace(q.Get("q")); s != "" {
		search = "%" + strings.NewReplacer("%", `\%`, "_", `\_`).Replace(s) + "%"
	}
	rows, err := h.db.QueryContext(r.Context(), `
		SELECT o.id, o.code, o.status, o.ordered_on, s.name, s.platform, c.name,
		       COALESCE((SELECT string_agg(i.name || ' ×' || i.qty, ', ' ORDER BY i.created_at)
		                 FROM china_order_items i WHERE i.order_id = o.id AND i.deleted_at IS NULL), ''),
		       t.goods_yuan::float8, o.yuan_rate::float8, t.total
		FROM china_orders o
		JOIN china_stores s ON s.id = o.store_id
		LEFT JOIN cargo_companies c ON c.id = o.cargo_id
		JOIN china_order_totals t ON t.id = o.id
		WHERE o.deleted_at IS NULL
		  AND ($1::text IS NULL OR o.status = $1)
		  AND ($2::text IS NULL OR o.code ILIKE $2 OR s.name ILIKE $2 OR EXISTS (
		        SELECT 1 FROM china_order_items i WHERE i.order_id = o.id AND i.deleted_at IS NULL AND i.name ILIKE $2))
		ORDER BY o.ordered_on DESC, o.code DESC
		LIMIT 300`, status, search)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []OrderRow{}
	for rows.Next() {
		var o OrderRow
		var on sql.NullTime
		var cargo sql.NullString
		if err := rows.Scan(&o.ID, &o.Code, &o.Status, &on, &o.StoreName, &o.Platform, &cargo, &o.What,
			&o.GoodsYuan, &o.YuanRate, &o.Total); err != nil {
			return err
		}
		if d := dateText(on); d != nil {
			o.OrderedOn = *d
		}
		if cargo.Valid {
			o.CargoName = &cargo.String
		}
		items = append(items, o)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type queryer interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

func loadOrder(ctx context.Context, q queryer, id string) (Order, error) {
	var o Order
	var ordered, shipped, cargoOn, arrived, stocked sql.NullTime
	var cargoID, cargoName, cargoContact, cargoMN, cargoCN, cargoLatin sql.NullString
	err := q.QueryRowContext(ctx, `
		SELECT o.id, o.code, o.status, o.ordered_on, o.shipped_on, o.cargo_on, o.arrived_on, o.stocked_on,
		       s.id, s.name, s.platform, s.link, c.id, c.name, c.contact, c.address_mn, c.address_cn, c.address_cn_latin,
		       o.yuan_rate::float8, o.china_shipping_yuan::float8, o.bank_fee, o.card_fee_pct::float8,
		       o.cargo_kg::float8, o.cargo_price_per_kg, o.customs, o.tracking_no, o.notes
		FROM china_orders o
		JOIN china_stores s ON s.id = o.store_id
		LEFT JOIN cargo_companies c ON c.id = o.cargo_id
		WHERE o.id = $1 AND o.deleted_at IS NULL`, id).Scan(
		&o.ID, &o.Code, &o.Status, &ordered, &shipped, &cargoOn, &arrived, &stocked,
		&o.StoreID, &o.StoreName, &o.Platform, &o.StoreLink, &cargoID, &cargoName, &cargoContact, &cargoMN, &cargoCN, &cargoLatin,
		&o.YuanRate, &o.ChinaShippingYuan, &o.BankFee, &o.CardFeePct,
		&o.CargoKg, &o.CargoPricePerKg, &o.Customs, &o.TrackingNo, &o.Notes)
	if err == sql.ErrNoRows {
		return o, httpx.NotFound("Order not found")
	}
	if err != nil {
		return o, err
	}
	if d := dateText(ordered); d != nil {
		o.OrderedOn = *d
	}
	o.ShippedOn, o.CargoOn, o.ArrivedOn, o.StockedOn = dateText(shipped), dateText(cargoOn), dateText(arrived), dateText(stocked)
	if cargoID.Valid {
		o.CargoID = &cargoID.String
		o.CargoName, o.CargoContact, o.CargoAddressMN, o.CargoAddressCN = cargoName.String, cargoContact.String, cargoMN.String, cargoCN.String
		o.CargoAddressLatin = cargoLatin.String
	}

	rows, err := q.QueryContext(ctx, `
		SELECT i.id, i.name, i.product_id, i.qty, i.price_yuan::float8, i.good_qty, p.sell_price
		FROM china_order_items i
		LEFT JOIN products p ON p.id = i.product_id
		WHERE i.order_id = $1 AND i.deleted_at IS NULL
		ORDER BY i.created_at`, id)
	if err != nil {
		return o, err
	}
	defer rows.Close()
	o.Items = []Item{}
	for rows.Next() {
		var it Item
		var productID sql.NullString
		var good, sell sql.NullInt64
		if err := rows.Scan(&it.ID, &it.Name, &productID, &it.Qty, &it.PriceYuan, &good, &sell); err != nil {
			return o, err
		}
		if productID.Valid {
			it.ProductID = &productID.String
		}
		if good.Valid {
			g := int(good.Int64)
			it.GoodQty = &g
		}
		if sell.Valid {
			it.SellPrice = &sell.Int64
		}
		o.Items = append(o.Items, it)
	}
	if err := rows.Err(); err != nil {
		return o, err
	}
	o.calc()
	return o, nil
}

func (h *Handler) getOrder(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	o, err := loadOrder(r.Context(), h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, o)
}

func (h *Handler) createOrder(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		StoreID           string  `json:"store_id"`
		CargoID           string  `json:"cargo_id"`
		YuanRate          float64 `json:"yuan_rate"`
		ChinaShippingYuan float64 `json:"china_shipping_yuan"`
		Items             []struct {
			Name      string  `json:"name"`
			Qty       int     `json:"qty"`
			PriceYuan float64 `json:"price_yuan"`
		} `json:"items"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	switch {
	case !isUUID(in.StoreID):
		return httpx.BadRequest("Choose a store")
	case in.CargoID != "" && !isUUID(in.CargoID):
		return httpx.BadRequest("Choose a cargo company")
	case in.YuanRate <= 0 || in.YuanRate > 100000:
		return httpx.BadRequest("Enter the yuan rate")
	case in.ChinaShippingYuan < 0:
		return httpx.BadRequest("Delivery can't be negative")
	case len(in.Items) == 0 || len(in.Items) > 100:
		return httpx.BadRequest("Add at least one item")
	}
	for i := range in.Items {
		in.Items[i].Name = clean(in.Items[i].Name, 200)
		if in.Items[i].Name == "" || in.Items[i].Qty <= 0 || in.Items[i].PriceYuan < 0 {
			return httpx.BadRequest(fmt.Sprintf("Item %d needs a name, how many, and a price", i+1))
		}
	}

	var id string
	err := h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		err := tx.QueryRowContext(r.Context(), `
			INSERT INTO china_orders (store_id, cargo_id, yuan_rate, china_shipping_yuan, cargo_price_per_kg)
			SELECT s.id, c.id, $3, $4,
			       COALESCE((SELECT min(p.price) FROM cargo_prices p
			                 WHERE p.cargo_id = c.id AND p.deleted_at IS NULL
			                   AND p.goods_type = 'Electronics' AND p.charged_by = 'per kg'), 0)
			FROM china_stores s
			LEFT JOIN cargo_companies c ON c.id = $2 AND c.deleted_at IS NULL
			WHERE s.id = $1 AND s.deleted_at IS NULL
			RETURNING id`, in.StoreID, nullIfEmpty(in.CargoID), in.YuanRate, in.ChinaShippingYuan).Scan(&id)
		if err == sql.ErrNoRows {
			return httpx.BadRequest("Store not found")
		}
		if err != nil {
			return err
		}
		for _, it := range in.Items {
			if _, err := tx.ExecContext(r.Context(),
				`INSERT INTO china_order_items (order_id, name, qty, price_yuan) VALUES ($1, $2, $3, $4)`,
				id, it.Name, it.Qty, it.PriceYuan); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	o, err := loadOrder(r.Context(), h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, o)
}

// updateCosts saves fees, cargo weight and notes (known later, often when the order arrives).
func (h *Handler) updateCosts(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in struct {
		CargoID           string  `json:"cargo_id"`
		YuanRate          float64 `json:"yuan_rate"`
		ChinaShippingYuan float64 `json:"china_shipping_yuan"`
		BankFee           int64   `json:"bank_fee"`
		CardFeePct        float64 `json:"card_fee_pct"`
		CargoKg           float64 `json:"cargo_kg"`
		CargoPricePerKg   int64   `json:"cargo_price_per_kg"`
		Customs           int64   `json:"customs"`
		TrackingNo        string  `json:"tracking_no"`
		Notes             string  `json:"notes"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	switch {
	case in.CargoID != "" && !isUUID(in.CargoID):
		return httpx.BadRequest("Choose a cargo company")
	case in.YuanRate <= 0, in.ChinaShippingYuan < 0, in.BankFee < 0, in.CardFeePct < 0, in.CardFeePct > 20,
		in.CargoKg < 0, in.CargoPricePerKg < 0, in.Customs < 0:
		return httpx.BadRequest("Check the numbers: none can be negative, card fee up to 20%")
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(r.Context(), `
			UPDATE china_orders SET cargo_id = $2, yuan_rate = $3, china_shipping_yuan = $4, bank_fee = $5,
			       card_fee_pct = $6, cargo_kg = $7, cargo_price_per_kg = $8, customs = $9, tracking_no = $10, notes = $11
			WHERE id = $1 AND deleted_at IS NULL`,
			id, nullIfEmpty(in.CargoID), in.YuanRate, in.ChinaShippingYuan, in.BankFee, in.CardFeePct,
			in.CargoKg, in.CargoPricePerKg, in.Customs, clean(in.TrackingNo, 100), clean(in.Notes, 2000))
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Order not found")
		}
		return nil
	})
	if err != nil {
		return err
	}
	o, err := loadOrder(r.Context(), h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, o)
}

// advance moves the order one step: ordered → shipped → at cargo → arrived.
// The last step (into stock) is "receive", because items must be checked first.
func (h *Handler) advance(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	dateCol := map[string]string{"shipped": "shipped_on", "cargo": "cargo_on", "arrived": "arrived_on"}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		var status string
		err := tx.QueryRowContext(r.Context(),
			`SELECT status FROM china_orders WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).Scan(&status)
		if err == sql.ErrNoRows {
			return httpx.NotFound("Order not found")
		}
		if err != nil {
			return err
		}
		var next string
		for i, s := range steps {
			if s == status && i+1 < len(steps) {
				next = steps[i+1]
			}
		}
		if next == "" || next == "stock" {
			return httpx.NewError(http.StatusConflict, "wrong_step", "Check the items to put this order into stock")
		}
		_, err = tx.ExecContext(r.Context(),
			`UPDATE china_orders SET status = $2, `+dateCol[next]+` = $3 WHERE id = $1`, id, next, today())
		return err
	})
	if err != nil {
		return err
	}
	o, err := loadOrder(r.Context(), h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, o)
}

// receive saves the check (how many work), adds working items to stock,
// writes one test per item, and marks the order "in stock".
// Items not linked to a product yet get a new product (P-number, sell price 0 – set it on the Products page).
func (h *Handler) receive(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in struct {
		Items []struct {
			ID      string `json:"id"`
			GoodQty int    `json:"good_qty"`
		} `json:"items"`
		Tool  string `json:"tool"`
		Notes string `json:"notes"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	good := map[string]int{}
	for _, it := range in.Items {
		good[it.ID] = it.GoodQty
	}
	ctx := r.Context()
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var status string
		if err := tx.QueryRowContext(ctx,
			`SELECT status FROM china_orders WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).Scan(&status); err != nil {
			if err == sql.ErrNoRows {
				return httpx.NotFound("Order not found")
			}
			return err
		}
		if status != "arrived" {
			return httpx.NewError(http.StatusConflict, "wrong_step", "Only an order that has arrived can be put into stock")
		}
		o, err := loadOrder(ctx, tx, id)
		if err != nil {
			return err
		}
		for _, it := range o.Items {
			g, ok := good[it.ID]
			if !ok || g < 0 || g > it.Qty {
				return httpx.BadRequest("Write how many work for every item (0 to how many came)")
			}
			productID := ""
			if it.ProductID != nil {
				productID = *it.ProductID
			} else if productID, err = findOrMakeProduct(ctx, tx, it.Name); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx,
				`UPDATE china_order_items SET good_qty = $2, product_id = $3, unit_cost = $4 WHERE id = $1`,
				it.ID, g, productID, it.UnitCost); err != nil {
				return err
			}
			if g > 0 {
				var after int
				if err := tx.QueryRowContext(ctx,
					`UPDATE products SET stock_qty = stock_qty + $2, last_cost = $3 WHERE id = $1 RETURNING stock_qty`,
					productID, g, it.UnitCost).Scan(&after); err != nil {
					return err
				}
				note := ""
				if g < it.Qty {
					note = fmt.Sprintf("%d came, %d work", it.Qty, g)
				}
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO stock_moves (product_id, change, stock_after, reason, note, order_id)
					VALUES ($1, $2, $3, 'china', $4, $5)`, productID, g, after, note, id); err != nil {
					return err
				}
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO product_tests (order_id, product_id, product_name, tested, passed, tool, notes)
				VALUES ($1, $2, $3, $4, $5, $6, $7)`,
				id, productID, it.Name, it.Qty, g, clean(in.Tool, 300), clean(in.Notes, 1000)); err != nil {
				return err
			}
		}
		_, err = tx.ExecContext(ctx, `UPDATE china_orders SET status = 'stock', stocked_on = $2 WHERE id = $1`, id, today())
		return err
	})
	if err != nil {
		return err
	}
	o, err := loadOrder(ctx, h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, o)
}

// findOrMakeProduct links an item to the product with the same name,
// so buying "SSD NVMe 1TB" again adds to the same product.
func findOrMakeProduct(ctx context.Context, tx *sql.Tx, name string) (string, error) {
	var id string
	err := tx.QueryRowContext(ctx, `
		SELECT id FROM products WHERE lower(name) = lower($1) AND deleted_at IS NULL
		ORDER BY created_at LIMIT 1`, strings.TrimSpace(name)).Scan(&id)
	if err == sql.ErrNoRows {
		return newProduct(ctx, tx, name)
	}
	return id, err
}

// newProduct makes a product for an item that has none, with the next free P-number.
func newProduct(ctx context.Context, tx *sql.Tx, name string) (string, error) {
	for range 1000 {
		var code string
		if err := tx.QueryRowContext(ctx,
			`SELECT 'P-' || lpad(nextval('product_code_seq')::text, 3, '0')`).Scan(&code); err != nil {
			return "", err
		}
		var taken bool
		if err := tx.QueryRowContext(ctx,
			`SELECT EXISTS (SELECT 1 FROM products WHERE code = $1 AND deleted_at IS NULL)`, code).Scan(&taken); err != nil {
			return "", err
		}
		if taken {
			continue
		}
		var id string
		err := tx.QueryRowContext(ctx,
			`INSERT INTO products (code, name) VALUES ($1, $2) RETURNING id`, code, clean(name, 200)).Scan(&id)
		return id, err
	}
	return "", fmt.Errorf("no free product code found")
}

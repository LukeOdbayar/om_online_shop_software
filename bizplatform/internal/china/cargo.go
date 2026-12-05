package china

import (
	"database/sql"
	"net/http"
	"slices"

	"bizplatform/internal/platform/httpx"
)

// Cargo is a company that brings orders from China, with its price list.
type Cargo struct {
	ID              string   `json:"id"`
	Code            string   `json:"code"`
	Name            string   `json:"name"`
	Contact         string   `json:"contact"`
	AddressMN       string   `json:"address_mn"`
	AddressCN       string   `json:"address_cn"`       // in Chinese characters
	AddressCNLatin  string   `json:"address_cn_latin"` // the same, in Latin letters (pinyin)
	PromisedDays    string   `json:"promised_days"`
	DeliversDornod  bool     `json:"delivers_dornod"`
	CustomsIncluded bool     `json:"customs_included"`
	PaysSellers     bool     `json:"pays_sellers"`
	Notes           string   `json:"notes"`
	Orders          int      `json:"orders"`
	Paid            int64    `json:"paid"`     // tögrög paid for cargo
	AvgDays         *float64 `json:"avg_days"` // shipped → arrived, real average
	Prices          []Price  `json:"prices"`
}

type Price struct {
	ID        string `json:"id"`
	GoodsType string `json:"goods_type"`
	ChargedBy string `json:"charged_by"`
	Price     *int64 `json:"price"` // null = does not carry
	Notes     string `json:"notes"`
}

type cargoInput struct {
	Name            string `json:"name"`
	Contact         string `json:"contact"`
	AddressMN       string `json:"address_mn"`
	AddressCN       string `json:"address_cn"`
	AddressCNLatin  string `json:"address_cn_latin"`
	PromisedDays    string `json:"promised_days"`
	DeliversDornod  bool   `json:"delivers_dornod"`
	CustomsIncluded bool   `json:"customs_included"`
	PaysSellers     bool   `json:"pays_sellers"`
	Notes           string `json:"notes"`
}

func (in *cargoInput) check() error {
	in.Name, in.Contact = clean(in.Name, 120), clean(in.Contact, 200)
	in.AddressMN, in.AddressCN = clean(in.AddressMN, 500), clean(in.AddressCN, 500)
	in.AddressCNLatin = clean(in.AddressCNLatin, 500)
	in.PromisedDays, in.Notes = clean(in.PromisedDays, 20), clean(in.Notes, 1000)
	if in.Name == "" {
		return httpx.BadRequest("Enter the cargo name")
	}
	return nil
}

var (
	goodsTypes = []string{"General", "Electronics", "Batteries", "Fragile", "Large / bulky", "Any"}
	chargedBy  = []string{"per kg", "per m³", "per item", "minimum charge"}
)

func (h *Handler) loadCargo(r *http.Request, onlyID string) ([]Cargo, error) {
	ctx := r.Context()
	rows, err := h.db.QueryContext(ctx, `
		SELECT c.id, c.code, c.name, c.contact, c.address_mn, c.address_cn, c.address_cn_latin, c.promised_days,
		       c.delivers_dornod, c.customs_included, c.pays_sellers, c.notes,
		       COALESCE(o.cnt, 0), COALESCE(o.paid, 0), d.avg_days
		FROM cargo_companies c
		LEFT JOIN (SELECT cargo_id, count(*) AS cnt, sum(cargo_cost) AS paid FROM china_order_totals GROUP BY cargo_id) o
		       ON o.cargo_id = c.id
		LEFT JOIN (SELECT cargo_id, avg(arrived_on - shipped_on)::float8 AS avg_days
		           FROM china_orders WHERE deleted_at IS NULL AND arrived_on IS NOT NULL AND shipped_on IS NOT NULL
		           GROUP BY cargo_id) d
		       ON d.cargo_id = c.id
		WHERE c.deleted_at IS NULL AND ($1::uuid IS NULL OR c.id = $1)
		ORDER BY c.code`, nullIfEmpty(onlyID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Cargo{}
	byID := map[string]int{}
	for rows.Next() {
		var c Cargo
		var avg sql.NullFloat64
		if err := rows.Scan(&c.ID, &c.Code, &c.Name, &c.Contact, &c.AddressMN, &c.AddressCN, &c.AddressCNLatin, &c.PromisedDays,
			&c.DeliversDornod, &c.CustomsIncluded, &c.PaysSellers, &c.Notes, &c.Orders, &c.Paid, &avg); err != nil {
			return nil, err
		}
		if avg.Valid {
			c.AvgDays = &avg.Float64
		}
		c.Prices = []Price{}
		byID[c.ID] = len(list)
		list = append(list, c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	prows, err := h.db.QueryContext(ctx, `
		SELECT id, cargo_id, goods_type, charged_by, price, notes FROM cargo_prices
		WHERE deleted_at IS NULL AND ($1::uuid IS NULL OR cargo_id = $1)
		ORDER BY created_at`, nullIfEmpty(onlyID))
	if err != nil {
		return nil, err
	}
	defer prows.Close()
	for prows.Next() {
		var p Price
		var cargoID string
		var price sql.NullInt64
		if err := prows.Scan(&p.ID, &cargoID, &p.GoodsType, &p.ChargedBy, &price, &p.Notes); err != nil {
			return nil, err
		}
		if price.Valid {
			p.Price = &price.Int64
		}
		if i, ok := byID[cargoID]; ok {
			list[i].Prices = append(list[i].Prices, p)
		}
	}
	return list, prows.Err()
}

func (h *Handler) oneCargo(w http.ResponseWriter, r *http.Request, id string, status int) error {
	list, err := h.loadCargo(r, id)
	if err != nil {
		return err
	}
	if len(list) == 0 {
		return httpx.NotFound("Cargo not found")
	}
	return httpx.WriteJSON(w, status, list[0])
}

func (h *Handler) listCargo(w http.ResponseWriter, r *http.Request) error {
	list, err := h.loadCargo(r, "")
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (h *Handler) createCargo(w http.ResponseWriter, r *http.Request) error {
	var in cargoInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	var id string
	err := h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		return tx.QueryRowContext(r.Context(), `
			INSERT INTO cargo_companies (name, contact, address_mn, address_cn, address_cn_latin, promised_days,
			                             delivers_dornod, customs_included, pays_sellers, notes)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
			in.Name, in.Contact, in.AddressMN, in.AddressCN, in.AddressCNLatin, in.PromisedDays,
			in.DeliversDornod, in.CustomsIncluded, in.PaysSellers, in.Notes).Scan(&id)
	})
	if err != nil {
		return err
	}
	return h.oneCargo(w, r, id, http.StatusCreated)
}

func (h *Handler) updateCargo(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in cargoInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(r.Context(), `
			UPDATE cargo_companies SET name = $2, contact = $3, address_mn = $4, address_cn = $5, address_cn_latin = $6,
			       promised_days = $7, delivers_dornod = $8, customs_included = $9, pays_sellers = $10, notes = $11
			WHERE id = $1 AND deleted_at IS NULL`,
			id, in.Name, in.Contact, in.AddressMN, in.AddressCN, in.AddressCNLatin, in.PromisedDays,
			in.DeliversDornod, in.CustomsIncluded, in.PaysSellers, in.Notes)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Cargo not found")
		}
		return nil
	})
	if err != nil {
		return err
	}
	return h.oneCargo(w, r, id, http.StatusOK)
}

func (h *Handler) addPrice(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in struct {
		GoodsType string `json:"goods_type"`
		ChargedBy string `json:"charged_by"`
		Price     *int64 `json:"price"`
		Notes     string `json:"notes"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !slices.Contains(goodsTypes, in.GoodsType) || !slices.Contains(chargedBy, in.ChargedBy) {
		return httpx.BadRequest("Unknown goods type or charge type")
	}
	if in.Price != nil && *in.Price < 0 {
		return httpx.BadRequest("Price can't be negative")
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		_, err := tx.ExecContext(r.Context(), `
			INSERT INTO cargo_prices (cargo_id, goods_type, charged_by, price, notes)
			SELECT id, $2, $3, $4, $5 FROM cargo_companies WHERE id = $1 AND deleted_at IS NULL`,
			id, in.GoodsType, in.ChargedBy, in.Price, clean(in.Notes, 300))
		return err
	})
	if err != nil {
		return err
	}
	return h.oneCargo(w, r, id, http.StatusCreated)
}

func (h *Handler) deletePrice(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		_, err := tx.ExecContext(r.Context(), `UPDATE cargo_prices SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL`, id)
		return err
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

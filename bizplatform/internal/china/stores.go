package china

import (
	"database/sql"
	"net/http"
	"slices"

	"bizplatform/internal/platform/httpx"
)

// Store is a shop in China you buy from. Orders, money and test numbers are counted.
type Store struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	Platform       string `json:"platform"`
	Link           string `json:"link"`
	WeChat         string `json:"wechat"`
	Rating         int    `json:"rating"`
	ReturnDays     int    `json:"return_days"`
	WarrantyMonths int    `json:"warranty_months"`
	Notes          string `json:"notes"`
	Orders         int    `json:"orders"`
	Spent          int64  `json:"spent"`  // tögrög, all costs included
	Tested         int    `json:"tested"` // items tested from this store
	Passed         int    `json:"passed"`
}

type storeInput struct {
	Name           string `json:"name"`
	Platform       string `json:"platform"`
	Link           string `json:"link"`
	WeChat         string `json:"wechat"`
	Rating         int    `json:"rating"`
	ReturnDays     int    `json:"return_days"`
	WarrantyMonths int    `json:"warranty_months"`
	Notes          string `json:"notes"`
}

var platforms = []string{"Taobao", "1688", "JD", "Pinduoduo", "AliExpress", "Alibaba", "Other"}

func (in *storeInput) check() error {
	in.Name, in.Link, in.WeChat, in.Notes = clean(in.Name, 120), clean(in.Link, 500), clean(in.WeChat, 120), clean(in.Notes, 1000)
	switch {
	case in.Name == "":
		return httpx.BadRequest("Enter the store name")
	case !slices.Contains(platforms, in.Platform):
		in.Platform = "Other"
	}
	if in.Rating < 1 || in.Rating > 5 {
		return httpx.BadRequest("Rating must be 1 to 5")
	}
	if in.ReturnDays < 0 || in.ReturnDays > 365 || in.WarrantyMonths < 0 || in.WarrantyMonths > 120 {
		return httpx.BadRequest("Return days 0–365, warranty 0–120 months")
	}
	return nil
}

const storeSelect = `
	SELECT s.id, s.code, s.name, s.platform, s.link, s.wechat, s.rating, s.return_days, s.warranty_months, s.notes,
	       COALESCE(o.cnt, 0), COALESCE(o.spent, 0), COALESCE(t.tested, 0), COALESCE(t.passed, 0)
	FROM china_stores s
	LEFT JOIN (SELECT store_id, count(*) AS cnt, sum(total) AS spent FROM china_order_totals GROUP BY store_id) o
	       ON o.store_id = s.id
	LEFT JOIN (SELECT co.store_id, sum(pt.tested) AS tested, sum(pt.passed) AS passed
	           FROM product_tests pt JOIN china_orders co ON co.id = pt.order_id
	           WHERE pt.deleted_at IS NULL GROUP BY co.store_id) t
	       ON t.store_id = s.id
	WHERE s.deleted_at IS NULL`

func scanStore(row interface{ Scan(...any) error }) (Store, error) {
	var s Store
	err := row.Scan(&s.ID, &s.Code, &s.Name, &s.Platform, &s.Link, &s.WeChat, &s.Rating, &s.ReturnDays,
		&s.WarrantyMonths, &s.Notes, &s.Orders, &s.Spent, &s.Tested, &s.Passed)
	return s, err
}

func (h *Handler) storeByID(r *http.Request, id string) (Store, error) {
	s, err := scanStore(h.db.QueryRowContext(r.Context(), storeSelect+` AND s.id = $1`, id))
	if err == sql.ErrNoRows {
		return s, httpx.NotFound("Store not found")
	}
	return s, err
}

func (h *Handler) listStores(w http.ResponseWriter, r *http.Request) error {
	rows, err := h.db.QueryContext(r.Context(), storeSelect+` ORDER BY s.code`)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []Store{}
	for rows.Next() {
		s, err := scanStore(rows)
		if err != nil {
			return err
		}
		items = append(items, s)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) createStore(w http.ResponseWriter, r *http.Request) error {
	var in storeInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	var id string
	err := h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		return tx.QueryRowContext(r.Context(), `
			INSERT INTO china_stores (name, platform, link, wechat, rating, return_days, warranty_months, notes)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
			in.Name, in.Platform, in.Link, in.WeChat, in.Rating, in.ReturnDays, in.WarrantyMonths, in.Notes).Scan(&id)
	})
	if err != nil {
		return err
	}
	s, err := h.storeByID(r, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, s)
}

func (h *Handler) updateStore(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in storeInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(r.Context(), `
			UPDATE china_stores SET name = $2, platform = $3, link = $4, wechat = $5, rating = $6,
			       return_days = $7, warranty_months = $8, notes = $9
			WHERE id = $1 AND deleted_at IS NULL`,
			id, in.Name, in.Platform, in.Link, in.WeChat, in.Rating, in.ReturnDays, in.WarrantyMonths, in.Notes)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Store not found")
		}
		return nil
	})
	if err != nil {
		return err
	}
	s, err := h.storeByID(r, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, s)
}

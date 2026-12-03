package china

import (
	"database/sql"
	"net/http"

	"bizplatform/internal/platform/httpx"
)

// Test: how many items of a product were tested and how many work.
type Test struct {
	ID          string  `json:"id"`
	Code        string  `json:"code"`
	TestedOn    string  `json:"tested_on"`
	OrderID     *string `json:"order_id"`
	OrderCode   *string `json:"order_code"`
	ProductName string  `json:"product_name"`
	Tested      int     `json:"tested"`
	Passed      int     `json:"passed"`
	Tool        string  `json:"tool"`
	Notes       string  `json:"notes"`
}

func (h *Handler) listTests(w http.ResponseWriter, r *http.Request) error {
	rows, err := h.db.QueryContext(r.Context(), `
		SELECT t.id, t.code, t.tested_on, o.id, o.code, t.product_name, t.tested, t.passed, t.tool, t.notes
		FROM product_tests t
		LEFT JOIN china_orders o ON o.id = t.order_id
		WHERE t.deleted_at IS NULL
		ORDER BY t.tested_on DESC, t.code DESC
		LIMIT 500`)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []Test{}
	for rows.Next() {
		var t Test
		var on sql.NullTime
		var orderID, orderCode sql.NullString
		if err := rows.Scan(&t.ID, &t.Code, &on, &orderID, &orderCode, &t.ProductName, &t.Tested, &t.Passed,
			&t.Tool, &t.Notes); err != nil {
			return err
		}
		if d := dateText(on); d != nil {
			t.TestedOn = *d
		}
		if orderID.Valid {
			t.OrderID, t.OrderCode = &orderID.String, &orderCode.String
		}
		items = append(items, t)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) createTest(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		OrderID     string `json:"order_id"`
		ProductName string `json:"product_name"`
		Tested      int    `json:"tested"`
		Passed      int    `json:"passed"`
		Tool        string `json:"tool"`
		Notes       string `json:"notes"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.ProductName = clean(in.ProductName, 200)
	switch {
	case in.OrderID != "" && !isUUID(in.OrderID):
		return httpx.BadRequest("Choose an order")
	case in.ProductName == "":
		return httpx.BadRequest("Enter the product")
	case in.Tested <= 0 || in.Passed < 0 || in.Passed > in.Tested:
		return httpx.BadRequest(`"How many work" must be between 0 and how many were tested`)
	}
	err := h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		_, err := tx.ExecContext(r.Context(), `
			INSERT INTO product_tests (order_id, product_name, tested, passed, tool, notes)
			VALUES ($1, $2, $3, $4, $5, $6)`,
			nullIfEmpty(in.OrderID), in.ProductName, in.Tested, in.Passed, clean(in.Tool, 300), clean(in.Notes, 1000))
		return err
	})
	if err != nil {
		return err
	}
	return h.listTests(w, r)
}

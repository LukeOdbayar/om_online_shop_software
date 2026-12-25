package returns

import (
	"context"
	"database/sql"
	"net/http"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/sales"
)

// decision is what the shop does with the item. Each outcome uses only its own fields.
type decision struct {
	Outcome      string `json:"outcome"`
	Found        string `json:"found"`
	PartsCost    int64  `json:"parts_cost"`     // repair
	RefundAmount int64  `json:"refund_amount"`  // refund
	AccountID    string `json:"account_id"`     // refund: paid back from
	RepairPrice  int64  `json:"repair_price"`   // paid
	ChinaStoreID string `json:"china_store_id"` // china
}

// nextStep is where each outcome sends the ticket.
var nextStep = map[string]string{
	"repair": "ready", "cantfix": "ready", "swap": "ready", "paid": "ready",
	"china":  "waiting",
	"refund": "done", // the money is given back at once and we keep the broken one
}

func (d *decision) check() error {
	d.Found = clean(d.Found, 1000)
	switch {
	case nextStep[d.Outcome] == "":
		return httpx.BadRequest("Choose what to do")
	case d.Outcome == "repair" && (d.PartsCost < 0 || d.PartsCost > maxPrice):
		return httpx.BadRequest("Check what the parts cost")
	case d.Outcome == "refund" && d.RefundAmount <= 0:
		return httpx.BadRequest("Enter how much to give back")
	case d.Outcome == "refund" && !isUUID(d.AccountID):
		return httpx.BadRequest("Choose where the money is paid back from")
	case d.Outcome == "paid" && (d.RepairPrice <= 0 || d.RepairPrice > maxPrice):
		return httpx.BadRequest("Enter a price above 0")
	case d.Outcome == "china" && !isUUID(d.ChinaStoreID):
		return httpx.BadRequest("Choose the China store")
	}
	return nil
}

// POST /api/v1/returns/{id}/decide   {"outcome": "refund", "found": "…", "refund_amount": 150000, "account_id": "…"}
// All in one go: the stock, the money and the ticket. It can't be changed later.
func (h *Handler) decide(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in decision
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	err = h.inTicket(r, id, "checking", func(ctx context.Context, tx *sql.Tx) error {
		var code string
		var saleID, lineID, productID *string
		if err := tx.QueryRowContext(ctx, `
			SELECT t.code, t.sale_id, t.sale_item_id, i.product_id
			FROM returns t LEFT JOIN sale_items i ON i.id = t.sale_item_id WHERE t.id = $1`, id).Scan(
			&code, &saleID, &lineID, &productID); err != nil {
			return err
		}

		var partsCost, swapCost int64
		var refund, repairPrice, account, store any // nil = not this outcome
		switch in.Outcome {
		case "repair":
			partsCost = in.PartsCost
		case "paid":
			repairPrice = in.RepairPrice
		case "china":
			var found bool
			if err := tx.QueryRowContext(ctx,
				`SELECT EXISTS (SELECT 1 FROM china_stores WHERE id = $1 AND deleted_at IS NULL)`, in.ChinaStoreID).Scan(&found); err != nil {
				return err
			}
			if !found {
				return httpx.BadRequest("Choose the China store")
			}
			store = in.ChinaStoreID
		case "swap":
			if productID == nil {
				return httpx.BadRequest("Only a product that was bought here can be swapped")
			}
			var err error
			if swapCost, err = giveNew(ctx, tx, *productID, id, code); err != nil {
				return err
			}
			if err := keepBroken(ctx, tx, *productID, id, code); err != nil {
				return err
			}
		case "refund":
			if saleID == nil || lineID == nil {
				return httpx.BadRequest("Only something that was bought here can be refunded")
			}
			if err := giveBack(ctx, tx, *saleID, *lineID, id, in); err != nil {
				return err
			}
			if productID != nil {
				if err := keepBroken(ctx, tx, *productID, id, code); err != nil {
					return err
				}
			}
			refund, account = in.RefundAmount, in.AccountID
		}

		if _, err := tx.ExecContext(ctx, `
			UPDATE returns SET status = $2, outcome = $3, found = $4, decided_at = now(), parts_cost = $5, swap_cost = $6,
			                   refund_amount = $7, refund_account_id = $8, repair_price = $9, china_store_id = $10
			WHERE id = $1`,
			id, nextStep[in.Outcome], in.Outcome, in.Found, partsCost, swapCost, refund, account, repairPrice, store); err != nil {
			return err
		}
		return addEvent(ctx, tx, id, in.Outcome)
	})
	if err != nil {
		return err
	}
	return h.writeTicket(w, r, http.StatusOK, id)
}

// giveNew takes one from stock for the customer. It answers what that one cost the shop.
func giveNew(ctx context.Context, tx *sql.Tx, productID, ticketID, code string) (cost int64, err error) {
	var stock int
	if err := tx.QueryRowContext(ctx,
		`SELECT stock_qty, last_cost FROM products WHERE id = $1 FOR UPDATE`, productID).Scan(&stock, &cost); err != nil {
		return 0, err
	}
	if stock < 1 {
		return 0, sales.ErrNotEnough
	}
	if _, err := tx.ExecContext(ctx, `UPDATE products SET stock_qty = $2 WHERE id = $1`, productID, stock-1); err != nil {
		return 0, err
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO stock_moves (product_id, change, stock_after, reason, note, return_id)
		VALUES ($1, -1, $2, 'swap', $3, $4)`, productID, stock-1, code, ticketID)
	return cost, err
}

// keepBroken puts the customer's broken one with the other broken ones. The stock for sale stays the same.
func keepBroken(ctx context.Context, tx *sql.Tx, productID, ticketID, code string) error {
	var stock int
	if err := tx.QueryRowContext(ctx,
		`UPDATE products SET broken_qty = broken_qty + 1 WHERE id = $1 RETURNING stock_qty`, productID).Scan(&stock); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `
		INSERT INTO stock_moves (product_id, change, stock_after, reason, note, return_id)
		VALUES ($1, 0, $2, 'broken', $3, $4)`, productID, stock, code, ticketID)
	return err
}

// giveBack saves the refund, never more than what was paid for the line.
func giveBack(ctx context.Context, tx *sql.Tx, saleID, lineID, ticketID string, in decision) error {
	// Lock the sale first, then look at what was paid: two refunds at once can't give back too much.
	var locked string
	if err := tx.QueryRowContext(ctx, `SELECT id FROM sales WHERE id = $1 FOR UPDATE`, saleID).Scan(&locked); err != nil {
		return err
	}
	var most int64
	if err := tx.QueryRowContext(ctx, refundMax, lineID).Scan(&most); err != nil {
		return err
	}
	if in.RefundAmount > most {
		return errTooMuch
	}
	var found bool
	if err := tx.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM money_accounts WHERE id = $1 AND active AND deleted_at IS NULL)`, in.AccountID).Scan(&found); err != nil {
		return err
	}
	if !found {
		return httpx.BadRequest("Choose where the money is paid back from")
	}
	_, err := tx.ExecContext(ctx, `
		INSERT INTO sale_refunds (sale_id, sale_item_id, return_id, amount, account_id) VALUES ($1, $2, $3, $4, $5)`,
		saleID, lineID, ticketID, in.RefundAmount, in.AccountID)
	return err
}

// POST /api/v1/returns/{id}/arrived – the new one came from China.
func (h *Handler) arrived(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	err = h.inTicket(r, id, "waiting", func(ctx context.Context, tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `UPDATE returns SET status = 'ready' WHERE id = $1`, id); err != nil {
			return err
		}
		return addEvent(ctx, tx, id, "arrived")
	})
	if err != nil {
		return err
	}
	return h.writeTicket(w, r, http.StatusOK, id)
}

// POST /api/v1/returns/{id}/collect   {"method": "cash"} for a paid repair, {} for everything else.
// A paid repair is paid in full now and becomes a sale.
func (h *Handler) collect(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in struct {
		Method string `json:"method"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	err = h.inTicket(r, id, "ready", func(ctx context.Context, tx *sql.Tx) error {
		var outcome, item string
		var price *int64
		var customerID, saleID *string
		if err := tx.QueryRowContext(ctx,
			`SELECT outcome, item_name, repair_price, customer_id FROM returns WHERE id = $1`, id).Scan(
			&outcome, &item, &price, &customerID); err != nil {
			return err
		}
		if outcome == "paid" && price != nil {
			if !sales.ValidMethod(in.Method) {
				return httpx.BadRequest("Choose how it was paid")
			}
			made, err := sales.Create(ctx, tx, sales.NewSale{
				CustomerID: customerID,
				Method:     in.Method,
				Paid:       *price,
				Lines:      []sales.Line{{Name: "Repair: " + item, Qty: 1, Price: *price}},
			})
			if err != nil {
				return err
			}
			saleID = &made.ID
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE returns SET status = 'done', repair_sale_id = $2 WHERE id = $1`, id, saleID); err != nil {
			return err
		}
		return addEvent(ctx, tx, id, "collected")
	})
	if err != nil {
		return err
	}
	return h.writeTicket(w, r, http.StatusOK, id)
}

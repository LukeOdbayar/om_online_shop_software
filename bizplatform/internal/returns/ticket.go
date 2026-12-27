package returns

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/sales"
)

// Ticket is everything about one item that was brought in.
type Ticket struct {
	Row
	Serial        string     `json:"serial"`
	LeftWithUs    []string   `json:"left_with_us"` // box, cable, bag
	Looks         string     `json:"looks"`
	Found         string     `json:"found"`
	PartsCost     int64      `json:"parts_cost"`
	SwapCost      int64      `json:"swap_cost"`
	RefundAccount string     `json:"refund_account"`
	ChinaStore    string     `json:"china_store"`
	TakenBy       string     `json:"taken_by"`
	Sale          *SaleLine  `json:"sale"`        // where it was bought, null = not here
	RefundMax     int64      `json:"refund_max"`  // what can still be given back
	Product       *Product   `json:"product"`     // null = a service, or not bought here
	RepairSale    *SaleRef   `json:"repair_sale"` // the sale of a collected paid repair
	Events        []Event    `json:"events"`      // oldest first
	Photos        []Photo    `json:"photos"`
	Shop          sales.Shop `json:"shop"` // printed at the top of the ticket
}

type SaleRef struct {
	ID   string `json:"id"`
	Code string `json:"code"`
}

type SaleLine struct {
	SaleRef
	SoldAt time.Time `json:"sold_at"`
	Qty    int       `json:"qty"`
	Price  int64     `json:"price"` // of one
}

type Product struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Stock  int    `json:"stock"`
	Broken int    `json:"broken"`
	Cost   int64  `json:"cost"` // of one, 0 = not known
}

type Photo struct {
	ID string    `json:"id"`
	At time.Time `json:"at"`
}

type Event struct {
	At   time.Time `json:"at"`
	What string    `json:"what"`
	Who  string    `json:"who"`
}

// refundMax is what can still be given back for a sale line ($1): what was paid for it, less earlier refunds.
// When the sale is not fully paid, never more than the money that really came in.
const refundMax = `
	SELECT GREATEST(LEAST(
	         i.qty * i.price - COALESCE((SELECT sum(amount) FROM sale_refunds WHERE sale_item_id = i.id AND deleted_at IS NULL), 0),
	         t.paid          - COALESCE((SELECT sum(amount) FROM sale_refunds WHERE sale_id = i.sale_id AND deleted_at IS NULL), 0)
	       ), 0)::bigint
	FROM sale_items i JOIN sale_totals t ON t.id = i.sale_id WHERE i.id = $1`

func loadTicket(ctx context.Context, q queryer, id string) (Ticket, error) {
	var t Ticket
	row, err := scanRow(q.QueryRowContext(ctx, rowSelect+` AND t.id = $1`, id))
	if err == sql.ErrNoRows {
		return t, httpx.NotFound("Ticket not found")
	}
	if err != nil {
		return t, err
	}
	t.Row = row

	var left string
	var saleID, saleCode, lineID, repairID, repairCode, productCode, productName *string
	var soldAt *time.Time
	var line SaleLine
	var p Product
	err = q.QueryRowContext(ctx, `
		SELECT t.serial, array_to_string(t.left_with_us, ','), t.looks, t.found, t.parts_cost, t.swap_cost,
		       COALESCE(a.name, ''), COALESCE(st.name, ''), COALESCE(u.full_name, ''),
		       s.id, s.code, s.sold_at, i.id, COALESCE(i.qty, 0), COALESCE(i.price, 0),
		       rs.id, rs.code,
		       p.code, p.name, COALESCE(p.stock_qty, 0), COALESCE(p.broken_qty, 0), COALESCE(p.last_cost, 0)
		FROM returns t
		LEFT JOIN money_accounts a ON a.id = t.refund_account_id
		LEFT JOIN china_stores st ON st.id = t.china_store_id
		LEFT JOIN users u ON u.id = t.created_by
		LEFT JOIN sales s ON s.id = t.sale_id
		LEFT JOIN sale_items i ON i.id = t.sale_item_id
		LEFT JOIN products p ON p.id = i.product_id
		LEFT JOIN sales rs ON rs.id = t.repair_sale_id
		WHERE t.id = $1`, id).Scan(&t.Serial, &left, &t.Looks, &t.Found, &t.PartsCost, &t.SwapCost,
		&t.RefundAccount, &t.ChinaStore, &t.TakenBy,
		&saleID, &saleCode, &soldAt, &lineID, &line.Qty, &line.Price,
		&repairID, &repairCode,
		&productCode, &productName, &p.Stock, &p.Broken, &p.Cost)
	if err != nil {
		return t, err
	}
	t.LeftWithUs = []string{}
	if left != "" {
		t.LeftWithUs = strings.Split(left, ",")
	}
	if saleID != nil && saleCode != nil && soldAt != nil && lineID != nil {
		line.ID, line.Code, line.SoldAt = *saleID, *saleCode, *soldAt
		t.Sale = &line
		if err := q.QueryRowContext(ctx, refundMax, *lineID).Scan(&t.RefundMax); err != nil {
			return t, err
		}
	}
	if productCode != nil && productName != nil {
		p.Code, p.Name = *productCode, *productName
		t.Product = &p
	}
	if repairID != nil && repairCode != nil {
		t.RepairSale = &SaleRef{*repairID, *repairCode}
	}

	t.Events = []Event{}
	events, err := q.QueryContext(ctx, `
		SELECT e.at, e.what, COALESCE(u.full_name, '')
		FROM return_events e LEFT JOIN users u ON u.id = e.created_by
		WHERE e.return_id = $1 ORDER BY e.at, e.id`, id)
	if err != nil {
		return t, err
	}
	defer events.Close()
	for events.Next() {
		var e Event
		if err := events.Scan(&e.At, &e.What, &e.Who); err != nil {
			return t, err
		}
		t.Events = append(t.Events, e)
	}
	if err := events.Err(); err != nil {
		return t, err
	}

	t.Photos = []Photo{}
	photos, err := q.QueryContext(ctx, `SELECT id, created_at FROM return_photos WHERE return_id = $1 ORDER BY created_at, id`, id)
	if err != nil {
		return t, err
	}
	defer photos.Close()
	for photos.Next() {
		var p Photo
		if err := photos.Scan(&p.ID, &p.At); err != nil {
			return t, err
		}
		t.Photos = append(t.Photos, p)
	}
	if err := photos.Err(); err != nil {
		return t, err
	}
	t.Shop, err = sales.LoadShop(ctx, q)
	return t, err
}

// writeTicket answers with the ticket as it is now.
func (h *Handler) writeTicket(w http.ResponseWriter, r *http.Request, status int, id string) error {
	t, err := loadTicket(r.Context(), h.db, id)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, status, t)
}

func (h *Handler) getTicket(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	return h.writeTicket(w, r, http.StatusOK, id)
}

// takeInInput is an item someone brings in: bought here (sale_item_id), or a paid repair of anything else.
type takeInInput struct {
	SaleItemID    string   `json:"sale_item_id"`
	CustomerName  string   `json:"customer_name"`
	CustomerPhone string   `json:"customer_phone"`
	ItemName      string   `json:"item_name"` // only when it was not bought here
	Serial        string   `json:"serial"`
	ProblemType   string   `json:"problem_type"`
	Problem       string   `json:"problem"` // in the customer's words
	LeftWithUs    []string `json:"left_with_us"`
	Looks         string   `json:"looks"`
}

var phoneRe = regexp.MustCompile(`^[0-9]{8}$`)

func (in *takeInInput) check() error {
	in.CustomerName, in.ItemName, in.Serial = clean(in.CustomerName, 200), clean(in.ItemName, 200), clean(in.Serial, 100)
	in.Problem, in.Looks = clean(in.Problem, 1000), clean(in.Looks, 500)
	in.CustomerPhone = strings.NewReplacer(" ", "", "-", "").Replace(in.CustomerPhone)
	slices.Sort(in.LeftWithUs)
	in.LeftWithUs = slices.Compact(in.LeftWithUs)
	bought := in.SaleItemID != ""
	switch {
	case bought && !isUUID(in.SaleItemID):
		return httpx.BadRequest("Choose the item from the receipt")
	case !bought && in.CustomerName == "":
		return httpx.BadRequest("Enter the customer's name")
	case !bought && in.ItemName == "":
		return httpx.BadRequest("Enter what the item is")
	case (!bought || in.CustomerPhone != "") && !phoneRe.MatchString(in.CustomerPhone):
		return httpx.BadRequest("The phone number must have 8 digits")
	case !slices.Contains(problemTypes, in.ProblemType):
		return httpx.BadRequest("Choose what is wrong")
	case in.ProblemType == "other" && in.Problem == "":
		return httpx.BadRequest("Write what is wrong")
	case !onlyFrom(in.LeftWithUs, leftThings):
		return httpx.BadRequest("left_with_us can be box, cable and bag")
	}
	return nil
}

// POST /api/v1/returns
func (h *Handler) takeIn(w http.ResponseWriter, r *http.Request) error {
	var in takeInInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	ctx := r.Context()
	var id string
	err := h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var customerID, saleID, lineID, until *string
		var under bool
		if in.SaleItemID != "" {
			// Lock the line first, so the same item can't be taken in twice at the same time.
			err := tx.QueryRowContext(ctx, `SELECT id FROM sale_items WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, in.SaleItemID).Scan(&lineID)
			if err == sql.ErrNoRows {
				return httpx.NotFound("Sale not found")
			}
			if err != nil {
				return err
			}
			var free bool
			err = tx.QueryRowContext(ctx, `
				SELECT l.name, l.warranty_until, l.under_warranty, l.free, s.id, s.customer_id
				FROM (`+lineSelect+` AND i.id = $2) l JOIN sales s ON s.id = l.sale_id`, timeZone, in.SaleItemID).Scan(
				&in.ItemName, &until, &under, &free, &saleID, &customerID)
			if err == sql.ErrNoRows {
				return httpx.NotFound("Sale not found")
			}
			if err != nil {
				return err
			}
			if !free {
				return errAlreadyIn
			}
		}
		if customerID != nil {
			in.CustomerName, in.CustomerPhone = "", "" // the customer list already knows
		} else if in.CustomerPhone != "" {
			// Someone from the customer list: their window shows this ticket too.
			err := tx.QueryRowContext(ctx, `SELECT id FROM customers WHERE phone = $1 AND deleted_at IS NULL`, in.CustomerPhone).Scan(&customerID)
			if err != nil && err != sql.ErrNoRows {
				return err
			}
		}
		if err := tx.QueryRowContext(ctx, `
			INSERT INTO returns (customer_id, customer_name, customer_phone, sale_id, sale_item_id, item_name, serial,
			                     problem_type, problem, left_with_us, looks, warranty_until, under_warranty)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, string_to_array($10, ','), $11, $12::date, $13) RETURNING id`,
			customerID, in.CustomerName, in.CustomerPhone, saleID, lineID, in.ItemName, in.Serial,
			in.ProblemType, in.Problem, strings.Join(in.LeftWithUs, ","), in.Looks, until, under).Scan(&id); err != nil {
			return err
		}
		return addEvent(ctx, tx, id, "taken_in")
	})
	if err != nil {
		return err
	}
	return h.writeTicket(w, r, http.StatusCreated, id)
}

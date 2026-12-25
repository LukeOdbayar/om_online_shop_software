package money

import (
	"context"
	"net/http"
	"time"

	"bizplatform/internal/platform/httpx"
)

// Totals of one month. Always:
//
//	sales − cost_of_goods − no_cost_sales = profit_from_sales
//	profit_from_sales − refunds − warranty_cost + other_income − expenses = profit
//
// What a refunded item cost stays counted: it came back broken.
type Totals struct {
	Sales           int64 `json:"sales"`
	SalesCount      int   `json:"sales_count"`
	CostOfGoods     int64 `json:"cost_of_goods"`
	NoCostSales     int64 `json:"no_cost_sales"` // sold for this much, but the cost is not known: no profit counted
	NoCostCount     int   `json:"no_cost_count"`
	ProfitFromSales int64 `json:"profit_from_sales"`
	Refunds         int64 `json:"refunds"`       // given back to customers
	WarrantyCost    int64 `json:"warranty_cost"` // new ones given for broken ones, and parts of free repairs
	OtherIncome     int64 `json:"other_income"`
	Expenses        int64 `json:"expenses"`
	Profit          int64 `json:"profit"`
}

type MonthRow struct {
	Month    string `json:"month"`     // 2026-12
	MoneyIn  int64  `json:"money_in"`  // sales + other income
	MoneyOut int64  `json:"money_out"` // what the sold products cost + refunds + warranty cost + expenses
	Profit   int64  `json:"profit"`
}

type Amount struct {
	Name   string `json:"name"`
	Amount int64  `json:"amount"`
}

type Profit struct {
	Month string `json:"month"`
	Totals
	ExpensesByType []Amount   `json:"expenses_by_type"`
	OwedNow        int64      `json:"owed_now"`
	UnpaidBills    []Amount   `json:"unpaid_bills"`
	Months         []MonthRow `json:"months"` // oldest first
	SinceStart     int64      `json:"since_start"`
}

// GET /api/v1/profit?month=2026-12
func (h *Handler) profit(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	month, err := readMonth(r.URL.Query().Get("month"), today())
	if err != nil {
		return err
	}
	out := Profit{Month: month.Format("2006-01"), ExpensesByType: []Amount{}, UnpaidBills: []Amount{}}

	if out.Totals, out.Months, err = h.allMonths(ctx, out.Month); err != nil {
		return err
	}
	for _, m := range out.Months {
		out.SinceStart += m.Profit
	}
	if out.ExpensesByType, err = h.expensesByType(ctx, month); err != nil {
		return err
	}
	if err := h.db.QueryRowContext(ctx, `SELECT COALESCE(sum(owes), 0)::bigint FROM sale_totals`).Scan(&out.OwedNow); err != nil {
		return err
	}
	bills, err := loadBills(ctx, h.db, month)
	if err != nil {
		return err
	}
	for _, b := range bills {
		if b.Status != "paid" {
			out.UnpaidBills = append(out.UnpaidBills, Amount{b.Name, b.Amount})
		}
	}
	return httpx.WriteJSON(w, http.StatusOK, out)
}

// allMonths adds up every month from the first one with any activity until now.
// It also gives the full totals of the chosen month (zeros if nothing happened in it).
// Profit from sales comes from the sale_totals view, the same as on the Sales page.
func (h *Handler) allMonths(ctx context.Context, chosen string) (Totals, []MonthRow, error) {
	var found Totals
	rows, err := h.db.QueryContext(ctx, `
		WITH sold AS (
		  SELECT date_trunc('month', sold_at AT TIME ZONE $1)::date AS m, sum(total) AS sales, count(*) AS cnt,
		         sum(profit) AS profit, sum(no_cost) AS no_cost
		  FROM sale_totals GROUP BY 1
		), lines AS (
		  SELECT date_trunc('month', s.sold_at AT TIME ZONE $1)::date AS m, sum(i.qty * i.cost) AS cost,
		         sum(i.qty * i.price) FILTER (WHERE i.product_id IS NOT NULL AND i.cost = 0) AS no_cost_sales
		  FROM sale_items i JOIN sales s ON s.id = i.sale_id
		  WHERE i.deleted_at IS NULL AND s.deleted_at IS NULL GROUP BY 1
		), spent AS (
		  SELECT date_trunc('month', spent_on)::date AS m, sum(amount) AS amount
		  FROM expenses WHERE deleted_at IS NULL GROUP BY 1
		), income AS (
		  SELECT date_trunc('month', received_on)::date AS m, sum(amount) AS amount
		  FROM other_income WHERE deleted_at IS NULL GROUP BY 1
		), returned AS (
		  SELECT date_trunc('month', at AT TIME ZONE $1)::date AS m, sum(refund) AS refunds, sum(warranty) AS warranty
		  FROM return_costs GROUP BY 1
		), months AS (
		  SELECT generate_series(
		    LEAST((SELECT min(m) FROM sold), (SELECT min(m) FROM spent), (SELECT min(m) FROM income),
		          (SELECT min(m) FROM returned), $2::date)::timestamp,
		    $2::date::timestamp, interval '1 month')::date AS m
		)
		SELECT to_char(months.m, 'YYYY-MM'),
		       COALESCE(sold.sales, 0)::bigint, COALESCE(sold.cnt, 0), COALESCE(sold.profit, 0)::bigint, COALESCE(sold.no_cost, 0)::bigint,
		       COALESCE(lines.cost, 0)::bigint, COALESCE(lines.no_cost_sales, 0)::bigint,
		       COALESCE(spent.amount, 0)::bigint, COALESCE(income.amount, 0)::bigint,
		       COALESCE(returned.refunds, 0)::bigint, COALESCE(returned.warranty, 0)::bigint
		FROM months
		LEFT JOIN sold   ON sold.m   = months.m
		LEFT JOIN lines  ON lines.m  = months.m
		LEFT JOIN spent  ON spent.m  = months.m
		LEFT JOIN income ON income.m = months.m
		LEFT JOIN returned ON returned.m = months.m
		ORDER BY months.m`, timeZone, monthOf(today()).Format(dayFormat))
	if err != nil {
		return found, nil, err
	}
	defer rows.Close()
	months := []MonthRow{}
	for rows.Next() {
		var m string
		var t Totals
		if err := rows.Scan(&m, &t.Sales, &t.SalesCount, &t.ProfitFromSales, &t.NoCostCount,
			&t.CostOfGoods, &t.NoCostSales, &t.Expenses, &t.OtherIncome, &t.Refunds, &t.WarrantyCost); err != nil {
			return found, nil, err
		}
		t.Profit = t.ProfitFromSales - t.Refunds - t.WarrantyCost + t.OtherIncome - t.Expenses
		if m == chosen {
			found = t
		}
		months = append(months, MonthRow{m, t.Sales + t.OtherIncome, t.CostOfGoods + t.Refunds + t.WarrantyCost + t.Expenses, t.Profit})
	}
	return found, months, rows.Err()
}

// ProfitNow is the profit of today and of this month so far, added up the same way as allMonths.
func ProfitNow(ctx context.Context, q queryer) (day, month int64, err error) {
	now := today()
	first := monthOf(now)
	err = q.QueryRowContext(ctx, `
		WITH moves AS (
		  SELECT (sold_at AT TIME ZONE $1)::date AS on_day, profit AS amount FROM sale_totals
		  UNION ALL SELECT (at AT TIME ZONE $1)::date, -(refund + warranty) FROM return_costs
		  UNION ALL SELECT received_on, amount FROM other_income WHERE deleted_at IS NULL
		  UNION ALL SELECT spent_on, -amount FROM expenses WHERE deleted_at IS NULL
		)
		SELECT COALESCE(sum(amount) FILTER (WHERE on_day = $2::date), 0)::bigint, COALESCE(sum(amount), 0)::bigint
		FROM moves WHERE on_day >= $3::date AND on_day < $4::date`,
		timeZone, now.Format(dayFormat), first.Format(dayFormat), first.AddDate(0, 1, 0).Format(dayFormat)).Scan(&day, &month)
	return day, month, err
}

func (h *Handler) expensesByType(ctx context.Context, month time.Time) ([]Amount, error) {
	rows, err := h.db.QueryContext(ctx, `
		SELECT t.name, sum(e.amount)::bigint
		FROM expenses e JOIN expense_types t ON t.id = e.expense_type_id
		WHERE e.deleted_at IS NULL AND e.spent_on >= $1::date AND e.spent_on < $2::date
		GROUP BY t.id, t.name ORDER BY 2 DESC, 1`, month.Format(dayFormat), month.AddDate(0, 1, 0).Format(dayFormat))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Amount{}
	for rows.Next() {
		var a Amount
		if err := rows.Scan(&a.Name, &a.Amount); err != nil {
			return nil, err
		}
		items = append(items, a)
	}
	return items, rows.Err()
}

// Package product is the products module: products and product categories.
// Copy this folder's shape (model, repo, handler) for every new module.
package product

import (
	"strings"
	"time"

	"bizplatform/internal/platform/httpx"
)

type Product struct {
	ID             string    `json:"id"`
	Code           string    `json:"code"` // P-001
	Name           string    `json:"name"`
	Brand          string    `json:"brand"`
	Barcode        *string   `json:"barcode"`       // printed on the box, null = none
	CategoryCode   *string   `json:"category_code"` // C-01, or null
	CategoryName   *string   `json:"category_name"`
	SellPrice      int64     `json:"sell_price"` // whole tögrög
	StockQty       int       `json:"stock_qty"`
	BrokenQty      int       `json:"broken_qty"` // came back broken, not for sale
	LastCost       int64     `json:"last_cost"`  // real cost of one, 0 = not known yet
	MinStock       int       `json:"min_stock"`  // warn below this
	Coming         int       `json:"coming"`     // in China orders not in stock yet
	WarrantyMonths int       `json:"warranty_months"`
	Details        string    `json:"details"`
	PhotoURL       string    `json:"photo_url"`
	Version        int       `json:"version"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

// ProductInput is used for create (POST) and change (PATCH).
// In a PATCH, only the fields you send are changed.
type ProductInput struct {
	Code           *string `json:"code"`
	Name           *string `json:"name"`
	Brand          *string `json:"brand"`
	Barcode        *string `json:"barcode"` // "" = none
	CategoryCode   *string `json:"category_code"`
	SellPrice      *int64  `json:"sell_price"`
	WarrantyMonths *int    `json:"warranty_months"`
	Details        *string `json:"details"`
	PhotoURL       *string `json:"photo_url"`
	MinStock       *int    `json:"min_stock"`

	// Only when adding a product by hand (POST):
	StartStock *int   `json:"start_stock"` // how many you have now
	Cost       *int64 `json:"cost"`        // what one cost you
}

// apply copies the sent fields onto p.
func (in ProductInput) apply(p *Product) {
	if in.Code != nil {
		p.Code = strings.TrimSpace(*in.Code)
	}
	if in.Name != nil {
		p.Name = strings.TrimSpace(*in.Name)
	}
	if in.Brand != nil {
		p.Brand = strings.TrimSpace(*in.Brand)
	}
	if in.Barcode != nil {
		b := strings.TrimSpace(*in.Barcode)
		if b == "" {
			p.Barcode = nil
		} else {
			p.Barcode = &b
		}
	}
	if in.CategoryCode != nil {
		c := strings.TrimSpace(*in.CategoryCode)
		if c == "" {
			p.CategoryCode = nil
		} else {
			p.CategoryCode = &c
		}
	}
	if in.SellPrice != nil {
		p.SellPrice = *in.SellPrice
	}
	if in.WarrantyMonths != nil {
		p.WarrantyMonths = *in.WarrantyMonths
	}
	if in.Details != nil {
		p.Details = *in.Details
	}
	if in.PhotoURL != nil {
		p.PhotoURL = strings.TrimSpace(*in.PhotoURL)
	}
	if in.MinStock != nil {
		p.MinStock = *in.MinStock
	}
}

func (p Product) validate() error {
	switch {
	case len(p.Code) > 32:
		return httpx.BadRequest("Code is too long (max 32 characters)")
	case p.Name == "" || len(p.Name) > 200:
		return httpx.BadRequest("Name is required (max 200 characters)")
	case p.Barcode != nil && len(*p.Barcode) > 64:
		return httpx.BadRequest("Barcode is too long (max 64 characters)")
	case p.SellPrice < 0:
		return httpx.BadRequest("Sell price can't be negative")
	case p.WarrantyMonths < 0 || p.WarrantyMonths > 120:
		return httpx.BadRequest("Warranty must be 0 to 120 months")
	case p.MinStock < 0 || p.MinStock > 100000:
		return httpx.BadRequest("Low-stock warning must be 0 to 100000")
	}
	return nil
}

type Category struct {
	ID           string    `json:"id"`
	Code         string    `json:"code"` // C-01 (made for you if empty)
	Name         string    `json:"name"`
	Examples     string    `json:"examples"`
	NeedsLicense bool      `json:"needs_license"`
	HasBatteries bool      `json:"has_batteries"`
	Notes        string    `json:"notes"` // rules to remember
	Products     int       `json:"products"`
	InStock      int       `json:"in_stock"`
	Version      int       `json:"version"`
	CreatedAt    time.Time `json:"created_at"`
}

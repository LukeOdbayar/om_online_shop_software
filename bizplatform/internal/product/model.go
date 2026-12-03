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
	CategoryCode   *string   `json:"category_code"` // C-01, or null
	SellPrice      int64     `json:"sell_price"`    // whole tögrög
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
	CategoryCode   *string `json:"category_code"`
	SellPrice      *int64  `json:"sell_price"`
	WarrantyMonths *int    `json:"warranty_months"`
	Details        *string `json:"details"`
	PhotoURL       *string `json:"photo_url"`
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
}

func (p Product) validate() error {
	switch {
	case p.Code == "" || len(p.Code) > 32:
		return httpx.BadRequest("Code is required (max 32 characters)")
	case p.Name == "" || len(p.Name) > 200:
		return httpx.BadRequest("Name is required (max 200 characters)")
	case p.SellPrice < 0:
		return httpx.BadRequest("Sell price can't be negative")
	case p.WarrantyMonths < 0 || p.WarrantyMonths > 120:
		return httpx.BadRequest("Warranty must be 0 to 120 months")
	}
	return nil
}

type Category struct {
	ID           string    `json:"id"`
	Code         string    `json:"code"` // C-01
	Name         string    `json:"name"`
	NeedsLicense bool      `json:"needs_license"`
	HasBatteries bool      `json:"has_batteries"`
	Notes        string    `json:"notes"`
	Version      int       `json:"version"`
	CreatedAt    time.Time `json:"created_at"`
}

package services

import (
	"context"
	"database/sql"
	"net/http"
	"slices"
	"strings"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

// Service is one thing the shop does for customers.
type Service struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Kind           string   `json:"kind"` // fixed, from (starting price), unit (price per item)
	Price          int64    `json:"price"`
	Unit           string   `json:"unit"` // per what, only for "unit"
	TimeText       string   `json:"time_text"`
	WarrantyMonths int      `json:"warranty_months"`
	Active         bool     `json:"active"`
	Steps          []string `json:"steps"`
	JobsMonth      int      `json:"jobs_month"` // this month, without cancelled ones
}

// Steps never have a line break inside, so one text can carry them all.
func loadServices(ctx context.Context, q queryer) ([]Service, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT s.id, s.name, s.kind, s.price, s.unit, s.time_text, s.warranty_months, s.active,
		       COALESCE((SELECT string_agg(x.text, E'\n' ORDER BY x.sort) FROM service_steps x WHERE x.service_id = s.id), ''),
		       (SELECT count(*) FROM jobs j
		        WHERE j.service_id = s.id AND j.deleted_at IS NULL AND j.status <> 'cancelled'
		          AND date_trunc('month', j.scheduled_at AT TIME ZONE $1) = date_trunc('month', now() AT TIME ZONE $1))
		FROM services s
		WHERE s.deleted_at IS NULL
		ORDER BY s.sort, s.name`, timeZone)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Service{}
	for rows.Next() {
		var s Service
		var steps string
		if err := rows.Scan(&s.ID, &s.Name, &s.Kind, &s.Price, &s.Unit, &s.TimeText, &s.WarrantyMonths, &s.Active,
			&steps, &s.JobsMonth); err != nil {
			return nil, err
		}
		s.Steps = []string{}
		if steps != "" {
			s.Steps = strings.Split(steps, "\n")
		}
		items = append(items, s)
	}
	return items, rows.Err()
}

// writeServices answers with the whole list as it is now.
func (h *Handler) writeServices(w http.ResponseWriter, r *http.Request, status int) error {
	items, err := loadServices(r.Context(), h.db)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, status, map[string]any{"items": items})
}

func (h *Handler) listServices(w http.ResponseWriter, r *http.Request) error {
	return h.writeServices(w, r, http.StatusOK)
}

type serviceInput struct {
	Name           string   `json:"name"`
	Kind           string   `json:"kind"`
	Price          int64    `json:"price"`
	Unit           string   `json:"unit"`
	TimeText       string   `json:"time_text"`
	WarrantyMonths int      `json:"warranty_months"`
	Steps          []string `json:"steps"`
	Active         bool     `json:"active"`
}

func (in *serviceInput) check() error {
	in.Name, in.Unit, in.TimeText = clean(in.Name, 200), clean(in.Unit, 40), clean(in.TimeText, 100)
	if in.Kind != "unit" {
		in.Unit = ""
	}
	steps := []string{}
	for _, s := range in.Steps {
		if s = clean(strings.Join(strings.Fields(s), " "), 200); s != "" {
			steps = append(steps, s)
		}
	}
	in.Steps = steps
	switch {
	case in.Name == "":
		return httpx.BadRequest("Enter a name")
	case !slices.Contains([]string{"fixed", "from", "unit"}, in.Kind):
		return httpx.BadRequest("Choose how you charge")
	case in.Kind == "unit" && in.Unit == "":
		return httpx.BadRequest("Write per what the price is")
	case in.Price <= 0 || in.Price > maxPrice:
		return httpx.BadRequest("Enter a price above 0")
	case !slices.Contains([]int{0, 1, 3, 6, 12}, in.WarrantyMonths):
		return httpx.BadRequest("Warranty must be 0, 1, 3, 6 or 12 months")
	case len(in.Steps) > 50:
		return httpx.BadRequest("At most 50 checklist steps")
	}
	return nil
}

// Changing the steps is only for new jobs: every job has its own copy.
func saveSteps(ctx context.Context, tx *sql.Tx, serviceID string, steps []string) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM service_steps WHERE service_id = $1`, serviceID); err != nil {
		return err
	}
	for i, s := range steps {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO service_steps (service_id, sort, text) VALUES ($1, $2, $3)`, serviceID, i+1, s); err != nil {
			return err
		}
	}
	return nil
}

func (h *Handler) createService(w http.ResponseWriter, r *http.Request) error {
	var in serviceInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	ctx := r.Context()
	err := h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		var id string
		if err := tx.QueryRowContext(ctx, `
			INSERT INTO services (name, kind, price, unit, time_text, warranty_months, active, sort)
			VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT COALESCE(max(sort), 0) + 1 FROM services)) RETURNING id`,
			in.Name, in.Kind, in.Price, in.Unit, in.TimeText, in.WarrantyMonths, in.Active).Scan(&id); err != nil {
			return err
		}
		return saveSteps(ctx, tx, id, in.Steps)
	})
	if db.SQLState(err) == db.UniqueViolation {
		return errNameTaken
	}
	if err != nil {
		return err
	}
	return h.writeServices(w, r, http.StatusCreated)
}

// There is no delete: a service the shop stops doing is switched off (active = false), so its jobs stay whole.
func (h *Handler) updateService(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in serviceInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	ctx := r.Context()
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `
			UPDATE services SET name = $2, kind = $3, price = $4, unit = $5, time_text = $6, warranty_months = $7, active = $8
			WHERE id = $1 AND deleted_at IS NULL`,
			id, in.Name, in.Kind, in.Price, in.Unit, in.TimeText, in.WarrantyMonths, in.Active)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Service not found")
		}
		return saveSteps(ctx, tx, id, in.Steps)
	})
	if db.SQLState(err) == db.UniqueViolation {
		return errNameTaken
	}
	if err != nil {
		return err
	}
	return h.writeServices(w, r, http.StatusOK)
}

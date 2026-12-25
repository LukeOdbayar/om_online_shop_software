package services

import (
	"context"
	"database/sql"
	"net/http"
	"strconv"

	"bizplatform/internal/platform/httpx"
)

var photoTypes = []string{"image/jpeg", "image/png"}

// POST /api/v1/jobs/{id}/photos   (multipart form, field "photo")
// Also after the job is finished: "after" photos often come later.
func (h *Handler) savePhoto(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	photo, kind, err := httpx.ReadPhoto(r, photoTypes)
	if err != nil {
		return err
	}
	err = h.inJob(r, id, []string{"booked", "working", "done"}, func(ctx context.Context, tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `INSERT INTO job_photos (job_id, content_type, bytes) VALUES ($1, $2, $3)`, id, kind, photo)
		return err
	})
	if err != nil {
		return err
	}
	return h.writeJob(w, r, http.StatusCreated, id)
}

func (h *Handler) getPhoto(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	photoID, err := pathID(r, "photoId")
	if err != nil {
		return err
	}
	var kind string
	var photo []byte
	err = h.db.QueryRowContext(r.Context(), `
		SELECT f.content_type, f.bytes FROM job_photos f JOIN jobs j ON j.id = f.job_id
		WHERE f.id = $2 AND j.id = $1 AND j.deleted_at IS NULL`, id, photoID).Scan(&kind, &photo)
	if err == sql.ErrNoRows {
		return httpx.NotFound("No photo")
	}
	if err != nil {
		return err
	}
	head := w.Header()
	head.Set("Content-Type", kind)
	head.Set("Content-Length", strconv.Itoa(len(photo)))
	head.Set("X-Content-Type-Options", "nosniff")
	head.Set("Cache-Control", "private, no-store")
	_, _ = w.Write(photo)
	return nil
}

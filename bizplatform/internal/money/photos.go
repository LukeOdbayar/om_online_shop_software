package money

import (
	"database/sql"
	"io"
	"net/http"
	"slices"
	"strconv"

	"bizplatform/internal/platform/db"
	"bizplatform/internal/platform/httpx"
)

const maxPhoto = 5 << 20 // 5 MB

var photoTypes = []string{"image/jpeg", "image/png", "application/pdf"}

// POST /api/v1/expenses/{id}/photo   (multipart form, field "photo")
// The type is read from the file itself, not from its name.
func (h *Handler) savePhoto(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	form, err := r.MultipartReader()
	if err != nil {
		return httpx.BadRequest("Send the photo as a form")
	}
	var photo []byte
	for {
		part, err := form.NextPart()
		if err != nil {
			return httpx.BadRequest("No photo was sent")
		}
		if part.FormName() != "photo" {
			continue
		}
		if photo, err = io.ReadAll(io.LimitReader(part, maxPhoto+1)); err != nil {
			return httpx.BadRequest("The photo did not arrive whole")
		}
		break
	}
	if len(photo) > maxPhoto {
		_, _ = io.Copy(io.Discard, io.LimitReader(r.Body, 4*maxPhoto)) // read the rest, so the answer arrives
		return errPhotoTooBig
	}
	kind := http.DetectContentType(photo)
	if !slices.Contains(photoTypes, kind) {
		return errPhotoType
	}
	err = h.db.Tx(r.Context(), actor(r), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(r.Context(), `
			INSERT INTO expense_photos (expense_id, content_type, bytes)
			SELECT id, $2, $3 FROM expenses WHERE id = $1 AND deleted_at IS NULL`, id, kind, photo)
		if db.SQLState(err) == db.CheckViolation {
			return errPhotoTooBig
		}
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Expense not found")
		}
		return nil
	})
	if err != nil {
		return err
	}
	return h.writeExpense(w, r, http.StatusCreated, id)
}

// GET /api/v1/expenses/{id}/photo – the newest photo.
func (h *Handler) getPhoto(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var kind string
	var photo []byte
	err = h.db.QueryRowContext(r.Context(), `
		SELECT f.content_type, f.bytes
		FROM expense_photos f JOIN expenses e ON e.id = f.expense_id
		WHERE e.id = $1 AND e.deleted_at IS NULL
		ORDER BY f.created_at DESC LIMIT 1`, id).Scan(&kind, &photo)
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

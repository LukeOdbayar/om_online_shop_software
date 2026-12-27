package returns

import (
	"database/sql"
	"net/http"
	"strconv"

	"bizplatform/internal/platform/httpx"
)

var photoTypes = []string{"image/jpeg", "image/png"}

// POST /api/v1/returns/{id}/photos   (multipart form, field "photo")
// How the item looked when it came in. The phone app sends them right after the ticket is saved.
func (h *Handler) savePhoto(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	photo, kind, err := httpx.ReadPhoto(r, photoTypes)
	if err != nil {
		return err
	}
	ctx := r.Context()
	err = h.db.Tx(ctx, actor(r), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `
			INSERT INTO return_photos (return_id, content_type, bytes)
			SELECT id, $2, $3 FROM returns WHERE id = $1 AND deleted_at IS NULL`, id, kind, photo)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return httpx.NotFound("Ticket not found")
		}
		return nil
	})
	if err != nil {
		return err
	}
	return h.writeTicket(w, r, http.StatusCreated, id)
}

func (h *Handler) getPhoto(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	photoID := r.PathValue("photoId")
	if !isUUID(photoID) {
		return httpx.NotFound("No photo")
	}
	var kind string
	var photo []byte
	err = h.db.QueryRowContext(r.Context(), `
		SELECT f.content_type, f.bytes FROM return_photos f JOIN returns t ON t.id = f.return_id
		WHERE f.id = $2 AND t.id = $1 AND t.deleted_at IS NULL`, id, photoID).Scan(&kind, &photo)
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

package product

import (
	"net/http"
	"strconv"
	"strings"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type Handler struct{ repo *Repo }

func NewHandler(repo *Repo) *Handler { return &Handler{repo: repo} }

func (h *Handler) Routes(mux *http.ServeMux, requireAuth func(http.Handler) http.Handler) {
	read := func(f httpx.HandlerFunc) http.Handler {
		return requireAuth(security.Require("products:read", httpx.Handle(f)))
	}
	write := func(f httpx.HandlerFunc) http.Handler {
		return requireAuth(security.Require("products:write", httpx.Handle(f)))
	}
	remove := func(f httpx.HandlerFunc) http.Handler {
		return requireAuth(security.Require("products:delete", httpx.Handle(f)))
	}

	mux.Handle("GET /api/v1/product-categories", read(h.listCategories))
	mux.Handle("POST /api/v1/product-categories", write(h.createCategory))
	mux.Handle("PUT /api/v1/product-categories/{code}", write(h.updateCategory))

	mux.Handle("GET /api/v1/products", read(h.list))
	mux.Handle("GET /api/v1/products/{code}", read(h.get))
	mux.Handle("POST /api/v1/products", write(h.create))
	mux.Handle("PATCH /api/v1/products/{code}", write(h.update))
	mux.Handle("DELETE /api/v1/products/{code}", remove(h.delete))

	// Products page (stock.go)
	mux.Handle("GET /api/v1/products/{code}/history", read(h.history))
	mux.Handle("PUT /api/v1/products/{code}/price", write(h.setPrice))
	mux.Handle("POST /api/v1/products/{code}/stock", write(h.changeStock))
	mux.Handle("PUT /api/v1/products/{code}/min-stock", write(h.setMinStock))
}

// GET /api/v1/products?category=C-01&barcode=8806094&cursor=P-050&limit=50
func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 || limit > 500 {
		limit = 50
	}
	items, err := h.repo.List(r.Context(), q.Get("category"), strings.TrimSpace(q.Get("barcode")), q.Get("cursor"), limit)
	if err != nil {
		return err
	}
	next := ""
	if len(items) == limit {
		next = items[len(items)-1].Code
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": next})
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) error {
	p, err := h.repo.Get(r.Context(), h.repo.db, r.PathValue("code"))
	if err != nil {
		return err
	}
	setETag(w, p.Version)
	return httpx.WriteJSON(w, http.StatusOK, p)
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) error {
	var in ProductInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	var p Product
	in.apply(&p)
	if err := p.validate(); err != nil {
		return err
	}
	startStock, cost := 0, int64(0)
	if in.StartStock != nil {
		startStock = *in.StartStock
	}
	if in.Cost != nil {
		cost = *in.Cost
	}
	if startStock < 0 || startStock > 1000000 || cost < 0 {
		return httpx.BadRequest("Stock and cost can't be negative")
	}
	p, err := h.repo.Create(r.Context(), security.UserID(r.Context()), p, startStock, cost)
	if err != nil {
		return err
	}
	setETag(w, p.Version)
	return httpx.WriteJSON(w, http.StatusCreated, p)
}

// PATCH needs the header  If-Match: "<version>"  (from the ETag of the last GET).
func (h *Handler) update(w http.ResponseWriter, r *http.Request) error {
	version, err := ifMatch(r)
	if err != nil {
		return err
	}
	var in ProductInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	p, err := h.repo.Update(r.Context(), security.UserID(r.Context()), r.PathValue("code"), version, in)
	if err != nil {
		return err
	}
	setETag(w, p.Version)
	return httpx.WriteJSON(w, http.StatusOK, p)
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) error {
	if err := h.repo.Delete(r.Context(), security.UserID(r.Context()), r.PathValue("code")); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (h *Handler) listCategories(w http.ResponseWriter, r *http.Request) error {
	items, err := h.repo.ListCategories(r.Context())
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func readCategory(r *http.Request) (Category, error) {
	var c Category
	if err := httpx.Decode(r, &c); err != nil {
		return c, err
	}
	c.Code, c.Name = strings.TrimSpace(c.Code), strings.TrimSpace(c.Name)
	c.Examples, c.Notes = strings.TrimSpace(c.Examples), strings.TrimSpace(c.Notes)
	if c.Name == "" || len(c.Name) > 120 || len(c.Code) > 16 || len(c.Examples) > 500 || len(c.Notes) > 1000 {
		return c, httpx.BadRequest("Enter a name (and keep the texts short)")
	}
	return c, nil
}

func (h *Handler) createCategory(w http.ResponseWriter, r *http.Request) error {
	c, err := readCategory(r)
	if err != nil {
		return err
	}
	c, err = h.repo.CreateCategory(r.Context(), security.UserID(r.Context()), c)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, c)
}

func (h *Handler) updateCategory(w http.ResponseWriter, r *http.Request) error {
	c, err := readCategory(r)
	if err != nil {
		return err
	}
	c, err = h.repo.UpdateCategory(r.Context(), security.UserID(r.Context()), r.PathValue("code"), c)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, c)
}

func setETag(w http.ResponseWriter, version int) {
	w.Header().Set("ETag", `"`+strconv.Itoa(version)+`"`)
}

func ifMatch(r *http.Request) (int, error) {
	v := strings.Trim(strings.TrimPrefix(r.Header.Get("If-Match"), "W/"), `"`)
	n, err := strconv.Atoi(v)
	if v == "" || err != nil {
		return 0, httpx.NewError(http.StatusPreconditionRequired, "version_required",
			`Send the version you are changing, e.g.  If-Match: "3"`)
	}
	return n, nil
}

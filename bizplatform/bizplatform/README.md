# bizplatform

A modular monolith in Go: one program, one PostgreSQL database, separate modules inside.
Built for the IT import & services business (products, China orders, sales, finance…).

## What's included

| Part | Where |
|---|---|
| Login, access + refresh tokens, users, roles, permissions | `internal/auth/` |
| Products and product categories (the pattern for every module) | `internal/product/` |
| Change history: who changed what, old and new values | `migrations/0001_common.sql`, `internal/audit/` |
| JWT, password hashing, "logged in / allowed" middleware | `internal/platform/security/` |
| JSON helpers, one error format, request ID, logging, CORS | `internal/platform/httpx/` |
| Connection pool, transactions, migration runner | `internal/platform/db/` |
| SQL migrations (run automatically on start) | `migrations/` |
| Server start-up and routes | `cmd/server/main.go` |

Every table has `created_at`, `updated_at`, `created_by`, `updated_by`, `deleted_at` (soft delete)
and `version`. **Database triggers fill these**, so no code can forget them.

## Run it

```bash
go mod tidy                 # downloads the PostgreSQL driver, writes go.sum
cp .env.example .env        # then change every value in .env
docker compose up --build   # starts PostgreSQL + the app on http://localhost:8080
```

On first start the app creates the tables and an owner account from
`ADMIN_EMAIL` / `ADMIN_PASSWORD`.

Run tests: `go test ./...`

## Try the API

```bash
# log in
curl -s localhost:8080/api/v1/auth/login -d '{"email":"owner@example.com","password":"change-this-password"}'
# copy access_token from the answer:
TOKEN=...

# add a category and a product
curl -s localhost:8080/api/v1/product-categories -H "Authorization: Bearer $TOKEN" \
  -d '{"code":"C-01","name":"Storage"}'
curl -s localhost:8080/api/v1/products -H "Authorization: Bearer $TOKEN" \
  -d '{"code":"P-001","name":"SSD NVMe 1TB","brand":"KingSpec","category_code":"C-01","sell_price":185000,"warranty_months":12}'

# change the price: send the version you saw (ETag) in If-Match
curl -s -X PATCH localhost:8080/api/v1/products/P-001 -H "Authorization: Bearer $TOKEN" \
  -H 'If-Match: "1"' -d '{"sell_price":180000}'

# see the history of that product (use its "id")
curl -s "localhost:8080/api/v1/audit?table=products&record_id=<id>" -H "Authorization: Bearer $TOKEN"
```

## Endpoints

| Method | Path | Permission |
|---|---|---|
| POST | `/api/v1/auth/login` · `/refresh` · `/logout` | – |
| GET | `/api/v1/auth/me` | logged in |
| GET / POST | `/api/v1/users` | `users:read` / `users:write` |
| GET / POST | `/api/v1/product-categories` | `products:read` / `products:write` |
| GET / POST | `/api/v1/products` (`?category=C-01&cursor=P-050&limit=50`) | `products:read` / `products:write` |
| GET / PATCH / DELETE | `/api/v1/products/{code}` | `products:read` / `products:write` |
| GET | `/api/v1/audit?table=&record_id=&before=` | `audit:read` |
| GET | `/healthz` | – |

Starting roles: **owner** (everything), **technician** (see products), **accountant** (see products + history).

## Add a new module (example: sales)

1. **Migration** – new file `migrations/0004_sales.sql`. Copy the base columns from
   `0003_products.sql` and end with `SELECT add_standard_triggers('sales');`.
   Add its permissions (`sales:read`, `sales:write`) and give them to roles.
   **Never edit a migration that already ran** – always add a new numbered file.
2. **Code** – new folder `internal/sales/` with `model.go`, `repo.go`, `handler.go`,
   shaped like `internal/product/`. Every write goes through `db.Tx(ctx, userID, ...)`
   so the history knows who did it.
3. **Routes** – one line in `cmd/server/main.go`:
   `sales.NewHandler(sales.NewRepo(database)).Routes(mux, requireAuth)`

Modules don't read each other's tables directly. When sales needs a product,
it calls the product module's Go functions. That keeps each module easy to
split into its own service later if you ever need to.

## Rules this code follows

- Money is whole tögrög in `bigint`, never float.
- Lists use cursor pagination (`code > cursor`), never OFFSET.
- Updates need the version (`If-Match`). Two people editing the same row → the second gets `409`.
- Deletes are soft (`deleted_at`), so history is never lost.
- Passwords: PBKDF2-SHA256, 600,000 rounds. Refresh tokens are stored only as hashes and work once.
- Permissions travel inside the access token, so checks need no database call.

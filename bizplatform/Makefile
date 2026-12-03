.PHONY: tidy run test build up down logs psql

tidy:            ## download packages, write go.sum (run this first)
	go mod tidy

run:             ## run on your computer (needs a running PostgreSQL and a .env)
	set -a && . ./.env && set +a && \
	DATABASE_URL=$${DATABASE_URL:-postgres://biz:$${DB_PASSWORD}@localhost:5432/biz?sslmode=disable} \
	go run ./cmd/server

test:
	go test ./...

build:
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/server ./cmd/server

up:              ## start database + app in Docker
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f app

psql:
	docker compose exec db psql -U biz -d biz

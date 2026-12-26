APP      := vuka-ramp
GO       ?= go
BIN      := bin/$(APP)

.PHONY: build test lint vet fmt migrate run sandbox check

build:
	$(GO) build -o $(BIN) ./cmd/server

test:
	$(GO) test ./...

lint: fmt vet
	$(GO) vet ./...

vet:
	$(GO) vet ./...

fmt:
	$(GO) fmt ./...

check: lint test

# Apply migrations to $DATABASE_URL (Postgres). Example:
#   DATABASE_URL=postgres://user:pass@localhost:5432/vuka make migrate
migrate:
	@test -n "$$DATABASE_URL" || (echo "DATABASE_URL is required" && exit 1)
	psql "$$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0001_init.sql

# Sandbox demo: fake Daraja + fake LND, in-memory store, demo UI on :8090.
# No real money moves in this mode. See README.md.
sandbox:
	RAMP_MODE=sandbox RAMP_HTTP_ADDR=:8090 $(GO) run ./cmd/server

run:
	$(GO) run ./cmd/server

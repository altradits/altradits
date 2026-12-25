# Vuka — Ye₿ente Ramp API

The sellable core of Ye₿ente's next chapter: a Lightning ↔ M-Pesa
on/off-ramp API Altradits licenses to developers. Integrators create
quotes and orders; Vuka moves the money (M-Pesa in via STK Push,
Lightning out via LND; Lightning in via hold invoice, M-Pesa out via
B2C/B2B) and keeps a 1% fee on every transaction. No third-party ramp
providers: Daraja is the M-Pesa rail, our own LND node is the
Lightning rail.

- API contract: [docs/api.md](docs/api.md)
- State machines + ledger rules: [docs/state_machines.md](docs/state_machines.md)
- Error codes: [docs/error_codes.md](docs/error_codes.md)
- References (BOLT, LND, Daraja, Kenya regulation, expansion): [docs/references.md](docs/references.md)

## Sandbox demo (no real money)

```sh
make sandbox        # fake Daraja + fake LND, in-memory store, :8090
# open http://localhost:8090/vuka
```

Buy sats from KES or send sats to KES with the demo wallet: wallet and phone inputs, Buy and Send buttons, fixed demo amounts (KES 1,000 / 10,000 sats).
Both loops settle end to end (KES→sats and sats→KES), including refund
paths on scripted failures. The demo API key is
`sk_test_vuka_demo_0000000000000000`.

Tests (zero dependencies, default build):

```sh
make test           # go test ./...
make lint           # gofmt + go vet
```

## Production build

The default build is standard-library only (in-memory store, REST LND
client). Durable Postgres is one build tag away — the single
third-party exception is pgx's `database/sql` driver (the standard
library ships no Postgres driver):

```sh
psql "$DATABASE_URL" -f migrations/0001_init.sql
go build -tags postgres -o bin/vuka-ramp ./cmd/server
RAMP_DATABASE_URL=postgres://… RAMP_ENV=production … ./bin/vuka-ramp
```

Postgres conformance test:
`VUKA_TEST_DATABASE_URL=postgres://… go test -tags postgres ./internal/store/pg/`

Every state transition + ledger posting + outbox job + webhook enqueue
is one transaction (`internal/store` `WithTx`). The LND client sits
behind an interface (`internal/lnd`): production v1 is the REST
transport mirroring the live site's `lib/lightning.js`; a gRPC client
can replace it without touching service code.

## Configuration (fail-fast, all env)

| Variable | Meaning |
|---|---|
| `RAMP_ENV` | `production` \| `sandbox` |
| `RAMP_HTTP_ADDR` | listen address (default `:8090`) |
| `RAMP_DATABASE_URL` | Postgres DSN (required for `-tags postgres` prod) |
| `RAMP_ENCRYPTION_KEY` | base64 32-byte AES-256-GCM key (preimages, webhook secrets) |
| `RAMP_LIVE_ATTESTED` | `1` confirms the live checklist below (production boot gate) |
| `RAMP_SPREAD_BPS` / `RAMP_FEE_BPS` | pricing (defaults 50 / 100) |
| `RAMP_BTC_KES_RATE_CENTS` | operator rate, KES cents per BTC |
| `RAMP_MIN_KES_CENTS` / `RAMP_MAX_KES_CENTS` | quote bounds |
| `QUOTE_TTL_SECONDS` | quote lifetime (default 60) |
| `HOLD_INVOICE_CLTV_EXPIRY` | hold invoice CLTV blocks (default 144) |
| `WEBHOOK_MAX_ATTEMPTS` | delivery attempts before dead (default 8) |
| `MIN_MPESA_FLOAT_KES_CENTS` / `MIN_LND_OUTBOUND_SATS` | liquidity gates (default KES 50,000 / 500,000 sats) |
| `LND_REST_URL` | LND REST base, e.g. `https://localhost:8080` |
| `LND_TLS_CERT_PATH` | LND TLS cert PEM |
| `LND_MACAROON_PATH` / `LND_MACAROON_HEX` | scoped ramp macaroon (never admin) |
| `LND_MACAROON_SCOPES` | attestation of baked scopes (required in prod) |
| `DARAJA_BASE_URL` | `https://api.safaricom.co.ke` (prod) or sandbox |
| `DARAJA_CONSUMER_KEY` / `DARAJA_CONSUMER_SECRET` | Daraja app credentials |
| `DARAJA_SHORTCODE` / `DARAJA_PASSKEY` | STK collection shortcode |
| `DARAJA_INITIATOR_NAME` + `DARAJA_SECURITY_CREDENTIAL` (or `DARAJA_INITIATOR_PASSWORD` + `DARAJA_CERT_PATH`) | B2C/B2B initiator |
| `DARAJA_CALLBACK_BASE_URL` / `DARAJA_CALLBACK_SECRET` | public callback base + secret path segment (≥16 chars) |
| `DARAJA_CALLBACK_IP_ALLOW` | optional comma CIDR/IP allowlist |

Generate an encryption key: `openssl rand -base64 32`.

### Scoped LND macaroon (bake exactly this, never admin)

```sh
lncli bakemacaroon --save_to=/etc/lnd/ramp.macaroon \
  uriaccess:invoices:read uriaccess:invoices:write \
  uriaccess:offchain:read uriaccess:offchain:write \
  uriaccess:info:read
# then: LND_MACAROON_SCOPES=invoices:read,invoices:write,offchain:read,offchain:write,info:read
```

Startup refuses admin-looking macaroons (filename or attestation) and,
in production, any attestation missing a required permission. The
readonly macaroon cannot move money and is not sufficient here; the
admin macaroon is never read.

## Live checklist (all required before `RAMP_LIVE_ATTESTED=1`)

Code readiness is not launch readiness. Do not attest until every item
is true and evidenced:

1. **Licensing/regulatory status settled** for Kenyan PSP/e-money
   activity and data protection (see docs/references.md §4), with
   qualified counsel. Product copy says nothing live until true.
2. Daraja **production** apps live: separate B2C/B2B credentials,
   initiator + cert, shortcode limits confirmed against the official
   portal (esp. B2B till/paybill semantics).
3. Callback URL publicly reachable over HTTPS; secret ≥32 chars;
   Safaricom IP allowlist applied where feasible.
4. LND scoped macaroon baked as above; outbound balance ≥ minimum +
   reserve headroom; inbound capacity for off-ramp volume.
5. M-Pesa float funded ≥ minimum; `mpesa_float` mirror maintained.
6. Postgres migrated, backed up, restore rehearsed. Encryption key in
   the hosting secret store, never in the repo.
7. **Probe payments proven**: one real KES→sats order settled to a
   standard wallet, one real sats→KES order settled to a phone, one
   refund drill (forced payout failure → B2C refund lands). Record
   Daraja transaction ids + LND payment hashes in the launch PR.
8. Alerts wired (structured logs: `ALERT …` lines), liquidity snapshot
   green, reconciliation worker clean for 24h of probes.
9. Sandbox demo key and test keys confirmed refused in production.

Until then the service is a sandbox demonstration. It is labelled
demo in the UI and refuses live keys in sandbox mode.

## Layout

```
cmd/server            wiring, embed of the demo UI, store selection
cmd/server/web        demo wallet (5 controls: amount, wallet, phone, Buy, Send)
internal/config       env validation (fail fast)
internal/api          router, middleware (auth/idempotency/rate), handlers, service core
internal/quotes       integer pricing engine
internal/orders       order model + FSM allowed-edge table
internal/ledger       double-entry postings (posting.go is the rule book)
internal/idempotency  (folded into api middleware + store records)
internal/lnd          interface + REST client + fake + BOLT11/LNURL
internal/daraja       OAuth, STK, B2C, B2B, status, callbacks + fake
internal/webhooks     HMAC dispatcher with backoff
internal/worker       job runner, hold listener, reconciliation sweep
internal/liquidity    float/outbound gates + snapshots
internal/store        interface + in-memory impl; pg/ behind -tags postgres
migrations            0001_init.sql (incl. daraja_callbacks, mpesa_float, jobs outbox)
docs                  api.md, state_machines.md, error_codes.md, references.md
```

Note: `internal/idempotency` from the original layout plan is realised
as middleware in `internal/api` plus `idempotency_keys` records in the
store (one mechanism, no duplicate package). The demo UI lives under
`cmd/server/web` because `go:embed` cannot reach parent directories.

## Crew decision log

Built after a 13-seat crew vote (repo, Daraja×2, LND×2, Postgres,
quotes, FSM/ledger, security, frontend, naming, devil's advocate +
synthesis). Rulings: D1 Go-embedded demo UI · D2 Postgres behind build
tag · D3 REST-behind-interface LND v1 · D4 sequential flooring
(spread 50bps, fee 100bps residual) · D5 callback gates + live
confirmation round-trips · D6 five-control UI · D7 name **Vuka** ·
D9 env-gated live boot with attestation. Full text in
docs/state_machines.md.

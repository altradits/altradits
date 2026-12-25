# Vuka API

Versioned REST JSON under `/v1/`. All responses are `application/json`.
All errors use one envelope:

```json
{ "error": { "code": "quote_expired", "message": "Quote has expired", "request_id": "req_…" } }
```

`X-Request-Id` is returned on every response. Branch on `code`, never on
`message`. Full code table: [error_codes.md](error_codes.md). State
transitions behind every response: [state_machines.md](state_machines.md).

Money is always integer minor units in/out: `kes_amount_cents` (100 per
KES) and `sats_amount`. KES amounts crossing Daraja must be whole
shillings (Daraja takes integer KES); quotes enforce this.

## Authentication

`X-API-Key: <secret>` on every `/v1` route except Daraja callbacks.
Secrets are shown once at minting; only their SHA-256 hashes are stored.
Prefixes: `sk_test_…` (test) and `rk_live_…` (live). Test keys are refused
in production and vice versa. Scopes:

| Scope | Endpoints |
|---|---|
| `quotes:read` | `POST /v1/quotes` |
| `ramp:initiate` | `POST /v1/orders`, `POST /v1/onramp`, `POST /v1/offramp` |
| `ramp:read` | `GET /v1/quotes/{id}`, `GET /v1/orders/{id}` |
| `webhooks:manage` | webhook register/list/replay |

Orders and quotes are tenant-scoped: another key's id answers 404.

## Idempotency (all POST /v1)

Every POST requires `Idempotency-Key` (8–255 chars):

- Same key + same request (method, path, body hash) after completion →
  stored response replayed verbatim with `Idempotent-Replay: true`.
- Same key + different request → `409 idempotency_key_reuse`.
- Same key still processing → `409 request_in_progress` + `Retry-After: 1`.
- Missing/short key → `400 idempotency_key_required`.
- 5xx responses are never stored as final; retry with the same key.

Rate limits (per API key, per instance): 60 POST/min, 300 GET/min →
`429 rate_limited` with `Retry-After`.

## Quotes

`POST /v1/quotes` — locks a single-use price (default TTL 60s).

On-ramp (you pay KES, user receives sats):

```json
{ "direction": "onramp", "kes_amount_cents": 100000 }
```

Off-ramp (user pays sats, recipient receives KES):

```json
{ "direction": "offramp_phone", "sats_amount": 10000 }
```

Directions: `onramp`, `offramp_phone`, `offramp_till`, `offramp_paybill`.
Limits: KES 15–50,000 per order. Refused with `503 liquidity_unavailable`
when the M-Pesa float or LND outbound balance is below configured minimums.

Response `201`:

```json
{
  "id": "…", "direction": "onramp",
  "kes_amount_cents": 100000, "sats_amount": 8208,
  "fee_sats": 83, "fee_kes_cents": 0,
  "spread_bps": 50, "fee_bps": 100,
  "btc_kes_rate": "12000000.00",
  "expires_at": "…", "created_at": "…"
}
```

`sats_amount`/`kes_amount_cents` are NET to the user after spread (0.50%)
and fee (1%, Altradits revenue). `btc_kes_rate` is audit display only.
Rounding: sequential flooring; fee is the exact residual of its step.

`GET /v1/quotes/{id}` returns the same shape.

## Orders

`POST /v1/orders` consumes a quote and starts the rail leg. Aliases
`POST /v1/onramp` / `POST /v1/offramp` validate direction the same way.

On-ramp:

```json
{
  "quote_id": "…",
  "phone_number": "0712345678",
  "bolt11_invoice": "lnbc…"
}
```

or `"lightning_address": "name@wallet.com"` instead of `bolt11_invoice`
(exactly one destination). A BOLT11 carrying an amount must equal the
quoted sats or the order is refused `409 amount_mismatch` before any
prompt. The M-Pesa STK prompt then goes to `phone_number`. Poll the
order; the verdict arrives via Daraja callback + our workers.

Off-ramp to phone:

```json
{ "quote_id": "…", "phone_number": "0712345678" }
```

Response includes `payment_request`: the hold invoice. The payer pays it
from any Lightning wallet; we disburse KES only after LND reports the
hold ACCEPTED, and settle (capture) the hold only after Daraja confirms
the KES payout. Till: `"till_number": "123456"`. Paybill:
`"paybill_number": "400200", "account_ref": "INV123"`.

`GET /v1/orders/{id}` — poll this until a terminal state
(`settled`, `failed`, `refunded`, `expired`). Fields include `state`,
amounts, fees, `daraja_transaction_id`, and on failure `failure_code` /
`failure_reason` (stable codes, see error_codes.md).

Rail failures after acceptance are recorded ON the order (HTTP 201 with
`state: "failed"` and a `failure_code`); validation failures are 4xx on
the initiating call. Money already received is refunded automatically
(on-ramp payout failure → B2C refund to the payer; off-ramp disbursement
failure → hold invoice cancelled, payer's sats returned).

## Webhooks (outbound, to you)

Events: `payment.pending`, `payment.funded`, `payment.settled`,
`payment.failed`, `payment.refunded`.

Register: `POST /v1/webhooks` (scope `webhooks:manage`):

```json
{ "url": "https://your-app.example.com/vuka-webhook", "events": ["payment.settled", "payment.failed"] }
```

Response `201` includes `"secret"` — shown ONCE. Store it; only an
encrypted copy is kept server-side. `GET /v1/webhooks` lists endpoints
(no secrets). Replay a dead delivery:
`POST /v1/webhooks/{delivery_id}/replay` (scope `webhooks:manage`).

Verify deliveries like this:

```
X-Timestamp: 1766671200
X-Signature: hex(HMAC-SHA256(secret, "<X-Timestamp>.<raw request body>"))
X-Event-Type: payment.settled
```

Recompute over the RAW body bytes you received, compare in constant
time, and reject timestamps older than 300 seconds. Delivery uses a 10s
timeout; retries back off 1m, 5m, 30m, 2h, 6h, 24h with jitter, max 8
attempts (`WEBHOOK_MAX_ATTEMPTS`). Payload:

```json
{
  "event": "payment.settled", "order_id": "…", "state": "settled",
  "direction": "offramp_phone", "kes_amount_cents": 118200,
  "sats_amount": 10000, "daraja_transaction_id": "…",
  "created_at": "…"
}
```

Treat webhooks as at-least-once: dedupe on `order_id` + `event`.

## Daraja callbacks (inbound, Safaricom → us)

`POST /v1/callbacks/daraja/{kind}/{secret}` where kind is
`stk|b2c_result|b2c_timeout|b2b_result|b2b_timeout|status` and `{secret}`
is the configured callback secret (constant-time compared; optional IP
allowlist via `DARAJA_CALLBACK_IP_ALLOW`). Bodies are persisted raw to
`daraja_callbacks` before processing; we ack `200 {ResultCode:0}` after
recording. Timeouts change no state — they enqueue a TransactionStatus
probe. Integrators never call these directly.

## Sandbox mode

`RAMP_ENV=sandbox` (make sandbox): fake Daraja + fake LND, in-memory
store, demo key `sk_test_vuka_demo_0000000000000000` (or
`RAMP_DEMO_API_KEY`). The demo wallet at `/vuka` closes both loops:
KES→sats settles, sats→KES settles (the fake payer auto-pays hold
invoices after ~50ms). Sandbox-injected failures (tests only) use the
fake clients' result-code fields. **No real money moves in sandbox, and
the sandbox key is refused in production.**

Note: sandbox Lightning Address destinations attempt a real LNURL fetch;
use a BOLT11 invoice for a fully offline demo.

## Production

Production boot refuses without full config and `RAMP_LIVE_ATTESTED=1`
(operator confirms the README live checklist, including proven probe
payments both directions and a refund drill). See README.md.

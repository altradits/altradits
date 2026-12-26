# Error codes

Every error response uses one deterministic envelope:

```json
{ "error": { "code": "quote_expired", "message": "Quote has expired", "request_id": "req_…" } }
```

`request_id` is present on every response (success and error) as the
`X-Request-Id` header and in error bodies. Codes below are stable: clients
may branch on `code`, never on `message`, which is human text and may change.

| Code | HTTP | Meaning |
|---|---|---|
| `invalid_request` | 400 | Malformed JSON, missing field, or failed validation (amount out of range, bad phone, bad address shape). |
| `invalid_amount` | 400 | Amount is not a whole KES amount where Daraja requires integer KES, or cents/sats not positive. |
| `amount_mismatch` | 409 | A callback or invoice amount disagrees with the locked quote. Money does not move. |
| `invalid_bolt11` | 400 | BOLT11 invoice fails shape/decode checks, or LND rejects it as incorrect payment details. |
| `quote_not_found` | 404 | Quote id unknown. |
| `quote_expired` | 409 | Quote passed `expires_at` before it was consumed. Request a fresh quote. |
| `quote_consumed` | 409 | Quote already consumed by an order. Quotes are single-use. |
| `order_not_found` | 404 | Order id unknown to this API key. |
| `unauthorized` | 401 | Missing, unknown, or revoked API key. |
| `forbidden_scope` | 403 | API key lacks the scope this endpoint needs. |
| `idempotency_key_required` | 400 | POST without an `Idempotency-Key` header. |
| `idempotency_key_reuse` | 409 | Same key reused with a different request (method, path, or body). |
| `user_cancelled` | 402* | Customer cancelled the M-Pesa prompt (Daraja 1032). *Returned on the order, not the HTTP call that started it; see mapping notes. |
| `stk_timeout` | 402* | Daraja STK prompt timed out (1037). |
| `insufficient_funds` | 402* | Payer float/balance insufficient (Daraja 1). |
| `daraja_config_error` | 500 | Daraja rejected our app configuration (e.g. 2001 wrong initiator). Operator action needed. |
| `daraja_callback_invalid` | 400 | Callback fails secret-path/IP checks, or names an unknown checkout/conversation. |
| `daraja_unavailable` | 502 | Daraja OAuth or API unreachable or answered non-2xx past retry. |
| `no_route` | 502* | LND `FAILURE_REASON_NO_ROUTE` on payout. |
| `invoice_expired` | 502* | LND `FAILURE_REASON_TIMEOUT` / expired invoice on payout or hold invoice. |
| `liquidity_unavailable` | 503 | M-Pesa float or LND outbound balance below configured minimums. Quotes are refused. |
| `invalid_transition` | 500 | Internal FSM guard: a transition outside the allowed-edge table was attempted and blocked. Always alerts operators. |
| `internal_error` | 500 | Anything else. Never includes internals. |

`*` Order-level failures (user cancelled, payout no-route, and similar) are
reported on the order resource (`GET /v1/orders/{id}`) and in webhooks with
HTTP 200 on the initiating call, because the initiating call already
succeeded in starting the payment. The `code` value is the same stable set.

## Daraja ResultCode mapping

| Daraja | Code | Notes |
|---|---|---|
| 0 | success (no error) | Callback confirms the leg per state machine. |
| 1 | `insufficient_funds` | Float/balance. On B2C payout this is final: refund path runs. |
| 1032 | `user_cancelled` | Customer declined the STK prompt. |
| 1037 | `stk_timeout` | Prompt timed out (DSI timeout). |
| 2001 | `daraja_config_error` | Wrong initiator credentials. Never retry as-is. |
| 2002 | `daraja_config_error` | Wrong initiator password/security credential. |
| other | `daraja_unavailable` | Unless documented above; reconciliation queries status before any refund decision. |

## LND failure mapping

| LND `failure_reason` | Code |
|---|---|
| `FAILURE_REASON_NO_ROUTE` | `no_route` |
| `FAILURE_REASON_INCORRECT_PAYMENT_DETAILS` | `invalid_bolt11` |
| `FAILURE_REASON_TIMEOUT` | `invoice_expired` |
| `FAILURE_REASON_INSUFFICIENT_BALANCE` | `liquidity_unavailable` |
| anything else | `internal_error` |

Invalid transitions never leak to clients as a success: the attempted move
is blocked, an `invalid_transition` internal error is logged with the order
id, and operators are alerted. Clients see the order's last valid state.

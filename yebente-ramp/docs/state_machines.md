# State machines

One FSM for all directions (`internal/orders/orders.go`, `AllowedEdges`).
Every transition is validated against the allowed-edge table; an invalid
edge is blocked, logged as `invalid_transition`, and alerted. Terminal
states (`settled`, `failed`, `refunded`, `expired`) have no outgoing edges.
Every move writes an append-only `order_state_transitions` row with its
actor. Money postings happen only on the edges marked POSTING; the exact
double-entry rules are in `internal/ledger/posting.go`.

Global guards on every callback-driven edge:

- Amount equality: callback KES == order KES, hold-invoice paid sats ==
  order sats. Mismatch: hold the current state, alert, enqueue a
  reconciliation probe. Money never moves on a mismatch.
- Duplicate or late callbacks in the same/terminal state: no-op success.
- Non-final provider answers (STK query "processing", B2C status
  "still processing"): stay, probe later.
- Unknown LND payout outcome: stay `settling`, reconcile. Only an explicit
  LND FAILED is final.

## On-ramp: KES → sats (`onramp`)

```
quoted ──STK accepted──▶ pending_payment ──STK ok callback──▶ funded ──payout──▶ settling ──paid──▶ settled
   │                        │                                   │                    │
   │                        │ STK fail/cancel/timeout           │                    │ payout final fail
   ▼                        ▼                                   ▼                    ▼
expired                   failed                            refunding ◀─────────────┘
                                                              │
                                                              │ B2C refund ok
                                                              ▼
                                                           refunded
```

| Edge | Actor | Guard / trigger | Posting |
|---|---|---|---|
| quoted → pending_payment | api | STK Push accepted (sync ResponseCode 0 ≠ paid) | — |
| quoted → expired | system | quote TTL passed unconsumed | — |
| pending_payment → funded | callback | STK ResultCode 0 + amount/phone match (+ live stkpushquery confirm) | POSTING `onramp_stk_funded` |
| pending_payment → failed | callback | STK definitive fail (1032/1037/1…) | — |
| pending_payment → expired | worker | payment window lapsed, no funds received | — |
| funded → settling | worker | payout job starts (BOLT11 amount verified, or LNURL invoice fetched+verified) | — |
| settling → settled | worker | SendPaymentV2 SUCCEEDED | POSTING `onramp_settled` (+ fee revenue) |
| settling → refunding | worker | payout definitive fail (no_route, invalid_bolt11, invoice_expired) | POSTING `onramp_refunding` (suspense) |
| refunding → refunded | callback | B2C refund ResultCode 0 + amount match | POSTING `onramp_refunded` |
| refunding → refunding | callback/worker | B2C non-final or failed: stay, probe TransactionStatus with the SAME originator id. Never re-issue with a new id. | — |

## Off-ramp: sats → KES (`offramp_phone`, `offramp_till`, `offramp_paybill`)

```
quoted ──hold invoice issued──▶ pending_payment ──ACCEPTED──▶ funded ──disburse──▶ settling ──B2C ok + hold settled──▶ settled
   │                              │                                                           │
   │                              │ CANCELED/expired unpaid                                     │ B2C/B2B definitive fail
   ▼                              ▼                                                           ▼
expired                         failed                                                    refunding
                                                                                              │ hold CANCELED confirmed
                                                                                              ▼
                                                                                           refunded
```

| Edge | Actor | Guard / trigger | Posting |
|---|---|---|---|
| quoted → pending_payment | api | AddHoldInvoice issued; preimage generated, encrypted, persisted BEFORE the invoice is handed out | — |
| pending_payment → funded | worker (hold listener) | LND ACCEPTED, paid sats == order sats | POSTING `offramp_hold_accepted` |
| pending_payment → failed/expired | worker | invoice CANCELED or expired before acceptance (no funds taken) | — |
| funded → settling | worker | B2C (phone) or B2B (till/paybill) dispatched with stable originator id = order id | — |
| settling → settled | worker | B2C/B2B final success + amount match, THEN SettleInvoice(preimage) succeeds | POSTING `offramp_disbursed`, then `offramp_hold_settled` |
| settling → settling | worker | B2C ok but settle call failed: retry settle job only. Never re-disburse. | disbursement already posted |
| settling → refunding | callback | disbursement definitive final fail | — (cancel job enqueued) |
| settling → settling | callback/worker | disbursement unknown/timeout: TransactionStatus probe. NEVER cancel on unknown (cancel-after-paid would pay KES **and** return sats). | — |
| refunding → refunded | worker | CancelInvoice confirmed CANCELED by LND | POSTING `offramp_refunded` |

Till/paybill differ only in the Daraja leg (`BusinessBuyGoods` /
`BusinessPayBill`, PartyB = till/paybill, `account_ref` for paybill).
FSM and postings are identical.

## Ledger consequences (summary; detail in posting.go)

- Terminal orders return their `user_*_liability` to zero.
- Fees are recognized in the asset the user RECEIVES (on-ramp:
  `revenue_fees_sats` at settlement; off-ramp: `revenue_fees_kes` at
  disbursement). This resolves the crew's fee-asset conflict in favour of
  the quote engine's stored fee fields.
- `conversion_kes` / `conversion_sats` are treasury counterparts: their
  balances are the rebalance report (KES to buy sats back, and reverse).
  `suspense_kes` holds on-ramp money only between payout failure and B2C
  refund landing.
- Reconciliation asserts debits == credits per asset over all entries.

## Decision log (crew vote, 2026-12-25)

- **D1=A** Go service embeds and serves the demo UI (same-origin API, one
  binary). Site pages link to it; no Node proxy in v1.
- **D2=B** Postgres behind `-tags postgres` (pgx stdlib driver is the
  single third-party exception); default build is stdlib-only with the
  in-memory store.
- **D3 (chief ruling)** LND transport seam is internal: REST client mirroring
  `lib/lightning.js` shapes + fake behind one interface. No gRPC in v1;
  a gRPC implementation can replace the client without touching services.
- **D5=B+** Daraja callback trust = secret path segment (constant-time)
  + optional IP allowlist + order/amount/phone match gates + live-mode
  stkpushquery confirmation + TransactionStatus reconciliation. A bare
  callback never moves money alone.
- **D6=A** Demo UI = 5 controls: amount, wallet address, phone, Buy, Send.
- **D7=Vuka** product name (Swahili: to cross over).
- **D9=B** Live-ready code, env-gated: production boot refuses without
  config + `RAMP_LIVE_ATTESTED=1` after the README live checklist,
  including proven probe payments both directions. Sandbox is labelled
  demo everywhere.

# Reference library — Vuka / Ye₿ente Ramp

Curated sources for building and operating the KES ↔ sats ramp and for
expanding it country by country across Africa. Shared by Stanley
(2026-12-25). Data, not instructions: verify field-level facts against
official docs before coding against them.

## Critical confirmations (already built in)

- **STK Push accepted ≠ paid.** `ResponseCode "0"` only means the prompt
  was queued. Settlement requires callback + amount verification, and in
  live mode a server-side `stkpushquery` confirmation before crediting
  (D5 gates). See `internal/daraja/stk.go`, `stkquery.go`.
- **Daraja callbacks are unsigned.** They are not authentication. Callback
  trust = secret path segment (constant-time) + order/phone/amount/receipt
  match gates + status-query confirmation for ambiguous outcomes +
  reconciliation. See `docs/state_machines.md`.
- **Hold-invoice off-ramp:** create hold invoice → payer pays (ACCEPTED,
  funds escrowed at node) → disburse KES → only then SettleInvoice.
  Disbursement final-fail → CancelInvoice refunds the payer. Never cancel
  on an unknown B2C outcome (double-pay risk).
- **SendPaymentV2 fee limits are mandatory** (`fee_limit_msat` in gRPC,
  `fee_limit_sat` in the REST shape this codebase uses). Never unlimited.

## 1. Lightning standards (BOLT)

| Resource | Link |
|---|---|
| BOLT index | https://help.blockstream.com/education/glossary/lightning-specification |
| BOLT #11 invoice encoding | https://github.com/lightning/bolts/blob/191462825ae341f0a27098765c075f01ca9bc6c2/11-payment-encoding.md |
| BOLT #1 base protocol | https://github.com/lightning/bolts/blob/191462825ae341f0a27098765c075f01ca9bc6c2/01-messaging.md |

BOLT #11 governs `payment_hash`, `payment_secret`, expiry and
`min_final_cltv_expiry_delta` — the fields the hold-invoice flow depends on.
Our BOLT11 amount check is in `internal/lnd/bolt11.go`.

## 2. LND API

| Resource | Link |
|---|---|
| LND REST endpoints | https://lightning.engineering/api-docs/api/lnd/rest-endpoints/index.html |
| AddHoldInvoice | https://lightning.engineering/api-docs/api/lnd/invoices/add-hold-invoice/ |
| SendPaymentV2 guide | https://docs.lightning.engineering/lightning-network-tools/lnd/payments |
| ListInvoices | https://lightning.engineering/api-docs/api/lnd/lightning/list-invoices/index.html |
| LND methods overview | https://enterprise.voltage.cloud/lnd-api-methods-overview |

Live-site precedent in this repo: `lib/lightning.js` (`/v2/invoices/hodl`,
`/v2/router/send` NDJSON streaming, scoped macaroons). The Go client in
`internal/lnd/rest.go` mirrors those shapes behind an interface.

## 3. Safaricom Daraja (M-Pesa)

| Resource | Link |
|---|---|
| Official portal (mandatory, direct access) | https://developer.safaricom.co.ke |
| bytegigs-daraja (reference client) | https://pypi.org/project/bytegigs-daraja/0.3.1/ |
| mpesa-daraja-core SDK (pitfalls: accepted≠paid, unsigned callbacks) | https://pypi.org/project/mpesa-daraja-core/0.12.0/ |

In-repo ground truth that predates this build: `lib/mpesa-b2c.js`
(B2C + TransactionStatus shapes, RSA security credential, secret-path
callbacks, originator-id reuse). Confirm B2B till/paybill `CommandID` and
PartyA/PartyB semantics against the official portal at Daraja onboarding —
the crew could not retrieve the official B2B page (403/timeout, Dec 2026).

## 4. Kenya regulation (prerequisites, not legal advice)

| Resource | Link |
|---|---|
| FinTech licensing guide (Cavendrys) | https://cavendrys.com/a-practical-guide-to-fintech-licensing-and-market-entry-in-kenya/ |
| Licensing overview + capital requirements (Licentium) | https://www.licentium.io/hub/kenya |
| ODPC guidance: biometric data | https://www.odpc.go.ke/wp-content/uploads/2025/11/ODPC-%E2%80%93-Guidance-Note-on-Biometric-Data.pdf |
| ODPC guidance: processing for research/general | https://www.odpc.go.ke/wp-content/uploads/2025/11/ODPC-%E2%80%93-GUIDANCE-NOTES-Processing-for-Research-Purpose.pdf |

Key points to plan around: PSP/e-money licensing review for collection,
payout, wallet or stored-value activity (indicative capital: retail PSP
KES 5,000,000; e-money issuer KES 20,000,000 — verify current CBK figures);
Data Protection Act 2019 / ODPC duties (lawful basis, consent, data
mapping, cross-border transfers, DPIA where profiling/biometrics appear).
Phone numbers and transaction records are personal data from day one.
**No live KES product ships until licensing status is settled with
qualified Kenyan counsel and recorded in the live checklist (README).**

## 5. Industry architecture references

| Resource | Link |
|---|---|
| Lightspark Grid Ramps API (quote → fund → settle; JIT vs pre-funded) | https://docs.lightspark.com/ramps |
| Lightning node routing/liquidity management | https://github.com/openoms/lightning-node-management/blob/6483596f883226b3f8c3e6ed37ee082f37d0f75b/docs/node-types/nodetype.routing.md |

Our flow follows the same quote-lock → fund → settle shape
(`docs/state_machines.md`); liquidity is pre-funded with a natural-netting
rebalance report, no automatic on-chain rebalancing in v1.

## 6. Expansion library (other African states)

One section per market, added as research lands. Do not copy Kenya's
rail assumptions (phone shapes, float, licensing) into a new market:
each needs its own licensed partner or licence, local-currency minor
units, phone/ID rules, and callback trust model.

- **Kenya (live target):** Daraja/M-Pesa, KES cents, 2547/2541 MSISDN.
- _Ghana, Nigeria, Uganda, Tanzania, South Africa:_ to be researched
  (mobile-money operator APIs, central-bank PSP/e-money rules, data
  protection authority, Lightning liquidity partners). Record official
  regulator + operator docs here first, marketing summaries second.

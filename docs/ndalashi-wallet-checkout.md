# Ndalashi checkout on the Ye₿ente wallet: integration design

Status: proposal only. Nothing in this document is switched on. The till
keeps its current partner flow until Stanley picks a mode (see Decision).

## Today

Ndalashi invoice creation is partner-backed end to end:

1. `api/ndalashi.js` calls `lib/ndalashi.js` `tillInvoice(phone, amount)`.
2. `tillInvoice` asks the partner (`tandoInvoice` in `lib/ktown.js`) for a
   KES invoice, checks it against the live quote, and stores one record per
   payment hash (`kt:pay:<hash>`) plus the till record (`kt:<tillId>`,
   face `ndalashi`).
3. The till client polls `receipt/<hash>`; `tillReceipt` refuses hashes it
   never recorded, then asks the partner to confirm (`confirmPayment`),
   which also delivers the KES to the shop's M-Pesa number.
4. Terms come from the partner quote (`tandoQuote`): `tillTerms` proves the
   number can receive M-Pesa and returns the live KES min/max. Defaults in
   the client copy are 10 to 150,000 KSh.

The partner fee is 1%. Altradits never holds the sats or the shillings.

## What the Ye₿ente wallet already has

All server-side, in `lib/ywallet.js` unless noted:

- `invoiceFor(wallet, sats, opts)`: mints a node invoice (via
  `lib/lightning.js`, `nodeOnly`), records `ywinv:<hash>` against the
  wallet, returns bolt11 + hash. Limits: whole sats, at most
  `maxPayment` (default 100,000 sats), and open invoices plus balance must
  stay under `maxBalance` (default 200,000 sats).
- `settleInvoice(hash)`: asks the node (`invoicePaid`, provider `lnd`)
  whether the hash is paid; on paid it credits the wallet exactly once
  (`credit`, kind `receive`). `settleOpen()` sweeps open invoices in the
  background.
- `quoteMobile(wallet, kes)` / `sendMobile({from, phone, kes, pin})`:
  the `mpesa-direct` rail. Debits the wallet `mobileSats(kes, rate,
  feePct)` sats (amount plus fee, rounded up), writes the payout record
  before asking Safaricom, then pays the phone over Ye₿ente's own B2C
  shortcode (`lib/mpesa-b2c.js` `payPhone`). `finishMobile` settles the
  payout from the Safaricom callback or a status query; `mobileView`
  exposes status and receipt code. Guard rails: `b2cOn()` (switch plus
  config plus production or test-features), float headroom
  (`b2cHeadroomKes`), per-wallet daily KES cap, Deadman's Switch pause.
- Defaults that bind a till: `mobileLimits()` max 5,000 KSh per payout,
  10,000 KSh per wallet per day, min 10 KSh; fee default 1%
  (`YEBENTE_B2C_FEE_PCT`).

## Option A: wallet-backed till (partner replaced)

Per-shop system wallet behind the existing till identity.

1. **Till wallet.** Handle derived deterministically from the till id:
   `nd` + first 10 hex of sha256(tillId) (fits `HANDLE_RE`, never reserved,
   never a `k-` kTown name). Lazily created on first wallet-mode invoice
   via `createWallet` with a server-generated PIN; the wallet id is stored
   on the existing till record (`kt:<tillId>.ywWalletId`). No end user
   ever holds this PIN; no session is exposed to the client.
2. **Quote.** `tillTerms` branches: wallet mode returns env-driven KES
   limits (proposed `NDALASHI_KES_MIN` default 10, `NDALASHI_KES_MAX`
   default 5,000 to match today's payout cap) and refuses with 501 when
   the wallet rail is not serving (`b2cServing()` false). No partner call.
3. **Invoice.** `tillInvoice` branches: sats =
   `mobileSats(amount, rate, feePct)` at the live `btcKes` rate, so the
   incoming sats exactly cover the later payout debit. `invoiceFor`
   mints it; a `ndpay:<hash>` record stores till id, phone, KES amount,
   sats, fee KES, and payout state. The API response keeps today's shape
   (`pr`, `hash`, `kes`, `sats`, `feeKes`), so the till client, basket
   checkout, and History recording need no changes.
4. **Receipt.** `tillReceipt` branches: unknown hash -> 404 as today.
   Known hash -> `settleInvoice`. While open: `{paid:false}`. On settled:
   start the payout once (record the payout id on `ndpay`), then answer
   `{paid:true, kes, feeKes, sats, mpesaCode}` with the code from
   `mobileView` when the payout has finished. Trade-off: answering paid
   immediately (code may arrive seconds later; the paid screen tolerates
   an empty code) versus holding the answer until the payout finishes
   (merchant confirmation waits on Safaricom). Recommendation: answer
   paid at settle, code filled on later polls is impossible because the
   client stops polling at `paid:true`; hold paid until the payout
   finishes or 30 seconds pass, whichever is first.
5. **Payout.** `sendMobile` is PIN-gated for end users. Add a server-only
   sibling in `lib/ywallet.js` (working name `payoutMobileSystem`) that
   reuses the same ledger lock, float check, record-before-asking write,
   and `payPhone` call, minus the PIN check, and minus the per-wallet
   daily cap only if Stanley accepts the float risk in writing (the cap
   is what stops a compromised till wallet draining the float in a day).
   Deadman's Switch pause applies to system payouts too.
6. **Switches.** New `NDALASHI_WALLET=on` (default off). Wallet mode also
   requires `YEBENTE_WALLETS=on` and `b2cOn()`; if either is missing the
   quote refuses with the same "not open" honesty as today. Off means the
   partner flow, byte for byte as now.

### Limits and float math (why env defaults matter)

At roughly KSh 6,081,148 per BTC (the site's own recent figure): 1 sat is
about 0.06 KSh. Wallet defaults therefore cap a wallet-mode till at about
KSh 6,100 per payment (`maxPayment`), 5,000 KSh per payout (`maxKes`),
and 10,000 KSh per till wallet per day. A shop selling more than that
needs env raises per deployment (`YEBENTE_MAX_PAYMENT_SATS`,
`YEBENTE_B2C_MAX_KES`, `YEBENTE_B2C_DAILY_KES`) plus float in the B2C
account (`YEBENTE_B2C_FLOAT_KES` or the stored float record). Float is
counted as: outstanding payouts reserve against it, so the till can never
promise M-Pesa money the shortcode does not have; `quoteMobile` already
enforces this and refuses with a try-less message.

Custody note: in wallet mode Altradits holds the sats from payment until
payout (seconds to minutes) and funds the B2C float. That is the
float policy decision, the same one the Airtel rail comment in
`lib/rails.js` says must be signed before payouts run on float. It
needs Stanley's explicit yes, not just a code path.

## Option B: pay-with-Ye₿ente shortcut (partner kept)

Invoices still come from the partner. The invoice screen gains a
"Pay with Ye₿ente" button that opens the Ye₿ente wallet Send flow with
the invoice prefilled. Needs one check during the build: how the wallet
app accepts a prefilled invoice (route parameter), which is not wired
today. No custody, float, or limits change. The merchant still needs no
wallet; the customer needs one only if they choose the shortcut.

## Option C: both

Option A's till wallet plus Option B's shortcut on the same invoice
screen. Largest build; the shortcut is small once A exists because the
invoice is already a Ye₿ente wallet invoice.

## Build order if A (or C) is picked

1. `payoutMobileSystem` in `lib/ywallet.js` beside `sendMobile`, sharing
   its ledger and float checks; unit tests beside the existing
   `test/ywallet.test.mjs` mobile tests.
2. `NDALASHI_WALLET` branches in `tillTerms`, `tillInvoice`,
   `tillReceipt` (`lib/ndalashi.js`), default off; API tests in
   `test/ndalashi.test.mjs` with the wallet fakes the Ye₿ente tests
   already use.
3. Probe: stubbed quote/invoice/receipt through the HTTP till client
   (the pattern in `test/ndalashi.test.mjs`), asserting wallet credit,
   one payout, and the receipt shape the till client polls.
4. Env rollout on the server only after the float policy is signed:
   wallets on, B2C configured and serving, limits raised deliberately,
   then `NDALASHI_WALLET=on`. The partner flow stays one env flag away.

## Decision needed

Pick A (wallet-backed till, partner replaced), B (shortcut only), or C
(both). A and C also need the float policy yes, the KES ceiling for
wallet-mode tills (env default proposed 5,000 KSh), and the receipt
timing trade-off in step 4 answered.

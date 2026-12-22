# Yebente Roam

One sentence: Roam is an assisted failover layer that moves each Lightning to mobile money payment to a working partner rail before it is paid, so travelers and merchants rarely go dark.

Custody, stated honestly: kTown and WebLN sends from the user's own wallet are non-custodial. Yebente server wallets are custodial by construction (`lib/ywallet.js:1`), and direct B2C payouts run on Altradits float (`ywmob:float`, `lib/ywallet.js:774-776`). Agent escrow is custody too. The prototype keeps the "no new custody" line by scoping to tier 1 plus tier 4; tiers 2 and 3 each need a signed float or escrow policy before they go live.

## Problem

Single rail wallets fail exactly when needed most. A traveler in Tanzania with no working corridor is stranded at bus fare scale. That is a safety problem, not a convenience problem. Aqua losing all Lightning function for weeks in August 2026 when its one swap partner went offline is the public proof that one dependency is a design flaw.

## Customer

African travelers first. They pay in Lightning and need local mobile money out. Kisumu merchants second: kTown gains failover later. NGOs and other Bitcoin startups third, through the same rails as an API.

## Non-goals (prototype)

No new wallet. No new custody beyond the existing server wallet and B2C float, and no live escrow before its policy is signed. No competing with Tando, Minmo, Bitika, or Bitnob. Each stays the default on its own corridors, and Minmo agent use needs their documented consent first. Roam only rescues payments the default rail cannot settle, and only before they are paid. No Airalo, Onafriq, or Spark migration in the prototype.

## Architecture: failover tiers

1. Partner auto rail. Tando for Kenya M-Pesa, Telebirr partner for Ethiopia, Airtel and MTN direct APIs where approved. Lightning native, user pays the partner fee. Non-custodial when the user's own wallet pays.
2. Direct B2C. Yebente pays from its own Daraja shortcode when a partner is down. Exists already (`lib/mpesa-b2c.js`, issue #510). Custodial float. Needs production B2C settings plus a signed float policy (amount, refill, reconciliation, shortcode owner) to go live.
3. Agent escrow. Minmo agents for corridors with no automated rail. Escrow is custody, so this tier needs Minmo's documented consent plus an escrow policy. Prototype uses Minmo's open payment-channels registry as data only (Telebirr schemas; Stanley holds 24 merged PRs there).
4. Offline instructions. Machankura USSD codes and SMS receipts when the traveler has no data. No money moves through Roam here. Information only.

Rescue semantics: rescue-before-pay only. Once a Lightning invoice settles, retrying on another rail is a second payment. Post-payment payout failure gets a named owner, a refund path, a per-rail record schema (records are never lost; follow `ywmob` patterns), and a double-pay guard that blocks same phone plus amount retries while a payment is non-terminal. The app already refuses blind retry after money moves (`SendMpesaModal.tsx:61`).

`lib/rails.js` lists rails and sorts down partners last, but it does not route: the user still picks by hand. Health used to GET `/`, and direct rails never reported down; both are repaired (quote-path probe, float-based down signal, landed with tests). The app still caches the list per session: Phase 2 busts that cache on modal open.

Invoice verification landed on the server: `wallet/send` takes `maxSats`, and `payOut` refuses any invoice above the quote before anything moves (`lib/ywallet.js`). Phase 2 makes the app pass it. Receipt polling is Tando-shaped today and must become schema-per-rail.

## APIs

Wired already: LND REST (own node), Tando LNURL, Bitika collections, Daraja STK plus B2C plus C2B notify, Pesapal cards, mempool.space with blockstream.info fallback, Coinbase plus Kraken prices, Blink plus Coinbase plus er-api app rates, Resend mail fallback.

Prototype adds: Minmo payment-channels registry schemas as data plus the agent API request (live escrow stays gated), mempool fee timing for swaps, one manual Boltz test swap path, Airtel UAT and MTN MoMo sandbox probing (read only first), Africa's Talking sandbox for receipt SMS later.

Deferred: Airalo eSIM resale, Onafriq enterprise payouts (needs commercial deal plus float policy), Breez Spark mobile, NWC automation, Taproot Assets dollars, Cashu and Fedimint ecash tiers.

## Prototype scope (about a week, replanned after challenge)

Day 1: sandboxes and keys (all free), Minmo agent API request. Day 2 to 3: health repair plus invoice verification plus schema-per-rail receipts plus tests. Day 4: one already-approved rail entry plus the offline USSD card plus tests. Day 5: live $1 settlements on working rails with receipts, demo notes. Day 6 to 7: buffer.

The demo: Send Mobile shows working rails with quote-path health. A partner simulated down. The list reorders after modal reopen. One $1 settlement per working rail. One offline card displayed.

Tanzania, Airtel and MTN production, Minmo escrow, and Telebirr live payouts sit on a partner track with written approval gates, not in week 1. Open regulatory questions ride with them: Ethiopia's central bank stance and state-owned Telebirr terms, Tanzania's central bank stance and local entity needs. No corridor is promised until answered.

kTown stays single-railed on Tando until a follow-up routes it through the tiers. Roam does not fix the merchant side on day one, and the doc says so.

## Costs

Prototype: $0 new vendor spend. Sandboxes are free. Demos run $1 to $2 in sats already held. Float lockup and chain fees for tests are expensed and capped, not zero. Production pilot adds roughly 0.1% per Boltz rebalance (Boltz publishes 0.1% on most pairs; LND-side routing can cost more or fail), about $0.003 per SMS in Kenya (Africa's Talking pay as you go), per transaction operator fees covered by the sender quote, and channel liquidity that is locked, not spent. Any disbursement float needs Stanley's explicit sign off and a written policy first.

## Risks

Partner docs arrive late. Demo liquidity runs thin. A rescue rail settles but its receipt API lies or lags. A new rail entry widens the fraud surface (fake hosts, homograph domains, invoice overcharge). USSD instructions get followed for the wrong network. Scope creeps into building a wallet instead of a router. A stranded-traveler product is an on-call product: the prototype caps corridors, amounts, and hours so one builder can hold the pager.

Sources for public claims: Aqua's August 2026 Lightning outage is documented in independent outage notes (https://docs.megalithic.me/rizful-alternatives/best-free-aqua-wallet-alternative/ and https://bitcoin.wealthyhealthy.pro/education/daily-life). Boltz fees: https://api.docs.boltz.exchange/swap-limits-and-fees.html. SMS rates: https://www.buildstudio.com.ng/compare/africas-talking-api-vs-whatsapp-cloud-api.

## Travel wallet: both directions, one quote (22 Dec 2026)

Stanley's travel requirement: one wallet across the continent, no
app-hopping between Tando, BitMsika, Kotani and the rest, and no
stranding when one off-ramp falters. Landed server-side in
`lib/roam.js` (quote only, no money moves):

- Off-ramp quotes: `offQuotes` lists every switched-on rail serving
  the destination currency, health first from `railsWithHealth`,
  then cheapest sats. Partner rails quote by fetching the unpaid
  LNURL invoice for the exact local amount and reading sats inside
  the BOLT11, with the callback pinned to the rail's own host and
  the total sanity-checked against the partner's currency
  multiplier. Direct rails quote through `quoteMobile`, the same
  guard as a real send. A failing rail stays listed with its
  reason. `bestRailId` names the first working rail.
- On-ramp quotes: `onQuotes` mirrors it for buying sats with local
  money. Kenya today: Bitika (sats from its rate endpoint, fee
  named). Currencies with no buy rail return an empty market,
  never an invented quote. New buy partners join as one entry plus
  a quote function, the same pattern as payout rails.
- Endpoints: `POST wallet/roam/off-quote` and
  `POST wallet/roam/on-quote` (signed-in wallet, rate limited).
  The app (built bundle, source elsewhere) consumes these next;
  until then the Send Mobile rail list remains the manual picker,
  and rescue-before-pay semantics above still bind every retry.

Expansion per corridor stays the seven-item list in
docs/discovery-ramps.md: named disburser, local float,
telco approval, FX quote, compliance map, limits, failure path.
The wallet and quote UX do not change per border. Partners do.

## Validation

Success: quote-path health observed live, one new approved rail settling $1 with verified invoice and receipt, full `npm test` green, no change to kTown or Buy flows. Kill: health repair fails, invoice verification cannot land cleanly, or any existing flow regresses.

## Build log (prototype week)

Landed: quote-path health probe plus float-based direct down signal (`lib/rails.js`, tested). Server invoice guard via `maxSats` (`wallet/send`, tested). Simplified Send journey: Where, Number, Amount, Review, one input per screen, one-word big buttons, fresh health plus journey reset on open, biometric first with PIN fallback (`SendMpesaModal.tsx`, typechecked, bundle rebuilt). Offline Help card fed by `GET /api/yebente/manual-rails` (Minmo registry data, MIT, cached for offline, bundled fallback).

Evaluated the second rail (`docs/rail-evaluation.md`): Airtel Tanzania wins over Telebirr and Minmo. Entry plus health landed in `lib/airtel.js` and `lib/rails.js`, tested; payouts, float policy, and the live $1 settlement are the follow-up.

## Demo script (Stanley runs, about 15 minutes)

1. Open Yebente Send Mobile. Rails list loads with fresh health.
2. Tap Help. Pick Tanzania, then M-Pesa. Read the pay-by-hand card. Back out.
3. Turn off data. Reopen Send Mobile. The offline line shows. Help still opens from cache.
4. With data on: pick Kenya, enter a test number, enter 20 KES, review, pay $1 of sats. Confirm the receipt code.
5. Simulate Tando down (Stanley: block the host locally). Reopen Send Mobile. The rail shows Paused under More.
6. Confirm kTown and Buy flows behave exactly as before.

## Traveler journey (UI law)

Wallet of Satoshi simple. One input per screen, never two. One-word buttons, big enough to hit on a moving bus (56 px minimum). Plain words in English and Kiswahili. Four taps from open to paid.

1. Where. One big button per working rail (Kenya, Tanzania), down rails hidden behind a "More" row. No input. Defaults to the last used rail.
2. Number. One phone field, formatted as typed. Buttons: Back, Next.
3. Amount. One amount field with the live fiat figure. Buttons: Back, Next.
4. Review. No input. Shows To, Amount, Fee, and Receives, each on its own line. Buttons: Back, Pay.
5. Status. Progress animation, then the receipt code and Received line. Buttons: Done. On failure: what happened in one line, then Retry or Close. Never an automatic retry after money moved.

Fixed button vocabulary: Send, Next, Back, Pay, Done, Retry, Close, Help. Nothing else appears on the traveler path.

## Never stops until done

Every payment intent is recorded before anything moves, following the `ywmob` and `ywpay` patterns. Receipt polling runs to a terminal state (completed or failed), never to a silent timeout: a timeout shows exactly where the money stands and what happens next. A crash resumes from History with the same state. A server sweep re-asks open payments on boot, idempotently, so no payment is left pending by a restart. Records are never pruned.

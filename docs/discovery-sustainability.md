# Discovery: sustainability rules, or why Altradits kept building free products

Date: 2026-12-22. Monthly survival target set by Stanley: KSh 80,000
all in. Proof target: $10,000 surplus in real kept fees after
living costs (Stanley confirmed the surplus reading 22 Dec 2026).
Research loop with
three vote lenses (principles, security, simplicity and commercial).
The first synthesis was rejected 3 of 3 as written. All three lenses
then converged on the same corrected package. This note records the
inventory, the math, the amended rules, and the percentages Stanley
Stanley agreed on 22 Dec 2026: surplus gate, price list below, shops first pilot.

Rates used below were fetched 22 Dec 2026: USD/KES 130.29 (XE direct
fetch), BTC/USD $45,343 (FRED benchmark via secondary). Sources at
the end. Live switch states in the hosting panel were not inspected.
Every capture claim below is code default, not live proof.

## The blunt finding

Altradits has no paying users today. Worse, most built products keep
0% for Altradits at any volume, because a partner keeps the fee:

- Tando Send Mobile, kTown till, Ndalashi: Tando keeps the 1%.
  Altradits keeps 0%. KSh 500 of every KSh 50,000 send goes to Tando.
- Bitika buys: Bitika keeps 3%. Pesapal keeps its schedule.
  Altradits keeps 0% by default.
- Spark self-custody wallet, internal Ye₿ente transfers, external
  Lightning sends (pass-through routing), trivia (0% rake), Kazi
  (explicitly no cut), Roam tiers 1, 3, 4: Altradits keeps 0%.
- Telebirr and Airtel TZ: fee defaults 0%, Airtel payouts unwired.

Only these legs keep money for Altradits itself, all gated off or
small today:

- Developer API: 0.5% prepaid in sats to the node
  (`services/developer/lib/devapi.js` feeFor). Off by default.
- Direct M-Pesa B2C Send Mobile: 1% gross by default on own float
  (`lib/rails.js`, `lib/ywallet.js`). Off until Daraja settings and
  a signed float policy exist. Caps: KSh 5,000 a payout, KSh 10,000
  a day per wallet, so about 27 maxed wallets a day hit KSh 80,000
  at 1% gross, before Safaricom's flat per-payout fee.
- Buy spread: 0% by default. Settable, never set.
- Tips and the paid contact form (1,000 sats a message): 100% to
  the node, voluntary or flat. Real, never a business alone.
- Node routing fees at live channel policy, manual Njia leases.
  Rate not in repo. Plan zero budgeted income until measured.

## The math at KSh 80,000 a month

Kept fee must equal KSh 80,000 a month (about $615 at 130.29):

- At 0.5% kept: KSh 16,000,000 settled a month.
- At 1% kept: KSh 8,000,000 a month. That is 160 sends a day at
  KSh 5,000 tickets, or 1,600 a day at KSh 5,000 a month scale.
- At 1.5% kept: KSh 5,333,333 a month.
- At 2% kept: KSh 4,000,000 a month.

$10,000 kept needs $1,000,000 settled at 1% (KSh 130.3M), or
$500,000 at 2%. Surplus reading, confirmed by Stanley: the gate is
$10,000 accumulated after living costs are drawn, so months to gate
equals KSh 1,302,900 divided by monthly surplus (kept fee minus
KSh 80,000). At exactly KSh 80,000 kept a month surplus is zero and
the gate is never reached. At KSh 160,000 kept a month (surplus
KSh 80,000) the gate lands in about 16.3 months. At KSh 240,000
kept it lands in about 8.1 months. At 0% kept,
no finite volume works. That is the Tando shape today.

Gross is not net. Safaricom's B2C flat fee (secondary sources say
roughly KSh 5 to 13 at the KSh 5,000 band, not in repo) eats the
1% on small tickets: at KSh 1,000 tickets net is near zero or
negative. The round-trip 2% idea (buy 1% plus send 1% on the same
money) assumes one user does both legs. No cohort evidence exists
for that. Do not count it.

Repo cash floor found: about KSh 600 a month hosting. The claimed
$10 a month Choumi ceiling was not found in AGENTS.md or
docs/choumi-return.md. Treat it as unverified until Stanley
confirms the figure and its source.

## What Africa already pays for

From prior research (World Bank RPW Q3 2025 and provider pages):

- Remittance into Kenya: US to KE 4.26%, UK to KE 3.43%, Sub-Saharan
  average 8.46%, banks 14.99%. Kenya received $5.04 billion formal
  remittances in 2025. The pool is huge, but capture needs a signed
  partner revenue share (today $0 from Tando) or a licensed direct
  rail. Building volume on hope pays the partner only.
- Kenya to Uganda 12.75%, to Tanzania 13.41%, to Rwanda 7.46%.
  Worse pain, no proven Bitcoin rail at scale yet. Splice stays
  gated (see docs/discovery-splice.md).
- Shops already pay Safaricom 0.55% on tills (free at or under
  KSh 500, capped KSh 200), PSPs 1.5% to 3% online, and
  KSh 500 to 5,000 a month for POS software. A flat shop fee fits
  proven spend better than a percentage undercut.
- Freelancers already lose 2 to 3% via Payoneer, about 7.4% via
  PayPal, 0.4 to 0.7% via Wise where eligible. A non-custodial
  invoice slice (client pays the freelancer's own wallet or rail
  directly, Altradits charges flat or 0.3 to 0.5%) is the clearest
  capture candidate with no custody: $5 flat needs 123 invoices a
  month for KSh 80,000.
- Dollar savings and stablecoin spreads look big, but capturing
  them means holding user dollars under VASP categories whose
  capital (secondary summaries: KSh 10M processor, KSh 150M wallet)
  dwarfs the target. Kill for now.
- Agent float pays others, needs contracts and cash risk. Kill.
- Grants (Spiral publishes $100k over 12 months remote; Btrust,
  OpenSats, HRF amounts undisclosed) can fund builder income.
  They never prove a product pays Altradits. Pursue in parallel,
  never count toward the $10,000.

## The vote, and the converged correction

Synthesis v1 ranked direct B2C and buy spread as BUILD-ON number 1
and 3, with 1% kept per leg and a pooled Fee Wallet counted by
balance change. All three lenses rejected it as written:

- Principles: custodial legs promoted over the flagship dual track
  with no written exit to own keys, no Phase 5 trust and custody
  scores, no VASP ruling on KYC. The non-custodial freelancer lane
  was dropped entirely.
- Security: B2C and buy settlement trust a callback body. The Fee
  Wallet by pooled node balance would count user deposits and risk
  sweeping user backing. Proof path must be poll or preimage
  verified legs only, with a separate fee ledger.
- Simplicity and commercial: 1% gross does not survive Safaricom
  flat fees, daily caps, or zero users. Services cash in days was
  buried under licence and float work measured in months.

Converged corrected package, accepted in substance by all three:

1. Rules 1 to 6 stand (below), with Rule 7 amended.
2. $10,000 proof counts only poll or preimage verified nodeOnly
   legs today: Developer API 0.5%, tips, contact form. Tallied in
   a new per-product fee ledger at paid-finish. Never by pooled
   node balance delta. Never partner volume. Never grants or
   services (two ledgers, labelled).
3. Direct B2C and buy spread are pilot and failover only, paused
   as earners until all of these land: settlement confirmed by
   server poll (callback only triggers the poll, amount and
   receipt must match), per-payout fee accrual separate from user
   pockets, named float ceiling hard-set in settings, signed
   float policy, written VASP advice, written exit to own keys
   (the existing NWC own-wallet path), Phase 5 scores above 2 on
   trust, custody and honesty, fee visible before PIN.
4. First cash is services (Ledger A): fixed-price Daraja and
   Lightning integration builds, market evidence KSh 15,000 to
   150,000 a build. One sale at or above KSh 80,000 is one
   survival month. 50% up front, receipt every time.
5. First product-proof pilot is one flat 100% kept price with no
   per-transaction operator cost: non-custodial flagship till at
   flat KSh 1,500 a shop a month (54 shops = KSh 80,000), or the
   freelancer invoice slice at $5 flat a invoice. Five paying
   pilots in four weeks is proof of life. Zero kept inflow 30
   days after a slice is live on a real phone pauses it.
6. Corridor percentage returns only after a net pilot: tickets
   at or above KSh 2,500, net kept above zero after Safaricom
   flat fee, candidate price 1.5% gross on those tickets (still
   far under the 3.43% UK to KE incumbent). No round-trip 2%
   counting without both-legs cohort evidence.

## The rules (binding from Stanley's agreement)

1. Who pays first. Before any build, one fee sheet states the
   payer, the fee, who keeps it (must be Altradits), volume needed
   for KSh 80,000 a month and for $10,000 kept, per-transaction
   costs, and caps translated into real wallets or customers
   needed. No fee sheet, no build.
2. Partner keeps 100% means zero revenue. Such rails never count
   toward $10,000 and are never the revenue path. They run only
   as near-zero-cost learning layers, or with a signed written
   revenue share filed first.
3. Proof is real sats in the fee ledger only. Invoices issued,
   partner volume, sandbox sats, grants and services income do
   not count. Two ledgers, always labelled: Ledger A services
   and grants for survival, Ledger B product kept-fees for proof.
   The $10,000 counter accumulates surplus only: each month up to
   KSh 80,000 of kept fees may be drawn for living costs, and only
   the remainder counts. Kept fees at exactly KSh 80,000 a month
   prove survival, never the gate.
4. Kill or pause on no inflow. Four-week pilots. Zero kept inflow
   30 days after live on a real phone pauses the slice. Custody
   or licence work needed to earn anything pauses at the gate.
5. Coded 0% stays 0% until priced. No build time until the fee
   percent is set above per-transaction cost and verified live.
6. Verify the wallet before counting. Fees count only when
   credited on poll or preimage proof in the per-product fee
   ledger, reconciled weekly against node assets minus wallet
   liabilities and float or till statements. A pooled balance
   change never proves income.
7. Part 1 bounds every fee (amended). Layers never forks, no
   tokens, no custodial dead ends, no altcoins. No custodial leg
   earns primary rank without a written exit to own keys, Phase 5
   scores, signed float policy with a named ceiling, and written
   VASP advice. A fee needing custody without that paperwork is
   refused at any profit.

## Percentages agreed by Stanley (22 Dec 2026)

Stanley agreed this price list and chose shops as the first pilot
(merchant flat fee). The freelancer slice stays a later candidate.

- Developer API: keep coded 0.5% prepaid, 100% to the node.
- Corridor sends (when the net pilot earns it): 1.5% gross on
  tickets at or above KSh 2,500, disclosed, sender pays. Revisit
  the percent only with pilot net data. Till-price classes at
  0.55% are Safaricom's, not ours to undercut by percentage.
- Merchant pilot: flat KSh 1,500 a shop a month, non-custodial.
- Freelancer pilot (choose one at its build vote): $5 flat a
  invoice, or 0.3 to 0.5% service slice. Never custody.
- Services (Ledger A): flat KSh 50,000 to 150,000 a build by
  scope, 50% up front. Never counts toward the $10,000.

These percentages are the standing price list from 22 Dec 2026.
Changes need the same fee-sheet rule: payer, kept percent,
volume to KSh 80,000, volume to $10,000, costs, caps.

## First actions, in order

1. Days 1 to 7: land one services sale at or above KSh 80,000
   (or two at KSh 40,000) from a named outreach list. This pays
   survival while product proof runs.
2. In parallel, verify live switches and float state in the
   hosting panel (today unverified), and draft the fee ledger
   design on paper. No new product code in this window.
3. Weeks 2 to 6: one flat-fee pilot (merchant or freelancer)
   with five paying pilots as the proof-of-life milestone.
   B2C and buy fixes (poll-confirmed settlement, fee accrual,
   float ceiling) only behind Rule 7 paperwork and counsel.

## Unresolved, named honestly

- Live hosting-panel switches, Daraja credentials and float
  funding: not inspected. Proven kept inflow today is KSh 0.
- Safaricom B2C exact per-payout tariff: not in repo, web
  conflicting (roughly KSh 5 to 13 at the top band).
- VASP category, capital and KYC consequence for custodial
  Ye₿ente plus B2C payout: needs Kenyan counsel in writing.
- Resolved 22 Dec 2026: the $10,000 gate is surplus after living
  costs (Stanley confirmed). Monthly kept fees at or under
  KSh 80,000 never reach it. Price list agreed and first pilot
  chosen (shops) by Stanley on 22 Dec 2026.
- Ticket-size distribution and both-legs cohort share: unknown.
  No usage data in repo.
- Splice four confirmations, Airtel TZ operator schedule, and
  any off-repo partner revenue share: none evidenced in repo.

## Sources

- Repo: lib/rails.js, lib/ywallet.js, lib/mpesa-b2c.js,
  lib/bitika.js, lib/ktown.js, services/developer/lib/devapi.js,
  api/tip.js, api/contact.js, lib/pnl.js, docs/yebente.md,
  docs/flagship.md, docs/roam.md, docs/rail-evaluation.md,
  docs/corridor-lessons.md, docs/discovery-prompt.md,
  docs/discovery-first-run.md, docs/discovery-splice.md,
  docs/bark-wavelength-feedback.md.
- World Bank Remittance Prices Worldwide Issue 54 (Q3 2025) and
  corridor reproductions for KE to UG, TZ, RW and US/UK to KE.
- XE USD/KES 130.29 and FRED BTC/USD $45,343, fetched 22 Dec 2026.
- Safaricom tariff trackers (4 Aug 2026 tariff, secondary),
  Paystack and Flutterwave Kenya pricing pages, Payoneer and
  PayPal fee pages, POS software cost guides, Spiral grants page,
  Btrust, OpenSats and HRF grant pages.

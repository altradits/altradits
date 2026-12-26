# Discovery: what powers Bitika, what owning the ramps takes per country

Date: 22 Dec 2026. Stanley's questions: understand what powers
Bitika so the same technology can run in other countries; build
our own infrastructure; map every African state through the Minmo
registry official channels; verify each claim; name the companies
that succeeded at on-ramping and off-ramping with their
requirements and partners; highlight every pending on-ramp and
off-ramp as an Altradits launch opportunity.

Method: four research lanes (Bitika internals, East/Southern
matrix, West/Central matrix, Kenya build spec from code), one
synthesis, three vote lenses. The synthesis as first sequenced was
rejected 3 of 3. The corrected sequence at the end is where all
three lenses converged. Nothing here is built by this note.

Verification labels used throughout. VERIFIED means read in code
in this repo or in primary provider docs fetched this pass.
SECONDARY means reputable summaries quoting regulators, not yet
confirmed against the regulator or a signed agreement. INFERRED
means a strong evidence pattern with no public confirmation.
Figures marked SECONDARY must never be quoted to users or filed
with until counsel or the regulator confirms them.

## Bitika: verified mechanics

Bitika is a Kenyan buy-sats service (M-Pesa or Airtel Money in,
Lightning out), founded by Fidel Otieno (Btrust Builders circles).
Its public surface, verified in its official docs and in our
integration code (`lib/bitika.js`):

- One API key: sandbox `bk_test_` keys are instant, free, move no
  money, and use magic phones to simulate failure. Live
  `bk_live_` keys need a verified email plus Bitika approval.
  Scopes: payments:initiate, payments:read, otp:send.
- Collect: `POST /api/v1/xwift/collect` with amount (string),
  canonical phone (`254...`, no plus, no leading zero) and a
  Lightning destination (address, LNURL or BOLT11 variants).
  Every call carries a fresh UUID Idempotency-Key. Limits
  KES 10 to 10,000. Flat 3% fee on live, shown before confirm,
  rate locked at prompt confirmation.
- State machine: processing, then processing_payment, then
  fulfilled; failed and payment_failed are terminal errors.
  Status polls at `GET /api/v1/transactions/code/:code`.
  Errors include 409 idempotency-in-progress (retry the same
  key), 422 key reused with a different payload (fresh key),
  429, and 503 with reason liquidity.
- Webhooks: `transaction.updated`, `payment.completed`,
  `payment.failed`, signed HMAC-SHA256 over timestamp plus raw
  body, five-minute replay window, secret shown once at
  registration. Receivers must answer 2xx fast and dedupe.
- Terms promise: paid-but-undelivered orders are resent or
  refunded in full, typically within 24 hours. Privacy page says
  standard amounts need no account or KYC, very large orders may
  need verification, and payments run through licensed
  mobile-money and Lightning providers. It names none of them.

## What Bitika must run underneath (INFERRED, separated)

The endpoint path literally contains `xwift`. Pretium, operated
by XWIFT Inc, publishes docs for wallet-funded collect and
disburse across KES, UGX, NGN, GHS, MWK, CDF, ETB, TZS, ZMW,
connecting stablecoin infrastructure to M-Pesa, MTN and Airtel.
Bitika's payloads differ from Pretium's published ones, so Bitika
appears to wrap a partner like this server-side under its own
key and webhook surface. A Blink weekly brief reported Bitika
restored after a mobile-money partner outage, which fits a
single-partner collection dependency.

INFERRED stack to offer collect plus rate plus webhook:

1. A telco collection partner per country, prompting M-Pesa or
   Airtel under a licensed shortcode or aggregator account.
2. A transaction state tracker with idempotency dedup, signed
   webhooks and poll fallback (exactly the docs above).
3. Lightning liquidity holding sats to pay destinations after
   collection confirms. This is why 503 liquidity errors exist,
   and why payment_failed after taking shillings creates refund
   liability.
4. An FX desk locking a rate at confirmation, minus the 3% fee.
5. Licensed partners per market. Bitika's own licence status is
   not published. Do not assume it holds one. The licence most
   plausibly sits with its collection partner.

Unresolved and named: partner identity (XWIFT is inference, not
confirmation), Bitika legal entity and licences, Lightning
provider, FX venue beyond the 3%, and how collected shillings
settle onward. Partner enquiry is the only way to close these.

Clone takeaway, already true in our code: record before pay with
a persisted idempotency key, credit only on Lightning settlement
never on a partner answer, HMAC webhooks display-only, poll to
terminal. Our Bitika integration already works this way.

## Companies that succeeded, and what they run on

From docs/discovery-ramps.md and this pass:

- Tando (Kenya): app plus phone-number Lightning addresses;
  execution by sister company Splice Infra Kenya Ltd; swapped
  rented LSP liquidity for Bark (Second's Ark) in June 2026.
  Requirement that matters: shilling float plus Safaricom
  agreement in the executing entity.
- BitMsika (Malawi): Fedi mini-app launch, now inside
  Machankura's custodial USSD wallet paying Airtel Money and
  TNM Mpamba. Requirement: distribution (USSD) plus telco
  payout reach, custody accepted by users.
- Kotani Pay (Kenya): wholesale stablecoin-to-mobile-money API,
  USSD-first, many corridors, described as CASP-licensed.
  Requirement: licence plus telco deals, sold to other apps.
- Bitnob (Nigeria): custodial accounts, Strike converts dollars
  to bitcoin to Lightning to naira invisibly. Requirement:
  bank payout rails plus a funded Lightning side.
- Aggregator class (Paystack, Flutterwave, Peach, Wave, Chapa,
  pawaPay, Pretium/XWIFT inferred): licensed principal per
  market holding prefunded balances, selling collect and
  disburse APIs with name checks and status polls. Requirement:
  local licence or licence-of-record per country. This is the
  layer everyone rents until volume justifies owning it.

Pattern across all of them: the licence and float sit with an
executor, the app sits on top. Whoever executes keeps the fee.

## Kenya ground truth: coded, gated, three hardening holes

Both directions are coded end to end today (`api/yebente.js`,
`lib/ywallet.js`, `lib/mpesa-b2c.js`, `lib/bitika.js`):

- Collect, own rail: Daraja STK Push (CustomerPayBillOnline),
  status query poll, secret-path callback. Live switch needs
  consumer key and secret, shortcode, passkey, callback secret.
- Collect, partner rail: Bitika as above, Bitika-first provider
  pick unless pinned. Default buy spread is 0%, so own-rail
  buys earn nothing until it is set above zero.
- Disburse, own rail: Daraja B2C BusinessPayment plus
  TransactionStatusQuery from a separate Daraja app (Safaricom
  rule: one app cannot do both), RSA-encrypted initiator
  credential, record-before-pay under ledger lock, once-only
  finish, status reconciliation every five minutes, float
  headroom guard. Default Altradits margin 1%.

Gaps that block owning Kenyan flow (from code inspection):

- M5 (security-critical): STK callback credits quoted sats on
  ResultCode 0 without checking the paid Amount equals the
  quoted amount, and the callback path has no rate limit. The
  B2C finish path does check amount. A forged or short result
  mis-credits today. Fix before any own-rail volume.
- M4: no background reconciler sweeps stuck STK buys. Settlement
  depends on callback or the buyer polling. B2C has a two-minute
  reconciler loop. STK needs its mirror plus expiry.
- M7: no unified per-product fee ledger. Spread, provider fee,
  operator fee and float cost sit in scattered fields. The
  $10,000 surplus proof needs per-transaction kept-fee rows.
- M6: no till-to-float statement reconciliation. Collected
  shillings land in the till unobserved until statements are
  swept and broken out daily.
- M2: no C2B till collection (register, validate, confirm) at
  all. STK covers wallet buys only.
- M1 and M3 (ops and policy, not code): Daraja production
  go-live (shortcode, passkey, callbacks, settlement bank) and
  the signed float policy (amount, refill, reconciliation owner,
  shortcode owner) do not exist yet. B2C primary stays partner
  until the policy is signed.
- M8 and M9: callback secrets live in URLs with no rotation
  runbook or source-IP allowlist, and buy-side rescue by receipt
  does not exist (B2C has by-hand settlement, buys do not).

## Country matrix (researched corridors)

Licence figures below are SECONDARY regulator summaries unless
marked fetched. Verify with counsel before budgeting any of them.

- Kenya. Collect: own Daraja STK (coded) or Bitika today.
  Disburse: own Daraja B2C (coded, gated) or Tando today.
  Licence: merchant go-live is technical; CBK scope ruling
  decides between NPS retail PSP core capital about KES 5M and
  Virtual Asset Payment Processor paid-up about KES 10M under
  the 2025 VASP Act (SECONDARY). Float: KES till settlement
  plus KES B2C float. Verdict: build-own next, the only country
  with code and entity today. Hardest prerequisite: CBK ruling
  plus capital scope, in parallel with go-live prep.
- Uganda. Collect: MTN MoMo Collections requesttopay plus
  Airtel Money push. Disburse: MTN Disbursements transfer plus
  Airtel payout. Licence: Bank of Uganda EMI tiers, small about
  UGX 250M (SECONDARY, conflicts with a flat UGX 2bn claim) plus
  Ugandan entity and bank. Float: UGX wallets per rail, never
  netted. Verdict: partner-only now. Hardest: EMI capital plus
  local entity.
- Tanzania. Collect: Vodacom M-Pesa OpenAPI (not Daraja) plus
  Airtel Money. Disburse: Vodacom B2C plus Airtel (coded
  health-only here, payouts unwired). Licence: EMI minimum
  about TZS 500M restricted to banks and MNOs since December
  2020 (SECONDARY). Verdict: partner-only for production, free
  Airtel UAT probing now. Hardest: non-MNOs cannot hold float
  in their own name.
- Rwanda. Collect and disburse: MTN MoMo plus Airtel Money,
  sandbox self-serve. Licence: Category II small EMI or
  aggregator about RWF 100M (SECONDARY) plus Rwandan entity and
  trust. Verdict: partner-only now.
- Zambia. Collect and disburse: MTN plus Airtel direct;
  Zamtel has no public merchant API, aggregator only. Licence:
  BoZ EMI designation with unpublished discretionary capital
  (SECONDARY). Verdict: partner-only. Hardest: no budgetable
  capital figure exists until BoZ engagement.
- Malawi. Collect: Airtel Money push (UAT self-serve) plus TNM
  Mpamba commercial only. Disburse: Airtel direct, Mpamba via
  aggregators. Licence: paid-up about MWK 50M plus 100% trust
  float in Malawi plus local office (SECONDARY). Verdict:
  partner-only.
- Ethiopia. Collect: Telebirr C2B checkout and in-app SDK after
  organisation approval. Disburse: no direct Telebirr B2C API
  evidenced; payouts exist via licensed aggregators (Chapa,
  pawaPay class). Licence: own payment instrument issuer needs
  about ETB 100M paid into a blocked account, foreign ownership
  capped with no control, Ethiopian entity, INSA inspection
  (SECONDARY). Verdict: blocked direct, partner-only via
  aggregator. Prior collections-only verdict corrected.
- Nigeria. Collect: bank transfer to virtual accounts, card,
  USSD (mobile money is not the main rail). Disburse: bank
  transfers with account-name resolution. Licence: switching
  and processing licence cited at NGN 2bn capital plus NGN 2bn
  escrow, plus VASP licensing (SECONDARY, tier conflicts
  unresolved). Verdict: partner-only, build-own blocked.
- Ghana. Collect and disburse: MTN MoMo via Paystack or
  Flutterwave, direct MTN API also exists. Licence: PSP
  Enhanced about GHe 2M if not holding float; holding wallets
  crosses to DEMI about GHe 20M (SECONDARY). Verdict:
  partner-only now, feasible medium-term on the right side of
  that boundary.
- Cameroon (CEMAC, XAF not XOF). Collect and disburse: MTN and
  Orange via aggregators. Licence: public limited company with
  about XAF 500M paid-up (SECONDARY), and COBAC bars supervised
  entities and their partners from crypto activity. Verdict:
  blocked for own bitcoin inside the perimeter, partner fiat
  legs only.
- South Africa. Collect: cards, instant EFT, PayShap.
  Disburse: realtime EFT with bank verification. Licence:
  sponsor-bank third-party provider today; draft tiered
  capital (Tier1 provider about R2M) is proposal not law
  (SECONDARY), plus FSCA crypto licence. Verdict: partner-only
  now, feasible after the framework finalises.
- WAEMU sample (Senegal, Côte d'Ivoire, XOF). Collect: Wave
  checkout, Orange and MTN merchant APIs. Disburse: Wave payout
  with recipient verification. Licence: payment institution
  about XOF 100M full or XOF 10M to 30M narrow tiers, e-money
  issuer XOF 300M, per-state approval (SECONDARY). Verdict:
  partner-only now, lowest francophone bar medium-term.

North Africa (Morocco, Egypt, Algeria, Tunisia) has no rail or
licence evidence in this pass. It needs its own lane before any
claim is made. Named unresolved.

## Minmo registry annex: official channels, all 54 states

Source: https://github.com/minmoto/payment-channels pinned at
commit 2be636e9c9f2eec02fba550bffd04128766a60d0 (cloned official
repo 22 Dec 2026, MIT). Stanley is a credited contributor there
(Southern African parallel-currency research and cash schema,
PR 33, per CONTRIBUTORS.md). Extraction method: every schema file
under src/channels/<country> read for id, label, currency and
automation kind (api, manual, cash). Cash channels use the none
automation helper: they model cash-in by hand, not an API.

Result, verified by script over the clone:

- All 54 African states have at least a cash channel. 77 channel
  rows total for Africa.
- Electronic channels exist today only in five states:
  Kenya (Airtel Money api, M-Pesa paybill api, M-Pesa phone api,
  M-Pesa till api, Pochi la Biashara manual, PesaLink manual,
  plus cash), Malawi (Airtel Money api, Airtel till manual,
  TNM Mpamba api, Mpamba merchant manual, plus cash), Ethiopia
  (Telebirr phone manual, plus cash), Tanzania (Airtel Money,
  HaloPesa, Mixx by Yas, M-Pesa phone, all manual, plus cash),
  South Africa (PayShap account and ShapID, manual, plus cash).
- The other 49 states are cash-only in the registry today,
  including Uganda, Rwanda, Zambia, Nigeria, Ghana and Cameroon.
  That absence is a registry gap, not a market fact: Uganda MTN
  MoMo APIs exist (matrix above) but have no Minmo schema yet.
  Treat cash-only rows as schema work waiting, and as manual-rail
  fallback territory, never as proof no rail exists.

Borrowing rule already in force: our manual-rails data quotes
Minmo patterns with MIT credit (data/manual-rails.js). New
country schemas we add upstream should carry the same credit
discipline in reverse: contribute back where the registry
accepts them.

## Pending ramps highlighted as Altradits launch opportunities

Off-ramp = sats to local money. On-ramp = local money to sats.
Every row below is a corridor where Altradits has no live owned
rail today. That is the launch map, sequenced by honesty gates,
not by enthusiasm.

Launch now, code exists, gates are ours to close:

1. Kenya on-ramp, own till. Daraja STK collect is coded end to
   end. First step after hardening (M5 amount check, M4
   reconciler, M7 fee ledger): Daraja production go-live,
   CBK scope ruling filed in parallel, buy spread set above
   zero. Bitika stays the chooser's default and rescue rail.
   No server-side percentage flip.
2. Kenya off-ramp, own B2C as rescue-first. Disburse code
   exists. First steps: signed float policy, strict amount
   check on success callbacks, float applied only after amount
   and finality pass. Partner stays default until float and
   reconciliation are proven live.
3. Tanzania probe. Airtel UAT is coded health-only. First step:
   free UAT probing and payout wiring design. Production waits
   for a BoT-licensed partner because own float is closed.

Partner-entry launches, one registry entry plus signed revenue
share before any volume:

4. Uganda both directions via MTN or Airtel merchant account
   held by a licensed partner (or aggregator). First step:
   name the disburser in writing (the Splice question already
   asked, issue #954). Own EMI capital later, funded by surplus.
5. Rwanda both directions, same MTN and Airtel pattern.
6. Malawi both directions: Airtel API exists in Minmo today,
   Mpamba via aggregator. BitMsika and Machankura prove demand.
7. Ghana both directions via Paystack-class MoMo rails.
8. Nigeria both directions via virtual accounts in, bank
   transfers out with name resolution. Bank rails, not MoMo.
9. South Africa both directions via instant EFT and PayShap
   rails through a sponsor or provider. Bank verification
   before pay is mandatory (payouts are irreversible).
10. WAEMU both directions via Wave and Orange rails, per-state
    entities and keys. XOF and XAF are different currencies
    from different central banks. Never interchangeable.
11. Ethiopia both directions via licensed aggregator payouts
    (Chapa, pawaPay class). Direct Telebirr disbursement does
    not exist as a public surface. No direct build attempted.

Blocked or white-space, named plainly:

12. Cameroon bitcoin inside the regulated perimeter: blocked by
    the COBAC prohibition plus XAF 500M company capital. Fiat
    legs only through partners, bitcoin leg outside supervised
    entities needs local legal opinion first.
13. Own float in Tanzania, own switch in Nigeria, own issuer in
    Ethiopia, direct Zamtel anywhere: blocked or unbudgetable
    today (prerequisites in the matrix). Partner-operated
    permanently unless the law changes.
14. The 49 cash-only Minmo states: each is schema-plus-partner
    research waiting, starting with the largest trading
    neighbours (Uganda, Rwanda, Zambia, Nigeria, Ghana above).
    No corridor is promised from a cash schema alone.
15. North Africa: no evidence gathered. First step is a
    dedicated research lane, not a build slot.

## All-APIs checklist per corridor

User direction: all APIs are needed. Minimum surface to own or
rent per corridor before quoting live:

1. Collect trigger (STK push, USSD push, checkout, virtual
   account) plus collect status query or poll.
2. Collect callback with authenticity: HMAC where the provider
   signs, secret-path plus poll verification where it does not.
   Poll-verified settlement is the credit rule everywhere.
3. Disburse pay call plus transaction status query. Async
   answers are normal. Never pay twice on an unclear answer.
4. Name or account verification before pay where offered
   (Daraja hakikisha, Nigeria account resolve, South Africa
   bank verification, Wave recipient verify).
5. Rate endpoint or feed for the pair, with quote expiry and
   rounding in the house favour, fee shown before PIN.
6. Limits surface: per-transaction, per-wallet daily, float
   headroom. Quotes must fail closed, never estimate live.
7. Statement or portal export for daily reconciliation of
   till, float and ledger breaks.

## Corrected sequence (all three lenses converged)

The first synthesis was rejected 3 of 3 as sequenced: it flipped
volume to own rails by server setting, promoted custodial credit
without an exit path, and scheduled licence capital months
before first kept fees. Corrected order:

1. Harden Kenyan STK before volume: amount-equals-quoted check,
   trigger-only callback crediting on authenticated status,
   callback secret at least 16 characters with rate limit and
   attack record, background reconciler with expiry, per-product
   fee ledger rows. Bitika stays default. Own rail is an
   explicit user choice and rescue rail, never a silent flip.
2. Daraja production go-live prep plus CBK scope ruling filed in
   parallel. Tariffs captured from the signed merchant agreement
   only. Nothing priced from secondary summaries.
3. Exit path written and built for this slice: buy destination
   can be the user's own Lightning address or NWC wallet, with
   the Spark receive spike behind a flag. No new custodial
   volume beyond the pilot until that path exists.
4. Bitcoin-only settlement guardrail in writing: sats and
   Lightning only. No stablecoin leg, inferred or otherwise,
   without a flagship ruling naming the asset.
5. B2C disbursement as failover behind the signed float policy,
   with the two finish-path fixes (strict amount on success,
   float balance applied only after amount and finality pass).
6. New corridors partner-only with revenue share signed before
   volume, sandbox probes free. Own-licence phases last, funded
   by proven surplus, cheapest tickets first (Kenya, Ghana
   PSP-only boundary, WAEMU narrow, South Africa provider).

## Costs, evidenced versus unknown

Verified in repo: Bitika fee 3% buyer-paid, Altradits keeps 0%
today. Own buy spread default 0%. Own B2C margin default 1%.
Daraja API itself carries no per-call fee in any fetched source.

SECONDARY, confirm before quoting: Safaricom till charge free to
KSh 500 then 0.55% capped (official tariff page unreadable at
check), B2C flat roughly KSh 5 to 13 by band, Paystack Kenya
collection 1.5% and payout flats KSh 20 to 60, licence capitals
in the matrix. Float amounts are Stanley's signed policy
decision, not figures anyone can research for him.

Today's kept fees toward KSh 80,000 a month and the $10,000
surplus gate: zero proven. Every phase above exists to change
exactly that, in the order that books kept shillings soonest.

## Unresolved register

- Bitika partner identity, legal entity, licences, Lightning
  provider and FX venue: unpublished. Partner enquiry only.
- Live credential state in the hosting panel (Daraja production
  approvals, Bitika live key, switches): not inspectable from
  repo. Signed float policy document: not found in clone.
- CBK classification for own-till selling (arranging versus
  holding): needs written ruling. Capital hinges on it.
- Operator tariffs everywhere: captured only from signed
  agreements. Secondaries conflict, notably Uganda EMI tier,
  Tanzania non-EMI capital, Zambia unpublished capital,
  Nigeria licence tiers, South Africa draft capital.
- North Africa rails and licences: no evidence gathered.
- Minmo registry gaps: 49 cash-only African states need schema
  and partner research before any launch claim. Registry
  absence never proves market absence.

## Sources

- Repo (build clone, inspected this pass): lib/bitika.js,
  lib/mpesa-b2c.js, lib/ywallet.js, lib/pnl.js, lib/rails.js,
  lib/airtel.js, api/yebente.js, data/manual-rails.js,
  docs/roam.md, docs/rail-evaluation.md,
  docs/corridor-lessons.md, docs/discovery-ramps.md,
  docs/discovery-sustainability.md, docs/flagship.md.
- Bitika official: https://bitika.xyz/developers/docs ,
  https://bitika.xyz/terms , https://bitika.xyz/privacy ,
  https://www.blink.sv/blog/weekly-brief-2026-41 (partner outage).
- Pretium/XWIFT (inference layer): https://pretium.africa/llms.txt ,
  https://docs.xwift.africa/guides/collection-and-disbursements .
- Minmo registry: https://github.com/minmoto/payment-channels
  at commit 2be636e9c9f2eec02fba550bffd04128766a60d0 (MIT,
  Copyright minmo.to). CONTRIBUTORS.md credits @altradits.
- Telco portals: https://developer.safaricom.co.ke ,
  https://momodeveloper.mtn.com , developers.airtel.africa,
  https://developer.ethiotelecom.et .
- Provider docs: https://paystack.com/ke/pricing ,
  https://paystack.com/docs/transfers/single-transfers/ ,
  https://developer.flutterwave.com/docs/payout-outflow/introduction ,
  https://developer.peachpayments.com/docs/peach-payouts ,
  https://docs.wave.com/checkout , https://docs.wave.com/payout ,
  https://docs.chapa.global/docs/v2/payouts/payout ,
  https://docs.mynkwa.com/nkwapay/introduction .
- Licence summaries (SECONDARY, verify before filing):
  Afriset country EMI pages (kenya, uganda, tanzania, rwanda,
  zambia, malawi, ethiopia), TMM Advocates on Kenya VASP
  processors, Legal500 and ICA on Nigeria PSSP, RegtechAfrica
  and EntryGhana on Ghana PSP tiers, Prifinance and Afriset on
  Ethiopia issuers and WAEMU payment institutions, Lexology on
  Cameroon CEMAC authorisation, Legal500 on South Africa draft
  framework.

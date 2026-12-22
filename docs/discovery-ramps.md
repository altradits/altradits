# Discovery: who powers the African bitcoin-to-mobile-money ramps

Date: 22 Dec 2026. Stanley asked who powers BitMsika and the other
Tando-like companies, to understand African dynamics before
building our own cash-out. Sources at the end. Secondary reporting
is marked as such. Fee claims from the companies themselves are
marked as their estimates.

## Tando (Kenya): a Nairobi firm, an executing sister company, now Ark

- Operator: Tando Ltd, Nairobi (company PVT-JZUAYL3M), founded by
  Jason and Sabina Gitau. Its privacy notice names a group company,
  Splice Infra Kenya Ltd, as the entity that executes M-Pesa
  payments, alongside Safaricom. Read that structure plainly: the
  app and address book are Tando; the shilling payout execution
  (float, Safaricom API) sits in a sister company built for it.
- Distribution trick: every Kenyan M-Pesa number works as a
  Lightning address (number@bitcoin.co.ke). Press reports say
  roughly 40 million numbers became reachable in May 2026. No new
  wallet is needed on the receiving side. The phone number is the
  address.
- Money path: sender pays a Lightning invoice; Tando converts at
  its rate and pays the phone by M-Pesa, 1% on top, receipt code
  published. Altradits keeps 0% of that 1% today.
- Liquidity, the buried cost: receiving Lightning at scale needs
  inbound capacity in channels. Tando rented that from an LSP
  running phoenixd software and paid for headroom. At bitcoin++
  Nairobi (June 2026) the startup Second swapped in Bark, its Ark
  implementation: shared on-chain output instead of private
  channels, capacity on demand from an Ark server, no channel
  opening, no inbound-liquidity rent. Second estimates Tando's
  liquidity costs fell 50 to 80% (their estimate, press reported).
  Ark-to-Ark payments settle at zero routing fees in their
  telling, and each gateway keeps custody of its own funds; the
  Ark server coordinates, never custodies.
- Corridor proof: a South Sudan gateway (JunubBTC, MTN MoMo) was
  built the same way, so Nairobi to Juba value moves gateway to
  gateway over one Ark. Testnet at announcement (June 2026), per
  the report. Each side still executes its own local payout.
- Compliance weight: Kenyan law drives seven-year record keeping
  including recipient registered name from Safaricom. Small
  players carry real fixed compliance cost.

Lesson for Altradits: our own node locks 1% of every channel as
reserve (docs/yebente.md) and rents readiness the same way Tando
did. Ark-class shared liquidity is the direct attack on that cost,
and it is the same family as our Wavelength work. Watch Bark
numbers from live gateways, not hackathon estimates, before
trusting the 50 to 80% claim.

## BitMsika (Malawi): Fedi mini-app first, Machankura distribution second

- Origin: launched by Fedi as a Fedi Mini App for the Africa
  Bitcoin Conference in Malawi, letting a Lightning wallet pay and
  settle as kwacha into mobile money. Blantyre-built, per press.
- Distribution now: integrated into Machankura, the custodial USSD
  wallet (Kgothatso Ngako, Exonomia), so users send bitcoin from
  Machankura to Airtel Money and TNM Mpamba accounts in Malawi,
  including by basic phone with no internet. HRF reports flag the
  custody honestly: Machankura holds user bitcoin.
- Lesson: the ramp is small; the distribution is the company.
  Fedi supplied the mini-app platform and conference moment;
  Machankura supplied USSD reach into feature phones. Corridor
  focus (Malawi kwacha only) beat feature breadth, as our corridor
  table already says. Our Malawi row is re-verified by this pass
  to that extent: operator chain Fedi then Machankura, rails
  Airtel Money and TNM Mpamba. Live fees still need a dated check
  before citation.

## Kotani Pay (Kenya): the wholesale rail other apps rent

- Operator: Nairobi B2B infrastructure, founded 2020, described
  as CASP-licensed in its own LinkedIn material (secondary).
  Stablecoins in (USDT, USDC, cUSD), mobile money and bank out
  (M-Pesa, MTN, Airtel, Orange) across Kenya, Uganda, Rwanda,
  Ghana, Nigeria, South Africa, Cameroon and more per profiles.
- Model: API middleware sold to wallets and dApps, USSD-first so
  feature phones work with no internet. It is the rental version
  of the Splice Infra role: licensed execution other people plug
  into, priced per conversion.
- Lesson: wholesale ramps sell certainty (licence, telco deals,
  float management) to anyone building a front end. That is a
  real business, and it is also the exact layer our own Daraja
  direct rail would enter, with our own float and licence burden
  instead of rent.

## Bitnob (Nigeria): custodial accounts, invisible bitcoin wire

- Operator: Nigerian custodial multi-currency wallet and B2B
  payment platform (collections reported at 1%, spreads reported
  between about 0.2% and 1% by reviewers; treat as indicative).
  Lightning-native since 2021.
- Corridor proof: Strike (USA) partnered so dollars sent in are
  converted to bitcoin, routed over Lightning to Bitnob, and paid
  out as naira, cedi or shillings. The user sees local currency
  only. Bitcoin is plumbing, invisible by design.
- Lesson: the winning retail shape hides bitcoin entirely behind
  a local-currency quote. Custody is the price of that simplicity,
  and Bitnob sells the account around it (cards, savings,
  business accept). Our chooser-first wallet is the opposite
  trade: keys and bitcoin visible, money still moves only by
  explicit payment.

## The dynamics, distilled

1. Everyone is a translation layer. Quote local, settle bitcoin
   or stablecoin underneath, pay local. Nobody sells sats to a
   duka customer; they sell certainty that shillings arrive.
2. Float and telco permission are the moat. Whoever holds the
   shilling float and the Safaricom (or MTN, Airtel) agreement
   earns the 1%. Apps without float rent it from executors like
   Splice Infra Kenya or Kotani. That is why our own Daraja
   direct rail (own float, flat about KSh 9) beats renting.
3. Distribution tricks beat protocol purity. Phone number as
   Lightning address (Tando), USSD custodial wallet (Machankura),
   giant partner apps as on-ramps (Strike into Bitnob). Reach
   first, self-custody second, in that order, for mass users.
4. Liquidity rent is the hidden tax. Channel inbound capacity,
   reserves, and LSP fees decide margins more than headline
   percentages. Ark-style shared liquidity attacks exactly this,
   which is why Tando's swap matters beyond Tando.
5. Custody sits on a spectrum and users pick convenience.
   Momentary bridge (Tando claim), custodial accounts (Bitnob,
   Machankura), licensed wholesale (Kotani), self-custody
   gateways (Ark pattern). Altradits' chooser model prices each
   pocket honestly instead of pretending one fits all.
6. Compliance is a fixed cost that small players ride on
   partners for. Seven-year records, recipient names, VASP
   categories in Kenya since the 2025 Act. Building execution
   ourselves means carrying that weight; renting means paying
   the 1% forever. Neither is free.
7. Stablecoin plumbing grows under bitcoin marketing. Kotani is
   stablecoin-first, Bitnob holds USDT alongside bitcoin, and
   Splice Infra names the pattern. Users still see shillings.

## What this means for Altradits, concretely

- Own Daraja direct is the Tando-executor role played by us:
  float, flat Safaricom fee, margin kept. It stays gated on the
  hardening list and signed float policy in docs/till-book.md.
- Phone-number addressing is the distribution hack to adopt
  legitimately: our LNURL addresses already follow the pattern
  (number@host rails in lib/rails.js). Every new partner rail in
  the list is one entry when the host quotes local.
- Feature-phone reach is our known gap. Machankura proves USSD
  demand in Malawi; our till is smartphone-first. A USSD or SMS
  confirmation leg is a later, priced decision, not a v1 promise.
- Ark and Bark belong on our liquidity watchlist next to
  Wavelength: if gateway-to-gateway Ark settlement holds up live,
  our node reserve cost and channel management shrink. Testnet
  claims do not move money; dated live checks do.
- BitMsika and Machankura prove the confirmation and distribution
  work in a harder market than ours. Malawi stays the model for
  corridor focus: one currency, one partner chain, done well.

## Sources

- Tando privacy notice (operator, Splice Infra Kenya Ltd group
  company executing M-Pesa payments, seven-year records):
  https://www.tando.me/privacy.htm
- Tando founders, 40 million numbers, 1% model (press):
  https://thefrontier.fm/article/2026/06/13/tando-bridges-lightning-m-pesa-bitcoin-payments
  and https://www.coinspeaker.com/bitcoin-news-lightning-kenya-mpesa-tando-remittances/
- Tando Ark swap, Bark by Second, liquidity cost estimate,
  Kenya to South Sudan testnet gateways (press report of the
  bitcoin++ Nairobi build):
  https://thebitcoinbeacon.com/stories/2026-08-06/africa-ark-settlement-mobile-money
- BitMsika as Fedi Mini App launch (company profile feed):
  https://www.seedops.co/companies/fedi
- BitMsika in Machankura (Airtel Money, TNM Mpamba, custody note):
  https://hrf.org/latest/hrfs-weekly-financial-freedom-report-150/
- Kotani Pay profile (Nairobi B2B rails, countries, USSD):
  https://www.spark.money/research/payment-mobile-money-stablecoin-remittance-bridge
  and https://akta.pro/company-profiles/0000zqu/kotani-pay
- Bitnob and Strike corridor (press and reviews, fees indicative):
  https://cointelegraph.com/news/strike-partners-with-bitnob-to-facilitate-cross-border-payments-into-africa
- Repo: docs/corridor-lessons.md, docs/yebente.md (channel reserve,
  Tando path), docs/roam.md (partner tiers), docs/till-book.md
  (own Daraja cash-out economics).

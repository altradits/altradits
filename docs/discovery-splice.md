# Discovery: Splice Africa APIs, and a product Altradits could earn from

Date: 2026-12-22. Research loop with three vote lenses (principles,
security, simplicity and commercial). Top candidate needed 3 of 3
approvals before any code. It got 2 of 3. Nothing was built. This
note records what was found, what was voted, and the exact questions
Stanley needs answered in writing before a re-vote.

Sources are listed at the end. X posts could not be read directly
(login wall). They were read through mirrors and secondary articles.
Where that happened, the text says so.

## What Splice is

Splice Africa is a payment rail for financial institutions and
fintechs. It is not a retail wallet. Institutions settle with each
other in dollar stablecoins in real time. A receiving institution
then pays out in local currency.

The API, OpenAPI version 0.5.0:

- Sandbox: `https://sandbox.splice.africa`. Live: `https://api.splice.africa`.
- Auth is HTTP Basic (email and password). No API keys or OAuth.
- `POST /users/new` creates a user. `POST /institutions/new` creates
  an institution with a local currency account and a dollar account.
  Types: Fintech, Bank, Mmo, Mto. New accounts start INACTIVE until
  Splice activates them by email request to support@splice.africa.
- `POST /payments/new` creates an institution to institution payment.
  Amount is the amount to receive, in the receiver currency. The FX
  quote expires after 60 seconds. `POST /payments/process` runs it.
  `GET /payments/{id}` reports status. `GET /payments/forex/{id}`
  refreshes an expired quote.
- `POST /collections/stk-push` collects by M-Pesa STK Push.
- `POST /payments/mpesa/identity` returns the business name behind a
  Till or PayBill number. `POST /clientprofile` resolves a payee name
  from a phone or account number through the receiving institution.
- `GET /countries` and `GET /currencies` list the catalogs. The spec
  says all African currencies plus the dollar are supported. The live
  list needs valid auth, so it could not be read in this pass.
- Webhooks exist for settled payments. No signing or HMAC scheme is
  documented. Splice advises HTTPS and verifying the source.
- Sandbox transacts immediately. Live needs a prefunded stablecoin
  account, funded by deposit or through an on ramp partner. Splice
  also offers up to $5,000 of free liquidity before fees apply.
- Live onboarding needs KYB before API credentials: registration,
  licences, AML/KYC policies, beneficial owners.

What Splice does not publish: the fee percentage, the FX spread,
minimums, the stablecoin ticker, the chain, the on ramp and off ramp
partners, and any corridor list. Its pricing page returns 404. Its
terms say fees are individually negotiated and agreed in writing.

Splice started as a 2023 Btrust Builders hackathon team working on
Bitcoin. The launch product in May 2024 settled in stablecoins. The
team said a Bitcoin rail may come later. Today there is no Bitcoin
rail. Altradits would do its own sats leg.

## What Altradits runs today

From `lib/rails.js` and the corridor notes:

- Kenya M-Pesa has two working paths. The Tando partner rail (1%,
  sender pays) and the direct Ye₿ente Daraja B2C rail (1% by default,
  sender pays in sats, capped 10 to 5,000 KES per send).
- Ye₿ente to Ye₿ente transfers are free and instant. External sends
  are sender paid, with the network fee reserved and refunded unused.
- Tanzania Airtel exists as health scaffolding only. Payouts are not
  wired. It needs a signed float policy before live money.
- Ethiopia Telebirr is gated and moves nothing today.
- Uganda has no rail at all.
- Self custody (Spark in the browser, Wavelength on a local machine)
  touches none of this. Keys stay on the device. No stablecoin sits
  in any Altradits wallet path today.

## The pain, priced

World Bank Remittance Prices Worldwide, Q3 2025:

- Sub-Saharan Africa averages 8.46% for a $200 send. Global is 6.36%.
- Kenya to Uganda costs 12.75%. Kenya to Tanzania 13.41%. Kenya to
  Rwanda 7.46%.
- United States to Kenya costs 4.26%. United Kingdom to Kenya 3.43%.
- Kenya received $5.04 billion in formal remittances in 2025 (Central
  Bank of Kenya figures, reported by Kenyan press).

Intra-Africa mobile money corridors are the worst priced. That is
the opening. It is also where Altradits has no Uganda path at all.

## Three candidates

### 1. Uganda send mobile via Splice settlement (top candidate)

A Kenyan custodial Ye₿ente user picks a Uganda MTN MoMo number and
pays in sats from the existing ledger. Altradits' prefunded Splice
institution account settles to a Uganda receiving institution, which
disburses shillings to MoMo. The user never holds a stablecoin.
Self custody is untouched.

Who pays: the sender. A disclosed 1% sender fee, matching the
existing rail convention. Internal Ye₿ente moves stay at 0%.
Altradits keeps a margin only if the negotiated Splice fee and FX
spread leave one at 1% all in. If all in cost exceeds about 1.5%,
the corridor is killed, not launched at a loss.

Scales to Rwanda and Tanzania with the same entry, once a receiving
institution is proven live in each corridor.

Biggest risk: Splice names no off ramp partners and publishes no
corridor list. Uganda MoMo disbursement may not exist. That kills
this corridor no matter how strong the demand is.

### 2. Tanzania Airtel payout completed via Splice

Wire the dormant airtel-tz rail's payout leg through Splice instead
of, or as failover beside, direct Airtel float. Same 1% sender fee.
Scales to Tanzania to Kenya inbound once proven.

Biggest risk: it duplicates the direct Airtel route already judged
the winner in `docs/rail-evaluation.md`, and Splice's unnamed
Tanzania off ramp may not reach Airtel numbers.

### 3. Diaspora to Kenya M-Pesa via a Splice on ramp

A dollar sender pays a sending partner. Splice settles to Altradits'
institution account. The ledger is credited. The recipient cashes
out over the existing M-Pesa rails. No new Kenya rail is built.

Biggest risk: the heaviest lift. No named sending partner exists
today, and Kenya's Virtual Asset Service Providers Act 2025 now
gates licensing. Longest path to first fee revenue.

Rejected in synthesis: Kenya collection via Splice STK Push (the
running rails already do this), a freelancer dollar receivables
product (foreign clients are not Splice institutions), and any
user held stablecoin balance (conflicts with the flagship rule that
users hold Bitcoin, not dollars on other chains).

## The vote

Three lenses voted on the top candidate (Uganda via Splice):

- Principles: approve, reduced slice only. No rail serves Kenya to
  Uganda today, so the added trust exception holds. Users hold no
  stablecoin. Self custody keys are untouched. Live money still
  needs the signed float policy, a written fee schedule, and a
  confirmed Uganda disbursement.
- Security: approve, reduced slice only. Credentials stay server
  side in the hosting panel, mirroring the M-Pesa B2C and Airtel
  patterns. Fail closed when off. Settlement by authenticated poll,
  never by trusting a webhook body. Spark caps still apply.
- Simplicity and commercial: reject building now. Revenue depends
  on two facts that cost an email to check: the written price, and
  whether Uganda MoMo disbursement exists. A sandbox build proves
  neither. The candidate also understated the work: the direct
  send stack is Kenya shilling hard coded today, so Uganda is a
  new generalized stack, not one rails entry.

Result: 2 of 3 approvals. The gate needs 3 of 3. Approved: false.
No code was written. The reduced slice below is recorded so a
re-vote can approve it quickly once the answers arrive.

## The reduced slice, if a re-vote approves it

One pull request. Off by default. Fake tested. No live money.

1. New `lib/splice.js` mirroring `lib/airtel.js` and
   `lib/mpesa-b2c.js`: configured and on checks from hosting panel
   settings only, sandbox or live base, injectable fetcher for
   tests, a serving check that pings auth and never pays.
2. One `lib/rails.js` entry for Uganda (UGX, dial 256, direct,
   provider splice, fee from settings clamped 0 to 10, default 1),
   sorted last when Splice is not serving.
3. `lib/ywallet.js` quote, send and status for Uganda, copying the
   mobile money pattern: record before pay under the ledger lock,
   sender fee baked into sats with ceiling rounding, once only
   finish with refund on final failure, amount mismatch stays
   pending, reconcile by polling payment status. Never pay twice.
4. `api/yebente.js` quote, send and status routes mirroring the
   mobile routes.
5. `test/splice.test.mjs` with a fake fetcher: off by default, fee
   clamp and rounding, expired FX fails, crash after record
   recovers, refund once only, mismatch stays pending.

Explicitly out: self custody untouched, no user stablecoin balance,
no prefunding, no live switch. The app button stays off until the
live gates below pass and a signed float policy exists.

## Four written confirmations needed from Splice

Code waits for these. A sandbox demo cannot prove any of them.

1. The Kenya to Uganda fee and FX schedule in writing, with minimums,
   so all in cost can be checked against the 1% sender price and
   the 1.5% kill line.
2. The named Uganda receiving institution, confirming in writing
   that it disburses UGX to MTN MoMo numbers, plus the
   receiver identifier format and transaction limits.
3. The stablecoin ticker and chain. If it is an alt L1 rail, live
   use needs a flagship ruling from Stanley first.
4. The identity lookup path for Uganda payees (`identity_endpoint`
   or `POST /clientprofile` coverage), and the webhook signing
   scheme if one exists. Until then, settlement is poll only.

Also outstanding before live money: KYB pack and email activation,
the prefunded account, and Altradits' own signed float policy
(amount, refill, reconciliation, owner).

## Email to send (Stanley sends this)

To: support@splice.africa

Subject: Kenya to Uganda payouts for a Fintech institution: pricing and MoMo disbursement

Hello Splice team,

I run Altradits (altradits.com), a Bitcoin wallet in Kenya. We want
to offer Kenya to Uganda mobile money payouts to our users through
Splice settlement. We would join as a Fintech institution. Before
we build, we need four things in writing:

1. Pricing. Please send the fee schedule for a Kenya sending
   institution paying out to Uganda: the payment fee percentage,
   the FX spread on KES to UGX, any minimums, and the withdrawal
   or off ramp fee. We price to our sender at 1% all in, so we need
   to know whether your fee plus spread leaves room under that.
2. Uganda disbursement. Which receiving institution disburses to
   MTN MoMo numbers in Uganda? Please confirm the receiver
   identifier format for a MoMo number and the per transaction
   limit. If Uganda MoMo is not live today, which mobile money
   networks in Uganda are?
3. Stablecoin. Which ticker and chain settle institution accounts?
   We hold no user dollar balances, so this is for our treasury
   policy only.
4. Identity and webhooks. Can `POST /clientprofile` resolve a
   Uganda MoMo payee name? And do your payment webhooks carry a
   signature or HMAC we can verify, or should we poll
   `GET /payments/{id}` instead?

We also need the KYB document list and the activation steps for
both sandbox and live. Sandbox access details would help us start
this week.

Thank you,
Stanley Chege Thuita
Altradits

## What happens next

1. Stanley sends the email above.
2. Replies are recorded against the four confirmations.
3. If all in cost is at or under about 1.5% with margin at 1%, and
   Uganda MoMo disbursement is confirmed, a fresh 3 lens vote runs
   on the reduced slice.
4. Only a 3 of 3 vote starts code. Live money still waits for the
   signed float policy and a real phone demo on a real corridor.

If Splice cannot confirm Uganda MoMo disbursement, or the price
breaks the kill line, this corridor closes with the reason on
record, and the same four questions go to the next settlement
vendor instead. The product idea survives the vendor.

## Signals from the named sources

Read through mirrors and secondary articles. X itself was blocked.

- Splice pivoted from its 2023 Bitcoin hackathon design to
  stablecoin settlement, with a stated future Bitcoin rail. The
  Bitcoin leg stays ours either way.
- BitMart announced a wind down across mid 2026 after wide African
  use, then explored restructuring. Custodial exit risk is real.
  It supports the self custody migration message. It earns no fee
  by itself.
- Block under Jack Dorsey keeps pushing Bitkey self custody,
  embedded Lightning libraries, and merchant auto convert. Our
  discovery note (`docs/discovery-dorsey.md`) already tracks this.
  Kenya partner on ramps: nothing there yet.
- Joshua Cheong and Mantle showed no Africa or Bitcoin wallet
  signal in the sources found. Ethereum scaling focus only.
- The KuptoKosmos post (status 2113709326640513125) is about the
  bitchat app topping French charts during shutdown talk, read via
  a digest quoting it. The transferable lesson: shutdown threats
  drive adoption of tools that need no server and no phone number.
  Offline first distribution matters in our markets too.

## Unresolved, named honestly

- Splice pricing, ticker and chain, ramp partners, and live
  country catalog: all unpublished or auth gated. Not retrieved.
- Webhook signing: undocumented. Poll only until Splice answers.
- Sandbox self serve creation: the docs sample posts with an empty
  auth header. Whether it works without prior contact is unclear.
- Live switch and float state of the current rails sits in the
  hosting panel. It was not inspected in this pass.
- World Bank intra-Africa averages rest on few providers per
  corridor. Direction (intra-Africa costs far more than US/UK to
  Kenya) is solid. Exact MoMo to MoMo prices need a mystery quote.
- Kenya VASP Act 2025 licensing costs are unquantified here.

## Sources

- Splice OpenAPI v0.5.0: https://api.splice.africa/api-docs/openapi.json
- Splice docs: https://developers.splice.africa/docs/overview ,
  https://developers.splice.africa/docs/getting-started ,
  https://developers.splice.africa/docs/payment-flow ,
  https://developers.splice.africa/docs/authorization ,
  https://developers.splice.africa/docs/webhooks
- Splice terms (fees negotiated in writing, KYB):
  https://splice.africa/legal/terms-of-service
- Splice launch coverage (Bitcoin hackathon origin, stablecoin
  pivot, future Bitcoin rail):
  https://bitcoinke.io/2024/05/splice-africa-launches-stablecoin-settlement-layer/
- World Bank Remittance Prices Worldwide Issue 54 (Q3 2025) and the
  Kenya to Uganda corridor page:
  https://remittanceprices.worldbank.org/corridor/Kenya/Uganda
- Repo evidence: `lib/rails.js`, `lib/ywallet.js`, `lib/mpesa-b2c.js`,
  `lib/airtel.js`, `docs/corridor-lessons.md`, `docs/roam.md`,
  `docs/rail-evaluation.md`, `docs/flagship.md`,
  `docs/discovery-prompt.md`, `docs/discovery-dorsey.md`.
- X mirrors and secondary reads: twiscan mirrors for @BitMartExchange
  and @blocks, digest quoting @jack and @KuptoKosmos, press snippets
  for Joshua Cheong. Original X pages were not directly verified.

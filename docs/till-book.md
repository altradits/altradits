# Till book: free QR, paid stock and credit records for shops

Date: 22 Dec 2026. Source: Stanley's shop calls the same day (his
report, recorded below), repo inspection, and web checks listed at
the end. Decision recorded: the QR stays free. This note shapes the
paid product around it. It changes no code by itself.

Update, later the same day: further calls accepted KSh 1,500 a
month, conditional on hardware that integrates with the shop's
system, a product catalog registered once and kept, customer
ordering from the phone, and rider delivery on the same wallet
system with a rider face. Sections below record that shape.

## What the calls proved

1. Nobody pays for a Bitcoin QR code. Shops already run M-Pesa
   tills, bitcoin customers are effectively Stanley alone since
   launch, and Tando conversion at 1% costs a shop more than the
   0.55% M-Pesa till. A paid QR-only subscription is dead.
2. Credit is the daily pain. Most customers buy goods on credit,
   and lipa pole pole platforms charge so much that buyers end up
   paying two to three times the cash price. Stanley's calls
   accepted the opposite shape (below) warmly.
3. Inventory is unmanaged. No stock counts, no low-stock warning,
   stockouts found by an empty shelf.
4. Queues delay checkout. The shop cannot confirm payment fast,
   and manual entry (the Ndalashi phone-number till) is too slow
   at a busy counter. Ndalashi has no merchant acceptance so far.
5. Shops will pay for a QR with instant payment confirmation
   (push feel) for faster service, or card acceptance. Not before.

## What already exists in the market

- FlexPay (Kenya) proves interest-free lay-by: a customer reserves
  a product, pays from KSh 500 at their own pace within about
  90 days, and collects only at completion. Customer pays 0%
  interest. FlexPay earns a merchant-side commission (reported 5%
  per product sold). Source: FlexPay FAQ and TechCrunch, below.
- Wallet of Satoshi has a receive-only POS app: amount in, invoice
  out. No stock records, no deni book, no supplier ordering.
  Stanley's point stands: POS exists, the book does not.
- Ndalashi in this repo is manual amount entry per phone number.
  It records payments, not stock. At a queue it is the slow path.

## The product shape

Free forever: the QR till. Customers pay the shop's own till as
today. Altradits holds no customer money, ever.

Paid value, in build order after pilot proof:

1. Instant confirmation feel. When a payment completes, the shop
   phone dings and pops the amount within seconds, not on the
   next 20-second poll. Queue moves. This is the named condition
   for QR willingness to pay, so it comes first and needs no
   price attached yet.
2. Stock book by scan. The shop owner scans price tags or item
   barcodes with the phone camera (no gadget to buy). Each scan
   can add a sale, decrement stock, and flag low stock. Manual
   quick-add stays for unbranded goods. Checkout becomes scan,
   total, pay, done.
3. Deni register. Customer credit recorded properly: name, phone,
   item, amount, date promised. A daily owed-to-shop list replaces
   memory and paper scraps.
4. Customer lay-by, interest-free. A customer commits to a product
   and pays small amounts regularly or irregularly into the shop's
   own till. Altradits records each payment, sends a statement and
   a notification per payment, and flags completion. Only then
   does the customer collect the product. No interest, because the
   product is not released early and no financing is sold. The
   shop holds the deposits on its own till. Altradits only keeps
   the book.
5. Supplier ordering assist. Low-stock list becomes a drafted
   order message to the supplier. The shop records delivery and
   the agreed payment date (on delivery, or after the agreed
   period). Payment reminders follow the book. Altradits never
   pays the supplier and holds no float.
6. Credit-readiness proof (existing flagship leg). Completed sales
   records, seller-consented, are the input stock lenders price
   from (see docs/lender-spec.md). Lender pays per approved
   advance. Live endpoint only after a named lender agrees terms.

Card acceptance is not in this shape. Altradits will not become a
card processor alone. If shops demand cards, that is a licensed
PSP partner conversation, priced separately.

## Ecosystem: one catalog, three faces, one wallet system

- Product catalog, registered once. A product entered at the till
  (name, price, stock) stays there and is the same record the
  customer orders from and the rider delivers against. No
  re-typing between faces.
- Shop face: till, stock book, deni, lay-by book, order inbox.
- Customer face: the same wallet system. Browse the shop catalog,
  order, pay the shop directly, track lay-by progress, confirm
  delivery on arrival.
- Rider face: same wallet system, different interface and
  permissions. Jobs assigned or accepted, route and handoff codes,
  per-job or plan payment direct from customer to rider.
- Supplier side stays email and chat based at first: the order
  draft leaves the shop phone; delivery is recorded back into
  stock. No supplier account in v1.

## Hardware: shops own it, Altradits never funds terminals blind

Shops asked for hardware that integrates with their systems.
Kenya retail prices found 22 Dec 2026: Sunmi V2s handheld about
KSh 35,500, V2 Pro about KSh 43,000, thermal printer KSh 6,000 to
15,000 (sources below). At KSh 1,500 a month, one KSh 35,500
terminal needs about 24 months of fees to repay, before breakage
and support. Fifty-four shops (the KSh 80,000 a month count) would
need about KSh 1.9M in terminals. Altradits will not fund that on
verbal acceptance.

Pilot hardware form: the shop's own Android phone runs the till,
with an optional Bluetooth barcode scanner the shop buys from a
local retailer. Software only from Altradits. Custom or white-label
Chinese terminals (Sunmi ISV route: SDK access, evaluation unit
first, volume tiers) only after at least 10 paying shops and a
written term sheet answering minimum order, Kenya spares and
warranty, import duty, and repair turnaround. No term sheet, no
hardware promise to shops.

Decision, 22 Dec 2026: production hardware is on the customer's
cost. For the prototype Stanley secures one demonstration unit
himself, after the software is complete and the wallet is
configured to manage the operation. Building and programming his
own Arduino-class components is prioritised for that unit.

Prototype unit, shop cluster (local only):

- One till phone (gateway). It runs the till, holds the shop
  wallet face, and is the only device with internet. All payment
  proof comes from the node through this gateway (poll), never
  from a local radio message.
- ESP32-class DIY nodes programmed by Stanley: a scan bridge
  (scanner or camera input forwarded to the till), and later
  price-tag displays. Each node speaks Bluetooth to the till
  phone. Prototype uses simple Bluetooth peripherals (one phone
  hub, devices connect directly). Full Bluetooth mesh relaying is
  a later step only if a demo needs multi-hop range.
- Optional 58mm thermal printer (shop bought, KSh 6,000 to 15,000
  band above) for receipts and order tickets.

Honest scope of radios: Bluetooth reaches tens of metres and
carries small messages. It suits the shop floor cluster (scan,
print, shelf display, rider pickup ping at the counter). It does
not replace internet for customer ordering from home, rider jobs
across town, or Lightning settlement. Those ride the phone data
connection through the same gateway pattern. "No WiFi" is met
inside the shop; wide-area traffic still needs a data path, named
plainly in every demo.

Refined purpose, 22 Dec 2026: Bluetooth carries close-proximity
payment handoff and shop communication between connected devices
(shop nodes, customer phone at the counter, rider at pickup), so
the app does not wholly depend on internet. Internet is the
fallback transport when Bluetooth fails or devices are apart.
Next section picks the exact design to borrow for this.

## Borrowed design: bitchat proximity mesh

Source: https://github.com/permissionlesstech/bitchat.git at commit
85699cd646a61dc074ebaaf881fa3d6b8fa81824 (cloned from the official
GitHub repo 22 Dec 2026; the project warns that mirrors after
takedown demands cannot be trusted, so only this origin counts).
Licence: the Unlicense (public domain). Credit, as Stanley
directed: bitchat by Jack Dorsey and its contributors
(permissionlesstech). Borrowed code, when written, carries that
credit in its header and cites the pinned commit.

What bitchat is: an app-level mesh over Bluetooth LE connections
(central and peripheral roles), maximum 7 hops, dual transport
with internet fallback, store-and-forward couriers. Its BLE layer
is large (about 21,800 lines of Swift in Services/BLE alone), so
Altradits borrows the protocol design and ports the small parts,
not the codebase.

Picked for the shop cluster:

1. Compact packet discipline: binary header (version, type, TTL,
   timestamp, flags), 8-byte sender and recipient IDs, payload,
   optional Ed25519 signature excluding the TTL byte so relays
   can decrement it. Port this format to ESP32 firmware.
2. Controlled flooding: TTL starts at 7; duplicate suppression by
   seen-set; relay jitter; fanout subsetting in dense graphs
   with split horizon. Prevents router storms between shop nodes.
3. Fragmentation: packets over link size split into about
   469-byte fragments and reassemble per receiving node. BOLT11
   invoices and orders need this.
4. Signed announcements and presence: devices announce, peers
   stay reachable for a minute after last contact. Shop nodes and
   till advertise presence; customer and rider phones discover
   the shop by announcement when in range.
5. Courier store-and-forward: sealed envelopes handed to moving
   peers who physically meet the recipient. Our rider is that
   courier by business model: job envelopes and payment receipts
   travel with the rider between shop and customer when no
   internet path exists, with copy budgets and expiry.
6. Dual-transport discipline: Bluetooth first, internet gateway
   second, outbox retries with caps. Same shape as bitchat,
   different internet leg (our node API, not Nostr relays).

Not borrowed for v1: the Noise encryption stack (live sessions
and one-time prekey couriers), Nostr, Tor, media, voice, groups,
geohash channels. V1 integrity rests on BOLT11 payment hashes,
Ed25519 packet signatures, Bluetooth LE Secure Connections
pairing inside a shop cluster, and node-poll payment proof.
Noise-equivalent sealing is a later step if the threat model
demands it. Swift and iOS code is not ported; targets are ESP32
firmware and the existing web till (Web Bluetooth GATT where the
browser allows it, native companion later).

Proximity payment flow:

1. The shop wallet creates the invoice (self-custody leg below:
   shop's own Spark wallet or Lightning address, gateway online or
   batch pre-created). Shop does not invent money locally.
2. Invoice reaches the customer phone over Bluetooth (fragmented
   packet) or QR fallback. Customer wallet pays by Lightning.
   Automatic: customer phone data, shop gateway, or later sync.
3. Settlement proof (payment hash status) returns over mesh or
   gateway. The till marks paid only on wallet-verified settlement
   (shop wallet poll, or node poll for node-issued invoices). Mesh
   speeds the announcement; it never proves payment by itself.
4. Both sides offline: the invoice waits as a recorded obligation
   (the deni and lay-by books). Goods release on unpaid invoices
   is the shop's explicit credit decision, recorded as such. No
   silent "paid" states.

## Rider plans, and the escrow line

Riders serve companies, individuals and families: letters, errands,
goods delivery, and later school drop-off and pick-up. Plans are
daily, weekly, biweekly or monthly, or a deposit the customer tops
up. The word escrow needs a hard line:

- Altradits holds no rider or customer deposits. Ever. Plan money
  moves directly between customer and rider wallets; the rider is
  the principal holding their own float. The app records the plan,
  the schedule, job completion codes, and payment prompts.
- A customer confirms delivery in the app; the payment prompt then
  settles directly to the rider. Disputes are settled from records,
  not by withholding held funds, because no funds are held.
- True third-party escrow (Altradits holding money until delivery)
  is a licensed custody business. It is refused at solo scale and
  revisited only through a licensed partner, separately priced.
- School runs are phase two. They need guardian handoff codes
  (pickup code from the guardian, rider presents, guardian
  confirms), recorded rider identity, and an insurance answer.
  V1 rider work is goods, letters and errands only.

## Transport and custody: self-custodial hybrid (confirmed 22 Dec)

Stanley's call: use self-custody, not our node, as the shop leg.
The node is inconsistent (single box behind a tunnel), and the
till should not die when it sleeps. Hybrid shape:

- Wallets are the participants' own. Shop, customer and rider
  hold keys in the browser Spark wallet already built
  (selfcustody/), or their own Lightning wallet via NWC. The
  kTown direct-receive mode already pays the seller's own
  Lightning address with Altradits touching no sats. M-Pesa
  cash-out still runs through the shop's own till or Tando today;
  that partner leg is named, not hidden.
- Identity is self-custodial too. Each participant signs mesh
  packets and announcements with their own key (bitchat packet
  signatures). No Altradits account gates participation.
- Transport: Bluetooth mesh first, Nostr relays as the internet
  fallback (announcements, order envelopes, receipt gossip with
  store-and-forward mailboxes), our server last as a convenience
  mirror and sync point. Records are authored by the shop wallet;
  mirrors never outrank wallet-verified settlement.
- Our LND node keeps exactly two jobs: receiving Altradits' own
  fees (subscriptions, Developer API) into the fee ledger, and the
  optional custodial Ye₿ente pocket for users who chooser-first
  pick it. It is nobody's till anymore.

Honest caveats, recorded not hidden: Spark balances depend on the
Spark operator network today, with on-chain exit as the way out;
the exit drill for our own wallet is still open (issue #253).
Self-custodial here means no Altradits custody. Operator trust is
named wherever Spark is used, and the exit path must stay tested.

## Cash-out: our own M-Pesa leg (Daraja B2C, already built)

Stanley's ask, 22 Dec 2026: can we develop our own M-Pesa cash-out
to cut operation cost, solve the pain, and keep the reward? Mostly
already done. The direct rail (mpesa-direct, lib/mpesa-b2c.js,
lib/ywallet.js sendMobile) pays shillings from Altradits' own B2C
shortcode and float, records before paying, and reconciles by
status. It is gated off until settings, a signed float policy, and
VASP advice exist. No new protocol work is needed. What remains is
hardening, credentials, float, and paperwork (below).

Per-payout cost by route (sender fee 1% for scale; flat fees are
published tariffs found 22 Dec 2026, Daraja bands secondary-checked
against Safaricom pages, verify on own shortcode at enablement):

- Tando today: partner keeps 1%. KSh 500 on a KSh 50,000 payout.
  Altradits keeps 0. Zero float, zero ops.
- Paystack payout to M-Pesa wallet: flat KSh 20 to 60 by band.
  At 1% sender fee the flat fee eats the margin under about
  KSh 5,000 tickets. No float, partner runs disbursement.
- Own Daraja B2C: API and sandbox free; flat about KSh 5 to 13 a
  payout by band. At a KSh 5,000 ticket: 1% gross (KSh 50) nets
  about KSh 41 after the KSh 9 flat fee. At 1.5% gross, about
  KSh 66. KSh 80,000 a month kept at that ticket needs about
  1,950 payouts a month at 1%, or about 1,210 at 1.5%. Small
  tickets under KSh 1,000 net near zero at 1%, so the pilot price
  needs a minimum ticket or a minimum fee (sustainability pilot
  rule: tickets at or above KSh 2,500 first).

Reward order is clear: own Daraja first, PSP payout as paid
failover, Tando last as free fallback. Direct also removes the
1% partner outflow on every payout, which is the operation-cost
cut Stanley asked for.

Hardening before live (from the sustainability security vote, all
required): settlement confirmed by server-initiated status poll,
callback only triggers the poll, amount and receipt must match;
per-payout fee accrual recorded at paid-finish in the fee ledger,
separate from user pockets; float ceiling hard-set in settings
from the signed policy, defaulting to refuse above it; written
VASP advice filed. Current code caps (KSh 5,000 a payout, KSh
10,000 a day per wallet) must be raised by that signed policy or
volume math fails mechanically.

Float is locked working capital, not spend. At the 1% pace above,
about KSh 325,000 a day flows through payouts, so the signed
policy must name float amount, refill trigger, shortcode owner,
and reconciliation owner before first live payout. Selling
cash-out to third parties as an API is a separate, later licence
decision. V1 own cash-out serves our own shops and wallets only.

Splice for domestic cash-out, evaluated 22 Dec 2026: no. Splice
settles institution to institution in dollar stablecoins, so a
Kenya-to-Kenya payout still needs a receiving institution to
disburse shillings to M-Pesa, which Splice has never confirmed in
writing (its four outstanding confirmations, issue #954, include
exactly this). Cost also fails before paperwork: Daraja direct is
about KSh 9 flat on a KSh 5,000 ticket (0.18%), while Splice only
works at a 1% retail price if its fee plus FX spread stays under
about 1.5% all in, up to KSh 75 on the same ticket. Its prefund
replaces shilling float with dollar float plus FX timing risk,
and KYB plus poll-confirmed settlement still apply. Splice keeps
its one strong job: cross-border reach (Kenya to Uganda) where
Daraja cannot go. Domestic cash-out stays Daraja direct. The
answer flips only if Splice quotes Kenya M-Pesa disbursement in
writing at under the Daraja flat fee, all in.

## Who pays (fee sheet v0, for agreement after pilot)

- QR till: free. Stanley's decision, 22 Dec 2026.
- Book subscription: KSh 1,500 a month accepted verbally on
  22 Dec calls, conditional on integrated hardware (see Hardware).
  Verbal is not paid. Still to settle in the pilot: flat fee
  versus a merchant-side commission per completed lay-by (FlexPay
  earns a reported 5%). Ask both prices in words, with the
  hardware form named.
- Lender leg: per approved advance, price set with a named lender.
- Customer: pays nothing extra. Ever. No interest on lay-by.

Capture rule unchanged (docs/discovery-sustainability.md): kept
fees land as real sats in the per-product fee ledger, counted on
poll or preimage proof, tallied as surplus toward $10,000. Volume
for partners alone never counts.

## Custody boundaries (hard lines)

- Altradits never holds lay-by deposits, supplier payments, or
  shop stock money. Records, statements and notifications only.
- No financing sold by Altradits. The shop's promise to its
  customer is backed by the shop's own till and shelf.
- Any slice needing Altradits custody, float, or a lending balance
  sheet is refused (flagship kill rules apply).

## Concierge pilot before building

Two weeks, two or three shops from Stanley's calls. Stanley keeps
the book by hand: stock counts from photos of the shop book or
shelf tags, sales and deni typed same day, one lay-by tracked per
shop. Weekly one-page statement per shop: sales total, top
sellers, low-stock list, deni owed, lay-by progress.

Questions the pilot must answer with records, not opinions:

1. Did checkout get faster or stay manual? Where did it stall?
2. How many stockouts did the low-stock list prevent or predict?
3. How much deni was recovered because it was written down?
4. Would you pay KSh 1,500 a month, or a percent per completed
   lay-by? Which one, in your own words?
5. Did any customer finish a lay-by and collect?

Two shops paying (or a signed yes at a named price) gates the
build. Zero yeses pauses the book and returns hours to services.

## Smallest build slices after the pilot

- S1: Instant confirmation (ding and pop on new completion,
  poll tightened while the screen is open). Independent of the
  pilot, small, named by shops directly.
- S2: Catalog registered once, scan-to-sell stock decrement with a
  low-stock list (the catalog is the shared record for S3 and S4).
- S3: Lay-by record, statement link, completion flag; customer
  order from the same catalog.
- S4: Supplier order draft and payment-date reminders; rider job
  records with plan schedules and handoff codes (no held funds).
- S5: Production hardware route only (shop-funded): shop phone
  plus optional scanner or printer now; ODM or white-label terminal
  evaluation gated on 10 paying shops and a written term sheet.
  Stanley's own DIY prototype unit (ESP32 nodes, Bluetooth to the
  till phone) is a demo rig, not a production promise.

Each slice gets its own fee sheet line and test before build,
per the sustainability rules.

## Unresolved

- SMS or chat notification channels and their per-message cost.
  In-app first; SMS only with a priced provider.
- How many shop goods carry scannable tags today. Unbranded goods
  need a fast manual path or the queue problem returns.
- Supplier willingness to receive orders this way, and agreed
  period norms per supplier.
- Whether shops prefer flat subscription or per-lay-by commission
  (pilot question 4).
- Card acceptance partner terms, if demanded after S1.
- KSh 1,500 acceptance is verbal and conditional on hardware. It
  counts only when a shop actually pays (Rule 3). Pilot question 4
  must re-ask with the hardware form named (own phone plus scanner).
- ODM route: Kenya distributor or direct, minimum order per tier,
  import duty and spares, repair turnaround. Unverified; the
  Rosper ISV pages found are North-America focused.
- Rider vetting, insurance, and the school-run protocol (guardian
  codes, identity, liability) before any child-carrying work.
- Bluetooth scanner prices and models available in Kenyan shops,
  to price during pilot diligence. Not quoted here.

## Sources

- Stanley's shop calls, 22 Dec 2026 (reported in chat; interview
  summary on issue #957).
- FlexPay: https://www.flexpay.co.ke/faq/ (0% interest, pay at own
  pace, collect at completion) and TechCrunch on the merchant
  commission model: https://techcrunch.com/2023/09/19/flexpay-disrupt-2023/
- Wallet of Satoshi POS (receive-only): https://www.walletofsatoshi.com/pos
- Kenya POS hardware retail (22 Dec 2026 listings):
  https://orderly.co.ke/pos-machine-price-kenya and
  https://ke.microless.com (Sunmi V2s about KSh 35,500, V2 Pro
  about KSh 43,000, printers KSh 6,000 to 15,000).
- Sunmi ISV partner route (SDK, evaluation unit, volume tiers):
  https://blog.rospertech.com/become-sunmi-reseller-isv-partner-north-america/
  (North-America distributor page; Kenya route unverified).
- bitchat (borrowed design, Unlicense): https://github.com/permissionlesstech/bitchat.git
  at pinned commit 85699cd646a61dc074ebaaf881fa3d6b8fa81824. Credit:
  Jack Dorsey and the permissionlesstech contributors. Whitepaper
  sections 4 to 6 (packet, flood control, fragmentation, couriers)
  and Services/BLE in that repo.
- Daraja B2C tariff bands (secondary, checked against Safaricom
  pages Nov 2026): https://businessradar.co.ke/m-pesa-bulk-payments-guide/
  and https://paybillke.com/guides/mpesa-b2c-for-supplier-payments-and-refunds-2026
  (negotiated-schedule variant noted; verify on own shortcode).
- Paystack Kenya payout flats (official pricing page):
  https://paystack.com/ke/pricing (M-Pesa wallet transfers
  KSh 20 to 60 by band).
- Repo: lib/ndalashi.js (manual till), lib/ktown.js,
  assets/till-core.js (20-second confirm poll), docs/flagship.md,
  docs/lender-spec.md, docs/discovery-sustainability.md.

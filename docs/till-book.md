# Till book: free QR, paid stock and credit records for shops

Date: 22 Dec 2026. Source: Stanley's shop calls the same day (his
report, recorded below), repo inspection, and web checks listed at
the end. Decision recorded: the QR stays free. This note shapes the
paid product around it. It changes no code by itself.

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

## Who pays (fee sheet v0, for agreement after pilot)

- QR till: free. Stanley's decision, 22 Dec 2026.
- Book subscription: unresolved until the concierge pilot asks.
  Candidates: flat KSh 1,500 a month (the agreed standing price),
  or a merchant-side commission per completed lay-by (FlexPay
  earns a reported 5%). The pilot must ask both prices in words.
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
- S2: Scan-to-sell stock decrement with a low-stock list.
- S3: Lay-by record, statement link, completion flag.
- S4: Supplier order draft and payment-date reminders.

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

## Sources

- Stanley's shop calls, 22 Dec 2026 (reported in chat; interview
  summary on issue #957).
- FlexPay: https://www.flexpay.co.ke/faq/ (0% interest, pay at own
  pace, collect at completion) and TechCrunch on the merchant
  commission model: https://techcrunch.com/2023/09/19/flexpay-disrupt-2023/
- Wallet of Satoshi POS (receive-only): https://www.walletofsatoshi.com/pos
- Repo: lib/ndalashi.js (manual till), lib/ktown.js,
  assets/till-core.js (20-second confirm poll), docs/flagship.md,
  docs/lender-spec.md, docs/discovery-sustainability.md.

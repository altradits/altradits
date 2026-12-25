# Ndalashi checkout on the shop's own wallet: integration design

Status: phase 1 built behind NDALASHI_WALLET (2026-12-24, PR #994):
on-device minting at checkout with PIN unlock, sats quote endpoint,
partner fallback unchanged. D1 directory and D2/D3 accept-first
remote orders (reservation, shop-wallet payment detection,
pickup/delivery records, rider named outside the total) are built
and probe-proven on the same branch. Phase 2 B2C payout is not
built yet; it needs its own float-policy yes.

## The model in one paragraph

The shop owns a self-custody Spark wallet (the Your Keys wallet) whose
keys live on the shop phone. Ndalashi mints each checkout invoice from
that wallet, in the browser, through the existing wallet adapter
(`selfcustody/assets/spark-wallet.js`: `createWallet`, `restoreWallet`,
`setPin`/`unlockWithPin`, `createInvoice`, `balanceSats`). The customer
pays the QR from any Lightning or Spark wallet; their own wallet asks
for their password, as usual. Payment lands in the shop wallet. Sats
then circulate: the shop (admin only) pays suppliers who also bank
sats, and only the edge cases (rent, salaries, anything priced in
shillings) cash out to M-Pesa over Ye₿ente B2C. Altradits runs no node
for this and manages no shop float. The partner invoice path stays as
the fallback while the switches are off.

## Roles on one shop phone

- **Admin** (owner): creates or imports the wallet, confirms the seed
  backup, sets the M-Pesa payout number, funds the wallet, and is the
  only person who can send or withdraw. Sending lives in the Your Keys
  wallet itself (`payLightning`, `sendSparkTransfer`, withdrawals);
  Ndalashi exposes no send surface at all in phase 1.
- **Employees**: work in Ndalashi only. They can browse the book, build
  baskets, and create receive invoices. Minting needs the wallet
  unlocked (PIN prompt in Ndalashi via the adapter's `unlockWithPin`);
  an unlocked wallet in Ndalashi still cannot send, because Ndalashi
  only calls the adapter's receive and read functions.

Later phases may add a Ndalashi-side admin gate (separate admin PIN
for payout actions) once payout leaves the wallet app.

## Checkout flow (phase 1, single device at the till)

1. Employee builds the basket and taps Pay basket, as today.
2. If wallet mode is on and a wallet is unlocked, Ndalashi asks the
   server for a sats quote for the KES total (price math only, no
   custody), mints the invoice on-device (`createInvoice(sats)`), and
   shows the existing invoice screen with that QR.
3. The POS polls the receive status on-device (new adapter helper over
   the SDK's lightning receive request status). Paid -> the existing
   paid path runs unchanged: sale recorded, stock decremented, paid
   screen shown (no M-Pesa code on a Spark receive; the code line
   stays empty).
4. If wallet mode is off, no wallet exists, or the wallet is locked and
   cannot be unlocked, checkout falls back to today's partner invoice
   (`tillInvoice`), byte for byte.

The customer side needs nothing new: any wallet that can pay a Spark
Lightning invoice works, including a customer's own Ye₿ente wallet
(their PIN prompt happens inside their wallet). A customer-device POS
link (customer picks items on their own phone) is a later phase: it
needs the shop catalog synced somewhere the customer device can read
and a way to ask the shop device to mint, which is a protocol decision
of its own. Phase 1 is the shop phone at the till, QR shown to the
customer.

## Cash-out edge: shop wallet to M-Pesa (phase 2)

A self-custody balance cannot be debited by the server, so payout is a
payment the shop wallet makes:

1. Admin (in Ndalashi under the phase-2 admin gate, or in Your Keys to
   a payout invoice) requests a B2C payout quote: phone + KES amount.
2. Server answers with sats to pay (live rate plus the B2C fee percent,
   the same `mobileSats` math the custodial rail uses) as an invoice
   minted by the B2C service wallet (one system Ye₿ente wallet, server
   side, PIN in env).
3. Shop wallet pays that invoice (admin action only). Settlement
   credits the service wallet; the server then pays the M-Pesa number
   over `mpesa-direct` (`sendMobile` from the service wallet), subject
   to the same float headroom and Deadman's Switch checks as any
   payout. The incoming payment itself funds the float for that
   payout; the KES float only bridges timing.
4. Receipt for the payout reuses the existing mobile payout records
   (`finishMobile`/`mobileView`), so the code appears when Safaricom
   answers.

Phase 2 needs its own float-policy yes (service wallet + shortcode
float), separate from phase 1, which moves no Altradits money at all.

## Circular economy shape

Receive sats at the till -> pay a supplier's Spark address from the
admin wallet (suppliers who bank sats get paid instantly, no KES
round trip) -> supplier pays their wholesaler the same way -> cash
out to M-Pesa only at the edges. Ndalashi's supplier face is the
natural later home for "pay supplier" (admin gate, amount from the
draft order), which turns the order draft into a payment. Many shops
on the same rails make the sats useful without touching shillings,
which is the adoption loop: each new shop raises the value of holding
a balance for every other shop.

## Discovery and remote ordering (shops inside every wallet)

Once a shop's till runs on its own wallet, the same shop can be listed
where wallet owners already look. Two surfaces, no new app to build:

- **kTown** already registers shops server-side (shop name, town, PIN,
  settle address; see `api/ktown.js`). An opt-in public listing of
  Ndalashi shops belongs there first: a simple directory page and API
  (`GET /api/ndalashi/shops`, `GET /api/ndalashi/shop/<tillId>`)
  returning only what the shop chose to publish.
- **Ye₿ente wallet home** gains one "Shops near you" entry linking to
  that directory. Custodial wallet owners (and anyone with the link)
  browse without installing anything; the wallet app bundle itself
  does not need a new screen for v1.

### What a listing publishes (opt-in, per shop)

- Shop name and town/area text (the shop writes both).
- The shop's Spark address (receive-public by design, like a Lightning
  address) and its wallet-mode status.
- A catalog snapshot: item name, price, and available flag (in stock /
  low / out), with a published-at timestamp. The payout M-Pesa number
  is never published. Stock in the snapshot is a promise only as fresh
  as its timestamp; the page says so honestly.

Publishing is a shop action: a Publish button in Manage pushes the
current book snapshot to the server (one record per till id), and the
shop can unpublish instantly. Auto-push on every stock change is
possible later; manual publish keeps the shop in control of what
leaves the phone and works when the shop is online at the till.

### Ordering flow (accept first, pay second)

1. Customer browses the shop page (from the Ye₿ente wallet link, kTown
   directory, or a QR the shop prints), picks items, chooses
   **Pickup** or **Home delivery**, and submits a **request**. No
   payment yet. The request carries the cart, the price snapshot, the
   chosen fulfilment, and a customer contact the shop can reach
   (name + phone, entered for this order only).
2. The shop phone, when online, sees the request in an Orders inbox
   (new Ndalashi face or a Supplier-adjacent list). The shop
   **accepts** (stock is reserved against the request and the price
   snapshot locks) or declines. Nothing is charged before acceptance,
   so fake requests cost the shop a glance, not money.
3. On acceptance the customer gets a pay step: the shop's Spark
   address with the exact sats amount (rate at acceptance), payable
   from any Spark or Lightning wallet, including a Ye₿ente wallet
   send. The customer's wallet prompts their own password, as usual.
4. Payment lands in the shop wallet. The shop phone detects the
   incoming transfer (amount + memo reference to the order id) and the
   order completes the loop: History gains the sale (online-order
   line), stock settles from reserved to sold, and the customer sees a
   receipt in their wallet history plus an order page with a pickup
   code.
5. Fulfilment is a record, not a marketplace: shop marks **Ready for
   pickup** (customer shows the pickup code) or **Out for delivery**
   with the rider's name; the customer page shows the same status.
   Paying the rider is a shop decision per delivery (cash, M-Pesa, or
   sats from the admin wallet) and stays out of the order total in v1.

Spam control: requests are unpaid and unreserved until accepted;
acceptance is one tap on the shop phone; the directory and request
endpoints get the same per-IP rate limits as the till endpoints. A
shop that never accepts simply looks inactive (last published
timestamp), and customers learn to prefer fresh listings.

### Phases

- **D1 (directory):** publish/unpublish in Manage, public shops list +
  shop page on kTown, "Shops near you" link from Ye₿ente wallet home.
  No ordering yet; the shop page shows the catalog and a
  "call or visit" line. Small, server-only plus one Manage button.
- **D2 (remote orders):** request -> accept -> pay-to-Spark-address ->
  receipt, with the Orders inbox on the shop phone and stock
  reservation on acceptance (needs the gap-2 stock policy decided:
  reservations are the same `reserved` counter).
- **D3 (delivery records):** fulfilment statuses and rider name on the
  order; optional rider payout in sats from the admin wallet later.
  No escrow in v1: fulfilment happens after payment, on the shop's
  word, recorded in the order.

## Onboarding (phase 1)

1. Admin opens Ndalashi wallet setup (or Your Keys directly): create a
   new wallet keeping the 12 words on paper, or import existing words.
   The Your Keys flow already covers both, including the email-backup
   option if the shop wants it.
2. Ndalashi refuses wallet-mode checkout until the seed backup is
   confirmed: a one-time confirm step (words re-entry or the wallet's
   existing backup confirmation) recorded as `nd.walletReady`.
3. Set the M-Pesa payout number (stored locally, shown masked).
4. Fund the wallet (receive from a customer, a supplier, or an
   on-chain deposit via the wallet's deposit address).
5. Employees get the till PIN flow: wallet unlock to mint invoices;
   no send surface exists in Ndalashi to unlock into.

Keys never leave the phone: the adapter keeps wallet state in the
origin's local storage, and Ndalashi only calls receive/read functions.

## Switches and fallbacks

- `NDALASHI_WALLET=on` (client + server quote): wallet mode. Off or
  wallet locked/absent -> partner invoice, as today.
- `YEBENTE_B2C` (+ its config in `lib/mpesa-b2c.js`): phase-2 payout
  only. Phase 1 needs no B2C switch and no float.
- Server quote in wallet mode is price math only (`btcKes` rate plus
  fee percent) returning sats for a KES amount; it custodies nothing
  and stores nothing.

## Build order

1. Adapter: `invoiceStatus(id)` helper in
   `selfcustody/assets/spark-wallet.js` (receive-request polling),
   tested beside the wallet's existing tests.
2. Ndalashi: wallet status + unlock prompt at checkout, sats quote
   endpoint branch in `lib/ndalashi.js` behind `NDALASHI_WALLET`,
   mint-on-device in the pay path with partner fallback, paid-path
   reuse (recordSale + applySale + paid screen).
3. Onboarding gates: seed-backup confirmation record, payout number
   setting stored locally, funded-wallet hint from `balanceSats`.
4. Phase 2: payout quote/invoice endpoint + service-wallet payout via
   `sendMobile`, admin gate in Ndalashi for requesting a payout.
5. Later (Option 3): Pay with Ye₿ente shortcut on the invoice screen,
   supplier payments from the admin wallet, customer-device POS link.

## Decisions still open

1. Phase 1 device model: single shop phone at the till (proposed) vs
   customer-device POS link first (needs catalog sync design).
2. Employee gate: wallet PIN unlock to mint (proposed), or a separate
   till PIN that never touches the wallet in phase 1.
3. Phase 2 timing: build payout with phase 1, or ship receive-only
   first and let shops cash out manually from Your Keys.
4. Wallet-mode KES ceiling: server quote can refuse amounts whose
   sats exceed the wallet's own receive limits; confirm the ceiling
   policy (proposed: follow the partner quote range, no extra cap).
5. Remote orders: accept-first (proposed) vs pay-first.
6. Catalog publishing: manual Publish button (proposed for v1) vs
   auto-push on every change.
7. Delivery fee: inside the cart total (proposed, flat shop-set fee in
   KES converted at acceptance) vs paid separately to the rider.

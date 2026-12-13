# Scope: artist storefront (artist face) plus non-custodial first step

Date: 12 Dec 2026. Status: built, suite green, unmerged. Builds on docs/flagship.md.
One product (the till engine), two faces (shops, artists). Bitcoin second.

## Face 2: artist storefront

Goal: an individual artist sells worldwide and receives M-Pesa in seconds,
keeping about 99%. No gallery cut, no PayPal stack, no bitcoin lecture.
The receipt doubles as a first-sale certificate.

What exists already: quotes, invoices, settlement, receipts, history,
merchant auth, PIN, multi-currency display (KES, USD, EUR, UGX, TZS),
English and Kiswahili (lib/ktown.js, 701 lines; api/ktown.js; ktown/).

Changes (presentation plus record extension, no new money rails):
- Seller record gains face ("shop" or "studio"), bio line, and up to 5
  works (title plus KES each). Old shop records read unchanged.
- New public page /art/<id>: artist name, story, works list, one QR per
  artist. Buyer picks a work, sees exact KES, pays in sats.
- Pay flow reused untouched: same KES quote, invoice, and receipt
  machinery. Receipt names the work title.
- Signup copy rewritten for artists (name, craft, bio, works, M-Pesa
  number, PIN). Same terms version process, new version number.
- Portfolio gains one card linking the pilot; llms.txt and sitemap gain
  the face page only (works stay unlisted, shared by the artist).

Fees: each work gets its own priced invoice. Buyer covers the 1%
rail fee on top in KES mode, so the artist nets the exact ticket KES.
No platform fee in pilot. Later: small monthly per storefront, tested
after sales.

Honest middleman note: gatekeepers are gone (no gallery cut, no
PayPal stack), but one rail partner remains. Tando converts sats to
M-Pesa at a named 1%. Every page says so. No zero-fee claims anywhere.

Tests: record extension round-trips; works cap enforced; receipt names
the work; shop flow byte-identical; savings math exact to the shilling;
full suite green.

Effort: 1 to 2 weeks solo. Kill rules: fewer than 3 sales across 5
artists in 4 weeks, or any artist unable to state their total.

## Savings display (both sides see the value)

Buyer receipt shows: total paid, artist receives (ticket KES in full),
one line reading "direct to the artist, no gallery cut." Buyers do not
save cash versus galleries; they move the margin to the artist. The
page says that instead of inventing buyer savings.

Artist view shows per sale and lifetime: ticket total, rail fee
(actual 1%), net received, and kept-extra versus the typical gallery
split of 50%, labeled as a typical figure with its source kept in the
faq (industry standard 40 to 60%, see discovery notes). Example line:
"Gallery route keeps about KES 5,000 of 10,000. You kept KES 10,000."
Lifetime line: "Direct sales have kept you KES N extra to date."
Numbers compute from the actual sale; benchmarks stay labeled estimates.

## Self-sustaining operation

Self-serve: artist signup, terms accept, works entry, QR and page
generate with no hand work per artist. Help contact only. No manual
step sits between signup and first sale.

Active-month fee (built, lib/artbilling.js). Months with a completed
sale raise one flat invoice (ART_FEE_KES, default 200); quiet months
bill nothing, ever. The artist taps Pay, gets a node invoice with QR,
and a numbered receipt on confirmation. Node offline: fixed pay-to
block with the wallet address, then a hash claim form; admin confirms
or rejects with a reason from a queue. Fourteen days grace, fixed;
open claims pause enforcement; overdue pauses buyer pages with a plain
message and instant resume. First-confirmed payment wins; duplicates
become credit, never cash refunds. No deduction exists anywhere:
Lightning is push-only, so collection is invoice, reminders, and
pause-on-nonpay. Terms carry the fee section in both languages.

## Non-custodial first step (N1): seller-owned Lightning receive

Goal: a seller can receive sats straight to their own Lightning address
instead of auto-converting to M-Pesa. Altradits never touches the sats.

Changes (generalize, never fork):
- Quote and invoice functions take an allowlisted callback host: Tando
  (default) or the seller's own Lightning address host. Same SSRF
  guards (https, public address, no redirects) and same amount checks.
- Seller onboarding gains "receive sats directly" with address
  validation (must resolve payRequest with sane limits).
- Receipt states exactly what it proves: invoice paid from buyer wallet
  to the seller address, hash shown, "confirm with seller" unless the
  address server offers a verify link. No fake settlement proof.
- Per-seller opt-in. Tando stays default. Pilot amount caps stay.

Tests: allowlist refuses foreign callback hosts; amount mismatch
refused; seller-address end to end against a scripted LNURL server;
Tando path byte-identical; full suite green.

Effort: 2 weeks solo. No external API key needed. Kill rules: any
settlement claim the server cannot prove, or one confused-payment
report from confused addressing.

N2 after N1 (needs Stanley): Breez API key request, then Spark
self-custody balance spike behind a flag for Yebente users.

## What stays custodial in pilot

Yebente server wallets, B2C float, Tando conversion. Each keeps a
written exit: Spark balances, seller-owned receive, second payout
rail. No new custodial dependency lands without one.

## Order

Storefront first (real users, real revenue signal, 2 weeks), N1 second
(builds on the same pay flow). Both land behind the existing test gates
before any merge.

## Buyer questions (NIP-17 DMs)

Buyers ask without an account, a number, or an email. The buyer's key
stays sealed on their phone; questions travel gift-wrapped to the
relays, where the artist's app reads them. Artists answer from the
Messages tab. Artist keys are server-held, PIN-gated, messaging-only,
and rotatable in Settings. Altradits stores no message content: the
relay network is the mailbox (test/art-dm.test.mjs).

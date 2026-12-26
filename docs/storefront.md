# Non-custodial seller receive

Date: 12 Dec 2026, revised 14 Dec 2026 after the artist face was
removed (the storefront, billing and DM sections left with it).
Builds on docs/flagship.md. Bitcoin second.

## Seller-owned Lightning receive (N1)

Goal: a seller can receive sats straight to their own Lightning address
instead of auto-converting to M-Pesa. Altradits never touches the sats.

Status: the engine side is built (lib/ktown.js: invoiceFor sats
branch, addressQuote, addressInvoice, direct receipts, history address
field). No kTown route sets sats settle today, so no seller can opt in
yet; that onboarding plus Settings switch is the work left.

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

N1 next (builds on the same pay flow). It lands behind the existing
test gates before any merge.

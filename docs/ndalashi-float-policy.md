# Ndalashi shop-wallet cash-out: float policy (DRAFT)

Status: draft for Stanley's review. Not approved. No shop payout code
is enabled by this document, and none may be enabled until Stanley
approves a written policy here. Phase 1 (receive-only shop wallet,
D1 directory, D2/D3 orders) moves no Altradits money and needs no
float. This policy covers only the later cash-out edge: a shop wallet
pays sats for a KES payout to the shop's M-Pesa number over the
existing Ye₿ente B2C rail.

## Decisions this draft needs before any payout switch turns on

1. **Who funds the float.** The KES float that bridges timing between
   the shop's sats landing and Safaricom paying out, and the sats side
   of the service wallet: amounts, source account, and who tops up.
   Open: a fixed float held by Altradits, a per-payout pass-through with
   no standing float (payout only against sats already received), or a
   partner-funded arrangement.
2. **Who owns a failed payout.** If Safaricom refuses or times out
   after the shop's sats were taken: who refunds, in sats or KES, how
   fast, and what evidence the shop sees. The refund path must return
   the shop to whole without Stanley hand-editing records.
3. **Limits.** Per-payout minimum and maximum, per-shop daily KES
   total, and how limits behave when the float is low (refuse clearly
   in the UI, never partial-pay silently).
4. **Reconciliation.** Which records prove, per payout: sats received
   from the shop wallet, rate and fee quoted, KES sent, M-Pesa code,
   and float movement. Cadence: daily auto-check against mobile payout
   records, with a named owner for breaks.
5. **Switches and the kill path.** Which env switches gate shop
   payout (separate from the custodial wallet's), who may flip them,
   and how the Deadman's Switch freezes shop payouts without freezing
   tills, orders, or the custodial wallet.
6. **Fees stated to the shop.** The exact fee percent shown before the
   shop confirms, and whether expiry of a quote (rate moves between
   quote and payment) cancels cleanly with no charge.
7. **Support and liability.** What the shop is told when a payout is
   pending, failed, or refunded, in English and Kiswahili, and who
   answers disputes.

## Non-negotiables while drafting

- No off-ramp or M-Pesa payout for shops until items 1 to 7 are
  decided in writing and Stanley approves them here.
- Keys never leave the shop phone; the server can quote and record,
  never debit a shop wallet.
- A payout that cannot be proven settled is refunded to the shop
  wallet or held visibly in a named pending state, never dropped.
- Float money is never mixed with shop money in reporting: every
  payout record names the float source it drew on.

## Next step

Stanley reviews and fills the decisions above (or records a simpler
model: receive-only forever, shops cash out manually from Your Keys).
Only then is payout code written, behind its own switch, with the
policy numbers as env limits.

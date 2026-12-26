# Benchmark: node-powered LND wallets vs Wavelength-powered wallets

Date: 2026-12-20. Method: five research tracks (own repo stacks, external
LND custodial landscape, external Ark/Wavelength landscape, KSh costs at
live rates, principles alignment), one adversarial skeptic pass that
recomputed conversions and falsified overclaims, then synthesis. Scores
labelled judgment are judgment, not measurements. Unknowns stay listed
as unresolved at the end. No invented numbers.

Scenario used throughout: Kenyan pilot, hundreds of users, small
amounts. Cost scenario: 500 custodial users averaging 20,000 sats plus
100 self-custody users averaging 20,000 sats. At research time
1 sat = KSh 0.0611 (recompute before spending anything).

## 1. Head-to-head

| Dimension | Custodial LND (Ye₿ente Starter) | Wavelength Ark (Your Keys) |
| --- | --- | --- |
| Custody and trust | Server ledger on Altradits LND node; balances never in browser (lib/ywallet.js:1-4). User trusts the operator. Mint-model intermediary. | Keys and funds on user device; bridge holds none and cannot move coins alone (selfcustody/index.html, lib/yebente-bridge.mjs header). But Ark is not trustless: operator, swap and Esplora gateways see traffic; cooperative exit needs a live honest operator; a relay pairing string is spend-capable. |
| Onboarding | PIN plus optional email/device (lib/ywallet.js createWallet). Fits low-end and shared phones. | Daemon, wavecli, always-on computer, 24-word paper backup, localhost bridge (docs/self-custody-quickstart.md). Major friction. Browser WASM SDKs exist externally but the Altradits build does not use them yet. |
| Recovery | PIN reset via 12-word check, 30-minute email link, or assisted case; always new PIN, sign-out everywhere, 24h hold up to 1,000 sats (lib/ywallet.js restoreWallet). Recoverable but throttled; not key signing. | Seed words are the sole recovery. Loss is loss. The page never asks for them. |
| Fees | Internal transfers free. Lightning out carries a 1% refundable reserve (not a fee). M-Pesa 1% default with capped limits (lib/ywallet.js). | Rail fee quoted by the daemon (about 0.25% displayed) plus Ye₿ente service 0.25%, combined capped at 1% (serviceFeeSat in selfcustody/index.html). |
| Limits | Coded small by design: 200,000 sats max balance, 100,000 per payment, 200,000 daily (lib/ywallet.js:27-31). | No coded cap locally. Vendor side: Wavelength 300,000 sats per account, 50,000 per VTXO. Some operators exclude tiny boards (50,000 minimum elsewhere). |
| Privacy | Memo, error and mail hygiene are strong in code, but the server ledger sees every flow. | Sealed relay plus strict CSP, but operator, mailbox, swap and timing metadata are visible. Neither model is blanket-private. |
| Failure modes | Node down: external sends fail 503, internal ledger continues. Hot-wallet concentration is the proven class failure (Blink lost 6.61 BTC from a hot wallet in 2026; cold multisig was safe but users were frozen during the incident). | Bridge or daemon down: wallet unreachable. Missed VTXO refresh loses usability. Unilateral exit can cost more than small balances at high feerates. Vendor mortality strands users (Breez exit lesson: desktop recovery tooling had to exist). |
| Maturity | Pattern is mature (Wallet of Satoshi, Blink, Cash App class). But those providers restrict jurisdictions and wind down under licence pressure (Blink withdrew from 40+ jurisdictions in 2026). Kenya licensing is unproven for us. | Wavelength and Bark are live on mainnet (2026) yet both early: Wavelength is explicitly alpha with breaking-change warnings; Bark locks to one operator. Treat Ark-family custody as experimental for other people's money until exit is drilled at pilot amounts. |
| Whitepaper fit | 2/5 (judgment). Reintroduces the trusted intermediary the whitepaper set out to remove. Partial credit only: own-node receipts and disclosed caps help verification. | 4/5 (judgment). Keys and proof stay with the user. Docked for operator trust and the spend-capable relay pairing string. |
| Altradits fit | 3/5 (judgment). Layers-not-forks and honest fees pass. The no-custodial-dead-ends rule holds only if exit to own keys is real and used. | 4/5 (judgment). Satoshi point of view, layers, honest fees, learning ladder (signet drill first) all pass. Docked: still testnet-shaped in build, no cash-out path yet. |

External lesson that binds both: small-amount economics survive only on
free or near-free rails (internal ledger moves, Lightning, Ark-to-Ark).
On-chain fixed fees (for example 5,000 to 10,000 sats per withdrawal in
the custodial class) destroy sub-5-dollar withdrawals. Design cash-out
batching before promising it.

## 2. What each does best

Custodial LND strengths:

- Zero liquidity management for the user. Server receives instantly on
  low-end and shared phones.
- Recovery without a seed phrase fits users who lose phones. This is
  decisive against self-custody seed loss for a first pilot.
- Closed-loop internal payments cost nothing and settle instantly
  while the pilot stays on one ledger.

Wavelength Ark strengths:

- Keys never leave the user's machine. No operator can freeze, lend, or
  bail-in the balance.
- Ark-to-Ark transfers are free and instant on live operators, and
  Lightning swaps cost about 0.2% to 0.5% (operator dependent).
- The server cost of supporting users is near zero (relay only). Users
  carry their own device cost.

## 3. Pilot costs in KSh (cash spent vs capital locked)

Cash spent (gone):

- Custodial LND: VPS month one KSh 600 to 1,251, channel opening fees
  roughly KSh 309 to 515. Monthly VPS KSh 600 to 1,251 after that.
- Your Keys via public Ark operator: KSh 0 new server cost. The bridge
  runs on user machines.
- Self-hosted Ark operator: KSh 2,295+ for month one, excluding VAT and
  storage. Monthly floor KSh 2,295.

Capital locked (recoverable, not spent), at 1 sat = KSh 0.0611:

- Custodial float for 10M to 20M sats of user liabilities:
  KSh 610,816 to 1,221,631 locked in channels and hot wallet.
- Public Ark path: Altradits locks KSh 0. Users lock their own funds
  (2M sats in scenario = KSh 122,163, theirs, not ours).
- Self-hosted Ark pool 2M to 4M sats: KSh 122,163 to 244,326, plus the
  Lightning side (unresolved in research).

Operations time (illustrative KSh 1,000/hour, planning estimate not a
quote): custodial node 4 to 10 hours monthly = KSh 4,000 to 10,000.
Self-custody paths 1 to 2 hours = KSh 1,000 to 2,000.

User-borne costs (not operator cash): custodial routing percentages are
variable and unpublished in the class; Ark swap example 0.25% equals
about KSh 305 monthly at 2M sats volume. Miner fees extra everywhere.

Neutral ordering: cash hosting ranks public Ark (0) below LND
(600-1,251) below self-hosted Ark (2,295+). Locked operator capital
ranks in inverse order. There is no free lunch, only a choice of which
column to fund.

## 4. Managing both: one shell, two pockets

Run both wallets in one shell with hard separation between pockets.
Balances are never blended, combined, or shown as one number. The
trust boundary is the product boundary.

Honest labels at every screen:

- Starter (custodial): Altradits holds the keys. Capped small. Exit to
  your own wallet is the promise that justifies it.
- Your Keys (self-custody): you hold the keys. The Ark operator still
  sees traffic and must be live for cooperative exit. Never imply Ark
  equals trustless cash.

Ladder guardrails:

- Custodial caps stay hard (200k balance, 100k per payment, 200k
  daily). Recovery hold (1,000 sats, 24h) disclosed before creation.
  Internal transfers free. On-chain withdrawals batched or large only.
- Self-custody: 24-word backup proven before funding is encouraged.
  Relay pairing string treated as spend-capable secret, warned at
  pairing. VTXO refresh duty (keep the daemon alive near expiry) stated
  in plain words.
- Threshold guidance moves users up the ladder as balances grow, using
  the hold-choice card already shipped. Hints stay advisory, never
  forced migration.

Operational separation:

- Distinct gates stay distinct: custodial wallets env vs bridge env
  (with the extra mainnet double gate). Distinct CSP and origin rules
  per pocket, as built.
- Separate accounting: custodial liabilities against node-controlled
  funds (hourly solvency check), versus user VTXOs the server never
  holds. Never commingle, never lend user funds in either pocket.
- Fee preview before every send in both pockets, split into rail,
  service, and refundable reserve where applicable.

Custodial hot-wallet discipline (Blink lesson, written before scale):

- Cap the hot float to expected near-term payout need. Cold majority
  under multisig before balances grow.
- Admin actions need quorum and MFA. No single-person instant moves.
- Incident freeze plus user-communication runbook from day one.
- Wind-down and exit runbook from day one (Breez lesson): how users
  get out if Ye₿ente custodial ever closes.
- Dormancy policy kinder than the class norm: never bleed small dormant
  balances silently (Blink charges 1 dollar monthly after 12 idle
  months; we will not).

Revenue honesty:

- Custodial: internal free, Lightning reserve refunded when unused
  reserves settle, M-Pesa 1% named at quote time.
- Your Keys: rail fee plus 0.25% service, combined capped at 1% in
  code. No token, no float income, fee for service only.

Exit gates before marketing either pocket as safe:

- Custodial exit to an external wallet tested live at pilot amounts
  (20,000 sats) before the ladder is advertised.
- Self-custody cooperative exit drilled; unilateral exit labelled
  UNPROVEN at small sizes until measured. Exit-cost preview mandatory
  on the confirm screen, including the fee-can-exceed-balance warning.
- No pilot with other people's money in Your Keys until the exit drill
  passes at pilot amounts on the build users will run.

## 5. Recommended Kenya sequence

Phase 0 (gating): licensing path decided (own licence or licensed
partner; foreign licences do not travel), KES/M-Pesa ramp priced with a
local partner, exit drills for both pockets measured at 20,000 sats.

Phase 1 (Starter pilot): hundreds of custodial users only if Phase 0
lands and float caps plus runbooks are ready. Cheapest onboarding,
closed-loop internal payments, hard caps keep stakes small.

Phase 2 (Your Keys cohort): opt-in, tech-comfortable users with an
always-on device. Signet drill first, then mainnet at small caps.
Measure real board, swap, and exit costs. Evaluate browser-native SDK
wallets against today's localhost-bridge friction (tracked separately).

Phase 3 (graduation): Starter to Your Keys migration path tested end
to end. Publish solvency, fee, and exit-success statistics. Scale only
after exit success rates are known numbers, not hopes.

## 6. Unresolved (named, not hidden)

- Kenya CBK licensing cost and timeline: unpriced. Gating for Phase 1.
- KES/M-Pesa ramp pricing with a local partner: unresolved in every
  outside source opened. Our own M-Pesa path exists in code; partner
  economics do not.
- Self-hosted Ark Lightning-side capital requirement: unresolved.
- Custodial routing percentages users bear: variable, unpublished.
- Ark vendor caps, fees and minimums drift (alpha software): re-verify
  at pilot time against the live operator.
- Unilateral exit economics at 20,000 sats and current feerates:
  unmeasured until the drill runs. Cooperative exit is the working
  assumption, with a live honest operator required.
- Browser-native Wavelength keys (no bridge): SDKs exist upstream;
  evaluating them against COOP/COEP and IndexedDB constraints is
  separate work, tracked outside this benchmark.

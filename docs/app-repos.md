# Apps in their own repos

Each Altradits app now has an independent, runnable home so open-source
users can run the same service for their own users that Altradits runs
for its own:

- Ye₿ente wallet: https://github.com/altradits/yebente
  (the earlier, different `yebente` project now lives at
  https://github.com/altradits/yebente-original-wallet)
- kTown shop till: https://github.com/altradits/ktown
- Ndalashi till: https://github.com/altradits/ndalashi

## The 20 sats unlock

Every standalone app starts locked. `POST /api/unlock/invoice` makes a
20 sats invoice on the operator's own node; paying it and calling
`POST /api/unlock/status` checks the invoice against the node itself.
Settled means unlocked, automatically, with no human step. The fee
goes to whoever runs the instance. `UNLOCK_SATS` changes the amount;
`UNLOCK_OFF=1` disables the gate for local development only.

## What remains inside this repo

Audit (2026-12-18): the only applications served from this repo are the
three above (static apps plus `api/` handlers and `lib/` wallets). The
earlier TypeScript wallet that sat beside the served build under
`yebente/` has been removed from this repo: it is preserved and
deployed from `yebente-original-wallet`, and its source-only tests
retired with it. What is not a user app stays by design: the site pages,
the team brain (Stan/Choumi workers, Deadman's Switch), the tracker
and Developer services, the switch-gated lender sandbox API, and
dormant ledger libraries that hold payment records.

## Cutover state

The seeds were extracted from this repo and boot-tested standalone
(static app, health, locked 402, unlock invoice). This repo keeps
serving the apps from `yebente/`, `ktown/` and `ndalashi/` until
Stanley merges the cutover, so the live site never breaks mid-move.
After cutover, fixes land in the app repos first and this repo keeps
only the site, the team brain, and the tracker and Developer services.

Each app repo carries its own `server.mjs`, `lib/` closure, `.env.example`
and README. The email, attacks and safety-switch modules are app-local
stand-ins for the main app's department machinery, so an instance runs
without the Altradits brain.

## Team

The team that runs this repo is outlined in `docs/team.md` (source:
`data/team-comms.js`, served by `lib/team.js` at admin `view=team`).
Tasks created in `lib/ops.js` are assigned to the staff member whose
jurisdiction matches, else the department head, and outgoing mail
carries that person's own stamp.

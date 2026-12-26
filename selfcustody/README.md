# Self-Custody wallet (served app)

This is the Wavelength wallet Altradits serves at
altradits.com/self-custody. Users own their keys. The wallet
daemon runs on the user's own device, driven locally by
wavecli through the opt-in bridge. No
server here holds keys or coins.

The other wallet in this repo stays as it was: the Custodial
app built into yebente/app with its API in api/yebente.js and
lib/ywallet.js. Self-Custody does not replace it and shares
no wallet code with it beyond this repo's server shell and the
switcher links. The custodial app links here with a Wallet type switcher. This app carries no switcher back. The choice lives at /yebente/.
The balances stay separate: sats cross only by a Lightning
payment the user makes. The two balances are never summed on any screen, API response or total. Every balance says who holds the keys.

## Develop here

Edit the files in this directory. Merging to main deploys
them to altradits.com/self-custody through the normal cron.
Run `npm test` before pushing. After editing index.html,
recompute the inline script and style hashes in the CSP: SELFCUSTODY_CSP in server.mjs and the matching
header in selfcustody/.htaccess must carry the new SHA-256
values, or the page scripts will be blocked.

## Local bridge (Signet testing)

The page talks to a localhost bridge only when one runs on
the same machine. It is off by default. Start this repo's
server with YEBENTE_BRIDGE=1 plus the BRIDGE_WALLETS,
BRIDGE_W1_DATADIR or BRIDGE_W1_RPC environment as documented
in lib/yebente-bridge.mjs, with waved running locally. The
bridge module enforces loopback Host and Origin checks and
a per-start token, so the public domain can never drive it. From this repo, with waved running
locally on its RPC port:

```sh
YEBENTE_BRIDGE=1 WAVE_CLI=/path/to/wavecli PORT=8765 \
  BRIDGE_WALLETS=wallet3 \
  BRIDGE_WALLET3_DATADIR=/path/to/datadir \
  BRIDGE_WALLET3_RPC=127.0.0.1:10069 \
  BRIDGE_WALLET3_PASSWORD_FILE=/path/to/wallet3.pass \
  npm start
```

Then open http://localhost:8765/self-custody/. The bridge
serves exactly the wallets named in BRIDGE_WALLETS (wallet3
in this example); unset, it serves the default wallet1 alone.

## Relay pairing (hosted page to local bridge)

The hosted page cannot call a loopback bridge. Pairing closes
that gap through the relay in `lib/relay.mjs` (enable on the
server with `RELAY=1`): page and bridge exchange sealed
envelopes through memory-only mailboxes. The relay stores
opaque ciphertext with a 10-minute event TTL, caps every box,
and never sees keys, amounts or destinations.

To pair: on the machine running the bridge, POST
`/bridge/relay-pair` (with the bridge token, as the page does
locally). It returns a pairing string
(`ye-relay1:mailbox:secret`). Paste it into the hosted page's
connect panel and choose Pair relay. That string is a
spend-capable credential, like an NWC connection string:
anyone holding it can spend from the paired wallet. Keep it
secret, and pair again (or restart the bridge) to revoke. A
restarted bridge needs a fresh pairing. While the bridge
machine is off, the paired wallet is simply unreachable; the
custodial wallet keeps serving everyone around the clock.

## Mainnet (opt-in, real coins)

The bridge defaults to Signet. Mainnet needs both switches,
deliberately:

```sh
BRIDGE_NETWORK=mainnet YEBENTE_BRIDGE_MAINNET=1
```

The daemon itself also refuses mainnet without its own
`--allow-mainnet` flag (the operator starts waved; the bridge
only passes `--network=` to wavecli). Before funding a mainnet
wallet, back up the 24 words on paper and test the restore.
Mainnet accounts carry a cap (300,000 sats at launch
reporting). The unilateral-exit drill still gates any pilot
with other people's money; an operator's own test wallet is
the operator's call, sized so an exit stays economical.

## Standalone repo

The wallet's standalone repository is
https://github.com/altradits/yebente. This directory is the
hosted copy developed from Altradits. Bridge code here was
ported from that repo's server.mjs. Signet proofs, staged
versions and the mainnet pilot gates live in that repo's
docs and carry over unchanged.

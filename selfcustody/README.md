# Self-Custody wallet (served app)

This is the Wavelength wallet Altradits serves at
altradits.com/self-custody. Users own their keys. The wallet
daemon runs on the user's own device, compiled into the page
or driven locally by wavecli through the opt-in bridge. No
server here holds keys or coins.

The other wallet in this repo stays as it was: the Custodial
app built into yebente/app with its API in api/yebente.js and
lib/ywallet.js. Self-Custody does not replace it and shares
no code with it beyond this repo's server shell.

## Develop here

Edit the files in this directory. Merging to main deploys
them to altradits.com/self-custody through the normal cron.
After editing index.html, recompute the two inline hashes in
the CSP: SELFCUSTODY_CSP in server.mjs and the matching
header in selfcustody/.htaccess must carry the new SHA-256
values, or the page scripts will be blocked.

## Local bridge (Signet testing)

The page talks to a localhost bridge only when one runs on
the same machine. It is off by default. Start this repo's
server with YEBENTE_BRIDGE=1 plus the BRIDGE_WALLETS,
BRIDGE_W1_DATADIR or BRIDGE_W1_RPC environment as documented
in lib/yebente-bridge.mjs, with waved running locally. The
bridge module enforces loopback Host and Origin checks and
a per-start token, so the public domain can never drive it.

## Standalone repo

The wallet's standalone repository is
https://github.com/altradits/yebente. This directory is the
hosted copy developed from Altradits. Bridge code here was
ported from that repo's server.mjs. Signet proofs, staged
versions and the mainnet pilot gates live in that repo's
docs and carry over unchanged.

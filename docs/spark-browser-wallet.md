# Browser Spark wallet (Your Keys, no node)

Issue #913. Anyone can open altradits.com/self-custody, create a wallet in the
browser with their own 12 recovery words, and receive and send sats. No waved,
no bridge, no node. The Wavelength bridge path is unchanged.

## Trust model, stated plainly

- The mnemonic is generated on the user's device by the Spark JS SDK. It is
  encrypted at rest on that device (AES-GCM, device key in localStorage) and
  never sent to Altradits. Anyone with the 12 words controls the wallet.
- Funds move on the Spark network: statechain leaves co-signed 2-of-2 (user
  key plus operator keys), with a timelocked unilateral exit. The user holds
  signing power; operators are needed for cooperative moves and for the
  Lightning bridge. This is weaker custody than Wavelength against the
  user's own daemon, and stronger than a custodial account. The UI says so.
- Fees: Spark-to-Spark transfers carry no quoted fee in the preview.
  Lightning sends pay the network fee the SSP charges (capped by us before
  paying). On-chain withdrawals pay the coop-exit quote (user fee plus L1
  broadcast fee), shown before confirming.

## Code map

- `selfcustody/assets/spark-sdk.js`: vendored bundle of
  `@buildonspark/spark-sdk@0.17.0` browser entry, minified with esbuild.
  Exports only `SparkWallet` and `generateTransferId`. Loaded lazily on
  Create or Restore, never on first paint.
- `selfcustody/assets/qr-encoder.js`: vendored QR generation from the repo's
  own `lib/qr` (same encoder the bridge uses, ECC H, margin 2), so Receive
  QRs render client-side with the wordmark plate.
- `selfcustody/assets/spark-wallet.js`: our adapter. Storage keys:
  `ye-spark-device-key` (device key), `ye-spark-wallet` (ciphertext + iv),
  `ye-spark-mode` is in-page state only (`S.backend`), pending Spark-send
  amounts are memory-only for the session.
- Page wiring: `S.backend === "spark"` routes the existing bridge-shaped
  API calls (`/bridge/status`, balance, activity, qr, recv, resolve, send)
  to the adapter inside `api()`. Receive, Send, Settings and currency
  behaviour are shared. The Ye₿ente service-fee machinery is gated off in
  Spark mode (it is a Wavelength bridge arrangement).

## Flows

- Create: generate words, show them once, require the saved-words tap, then
  open Home with a zero balance.
- Restore: paste 12 words; invalid words are rejected by the SDK.
- Receive: Lightning invoice amounts use the existing amount page (default
  unit from Settings, canonical sats). On-chain option is the reusable
  static deposit address (`bc1p...`).
- Send: Lightning invoice (expiry checked on the page before quoting),
  Spark address (amount remembered from the amount field at resolve time),
  on-chain address (withdrawal fee quote first). Review then Confirm, as
  everywhere. A failed Lightning attempt is reconciled, never blindly
  retried: each logical payment reuses one `transferId`.
- Not in v1: LNURL resolution in Spark mode (connect rules below),
  token balances, unilateral-exit tooling. Lightning-address register and
  resolve ship in the adapter (`registerLightningAddress`,
  `resolveLightningAddress`).

## CSP

Hosted `/self-custody/` (`SELFCUSTODY_CSP` in server.mjs, mirrored in
`selfcustody/.htaccess`):

- `script-src`: gains `'self'` so the two lazy same-origin bundles can load,
  plus `'wasm-unsafe-eval'` because the SDK's FROST signing compiles
  WebAssembly. Inline script stays hash-pinned. `wasm-unsafe-eval` permits
  WebAssembly compilation; combined with `'self'` it does not admit
  third-party code, but it is a real widening to keep an eye on.
- `connect-src`: gains exactly the Spark origins the browser bundle calls:
  `https://0.spark.lightspark.com`, `https://2.spark.flashnet.xyz`,
  `https://api.lightspark.com`, `https://spark-operator.breez.technology`,
  `https://mempool.space` (fee and deposit watching).
- No other origin gains access. The mnemonic cannot be posted anywhere by
  our code; the SDK talks only to those origins.

## Updating the pin

1. `npm pack @buildonspark/spark-sdk@<new>` in a scratch dir.
2. Rebundle the browser entry (`dist/index.browser.js`) with esbuild
   (`--minify --format=esm`), exporting `SparkWallet` and
   `generateTransferId` only.
3. Diff the endpoint origins in the new bundle (`grep https://` over the
   browser chunks). If origins changed, update both CSPs and the
   build-security assertions in the same PR.
4. Bump `CACHE_NAME` in `selfcustody/sw.js`.
5. Full suite, browser proof (create, invoice, decode, restore), then PR.

## Recovery

Words restore the wallet on any device (Spark derives keys from the
mnemonic). Settings in Spark mode shows the words again behind a tap.
Forgetting the wallet on a device deletes the encrypted copy only; the
words remain the recovery path.

## No iframe embeds

The wallet pages refuse to load inside another site's frame, by design.
Both wallet areas send frame-ancestors 'none' and X-Frame-Options DENY,
and the custodial bundle goes blank when framed.

A partner iframe would need a separate framed-safe minimal build with an
origin allowlist. Never loosen the frame headers on the wallet pages
themselves. A framed custody handoff puts a stranger's frame between the
user and their keys.

# Lightning addresses: name@altradits.com

Issue behind PR for browser Spark wallets. A user claims
`name@altradits.com` for the Spark identity pubkey of the wallet on their
device. Anyone can then pay that address with any Lightning wallet, even
while the owner's browser is closed.

## Flow

1. Claim (browser wallet, Settings): the page sends the name and the
   wallet identity pubkey to `POST /api/lnaddr/register`. Names are 3-30
   chars `[a-z0-9._-]`, first-come-first-served, reserved names refused.
   The same wallet re-claiming its own name is idempotent; a different
   pubkey gets 409.
2. Resolve: `GET /.well-known/lnurlp/<name>` returns LNURL-pay metadata
   (min 1 sat, max 25,000,000 sats) with CORS `*`, the standard for
   public Lightning addresses.
3. Mint: `GET /api/lnaddr/callback?name=...&amount=<msat>` creates a
   Spark Lightning invoice for the registered pubkey using delegated
   receive. This server's attestor wallet signs the receive request; the
   payment credits leaves owned by the user's pubkey. The user never has
   to be online.

## Keys and storage

- Names store: `~/.altradits-lightning-addresses.json` (0600, atomic
  writes; override with `LIGHTNING_ADDR_FILE`). Names map to pubkeys
  only, never to coins or mnemonics.
- Attestor (minter) mnemonic: `~/.altradits-spark-minter.json` (0600;
  override with `SPARK_MINTER_FILE`), created on first mint. It can
  attest receives but cannot spend registered users' funds: leaves are
  owned by their identity keys. Losing it only pauses minting; create a
  new one and minting resumes for every registered name.
- Rate limits in memory: 10 registrations and 20 mints per minute per IP.

## Shared namespace with custodial addresses

Custodial Ye₿ente handles already resolve at the same
`/.well-known/lnurlp/<name>` path (for example a custodial
`cotton2391@altradits.com`). Spark registration therefore refuses any
name that already resolves to a custodial wallet, and resolution falls
through to the custodial (and kTown) handlers for every name that is not
registered here. One name always pays exactly one wallet.

## Limits

- The Node server (`server.mjs`) serves these routes. The Apache mirror
  serves static files only, so the address endpoints need the Node stack
  (the same stack that already serves `/api/rates`).
- Browser wallet Send resolves only `@altradits.com` addresses (other
  domains are refused on the hosted page). Other wallets resolve any
  Lightning address as usual.
- Amounts are whole satoshis between 1 and 25,000,000 per payment.

## Operations

- Back up both JSON files with the server home directory.
- To free a squatted name, remove its entry from the addresses file and
  restart nothing (the store is read per request).
- SDK pin: `@buildonspark/spark-sdk` is a production dependency
  (deploy runs `npm install`), version-locked in `package.json` and
  `package-lock.json`. Update both together with
  `docs/spark-browser-wallet.md`.

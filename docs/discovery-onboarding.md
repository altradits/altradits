# Onboarding research: how other wallets register, pair and log in

Question: how do other wallets let a new user get keys, connect an existing
wallet, and come back later without repeating a pairing ceremony? And how
should Ye₿ente Self-Custody copy the good parts without changing its trust
model (keys stay on the user device, the server holds no keys)?

## Findings

Phoenix: the first screen offers Create new wallet or Restore. Keys are a
12-word seed on the device. Channel state is encrypted and backed up
automatically to ACINQ servers after every change, so recovery is reinstall,
enter the seed, and the encrypted state downloads. Login is simply opening
the app. (Source: https://www.spark.money/tools/phoenix-vs-breez-wallet-comparison)

Breez Misty and the Breez SDK login guide: opening offers create or restore.
The mnemonic is the universal fallback. Where supported, a passkey or the
device keychain holds the seed so the wallet opens directly; backup is
prompted after the wallet is created or first payment arrives, never as a
gate in front of first use. (Sources:
https://doc.breez.technology/guide/uxguide_login.html and
https://planb.academy/tutorials/wallet/mobile/misty-breez-738ced2a-0764-4d7f-a150-ec0ce84a9d25)

Zeus: connecting your own node is one scan. The lndconnect QR encodes host,
port and macaroon, so pairing is scan once and done. (Source:
https://www.bitcoinproducts.com/blog/zeus-wallet-lightning-node-setup-guide)

BlueWallet: Add Wallet then Import Wallet, by scanning or pasting a seed,
descriptor, watch-only xpub or LNDhub credentials. Several wallets coexist
behind a switcher. (Source: https://docs.btcpayserver.org/LNDhubAPI/)

Alby: account login by password or one-time email passcode. Linking your
own wallet is pasting one Nostr Wallet Connect secret string once; after
that, apps and the extension connect in one click, and the secret is the
spend-capable credential, same as our relay pairing string. (Source:
https://guides.getalby.com/user-guide/alby-account/~gitbook/pdf?limit=100)

Wallet of Satoshi: custodial registration and login by email, Lightning
Address ready immediately, no seed backup because the provider holds the
keys. Fastest onboarding, weakest custody. (Source:
https://ln.cash/compare/alby-vs-wallet-of-satoshi/)

## Shared pattern

1. First screen: Create versus Restore or Connect. Nothing else competes.
2. One verification step connects everything (seed entry, QR scan, NWC
   secret, email login) and the device remembers it.
3. Login is opening the app. Nobody re-pairs.
4. Backup is asked after first value arrives, not before first use.
5. Existing-wallet users import by seed, descriptor, QR, connection string
   or address book.

## Mapping to Ye₿ente, implemented in this change

- Create: start your bridge, open the local page once, tap Open hosted
  wallet, paired automatically. The local page mints the pairing and opens
  the hosted wallet with it in the URL fragment; the hosted page saves it
  on the device and strips the fragment. No string is displayed or copied.
- Connect: the manual relay string stays for advanced cases, and the
  existing Saved addresses book in Send puts other wallets one tap away.
- Login: a saved pairing connects on page open and is labelled as saved on
  this device, with an Unpair button that clears it.
- Custodial: one button opens the Ye₿ente custodial wallet, no bridge
  needed, the Wallet of Satoshi shaped path for users who want an account.

## Honest boundary

A bridge-less browser wallet, keys in the browser that can transact without
any waved daemon, still needs the browser Ark SDK work tracked in
altradits/yebente issue 42. Until that lands, Self-Custody here means your
own bridge and waved wallet, and this change removes the pairing ceremony
for those users instead of pretending the SDK wallet already exists.

## Hybrid ladder evidence (custodial first, migrate with proof)

Muun is self-custodial 2-of-2 multisig (phone key plus Muun key, both in
the Emergency Kit so recovery works without Muun) with submarine swaps, so
users see one balance for on-chain and Lightning and manage nothing.
Phoenix and Breez are self-custodial with LSPs and automatic encrypted
backups: complexity hidden, keys on device. Aqua keeps separate Savings
(on-chain) and Spending (Liquid) accounts in one app: two pockets, clearly
labelled, never blended. Sources:
https://www.spark.money/tools/lightning-wallet-comparison and
https://www.bitcoinproducts.com/blog/aqua-wallet-setup-lightning-network-payments

Self-custody ladder guides agree on order and thresholds: small learning
amounts can sit custodial; move long-term stacks to self-custody once the
balance dwarfs wallet and fee costs (rules of thumb from about 150 dollars
for a hardware wallet to 1000 to 2000 dollars or 0.01 BTC for cold
storage); always test with a small transfer first, verify arrival, then
move the rest; prove restore from backup before large moves. Sources:
https://selfcustodylabs.com/docs/learn/fundamentals/choosing-your-path/ and
https://pukna.com/when-to-move-bitcoin-to-cold-storage/

Mapping to Ye₿ente: custodial is the forgiving first pocket. Your keys is
the savings pocket behind a bridge today, browser keys later (#42 in
altradits/yebente). Migration is a Lightning payment (custodial Send to a
Your keys invoice) with a 1000 sat test move first, backup verified before
amounts grow, and both pockets labelled in one shell, Aqua style. Balances
never blend across the trust boundary.

# Discovery: what Dorsey's Bitcoin work teaches Altradits

Date: 2026-12-22. Sources are listed at the end. Claims below come from those
sources. Where a source was a summary rather than the primary page, the text
says so. This note feeds the roadmap. It changes no code by itself.

## Bitkey: recovery without a seed phrase

Bitkey is Block's Bitcoin-only self-custody wallet. It pairs a phone app with
a small hardware device. It uses 2-of-3 multisig: one key on the device, one
in the app, and one recovery key held by Block in a server enclave. Any two
keys can move funds. No single key can. The user never sees a seed phrase.
Block has also demoed an Emergency Exit Kit that moves funds without the
Bitkey app or Block servers.

Lesson for Altradits: the recovery burden is the wall where beginners quit.
Our current answers are the same shape without a server key: words written
down offline, an optional PIN on this device, and an optional email backup
that stores only ciphertext under a backup password the server never sees.
The email still needs the inbox confirmation tap before it works.

Candidate features, tiny first:

1. A printable recovery kit page on the main website. Words page, email
   backup page, and a Spark exit page, made to print. The apps link to it.
   Explanations stay on the site, per standing rule.
2. A recovery check in the setup checklist: restore your words on paper
   before the wallet counts as set up. The checklist already lives on the
   home screen.

## LDK and BDK: libraries, not daemons

Spiral, Block's open-source Bitcoin team, maintains the Lightning Dev Kit.
LDK is a Lightning implementation packaged as a library. Developers embed it
in their own apps and keep control of storage, networking and keys. Sources
say LDK powers production Lightning in Cash App. LDK Node wraps LDK with the
Bitcoin Dev Kit for on-chain handling, as a ready-to-go node library.

Lesson for Altradits: our Spark adapter and our Wavelength bridge already
follow this layering. Wallet logic sits in a library-shaped adapter. The
page is a thin shell over it. The rejected npm-package idea (SDK-01) stays
rejected for now. If a native phone app ever becomes necessary, LDK Node is
the embedded-node route to study first, because the keys stay with the app.

## The Bitcoin Design Guide: principles Altradits already follows

The Bitcoin Design Guide is an open handbook from the Bitcoin Design
Community. Its principles, per the guide and summaries of it: self-custody,
security, inclusion, interoperability, transparency, privacy and
decentralization. Two ideas matter most here:

- Progressive security. Beginners hold small amounts with simple backups.
  Security grows as amounts grow. Our custodial caps and optional backups
  already work this way.
- An easy path to self-custody for beginners. Do not custody funds where a
  self-custody path can be offered instead.

Interoperability also means open standards and importable backups. We
already lean on them: BIP39 words, Lightning addresses, plain QR codes.

Candidate: adopt the guide's wallet checklists as a review rubric for wallet
pull requests. One docs page, no app code.

## The Cash App path validates the chooser

Cash App is the mainstream on-ramp: start simple, hold Bitcoin inside, and
withdraw to your own wallet when ready. That is the same shape as our
chooser at /yebente: Custodial beside Your keys, balances never summed,
moves between pockets only by a payment the user makes.

This supports keeping the chooser first. The audit rejected LINK-01, which
would have sent fresh visitors straight into the custodial app, on exactly
this ground. Migration by explicit payment (the UNI-05 design) fits the
same lesson. No server sweep. No silent conversion.

## What to watch

- LDK Node maturity, if a native companion app ever needs an embedded node.
- Spiral's open-source funding. Grants for wallet work there fit the honest
  revenue layer in docs/discovery-prompt.md.
- Partner on-ramps for Kenya. Nothing here yet. Revisit tbDEX only when a
  partner actually needs it.

## Sources

- Bitcoin Design Guide, design principles: https://bitcoin.design/guide/getting-started/principles/
- LDK glossary summary (Spiral maintains LDK; Cash App production use): https://www.spark.money/glossary/ldk
- LDK Node repository (ready-to-go node library on LDK and BDK): https://github.com/lightningdevkit/ldk-node
- Bitkey 2-of-3 model summaries: https://bitcoiner.guide/bitkey/ and https://promp.it/en/crypto-hardware-wallets/bitkey-wallet
- Bitkey Emergency Exit Kit reporting: https://cryptobriefing.com/bitkey-emergency-exit-kit-fund-recovery/
- Design Guide principles summary (seven principles): https://invisiblebuilding.com/blogs/shopify/bitcoin-design-guide-lightning-notes

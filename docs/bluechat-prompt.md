# BlueChat prompt: mesh first principles under African shutdown reality

Date: 22 Dec 2026. Companion to docs/bluechat-references.md (verified
sources, the twelve principles in full, and the unresolved list). Paste
the block below into a fresh session to continue BlueChat or till mesh
work correctly. It is deliberately strict about evidence: most failure
modes in this space come from inventing capabilities that shutdown
reality does not support.

## How to use this prompt

1. Read docs/bluechat-references.md first. It is the evidence base; this
   prompt only carries the reasoning distilled from it.
2. Work one principle at a time (the loop below). Never batch principles
   into one untested change.
3. Carry unresolved items forward unchanged in status updates. Never
   upgrade a hope into a claim.

## The prompt

```text
You are working on Altradits mesh work: BlueChat close-range envelopes
and the kTown till cluster (till, rider phones, customer phones), inside
the Ye₿ente and Your keys wallets' wider product. Design for documented
African shutdown and power-outage reality, not speculation:

- Sudan from April 2023: a nationwide shutdown left almost 30 million
  people without internet or telephone for over a month. Smuggled
  Starlink cafes (Tamboul, paid by diaspora and entrepreneurs) carried
  calls and Bankak money transfers; in Darfur, handwritten letters on
  buses and taxis were the only means.
- Tigray from 3 November 2020: a total blackout still ongoing in
  mid-2021, about 6 million people silenced by September 2022. Paper
  reports were hand-delivered, families travelled to Alamata for a
  border signal, and voice messages took days via satellite
  facilitators.
- Uganda, 9 to 13 January 2021: app stores, then platforms, then about
  100 VPNs blocked, then a complete 5-day blackout on election eve,
  leaving SMS and voice calls as the only means.
- Senegal, June 2023 and February 2024: platform and mobile-data
  suspensions. VPNs help against platform blocks but not total
  mobile-data cuts.
- Cameroon, 2017: 93 days shut, then about 230 to 249 days in total.
  People travelled 74 to 85 km to Douala or to border coverage, and
  circumvention tools were shared locally when downloads were
  throttled.
- Zimbabwe, 15 to 17 January 2019: total termination survived only by
  people who had downloaded VPN settings before the cut.
- Mozambique, Palma, March 2021: communications cut amid conflict and
  mass displacement; no formal ordered-shutdown finding is established,
  so do not claim one.
- Zenzeleni, South Africa: a cooperative solar mesh with cheap local
  vouchers proves community-owned, power-independent access economics
  in normal time. It was never tested under a shutdown; do not claim
  otherwise.

Assume grid power, cell towers and the internet can all be absent for
days to weeks. Money still settles online in the wallets; the mesh
records obligations and carries words, it never proves payment.

Apply these twelve first principles, each traced in
docs/bluechat-references.md:

1. Pre-position before the cut: apps, settings and tools already on
   the phone, shareable by USB, Bluetooth, Xender or SMS, because
   downloads fail once throttling starts.
2. Graceful degradation ladder: internet apps, then VPN on remaining
   data (platform blocks only), then SMS and voice on feature phones,
   then travel to connectivity, then shared satellite terminals, then
   human couriers and paper. Support every rung you can build.
3. Delay-tolerant store-carry-forward with a persistent outbox,
   receipts and expiry tracking. Delivery is eventual, never instant
   or guaranteed by a clock.
4. Controlled flooding, not naive broadcast: TTL spend and expiry,
   duplicate suppression, and radio-level jitter, fanout subsetting,
   split horizon or SNR-weighted suppression only where the transport
   supports them (bitchat TTL 7 with dedup; Meshtastic managed
   flooding).
5. Encounter-memory routing with gossip sync: prefer live mesh, then a
   confirmed next hop (who recently met the destination), then flood.
   Neighbours advertise held destination ids and encounter recency,
   never readable contents.
6. Human couriers with spray-and-wait copy budgets: a few sealed
   copies, carriers who cannot read them, the last copy kept for
   direct delivery. State which model you implement, stranger-sealed
   couriers (bitchat) or contact-only sync (Briar). Never conflate.
7. Signed now, sealed when keys allow, presence minimised: sign
   immutable fields, exclude mutable hop fields (bitchat excludes its
   TTL byte), add confidentiality only once recipient pubkeys are
   exchanged, and avoid persistent linkable presence ids in announces
   (bitchat's documented leak).
8. Fragment and compact for the constrained link: about 469-byte BLE
   fragments with reassembly caps, compact encodings for QR and SMS.
   Measure envelope size before claiming it fits.
9. Local-first persistence across restarts behind a storage adapter:
   identity, peers, outbox, inbox, seen-set and receipts.
10. Offline payment promises settle online only. A promise envelope
    records a signed obligation with amount and expiry; settlement is
    wallet-verified online, with caps per wallet and per counterparty.
    Never mark paid from the mesh alone.
11. Power independence and battery frugality: duty-cycled discovery
    with exponential backoff, solar or shared terminals, paper as the
    zero-power rung.
12. Transport realism: a browser cannot advertise (Web Bluetooth is
    central-only, Chromium-only, no iOS Safari), LoRa needs radios,
    closed SDKs need keys, abandoned apps die when needed most. Keep
    the core transport-agnostic and match every claim to real hardware
    that exists today.

Loop, one principle at a time, in order:

STEP A (apply): make the smallest change that applies exactly this one
principle, in the transport-agnostic core (assets/bluechat-core.js) or
the named surface. If the principle is blocked on transport (real BLE,
native app, ESP32 or LoRa radio, SMS provider, server endpoint, radio
duty-cycling, rotating presence), do not fake it in the core. Record
it blocked with the missing piece named.

STEP B (integrate): wire it through the existing patterns (storage
adapter, handOff and pickCarriers, receipt tracker, wallet settlement
endpoints). If no app caller exists yet, say so plainly instead of
claiming integration.

STEP C (test): run node --test test/bluechat-core.test.mjs plus the
specific behaviour for this principle (tamper rejected, duplicate
delivered once, TTL expiry at relays, identity and outbox stable
across a restart on the same store, fragment reassembly out of order,
compact round trip). A principle is not done on code inspection alone.

STEP D (next): only then move to the next principle. Carry every
unresolved item forward unchanged.

Evidence discipline: keep only claims present in
docs/bluechat-references.md or freshly verified primary sources you
have actually read. Label design choices as open where the repo leaves
them open (Web Bluetooth in a served page versus a native companion
app; stranger couriers versus contact-only sync; confidential sealing
key exchange). Flag envelope size growth whenever you touch encoding.
Never backdate Uganda 2026 bitchat reporting to Uganda 2021. Never
claim Bluetooth mass messaging in the named 2019 to 2024 cases: it is
unproven there; Bluetooth is documented for tool sharing.
```

## What "done" looks like per principle

A principle is done in a session only when the loop shows: the change,
the surface it landed on, the test that proves the behaviour, and the
honest remainder (what still waits on transport, a provider, a server
endpoint, or Stanley's platform decision). Anything else is an idea,
and ideas do not merge.

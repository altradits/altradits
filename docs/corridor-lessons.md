# Corridor lessons: what works, what is missing, and the Core lineage

The record, corrected 12 Dec 2026: Malawi works through BitMsika.
Tanzania, Ethiopia, and Somalia have no Altradits solution yet. This doc
compares the two sides, traces how each working product descends from
the whitepaper and Core, and sets the loop that keeps Altradits
improving as it builds. It sits next to docs/roam.md (the failover
build) and docs/discovery-prompt.md (how new ideas get ranked).

## What works versus what is missing

| Corridor | What works today | How money moves | Lesson |
|---|---|---|---|
| Kenya | Tando, with kTown on top | Lightning to M-Pesa, one fee | One good rail plus a simple screen wins |
| Malawi | BitMsika (Fedi mini-app, now inside Machankura USSD wallet) | Bitcoin to MWK on Airtel Money and TNM Mpamba | Corridor focus beats feature breadth |
| Tanzania | Manual instructions only | Nothing moves; words on a card | Information without settlement strands travelers |
| Ethiopia | Manual Telebirr card only | Nothing moves; words on a card | Partner approval plus central bank stance gate everything |
| Somalia | Nothing yet | Unknown | Research the rails before promising anything |

Rules for this table: every "works" cell needs a live check behind it
(a real payment or a verified partner doc, dated). Malawi re-verified
22 Dec 2026 (docs/discovery-ramps.md): Fedi launch plus Machankura
integration reporting. Fees still need a dated live check before any
fee claim is cited. Assumptions are marked as assumptions.

## The lineage: whitepaper to corridor

Each working product is one more layer that removes trust or friction
without changing Core:

1. The whitepaper: peer to peer cash with no trusted third party.
2. Bitcoin Core: the stable, conservative base. Slow on purpose.
3. Lightning: instant, cheap settlement for small payments.
4. Usability: LNURL, Lightning addresses, QR codes. People pay
   without learning invoices.
5. Corridor products: Tando, Bitika, BitMsika, Blink, Wallet of
   Satoshi. Each turns one hard fiat edge into a daily habit.
6. Roam: failover across those products, so one dead rail never
   strands a traveler.

Altradits builds at layers 5 and 6 and holds the line there: never a
change to Core, never a new trusted middleman where a rail already
serves, never custody without a signed policy.

## The learning loop: improving never stops

1. Every payment teaches. Records are never lost; before each new
   slice, score every rail: success rate, median minutes to receipt,
   fee paid, top failure reason. The worst score picks the next work.
2. Demo ritual. The 15-minute Roam demo runs after every slice on a
   real phone, on a real network. A slice that cannot demo does not
   merge.
3. Build log. Extend the docs/roam.md log with landed and killed
   entries and one-line reasons. Killed ideas stay listed so they are
   not rebuilt.
4. Kill criteria per slice. Each slice names in advance what failure
   looks like (a gate that stays shut, economics under zero, a flow
   that regresses). Hitting it stops the slice.
5. Monthly questions, answered from records: which corridor failed
   most, which fee hurt most, what did support hear most, what did
   we refuse to build and why.

## Flagship intelligence: every activity teaches

The flagship (docs/flagship.md) is guided by all Altradits activity, not
just corridors. Each source below feeds flagship decisions on a fixed
rhythm; the monthly questions in rule 5 gain these lines:

1. Pilot sales (kTown). Which tills sell, at what ticket, with
   what shortfall rate. Decides pricing and kill rules. Source:
   payment records, never lost.
2. Support topics. Every help contact and failed payment, grouped
   monthly. The top group picks the next fix or the next face.
3. Trips and meetups (Malawi, Baraza, BitDevs). One dated note per
   trip: rails seen working, fees quoted, pains heard. No note means
   the trip taught nothing on record.
4. Reviews and the node. LND review findings plus node upkeep pain
   feed reliability work and the non-custodial exit path.
5. Killed ideas with reasons. Anything refused (custodial dead ends,
   alt-L1 rails, subsidies) stays listed with the date and the rule
   that killed it, so it is never rebuilt by accident.
6. Bitchat study (Dec 2026). Dual transport (BLE mesh plus Nostr),
   Tor by default, gift-wrapped NIP-17 mail, relay mailboxes, and
   sealed store-and-forward. Adopted for a week: NIP-17 buyer
   questions on the art face, same relay set as NWC, sealed keys on
   device; removed with the face on 14 Dec 2026 when Stanley cut
   creatives support to focus on kTown, Yebente and Developer.
   Refused: BLE mesh (needs native apps, browsers cannot); Cashu
   mints (custodial trust, breaks the no-custodial-dead-ends rule,
   dated 2026-12-13).

## Next slices in corridor order

1. Tanzania: automated rail on the partner track (per docs/roam.md),
   with written approval gates first.
2. Ethiopia: signed float policy plus the licensing research spike,
   then manual-assisted transfers under caps.
3. Somalia: research spike first (mobile money rails, remittance
   incumbents, diaspora corridors). No promises until it lands.

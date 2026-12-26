# BlueChat references: mesh apps, African shutdowns, first principles

Date: 22 Dec 2026. Written before merging the BlueChat core (PR #968), so
every principle the core claims is traced to an application or a documented
case. Claims were verified against primary sources (project docs and repos)
and reputable reporting (Access Now, Freedom House, Reuters, HRW, Tor
research). Anything not verified is listed under Unresolved, not asserted.

House rules that bind everything below: mesh records obligations, mesh
never proves payment; money settles online in the wallets; nothing is
shown paid without a wallet-verified settlement or a delivered receipt.

## 1. Applications that use Bluetooth mesh the way BlueChat wants

### bitchat (closest blueprint)
- A BLE mesh messenger (announced 6 July 2025): local Bluetooth mesh for
  offline use plus Nostr internet fallback, no accounts or servers.
  https://en.wikipedia.org/wiki/BitChat
  https://raw.githubusercontent.com/permissionlesstech/bitchat/main/README.md
- Multi-hop relay over BLE, max 7 hops, every device both central and
  peripheral. https://raw.githubusercontent.com/permissionlesstech/bitchat/main/README.md
- Controlled flooding: TTL originates at 7, dense graphs clamp broadcast
  TTL to 5, LRU dedup seen-set (1000 entries, 5 minutes), relay jitter
  10-220 ms that cancels redundant relays, fanout subsetting and split
  horizon.
  https://raw.githubusercontent.com/permissionlesstech/bitchat/main/WHITEPAPER.md
- Fragmentation: packets over MTU split into about 469-byte fragments that
  relay independently and reassemble per node (128 assemblies, 30 s
  timeout, 1 MiB cap). Same whitepaper.
- Crypto: Noise XX sessions for live end-to-end secrecy, Ed25519 signed
  packets and announcements, signatures exclude the TTL byte. Same
  whitepaper.
- Store-carry-forward: persistent sender outbox (100 messages per peer,
  24 h TTL) sealed at rest, resurfaced on reconnect. Same whitepaper.
- Courier DTN: sealed envelopes to a few peers, spray-and-wait copy
  budget 4 (cap 8), daily-rotating opaque recipient tag, couriers carry
  text only. Same whitepaper.
- Gossip sync: public history cached (1000 packets), reconciled about
  every 15 s via GCS filters, syncable 6 h from disk. Same whitepaper.
- Known leak we must not copy: a persistent peer id from the static key
  plus cleartext signed announces link presence to nearby radios. Same
  whitepaper.
- Routing prefers live mesh, falls back to Nostr, then couriers. Same
  whitepaper.
- Licence fact from our till book: Unlicense, pinned commit recorded in
  docs/till-book.md. We borrow design, credited; we do not copy code.

### Briar (contact-only sync, moving carriers)
- Android open-source messenger (Google Play, F-Droid, APK).
  https://briarproject.org/download-briar/
- Transports: Bluetooth, Wi-Fi, memory cards offline, Tor when internet
  is up. Messages sync device to device, no central server.
  https://briarproject.org/how-it-works/
- Not an open stranger mesh: it syncs only with existing contacts, never
  nearby strangers. https://briarproject.org/quick-start/
- A carrier can store a forum message from one contact and deliver it to
  another after moving (about 10 m Bluetooth/Wi-Fi range). Same page.
- Async delivery uses an optional always-on Briar Mailbox spare device,
  because direct sync needs both peers connected.
  https://briarproject.org/how-it-works/
- Lesson for BlueChat: paired-contact sync is the privacy-safe default;
  our sealed envelopes extend it with stranger carrying that cannot read
  contents. Do not conflate the two models.

### Meshtastic (managed flooding, needs LoRa hardware)
- Open-source LoRa mesh platform needing no phone or internet; radios
  rebroadcast to form the mesh.
  https://meshtastic.org/docs/introduction/
- Managed flooding: rebroadcast until hop limit zero, SNR-weighted
  contention so farther nodes relay first and suppress duplicates.
  https://meshtastic.org/docs/overview/mesh-algo/
- Reliability: implicit ACK by overhearing a rebroadcast, retransmit up
  to 3 times broadcast and 5 times direct; newer versions learn next-hop
  routing for direct messages with flooding fallback. Same page.
- Limit: a dedicated LoRa radio per node, one phone pairs one radio at a
  time. https://meshtastic.org/docs/introduction/
- Lesson: managed flooding and implicit acknowledgements; also proof
  that cheap dedicated radios (our ESP32 till thread) are a real shape.

### Bridgefy (commercial BLE + Wi-Fi Direct SDK)
- BLE mesh messenger and SDK; a message hops phone to phone, about
  100 m per hop, to its destination. https://bridgefy.me/
- SDK mesh over Bluetooth and Wi-Fi Direct, minimal battery and storage,
  built for crowds and disasters offline. https://bridgefy.me/sdk/
- Modes: point-to-point (active connection only), mesh (specific
  recipient via nearby devices), broadcast (all receivers).
  https://pub.dev/documentation/bridgefy/1.1.9/
- Limit: closed commercial SDK requiring an API key, native iOS and
  Android only. Same page. We cannot build a sovereign product on it; we
  borrow the mode vocabulary only.

### Serval Project / Batphone (DTN over Wi-Fi, usability warning)
- Android phone-to-phone voice, SMS and files over Wi-Fi without SIM or
  carrier. https://raw.githubusercontent.com/servalproject/batphone/development/README.md
- Rhizome store-and-forward allows unlimited-distance communication
  without a stable live mesh; live voice only when a route exists.
  https://en.wikipedia.org/wiki/Serval_Project
- Limits: experimental and best-effort, must not be relied on for
  emergencies, mesh ad-hoc mode needs root and cuts normal Wi-Fi; last
  listed release 0.93 (15 May 2016). Same sources.
- Lesson: delay tolerance works (Rhizome), but requiring root or breaking
  normal connectivity kills adoption. Usability is a first principle.

### FireChat / Open Garden (demand proof, cloud-dependence warning)
- Proprietary wireless mesh over Bluetooth, Wi-Fi and Apple Multipeer
  without internet. https://en.wikipedia.org/wiki/FireChat
- Discontinued: no updates since 2018 and the official URL returns 404.
  Same page.
- Lesson: mesh demand during shutdowns is real (Hong Kong 2014), and a
  cloud-dependent or abandoned dependency dies exactly when needed.

### Nearby Share / Quick Share (checked, excluded)
- Direct transfer between paired devices via Bluetooth, Wi-Fi Direct or
  internet, merged into Samsung Quick Share in 2024.
  https://en.wikipedia.org/wiki/Nearby_Share
- No multi-hop relay and no store-carry-forward. Same page. Useful for
  pre-positioning app files (see Principle 1), not a mesh to copy.

### Browser limit that shapes everything
Web Bluetooth is central-only: a browser cannot advertise or act as a
peripheral, it is Chromium-only, and there is no Safari or iOS support.
https://raw.githubusercontent.com/ahad-salim/bluetooth-chat/HEAD/README.md
True phone-to-phone hopping therefore needs a native app or dedicated
radio hardware. The BlueChat core stays transport-agnostic until then.

## 2. What actually happened in African shutdowns and outages

Verified cases and the methods people really used. The pattern to learn
from: survivable channels were pre-positioned tools, SMS and voice on
feature phones, travel to connectivity, shared satellite terminals, and
human couriers. Bluetooth appears documented mainly for sharing files,
not for mass messaging (see the honest flag at the end).

- Sudan, from April 2023: internet ordered shut on 16 April 2023; by
  February 2024 a nationwide blackout left almost 30 million people
  without internet or telephone for over a month. Informal Starlink
  cafes (Tamboul, paid by diaspora and entrepreneurs) carried calls and
  Bankak money transfers despite a December 2023 ban. In Darfur in
  September 2023, handwritten letters carried by bus and taxi drivers
  were the only means. Sources:
  https://ifex.org/sudan-conflict-affects-digital-communications-and-critical-services-delivery/
  https://reliefweb.int/report/sudan/telecommunications-blackout-sudan-parties-conflict-must-end-collective-punishment-and-enable-access-life-saving-telecommunications-enar
  https://www.copernical.com/news-public/item/44125-2024-04-07-11-55-09
  https://pachodo.org/news-from-various-sources/42298-in-war-stricken-sudan-handwritten-letters-connect-people
- Tigray, Ethiopia, from 3 November 2020: total blackout still ongoing
  in mid-2021, nearly two years for about 6 million people by September
  2022. Satellite phones served aid agencies; the ICRC satellite phone
  served locals; paper reports were hand-delivered; families travelled
  to Alamata for a border signal; voice messages took days via
  facilitators with limited satellite internet. Sources:
  https://freedomhouse.org/country/ethiopia/freedom-net/2021?fbclid=IwAR0MRdK0g7A-DAXNbEpaC-a1h9h3ClupIKtZNPFAwxo9Wmk06U26te6JkC4
  https://www.devdiscourse.com/article/technology/2195329-feature-six-million-silenced-a-two-year-internet-outage-in-ethiopia
  https://ethionegari.com/2022/11/10/tigrayan-families-disconnected-for-over-a-year-cautiously-optimistic-about-peace-agreement/
- Uganda, 9 to 13 January 2021: app stores blocked on 9 January, then
  platforms such as Facebook, Twitter, WhatsApp and Telegram, then about
  100 VPNs, then a complete blackout on 13 January. SMS and traditional
  voice calls were the only surviving means. Sources:
  https://www.accessnow.org/the-world-is-watching-uganda-elections/
  https://cioafrica.co/how-ugandas-internet-shutdown-affected-election-coverage/
  https://freedomhouse.org/country/uganda/freedom-net/2021
- Senegal, June 2023 and February 2024: social platforms blocked, then
  mobile internet fully suspended in regions. VPNs helped against
  platform blocks but cannot help a total mobile-data cut. Sources:
  https://www.business-humanrights.org/en/latest-news/activistes-filed-a-lawsuit-before-the-ecowas-court-of-justice-to-challenge-internet-shutdowns-in-senegal/
  https://www.article19.org/resources/senegal-restore-digital-rights/
  https://www.techradar.com/computing/cyber-security/vpn-usage-soars-in-senegal-amid-a-second-wave-of-censorship
- Cameroon, 2017 to 2018: the Anglophone regions were shut for 93 days,
  then again for about 230 to 249 days in total. People became internet
  refugees, commuting 74 km to Douala or travelling to border coverage;
  circumvention tools were shared locally when downloads were throttled.
  Sources:
  https://www.accord.org.za/conflict-trends/communications-shutdowns/
  https://www.accessnow.org/cms/assets/uploads/2017/09/UNHRCommittee-Submission-Cameroon-1.pdf
  https://research.torproject.org/techreports/icfp-censored-continent-2020-07-31.pdf
- Four-country study (Cameroon, Nigeria, Uganda, Zimbabwe, 2020):
  circumvention tools were shared locally via USB, Bluetooth or Xender
  when downloads were blocked, and SMS and chat groups spread the word.
  https://ntc.party/t/censored-continent-understanding-the-use-of-tools-during-internet-censorship-in-africa-cameroon-nigeria-uganda-and-zimbabwe-as-case-studies/722
- Zimbabwe, 15 to 17 January 2019: total termination under a warrant;
  citizens who had downloaded VPN settings before the cut stayed online,
  and activists pre-shared instructions. Sources:
  https://veritaszim.net/node/3397
  https://www.thezimbabwemail.com/technology-science/how-zimbabweans-stayed-online-when-government-shut-down-the-internet/
- Mozambique, Palma, March 2021: mobile signals were disrupted amid the
  attack and over 35,000 people were displaced to Pemba. No reputable
  source found documents a formal prolonged ordered shutdown specific
  to Cabo Delgado (see Unresolved). Source:
  https://www.hrw.org/news/2021/03/26/mozambique-protect-residents-fleeing-northern-town
- Zenzeleni, Mankosi, South Africa (normal-time evidence, not tested
  under shutdown): a cooperative-owned ISP since 2012 with a dozen
  solar-powered mesh nodes covering 30 km2, VoIP and analog phones, and
  about R25 per month uncapped WiFi vouchers at half the incumbent
  price. Sources:
  https://www.myza.co.za/press/how-a-rural-community-built-south-africas-first-isp-owned-and-run-by-a-cooperative-the-conversation/
  https://uwcdr2.piidigital.co.za/news-and-announcements/news/zenzeleni-project-wins-social-innovation-award-727
- Scale context: Access Now counted 77 shutdowns in 15 countries in
  2023, 17 incidents in 9 African countries.
  https://storage.googleapis.com/smt-media-prod/watchdog-research-access-now-shrinking-democracy-growing-violence-internet-shutdowns-in-2023.pdf

Honest Bluetooth flag: in the named 2019 to 2024 cases, reputable
reporting documents Bluetooth mainly for sharing circumvention tool
files (Tor study, 2020). FireChat mesh claims exist for Sudan 2019
before the 2023 war, a Kenya 2015 community pilot used FireChat, and
Uganda 2026 reporting describes bitchat use during a later cut. We must
not backdate any of these. Bluetooth mesh messaging at mass scale in
the named cases is unproven, so BlueChat needs pre-installation,
density, and honest expectations, plus the SMS and courier rungs below,
never Bluetooth alone.

## 3. Twelve first principles

1. Pre-position before the cut. Tools, settings and apps must already
   be on the phone (shared by USB, Bluetooth, Xender or SMS) because
   downloads fail once throttling starts. Evidence: Zimbabwe, Cameroon,
   Uganda, Tor study.
2. Graceful degradation ladder. Internet apps, then VPN on remaining
   data (platform blocks only), then SMS and voice on feature phones,
   then travel to connectivity, then shared satellite terminals, then
   human couriers and paper. Support every rung you can. Evidence:
   Senegal, Uganda 2021, Cameroon, Tigray, Sudan.
3. Delay-tolerant store-carry-forward. A persistent outbox, receipts
   and expiry tracking, delivery eventual not instant. Evidence:
   bitchat outbox, Briar Mailbox, Serval Rhizome, Tigray hand-delivered
   reports, Sudan bus letters.
4. Controlled flooding, never naive broadcast. TTL spend and expiry,
   duplicate suppression, and where the radio allows it jitter, fanout
   subsetting, split horizon or SNR-weighted suppression. Evidence:
   bitchat, Meshtastic.
5. Encounter-memory routing with gossip sync. Prefer live mesh, then a
   confirmed next hop, then flood. Neighbours advertise what they hold
   and whom they recently met. Evidence: Meshtastic next-hop learning,
   bitchat gossip and neighbour announces.
6. Human couriers with copy budgets. Spray-and-wait: a few sealed
   copies, carriers who cannot read them, the last copy kept for direct
   delivery. State which carrying model you implement (stranger-sealed
   couriers like bitchat, or contact-only sync like Briar); never
   conflate them. Evidence: bitchat couriers, Briar moving carriers,
   Sudan bus postmen.
7. Signed now, sealed when keys allow, presence minimised. Sign
   immutable fields and exclude mutable hop fields (bitchat excludes
   TTL). Add confidentiality only once recipient pubkeys are exchanged,
   and avoid persistent linkable presence IDs in announces. Evidence:
   bitchat crypto and its documented leak.
8. Fragment and compact for the constrained link. About 469-byte BLE
   fragments with reassembly caps; compact encodings for QR and SMS.
   Evidence: bitchat fragmentation. Our JSON envelope already measures
   about 464 to 484 bytes, at or over budget before fragment headers.
9. Local-first persistence. Identity, peers, outbox, inbox, seen-set
   and receipts survive restarts behind a storage adapter app. Evidence:
   bitchat persistent outbox and disk gossip, Serval and Briar DTN
   stores.
10. Offline payment promises settle online only. The mesh records the
    obligation, never proves payment; settlement is wallet-verified
    online. Evidence: Sudan Bankak transfers through shared access
    points, Zenzeleni local value economics, our till book rule.
11. Power independence and battery frugality. Assume grid and cell
    power can be absent for days to weeks: duty-cycled discovery with
    backoff, solar or shared terminals, paper fallback. Evidence:
    Zenzeleni solar nodes, Tigray and Sudan travel-to-power reality.
12. Transport realism. A browser cannot advertise (Web Bluetooth is
    central-only, Chromium-only, no iOS Safari); LoRa needs radios;
    closed SDKs need keys; abandoned apps die when needed most. Keep
    the core transport-agnostic and match each transport to its real
    hardware. Evidence: Web Bluetooth limit, Bridgefy, Meshtastic,
    Serval, FireChat.

## 4. Where each principle lands in Altradits (the loop map)

Status key: Done = integrated in the transport-agnostic core with tests.
Now = implementable in the core in this loop. Blocked = needs transport,
server endpoint, provider, or the undecided platform choice, named.

| # | Principle | Altradits surface | Status |
|---|---|---|---|
| 1 | Pre-position | Installable apps (kTown, Ndalashi, both wallets) and peer file sharing before any cut | Partly done: apps install today; peer-to-peer app sharing is transport work |
| 2 | Degradation ladder | Core internet suggestion in tracker; SMS/USSD rungs via priced provider later (till book) | Core suggestion done; gateway and SMS blocked on server and provider |
| 3 | Store-carry-forward | BlueChat core outbox, receipts, tracker | Done in core; physical movement blocked on transport |
| 4 | Controlled flooding | Core TTL spend, dedup cap 1000 | Done in core; radio jitter and fanout blocked on transport |
| 5 | Encounter routing | Core peers, summaries, pickCarriers, handOff | Done in core; radio gossip blocked on transport |
| 6 | Human couriers | Core spray-and-wait copies, heldFor ids-only handshake; rider routes in till book | Core semantics done; movement blocked on transport |
| 7 | Signed and sealed | Core Ed25519 over immutable fields, tamper test; labels never transmitted | Signed done; confidential sealing implementable once recipient keys exchange (next slice); rotating presence blocked on native BLE |
| 8 | Fragment and compact | Core fragmentation codec and compact BC1 encoding, sized for BLE, QR, SMS | Done in this loop (codec); fragment transport blocked on transport |
| 9 | Local-first persistence | Core storage adapter (identity, peers, outbox, inbox, seen, receipts) | Done in core, restart test in this loop; apps must supply durable adapters |
| 10 | Payment promises | Core typed promise envelopes; settlement online through Ye₿ente and Your keys, shop deni and lay-by records | Promise type done in this loop; settlement wiring is wallet-side online work |
| 11 | Power and battery | Core discovery backoff policy (exponential to a 5 minute cap) | Policy done in this loop; radio duty-cycling blocked on transport |
| 12 | Transport realism | Core transport-agnostic; page states transport arrives with till hardware | Done as design rule; native app versus Web Bluetooth choice still open with Stanley |

## Unresolved (carried forward, not asserted)

- Meshtastic MQTT and internet gateway claims were found only in search
  snippets, not fetch-verified on a primary page in this pass.
- Bridgefy exact hop-limit and TTL profile numbers were seen only in
  secondary summaries, not fetched from Bridgefy primary docs.
- bitchat whitepaper describes the iOS implementation; Android parity
  for courier and flood details was not separately fetch-verified.
- Serval current maintenance status beyond the 2016 release listing was
  not fetch-verified from a live project page.
- Mozambique Cabo Delgado: no reputable source found documents a formal
  government-ordered prolonged shutdown there, as distinct from
  conflict-caused destruction and later platform blocks.
- Bluetooth mesh messaging as primary mass communication during the
  named 2019 to 2024 shutdowns is NOT documented in reputable reporting
  checked, except tool file sharing, the Sudan 2019 claim, the Kenya
  2015 pilot, and Uganda 2026 bitchat reporting.
- Senegal: no verified evidence of SMS or USSD trees, community mesh,
  radio, or sneakernet at scale was found.
- Radio as a shutdown workaround has only indirect evidence in the
  named set; no verified community-radio-as-primary-network case.
- Zenzeleni solar mesh is verified as a normal-time community network,
  not tested under a government shutdown; device-level battery
  frugality evidence is not quantified.
- No app caller for the BlueChat core exists in the served pages yet;
  the audit scope did not examine every subtree for a transport.
- Recipient public-key distribution for confidential sealing is
  unspecified beyond the identity card payload.
- Web Bluetooth in a served page versus a native companion app remains
  undecided; duty-cycling, rotating presence and fragment transport
  hinge on that choice.
- Envelope size growth (hop trails, large bodies) needs the size cap
  and fragmentation discipline this loop adds.

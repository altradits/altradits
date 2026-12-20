# Why Wavelength, not Bark: a deep dive and a draft reply to Second

Date: 2026-12-20. Tracking issue: #837.
Question from Neil Woodfine (Second, makers of Bark): Ye₿ente went
with Wavelength instead of Bark. Why?

## Short answer

Both are Ark wallets. Both keep user keys on the user device. Both
let a user exit to the base chain without asking the operator.
The choice was not about custody. It came down to four things:

1. The stablecoin path. Ye₿ente must scale to Ethiopia, and that
   needs a dollar stablecoin rail inside the same wallet later.
   Wavelength's maker, Lightning Labs, has named Taproot Assets
   as that path. Bark's docs describe Bitcoin Ark payments only.
2. Fee fit. Ye₿ente caps total client cost at 1 percent. Bark
   charges 0.2 percent for Bitcoin-to-Lightning swaps and
   0.5 percent for Lightning-to-Bitcoin. The 0.5 percent side
   eats half the cap before any service fee. Wavelength's
   Lightning fee was quoted to us at 0.25 percent.
3. Shape of the app. Ye₿ente is a web wallet that friends open
   from a link. Wavelength ships a TypeScript web SDK with the
   wallet daemon compiled into the browser. That matched the
   app we already had.
4. The learning path. Lightning Labs gave hands-on guidance
   while we built on Signet. Our open source funding path
   (Btrust) rewards merged work in one focus area. Switching
   stacks mid build would have reset both.

Bark would have won one clear case: payments inside one Ark
circle, where Bark charges nothing on the same server. Section 7
says that plainly. This note is written for our own learning
first. The draft reply to Neil is in section 9.

## 1. The policy lens we judged both stacks by

Altradits direction Part 1 (docs/discovery-prompt.md) starts from
Satoshi's point of view. Money without trusted third parties is
the origin. Every product decision asks: does this remove trust
or add it? The same page binds us to layers over forks, honest
revenue from served users, and no custodial dead ends. A score
of 2 or below on trust, custody, or honesty kills an idea.

The whitepaper test is the same test in older words. A peer to
peer electronic cash system lets one party pay another directly,
without going through a financial institution. Trust is replaced
by cryptographic proof instead of a trusted third party. A
receiver must verify proof of work and the chain of signatures
for themselves. Nothing in Ye₿ente's design may ask a user in
Addis Ababa to trust Stanley's server with their coins.

Mapped onto wallet choices, the test becomes four questions:

- Can the user leave without permission? Both Bark and
  Wavelength answer yes. A VTXO holder can broadcast pre-signed
  exit transactions and reclaim base chain Bitcoin even if the
  Ark server is offline. That is the cryptographic exit the
  whitepaper spirit demands.
- Can the operator steal, or only delay? Neither operator can
  spend a user's VTXO. Both can delay service: rounds, refreshes,
  and Lightning swaps need operator cooperation. The honest
  label for Ark today is self custody with an operator liveness
  dependency. We teach it that way in Ye₿ente.
- Does the user hold keys today, or on a promised path? Both
  wallets hold keys this week, in a browser or on a device. No
  sign up, no approval queue at Altradits.
- Who earns, and is it shown before money moves? Ye₿ente shows
  rail fee plus service fee in sats before sending, inside a
  1 percent total cap. A stack whose fees cannot fit the cap
  fails the honesty line for our users, however good its code is.

One shared homework problem matters for teaching. VTXOs expire.
Bark's docs state a 28 day lifetime for refreshed VTXOs on
Second's server, one to three days for Lightning receives, and
a three day default for boarding VTXOs on mainnet. After expiry
the server sweeps the round and only server cooperation can
recover value. Wavelength's docs describe the same shape: a
sweep delay per batch, daemon driven refresh inside a free
refresh window, and a critical exit move on chain if the window
is missed. Self custody in Ark means the wallet must stay
online often enough to refresh. That is still a large step from
channel management. It is not the same as holding a plain UTXO
forever. New users must learn this. We say so in the wallet.

## 2. What running our own node actually cost us

Neil's own email named the symptom: liquidity issues, because
the solution was getting popular. Our record is longer than
that one line.

- Inbound and outbound capacity. A merchant receive node needs
  inbound capacity before the first customer arrives. A payout
  side that turns sats into M-Pesa needs outbound capacity and
  a float. Both sides lock capital in channels. Popularity
  makes it worse, not better: busy shops drain one direction
  and the node must rebalance or pay for liquidity again.
- Liveness. Our server log in December 2026 carried repeated
  Lightning checks failing because the node endpoint was
  offline. When the endpoint is down, payments, monitoring,
  and support stop together. A volunteer run node is a single
  point of failure with a power bill.
- Custody creep. To receive for merchants and pay out M-Pesa,
  Altradits would hold other people's money in flight. That
  breaks our own rule: no custodial dead ends. Every step
  toward scale added trust in Stanley's server, the exact
  direction the whitepaper test forbids.
- Ops attention. December 2026 gave us a full deploy outage
  from a stale script and a stuck cron pile up. Nobody was
  hacked. The site still went down. A wallet that must never
  lose user funds cannot depend on one tired operator keeping
  a node, a tunnel, and a deploy script alive at once.

The lesson we took: the wallet problem was never only fees.
It was that a node run by a small team becomes a custodian by
accident, then a bottleneck by success. Neil's Barkd pitch
answered the bottleneck. It did not answer the custody
question. Our policy forbids the custody answer at any speed.

## 3. Bark, as its own docs describe it

Credit first. Bark is a serious answer to the node problem.

- Bark is Second's implementation of the Ark protocol on
  Bitcoin: a wallet app, a wallet daemon called Barkd, and
  libraries. The wallet app is MIT licensed and built as a
  reference implementation.
- The user wallet keeps keys on the user's own device. Barkd
  holds keys locally and connects to Second's Ark server,
  which coordinates rounds and handles Lightning connectivity.
- One balance spends over Ark, Lightning, and on chain. Ark
  to Ark sends on the same server carry no fee. That is a real
  advantage inside a closed circle.
- Lightning swaps on mainnet are quoted at 0.2 percent for
  Bitcoin to Lightning and 0.5 percent for Lightning to
  Bitcoin, with a 20 sat minimum fee on small Lightning
  payouts. Miner fees sit on top for boarding and payouts.
- Emergency exit moves the balance back on chain without
  server cooperation. The wallet app pays exit fees from the
  confirmed on chain balance. A user needs that on chain
  balance for the exit to work.
- A web binding exists: a TypeScript SDK that runs in the
  browser through WebAssembly, with state in IndexedDB. It
  needs HTTPS or localhost, Web Locks, and a bundler that can
  emit a wasm asset. A Kotlin binding exists for Android.
- Barkd on a server exposes a local REST API, sold for
  self hosted node platforms, webshops, exchanges, and payment
  processors. That is the merchant side Neil proposed for
  Altradits receiving on behalf of shops.

Known limits from the same docs. VTXO lifetimes are short
(section 1). Ark native free payments only work inside one
Ark server. Refresh must happen before expiry, and after
expiry recovery needs the server. The docs checked for this
note describe Bitcoin only. No Taproot Assets or stablecoin
path was found in Second's docs indexes read on 2026-12-20.

## 4. Wavelength, as its own docs describe it

- Wavelength is Lightning Labs' Ark system: a daemon plus
  web, React Native, and native SDKs. The web SDK compiles
  the wallet daemon into the browser (WebAssembly, usually in
  a worker). The app talks to a local daemon through a typed
  client. Keys stay on the user device. No wallet server is
  run for the user.
- Lightning payments are swaps, not channel payments. To
  receive over Lightning, a swap server funds a matching
  virtual HTLC on Ark locked to the same payment hash. To
  send, the wallet funds the virtual HTLC and the swap server
  pays the invoice. No inbound capacity to pre-fund. Swap
  server liquidity and operator liveness still decide speed.
- The fee quoted to us by Lightning Labs in December 2026 was
  0.25 percent on Wavelength transactions, paid by the user.
  Launch reporting in October 2026 put the same 0.25 percent
  on Lightning payments in both directions, plus routing
  fees. Miner fees for boarding and on chain sends sit on top.
- VTXO refresh is daemon driven. Automatic refreshes happen
  inside an advertised free refresh window and never pay a
  fee. If no usable window exists, critical exit handling
  moves funds on chain instead of stranding them.
- The same daemon runs from a command line (waved and
  wavecli) over gRPC and REST. That is how we proved two
  Signet wallets and a bridge locally at zero cost before
  any mainnet money moved.
- Wavelength opened to the public on Bitcoin mainnet on
  2026-10-23 after a July 2026 alpha, per launch reporting.
  Stablecoin support through Taproot Assets is planned and
  has no date. Hannah Rosenberg at Lightning Labs confirmed
  the same in our December 2026 call. We gate Ye₿ente's
  stablecoin stage (v0.6) on that support being production
  ready and proven. Planned is not shipped. We teach it
  that way too.

## 5. Side by side

| Line | Bark (Second) | Wavelength (Lightning Labs) |
|---|---|---|
| Layer | Ark on Bitcoin | Ark on Bitcoin |
| Keys | User device, Barkd or SDK | User device, embedded daemon |
| Exit without operator | Emergency exit to chain | Cooperative leave, unilateral exit |
| Lightning model | Swap through Ark server gateway | Swap server plus vHTLC |
| Ark to Ark same server | Free | Not the headline path |
| Bitcoin to Lightning fee | 0.2 percent plus miner fee | 0.25 percent quoted, plus routing |
| Lightning to Bitcoin fee | 0.5 percent plus miner fee | 0.25 percent quoted, plus routing |
| Web app path | WASM SDK, IndexedDB state | Web SDK, daemon in browser |
| Server daemon path | Barkd REST API | waved gRPC, REST, CLI |
| VTXO lifetime pressure | 28 day refresh, 1 to 3 day Lightning receive, 3 day board default | Batch sweep delay, daemon refresh in free window |
| Stablecoin path in docs | None found | Taproot Assets planned, no date |
| Mainnet status in docs | Mainnet wallet and server docs live | Public mainnet since 2026-10-23 per reporting |

Read the fee rows with care. Bark's 0.2 percent beats 0.25
percent in one direction. Bark's 0.5 percent loses badly in
the other. Ye₿ente users mostly receive value from abroad
and send it out again. Both directions happen every week.
A 1 percent cap must survive the worse direction.

## 6. The four decisive factors, in our own words

### 6.1 Ethiopia needs a stablecoin rail, and only one stack names one

Our Ethiopia ramp research (altradits/yebente docs, December
2026) found no authorized retail route to turn birr into
Bitcoin. The National Bank of Ethiopia's February 2026 notice
prohibits birr paired peer trading without express
authorization. July 2026 analyses report the same scope for
virtual asset transfers and exchange. Global exchange birr
peer markets closed in May 2026.

So the honest near term circle earns and spends in sats
inside itself, and a sponsor abroad can fund sats where that
is lawful. That shrinks the ramp problem. It does not remove
it. Rent, tax, and suppliers still need birr. A dollar
stablecoin inside the same wallet is the bridge we actually
want next: members can think in a stable unit, receive value,
and settle with the circle without learning a second wallet.

Lightning Labs has said stablecoin support will come through
Taproot Assets on Wavelength. That promise is unproven and
undated. Bark's docs make no such promise. For a wallet whose
second market is Ethiopia, a named stablecoin path in the
same stack outweighed a cheaper fee in one direction. We
would rather wait for a gated v0.6 stage than migrate users
between wallets when the stablecoin arrives.

### 6.2 The 1 percent cap is a product promise, not a slogan

Ye₿ente shows the total cost in sats before sending. Rail fee
plus our service fee must stay at or under 1 percent on
wallet network sends. At 0.25 percent rail cost we can charge
a 0.25 percent pilot service fee and still sit at half the
cap. At Bark's 0.5 percent Lightning to Bitcoin rate, half
the cap is gone before we earn a sat. We could still fit.
We would earn less, or charge users more. Neither matches
the promise that technology in Ye₿ente makes transactions
cheaper than elsewhere.

### 6.3 A link is the install

The Ethiopia circle tests Ye₿ente from a browser link. No
app store approval, no hardware wallet, no home server. The
Wavelength web SDK put a self custodial wallet behind that
link with off the shelf TypeScript packages. Bark's web SDK
could have done a similar job. Honesty requires saying the
gap here was narrow. The wider gap was the command line
daemon and the Signet proof path, which let us learn and
test two wallets locally before spending anything. A builder
with no budget learns fastest on the stack that tests free.

### 6.4 Mentorship and the Btrust path decided the tie

In December 2026 Hannah Rosenberg at Lightning Labs walked
us through Wavelength: fees, exit rights, what is live and
what is planned, and where her team would not give legal
advice. That support is on the record in our Ye₿ente repo.
Btrust sponsors BitDevs Kisumu, where Stanley learns. Btrust
funds Bitcoin open source developers in the Global Majority.
Its Starter Grant asks for five merged code pull requests in
one specific project, reviews of others' work, and two mentor
or contributor endorsements (docs/builder-path.md, sourced
from Btrust pages). Our Builder Path keeps LND as the focus
project for the same reason. Depth in one ecosystem compounds.
Starting over on a second Ark stack in the same month would
have split the proof of work in half. For builders in our
position, mentor access and one deep focus project are not
soft factors. They are the funding path.

## 7. Where Bark would have won

Honest counterfactuals, for our learning and for Second.

- A closed Ark circle. If every Dunga Beach shop and customer
  held value on Second's Ark server, Bark-to-Bark payments at
  zero fee would beat every swap fee in this note. Our circle
  does not start closed. Travellers pay from any Lightning
  wallet, diaspora sponsors pay from abroad, and exits go to
  M-Pesa corridors. Open Lightning reach mattered more than
  free closed loop payments on day one.
- A merchant server. Barkd on our server, receiving Lightning
  for shops and settling onward, is a strong design for a
  payment processor. We declined it for Ye₿ente because the
  processor holds merchant funds in flight. That is the
  custody line our policy draws. A licensed processor with a
  float and a compliance team could draw it elsewhere. We
  are not that team.
- One direction fees. Bitcoin to Lightning at 0.2 percent
  beats Wavelength's quoted 0.25 percent. If our traffic ran
  mostly that way, the fee argument would flip.

## 8. What this means for the Dunga Beach circle

On 2027-01-24 we launch a small circular economy at Dunga
Beach in Kisumu: earn sats, spend sats, repeat. The wallet
choice must serve three jobs at once. A shopkeeper must
receive from any wallet without a channel. A customer must
hold their own keys and exit without Stanley. A builder in
Addis Ababa must test from a link, at zero cost, before any
mainnet design is trusted.

Wavelength serves all three today, with two honest debts.
First, VTXO expiry homework is real, and our UI must teach
refresh and exit without scaring anyone. Second, the
stablecoin stage is gated and undated. Until it lands, the
Ethiopia circle runs on sats inside the circle plus sponsor
funding from lawful jurisdictions. We will not dress that up
as a birr ramp. Birr conversion waits for an authorized door
and written Ethiopian counsel advice, per our ramp research.

If Taproot Assets support on Wavelength stalls, or if Second
ships a stablecoin path and a Lightning-to-Bitcoin fee near
0.25 percent, this decision should be re-opened. Decisions
made under Part 1 are re-scored when evidence changes. That
is the loop working as designed.

## 9. Draft reply to Neil (Stanley sends this himself)

Subject: Re: Why Wavelength for Ye₿ente

Hi Neil,

Thank you for the primer in December, and for asking this
directly. You were right about our node. Liquidity was the
symptom. The cause was that success made us a custodian by
accident: receiving for shops and paying out M-Pesa meant
holding other people's money in flight, locking capital on
both sides of channels, and keeping one small server alive
for every payment. Your Barkd design answers the bottleneck
well. It does not answer the custody question, and our rules
(money without middlemen; earn honestly or stop) forbid the
custodial answer at any speed.

On custody alone, Bark and Wavelength tie. Both keep keys
on the user device. Both give a unilateral exit to the base
chain. That is the whitepaper test we use, and both pass.

Four things decided it for Ye₿ente:

1. Stablecoin path. Our second market is a private circle
   in Ethiopia. Ethiopia has no authorized retail birr to
   Bitcoin route today, so the circle needs a dollar
   stablecoin inside the same wallet next. Lightning Labs
   has named Taproot Assets as that path on Wavelength.
   It is planned, not shipped, and we gate our build on
   it proving production ready. I found no stablecoin
   path in Bark's docs. For us, a named door later beat a
   cheaper fee today.

2. Fee fit. We cap total client cost at 1 percent, shown
   in sats before sending. Your docs quote 0.2 percent
   Bitcoin to Lightning and 0.5 percent Lightning to
   Bitcoin. The 0.5 percent side leaves half our cap
   before we earn anything. Wavelength quoted us 0.25
   percent, which fits our model. Our users receive from
   abroad and send out again, so both directions matter
   every week.

3. A link is the install. The circle tests from a browser
   link. Wavelength's web SDK put a self custodial daemon
   in the browser with TypeScript packages, and its command
   line daemon let us prove two Signet wallets at zero cost
   before touching mainnet. Bark's web binding could do
   much of this too. This gap was narrow, and I will not
   pretend otherwise.

4. Mentorship and one focus project. Lightning Labs (Hannah
   Rosenberg) walked us through fees, exit rights, and what
   is still planned, hands on, in December. I learn at
   BitDevs Kisumu, sponsored by Btrust, which funds Bitcoin
   developers in the Global Majority and rewards merged
   work in one focus project. Depth in one ecosystem was
   the funding path. Splitting month one across two Ark
   stacks would have halved that proof.

Where you win, plainly: free Ark to Ark payments on one
server. If our Dunga Beach circle (launching 24 January
2027) ever runs closed loop on one Ark server, zero fee
payments beat every swap fee here. Today our circle is open
by design. Travellers pay from any Lightning wallet,
sponsors fund from abroad, and exits leave to M-Pesa. Open
reach had to come first.

Two questions back, genuinely useful for builders like me.
Is there a stablecoin or Taproot Assets roadmap for Bark,
even a rough one? And is the 0.5 percent Lightning to
Bitcoin rate fixed, or does volume or lifetime change it?
Inside a 1 percent total cap, that one number decides
whole wallet business models in Africa.

Thank you again for the December primer. It sharpened the
choice, even where we landed elsewhere. I am building in
public, and I would value your corrections.

Warm regards,
Stanley Thuita
Altradits, Kisumu

## 10. Questions worth asking Second (learning log)

- Stablecoin roadmap: any Taproot Assets or dollar asset
  plan, dated or not?
- Fee shape: does the 0.5 percent Lightning to Bitcoin rate
  ever come down with volume, lifetime, or Ark native
  settlement?
- Multi server Ark: can value move between Ark servers
  without a Lightning swap fee today?
- Exit funding: emergency exit needs an on chain balance
  for fees. How do you teach a first time user with only
  VTXOs to fund that exit?
- Expiry defaults: Lightning receives at 1 to 3 days is
  tight for users who open a wallet weekly. Any plan to
  lengthen receive lifetimes?
- Processor custody: for Barkd merchants settling funds,
  what pattern do you recommend so the processor never
  holds the keys end to end?

## 11. Cost of implementation: the three paths compared

Three paths were real options in December 2026. Path A is
what Ye₿ente was before: our own LND node, a custodial
wallet on our server, and Tando for M-Pesa payout. Path B
is Bark, user side SDK or WASM, plus Barkd on a server for
the merchant side. Path C is Wavelength, the path taken.
Figures below come from the sources in the Sources list
and from our own Signet records in altradits/yebente
(docs/ethiopia-ramp.md cost table). Where nobody published
a number, the cell says unknown. Unknown is a cost too:
it must be budgeted as risk.

| Cost line | A. Own node (old) | B. Bark | C. Wavelength |
|---|---|---|---|
| Testnet start | Node setup time, test channels | Free Signet faucet | Free Signet faucet |
| Mainnet pilot capital | Channel opens both directions, locked for months | Onboard amount you choose, board miner fee on top | Up to 300,000 sats reported account cap |
| Capital lockup | Inbound plus outbound channels, rebalancing needs top ups | None in channels, VTXO value sits in Ark | None in channels, swap server provides Lightning side |
| User fee BTC to Lightning | Routing fee, varies by route | 0.2 percent plus boarding miner fee | 0.25 percent quoted, plus routing |
| User fee Lightning to Bitcoin | Routing fee plus Tando spread, unknown | 0.5 percent plus payout miner fee | 0.25 percent quoted, plus routing |
| Ark native payment | Not available | Free on same server | Swap based, not free |
| Small payment floor | Routing minimums vary | 20 sat minimum on small Lightning payouts | Percentage fee, floors later |
| On chain receive cost | Miner fee only | Boarding miner fee out of received amount | 221 sats observed on 50,000 sats, about 0.44 percent |
| On chain send cost | Miner fee | Miner fee plus service lines in quote | 259 to 313 sats mining fee observed |
| Emergency exit cost | Force close penalties and fees | Exit fees paid from on chain balance, user must hold one | 31,218 to 62,938 sats funding in observed plans |
| Server to run | Full LND node, tunnel or VPS, backups, watchtower | None for SDK users, Barkd daemon for merchant side | None for wallet users, waved only for local proof |
| Recurring ops time | Highest: channels, rebalancing, liquidity, uptime | Wallet refresh automatic, server daemon care if self hosted | Refresh automatic in app, no server |
| Downtime failure | Node down means payments stop, our log shows this | Server down blocks refresh and swaps, keys still exit | Operator or swap server down delays swaps, keys still exit |
| Custody risk | Altradits holds user funds in flight | User holds keys, processor side would hold merchant funds | User holds keys |
| Learning cost for Stanley | Already paid in LND, deepest ops load | New stack, new docs, no mentor channel named | New stack, mentor channel open, LND ecosystem adjacent |
| Birr or M-Pesa exit | Tando built in, spread unpublished in our records | Separate corridor layer still needed | Separate corridor layer still needed |
| Stablecoin later | None | None found in docs | Taproot Assets planned, undated |

How to read the pilot capital row. Path A asks for the
most money locked before the first customer pays, and the
lockup lasts as long as the channels live. That capital
earns nothing and can strand in force closes. Path B asks
for whatever the user boards, plus a miner fee, plus a
small on chain balance kept for exit fees. Path C asks for
a boarding deposit sized to the pilot. At launch reporting
the account cap was 300,000 sats, which also sizes the
float question Stanley asked in December 2026: buying that
many sats on mainnet costs real money once, and the wallet
must not spend the float until the full pilot amount has
landed. Signet testing cost none of this. Every Signet
figure above was repeated at zero mainnet cost.

How to read the ops row. Path A's recurring time is the
hidden price. Channels drain toward busy shops. Someone
must rebalance, watch uptime, rotate backups, and answer
for a down node at night. That someone was Stanley. Paths
B and C move channel work to the operator and swap server.
The wallet still needs refresh before VTXO expiry, but the
apps automate it. The remaining ops burden is teaching
users that one habit.

Sensitivity note. If Bark dropped Lightning to Bitcoin
to 0.25 percent and published a stablecoin path, Path B
would beat Path C on fees and tie on custody. If
Wavelength's Taproot Assets stage stalls past 2027, Path
C's main advantage expires and this table must be re-run.
Costs are evidence. Evidence moves.

## 12. The same costs in KSh, neutral pilot scenario

This section prices sections 3 to 6 in Kenya shillings.
It takes no side. Assumptions are stated first so any
reader can re-run the maths with different inputs.

Scenario assumptions:

- Exchange snapshot, 2026-12-20: Bitcoin at KSh
  6,050,221 (CoinGecko simple price, corroborated by
  Kraken at $46,387). One sat is about KSh 0.06.
  Implied USD rate is about KSh 130.4 per dollar.
- Volume scenario: 10 million sats move per month in
  total, split evenly between the two directions. That
  is about KSh 605,022 of value moving monthly. It is a
  small pilot, not a forecast.
- Hosting baseline: a CX22 class VPS at $4.60 per month
  (reported 2026-12-19), about KSh 600 per month. A home
  device replaces that bill with electricity and time,
  unpriced here.
- Time is priced illustratively at KSh 1,000 per hour,
  labelled as an assumption. Hours are planning estimates
  from our own ops record, not vendor quotes.
- Miner fees move with the feerate. Worked examples use
  our observed Signet figures and say so.

Setup cost, cash spent separate from capital locked:

| Setup line | A. Own node | B. Bark | C. Wavelength |
|---|---|---|---|
| Hosting, first month | KSh 600 | KSh 0 users, KSh 600 merchant Barkd | KSh 0 |
| Channel or board miner fees | About KSh 103 per channel open at 1,700 sats illustrative | Boarding miner fee, feerate dependent | KSh 13 observed per 50,000 sat board |
| Capital locked, recoverable | 1M sats in channels, KSh 60,502 | 50k sats exit float per wallet, KSh 3,025 | Up to 300k sats pilot float, KSh 18,151 |
| M-Pesa float | Needed, amount unknown | Separate corridor, unknown | Separate corridor, unknown |
| Setup time, estimate | 10 to 20 hours | 2 to 5 hours | 2 to 5 hours |

Locked capital is not spent. It is bought, held, and
exposed to price moves and failure modes. Counting it as
a setup cost without the word locked would mislead.

Running cost per month at the scenario volume:

| Running line | A. Own node | B. Bark | C. Wavelength |
|---|---|---|---|
| Hosting cash | KSh 600 | KSh 0, or 600 with Barkd | KSh 0 |
| User fees on 10M sats | Routing percent unknown, formula only | KSh 2,118 open Lightning, KSh 0 Ark closed loop | KSh 1,513 |
| Operator time, estimate | 4 to 10 hours, KSh 4,000 to 10,000 illustrative | 1 to 2 hours, KSh 1,000 to 2,000 | 1 to 2 hours, KSh 1,000 to 2,000 |
| Exit funding exposure | Force close risk on channel capital | On chain balance must cover exit fees | KSh 1,889 to 3,808 observed per exit plan |

User fee maths, shown so it can be checked. Bark: 0.2
percent of 5M sats is 10,000 sats, 0.5 percent of 5M is
25,000 sats, total 35,000 sats, about KSh 2,118.
Wavelength: 0.25 percent of 10M sats is 25,000 sats,
about KSh 1,513. Path A publishes no fixed percent in
our records, so no honest total exists. Anyone quoting
one must name the routes and the Tando spread first.

How cost enters the decision, neutrally:

- On setup and running cash alone, Path A is the most
  expensive and the most time hungry. It survives only
  if the value of the existing node, the existing LND
  skill, and built in M-Pesa payout are counted. Those
  are real values. Put them in the open when claimed.
- Between Bark and Wavelength, cost picks a winner only
  after circle openness is known. Closed Ark loop: Bark
  wins, KSh 0 against KSh 1,513 at scenario volume. Open
  Lightning both directions: Wavelength wins by about
  KSh 605 per month at scenario volume, before miner
  fees. At ten times the volume, multiply the gap by ten.
- Cost alone therefore shortlists Bark and Wavelength
  and eliminates neither. Sections 6.1 and 6.4, the
  stablecoin path and the mentorship and Btrust focus
  argument, are what separate them for Ye₿ente. A reader
  who weights cost above all else should pick by circle
  openness and say so. That is a defensible decision.
  It is not the decision recorded here.

## Sources

- Altradits direction and discovery prompt, Part 1 and
  Phase 5 scoring: docs/discovery-prompt.md in this repo.
- Brand line and faces: docs/brand.md in this repo.
- Btrust Starter Grant bar and Builder Path focus project:
  docs/builder-path.md in this repo, sourced there from
  btrust.tech and btrust.homerun.co listings.
- Bark intro and VTXO model: https://second.tech/docs/learn/intro
- Bark VTXO lifetime, expiry sweep, 28 day refresh life,
  1 to 3 day Lightning receive life, 3 day board default:
  https://second.tech/docs/learn/lifetime.md
- Bark wallet, same server free Ark payments, emergency
  exit, on chain balance pays exit fees:
  https://second.tech/docs/bark-wallet
- Bark fees on mainnet, 0.2 percent and 0.5 percent swap
  fees, 20 sat minimum, miner fees:
  https://second.tech/docs/swaptopia/fees-and-limits
- Barkd server daemon and REST API:
  https://second.tech/docs/barkd
- Bark web SDK, WASM in browser, IndexedDB, HTTPS and Web
  Locks needs: https://second.tech/docs/bark-sdk/wasm
- Wavelength web SDK, embedded daemon, typed client:
  https://wavelength.lightning.engineering/introduction/what-is-wavelength-sdk/
- Wavelength Lightning payments as swaps, vHTLC flow, swap
  server liquidity note:
  https://wavelength.lightning.engineering/concepts/lightning-payments-are-swaps/
- Wavelength VTXO sweep delay, free refresh window,
  critical exit handling:
  https://wavelength.lightning.engineering/concepts/balances-and-vtxos/
- Wavelength mainnet launch date, 0.25 percent Lightning
  fee reporting, stablecoin planned via Taproot Assets:
  https://cryptobriefing.com/lightning-labs-wavelength-vtxos-taproot-assets/
  and launch coverage of 2026-10-23 in search results read
  2026-12-20. Fee also quoted directly in the December
  2026 Lightning Labs call notes held in altradits/yebente.
- Ethiopia ramp constraints, NBE notices, closed peer
  markets, sats circle options: altradits/yebente
  docs/ethiopia-ramp.md (research note, December 2026).
- Neil Woodfine email, second.tech, 2026-12-15 (held by
  Stanley, quoted with his words used in sections 2 and 7).
- Bitcoin price in KSh, 2026-12-20 snapshot: CoinGecko
  simple price API (KES 6,050,221), corroborated by
  Kraken public ticker XBTUSD ($46,387):
  https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,kes
- VPS baseline price, Hetzner CX22 class at $4.60 per
  month, checked 2026-12-19:
  https://stackrates.ai/blog/best-vps-unmetered-bandwidth/



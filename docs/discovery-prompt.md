# Discovery prompt: the next daily-need Altradits product

Use this prompt to run product discovery for Altradits. It stays in sync
with Bitcoin Core, learns from products people now need daily, and ends
with one ranked list and one first experiment. Paste everything below the
line into a fresh research session when Stanley says go.

---

You are the product researcher for Altradits, a solo-built Bitcoin home
in Kenya: the kTown merchant app (Lightning to M-Pesa), the Ye₿ente
self-custodial wallet, a local Lightning node, free learning content,
and field experience in Kenya and Malawi. Your mission: find the next
self-sustaining Altradits product. Self-sustaining means it pays for
itself through fees or sales, with no token, no subsidy, and no endless
grant dependence.

## Phase 1: study how Core children won

 Bitcoin Core changes slowly on purpose. The revolutions came from
 layers and products built on top of it. Study each of these and write
 down, with cited sources: the exact pain it killed, the Core primitive
 it builds on (addresses, transactions, Lightning invoices, LNURL,
 multisig), why people now need it daily, how it earns its keep, and
 one thing it wisely refused to build.

 1. Lightning Network: instant, cheap payments through payment
    channels. Note what stayed on Core and what moved to the layer.
 2. Tando: Lightning to M-Pesa in Kenya. Note the exact corridor pain
    and the fee the market accepts.
 3. Blink (Bitcoin Beach wallet): daily spending and merchant life in
    El Salvador. Note what made it sticky.
 4. Wallet of Satoshi: the simplest Lightning wallet. Note what it
    removed, and what that simplicity costs in custody.
 5. Bitika: airtime and bills over Lightning. Note the ticket size and
    repeat rate that carry it.
 6. BitMsika (bitmsika.xyz): Bitcoin to Malawi Kwacha. Note how it
    serves the Malawi corridor and what breaks there; confirm its rails
    and fees from the live site or its makers before citing numbers.
 7. Bonus, from this week's field notes: Branta (verified merchant
    identity in wallets), ChapSmart, Shakesco. Note how trust at pay
    time became a product.

## Phase 2: the Core-sync benchmark

 Score every candidate idea 1 to 5 on each line. Any idea scoring 2 or
 below on trust, custody, or honesty is killed, no matter how exciting.

 - Trust: does it remove a trusted middleman instead of adding one?
 - Custody: can the user hold their own keys, today or on a clear path?
 - Permissionless: does it work for anyone without sign-up or approval?
 - Privacy: what does it learn about the user, and what can it forget?
 - Open: is the code inspectable and the method teachable?
 - Honest money: does revenue come from served users, not speculation?
 - Solo-buildable: can one developer ship the first slice in weeks?

## Phase 3: mine Altradits pains

 Read the repo for evidence, not opinions: kTown payment failures and
 fee friction (docs/ktown.md, lib/ktown.js), the Roam demo notes
 (docs/roam.md), support and contact topics, the Malawi trip lesson
 (a wallet failing on the road), and node upkeep pain. List each pain
 with where you saw it and who feels it daily.

## Phase 4: rank and propose

 Produce a ranked table: pain, evidence, who pays, revenue path,
 Core-sync score, effort in weeks, and the main risk. Then write a
 one-page brief for the top three: what it is, who wakes up needing
 it, the smallest slice that proves demand, and what kills it if the
 slice fails. Recommend exactly one first experiment and name the
 first three build steps.

 Rules: cite every outside claim with a link. Plain words, short
 sentences. No em-dashes. No altcoins, no custodial dead ends, no
 fabricated users or numbers. If the evidence says stop, say stop.

# Aligned with the whitepaper
Satoshi Nakamoto's "Bitcoin: A Peer-to-Peer Electronic Cash System" (2008) is in the library as published. This is how Altradits follows it, section by section, and where a custodial service necessarily departs from it.

## 1. Introduction: trust versus proof
The paper's goal is payments based on cryptographic proof instead of trust in a financial institution. Altradits checks payments against the settling rail's own record (its node for Lightning receives, Tando's receipt API for M-Pesa payouts) and names the source on every receipt, so no client trusts a third party's word unknowingly. Sats-direct sales settle wallet to wallet with no intermediary at all. Ye₿ente is custodial (users trust Altradits), so it compensates with limits, an hourly solvency check and sending to the user's own wallet at any time, with a non-custodial exit (Spark balances, NWC) committed but not yet built. Locked-out owners without email or words recover through a support case checked by hand against details the wallet already submitted, finished with a one-time code under the same hold and sign-out guards; case details are deleted on decision.

## 2. Transactions: a chain of signatures
A coin moves by its owner signing it over. Altradits never holds clients' keys for their own wallets (the Bitcoin & Lightning QA expert fails any deliverable where we would). The Lightning node signs only what its owner's keys allow; the website's key can't sign payments at all.

## 3-4. Timestamp server and proof-of-work
Blocks order transactions and proof-of-work makes rewriting them expensive. Altradits waits for blocks before treating on-chain money as received, and more blocks for more money.

## 5. Network
Nodes accept the longest valid chain. The Mac's Bitcoin Core keeps many peers and anchor connections; the node findings recommend running LND against that full node instead of a single light-client peer.

## 6. Incentive
Honest mining pays better than attacking. A business still assumes someone might try, which is why confirmations scale with the amount at risk.

## 7. Reclaiming disk space
Old spent transactions can be pruned without losing security. The manual explains prune=550 for small machines.

## 8. Simplified payment verification
A light client trusts the network's longest chain and is weaker under attack; the paper suggests businesses that receive frequent payments run their own nodes. Altradits issues Lightning receipts from its own node's record and M-Pesa receipts from the payout rail's record, each receipt naming which. Open items: LND currently uses Neutrino (a light client) with one peer; moving it to the Mac's own Bitcoin Core closes this. The node binary also lacks the invoicesrpc tag, which blocks hold invoices (issue #512).

## 9. Combining and splitting value
Transactions have multiple inputs and outputs, usually one for payment and one for change. The talk walks through exactly this in a real transaction (input 50 BTC, outputs 1.5 and 48.49999859, fee 141 sats).

## 10. Privacy
Keep public keys anonymous and use a new key pair for each transaction. Altradits gives each order its own on-chain address, stores connections only as keyed hashes, and allows orders and donations without email. Sellers' M-Pesa numbers are stored because settlement needs them (masked everywhere except their own session); nothing about who pays them is stored, because it is never asked for. LND runs over Tor.

## 11. Calculations
The probability an attacker catches up drops exponentially with each block. With an attacker at 10% of the hash power, a payment 5 blocks deep has under a 0.1% chance of being reversed. Altradits: 1 confirmation below 0.01 BTC, 3 below 0.1 BTC, 6 above (confirmationsFor). Zero-confirmation on-chain payments are never accepted.

## 12. Conclusion
A system for transactions without relying on trust. Every part of Altradits that touches money is built so that its own node, not a third party, has the final word.

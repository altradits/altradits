# Lender data product: spec (16 Dec 2026)

#744: Zanifu-like inventory lenders query seller-consented proven
sales to price stock advances. Altradits never lends and never
holds lending float. The shop pays small SaaS for the till; the
lender pays per approved advance for trusted sales data.

## Consent flow

Live design (the sandbox demonstrates it with fixture tokens): the
seller opts in on kTown, per lender, per window. Each grant mints
a consent token the lender must present with every query. No
token, no data. The seller revokes on kTown; revocation takes
effect at once. Consent grants and revocations are logged with the
payment records, never deleted.

## Endpoint contract

Sandbox now: `GET /api/lenders/sandbox/sales` (spec version 1).
Live later keeps the same shape under `/api/lenders/v1/sales`.

Request: `seller` (kTown merchant id, live; fixture id, sandbox),
`consent` (the grant token), `days` (1 to 90, default 30).
Authorization: `Bearer` test key, sandbox; lender API key, live.

Response: seller id, currency, window days, `sales` (count plus
total KES over completed entries in the window), and `entries`
(ref, kesReceived, sats, status, at, confirmedAt). Completed
entries only. No phone numbers, no PINs, no sessions.

Errors: 501 sandbox off, 401 bad key, 404 unknown seller, 403 no
consent, 429 over the caps (100 an hour per connection, 1000 an
hour site-wide).

## Pricing

Per approved advance, commercial terms in the lender conversation.
Out of code scope: the API meters queries per lender key so usage
is billable later.

## Privacy

Aggregates plus consented windows only. Phones stay in kTown.
Lenders see the sellers that consented to them, nothing else.
Sandbox fixtures are fake sellers; live merchant ids answer 404
there, pinned by test.

## Acceptance mapping

Reviewed spec: this doc, reviewed on the PR. Sandbox endpoint:
`api/lenders.js` plus `test/lenders.test.mjs`. One conversation
logged: the follow-up, with Stanley.

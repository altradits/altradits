# Second payout rail: evaluation (16 Dec 2026)

#743 asked for Telebirr host vs Minmo agent API vs Airtel direct,
judged on docs, sandbox, fees, and approval path. Winner: Airtel
direct, first corridor Tanzania. Evidence below; every public claim
carries its source.

## Telebirr (Ethiopia)

Docs: Ethio Telecom runs a developer portal
(developer.ethiotelecom.et) with a test gateway, plus C2B web
checkout and in-app SDK guides. The published surface is
collections (customer pays merchant), not disbursements (we pay
phones). No payout API evidenced.

Approval: needs a registered Ethiopian business (trade licence,
TIN), a Telebirr merchant account, and team approval. Heavy for a
Kisumu solo builder, and gated by the central bank stance noted in
docs/roam.md.

Verdict: out. Wrong direction plus heaviest approval.

## Minmo agent API

Docs: public SDK and OpenAPI documents (docs.minmo.to), agent and
escrow workflows included. Real developer surface.

Approval: needs Minmo's documented consent for agent use, plus a
signed escrow policy, because agent escrow is custody. That is the
roam.md non-goal: no live escrow before its policy is signed.

Verdict: out for now. Consent-gated plus custody.

## Airtel direct (Tanzania first)

Docs: public developer portal (developers.airtel.africa) with
OAuth2, per-country apps, and disbursement plus collection APIs.
UAT sandbox at openapiuat.airtel.africa, production at
openapi.airtel.africa. Self-serve to sandbox; production migration
follows the portal process.

Fees: per-transaction operator fees, covered by the sender quote;
the exact schedule comes from the portal at enablement. Our cut
rides AIRTEL_TZ_FEE_PERCENT, quoted at send time.

Approval: a portal account and a UAT app, no business licence to
start probing. Production still needs the portal process plus our
signed float policy, because direct disbursement runs on Altradits
float (roam.md tier 2, same as B2C).

Numbers: Tanzania dial 255, 9 subscriber digits. Airtel prefixes
68, 69, 78, multiply attested (TCRA numbering plan, Wikipedia
+255, operator listings). Newer 60 and 66 ranges stay out until
verified; excluding a prefix only hides the rail, never misroutes.

Verdict: winner. Only candidate with public docs, a self-serve
sandbox, and the disbursement direction.

## Landed in this slice

- lib/airtel.js: settings, OAuth serving check. Payouts not wired.
- lib/rails.js: the airtel-tz entry (off until configured) with
  health checks, plus the Tando-down failover ordering test.
- Follow-up (needs Stanley): float policy, UAT app, PIN handling
  per portal docs, payout wiring, $1 settlement, demo notes.

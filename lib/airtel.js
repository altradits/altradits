// Airtel Money Tanzania, direct disbursement (#743): the second Send Mobile
// rail, so a Tando outage stops stranding travelers. Winner of the
// docs/rail-evaluation.md comparison: public developer portal with OAuth2,
// a self-serve UAT sandbox, and a disbursement API.
//
// Slice status: settings, the serving check, and the rails.js entry are live;
// payouts are NOT wired yet. Disbursements run on Altradits float, so going
// live needs the signed float policy (roam.md tier 2) plus the PIN handling
// the portal documents. Until the follow-up lands, this rail only appears in
// health, never at send time: it turns on only with settings Stanley sets at
// enablement.
//
// Settings (names only; values live in the hosting panel):
//   AIRTEL_TZ=on            the switch
//   AIRTEL_TZ_ENV           sandbox | production
//   AIRTEL_TZ_CLIENT_ID     the portal app's client id
//   AIRTEL_TZ_CLIENT_SECRET the portal app's client secret
//   AIRTEL_TZ_FEE_PERCENT   our cut in percent, quoted at send time (read in rails.js)
import { publicFetch } from "./netsafe.js";

const env = (k) => String(process.env[k] || "").trim().replace(/^["']|["']$/g, "");
const on = (k) => ["on", "true", "yes", "1"].includes(env(k).toLowerCase());

// Portal: https://developers.airtel.africa (docs and sandbox access there).
// Base URLs, as the public clients agree; re-verify against the portal docs
// at enablement, before the first live shilling moves.
export const airtelBase = () => (env("AIRTEL_TZ_ENV") === "production" ? "https://openapi.airtel.africa" : "https://openapiuat.airtel.africa");

export const airtelConfigured = () => Boolean(env("AIRTEL_TZ_CLIENT_ID") && env("AIRTEL_TZ_CLIENT_SECRET"));
// Sandbox credentials pay nobody: shown only while testing features on purpose.
export const airtelOn = () => on("AIRTEL_TZ") && airtelConfigured() && (env("AIRTEL_TZ_ENV") === "production" || on("YEBENTE_SHOW_TEST_FEATURES"));

let airtelFetch = (u, o) => publicFetch(u, o);
export const setAirtelFetcher = (f) => { airtelFetch = f; }; // tests

// Serving means Airtel signs us in: an OAuth ping, never a payment.
// False on any failure; health callers treat that as down.
export async function airtelServing() {
  if (!airtelOn()) return false;
  try {
    const r = await airtelFetch(`${airtelBase()}/auth/oauth2/token`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: env("AIRTEL_TZ_CLIENT_ID"), client_secret: env("AIRTEL_TZ_CLIENT_SECRET"), grant_type: "client_credentials" }),
      signal: AbortSignal.timeout(8000), maxBytes: 65536,
    });
    const d = await r.json().catch(() => null);
    return r.ok && Boolean(d && (d.access_token || d.accessToken));
  } catch { return false; }
}

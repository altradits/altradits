// Proven sales for inventory lenders (#744): Zanifu-like lenders query
// seller-consented sales to price stock advances. Altradits never lends and
// never holds lending float.
//
// Slice status: sandbox only. Fixture sellers, a test key, no live records:
// this module never reads kt:* keys, so a live merchant id answers 404 here.
// The live endpoint and the first lender conversation are the follow-up
// (spec: docs/lender-spec.md).
//
// Settings (names only; values live in the hosting panel):
//   LENDER_SANDBOX=on   the switch
//   LENDER_SANDBOX_KEY  the test bearer key
// GET /api/lenders/sandbox/sales?seller=<id>&consent=<token>&days=<1..90>
import { json, clean, clientIp, safeEqual } from "../lib/http.js";
import { hit } from "../lib/store.js";

const env = (k) => String(process.env[k] || "").trim();
const on = (k) => ["on", "true", "yes", "1"].includes(env(k).toLowerCase().replace(/^["']|["']$/g, ""));
const sandboxOn = () => on("LENDER_SANDBOX") && env("LENDER_SANDBOX_KEY").length >= 16;

// Fixture sellers. Entries mirror kte history fields (ref, kesReceived,
// sats, status, at, confirmedAt); dates sit N days back from now, so window
// filtering behaves like the live endpoint will. No phones, ever.
const DAY = 864e5;
function sellers() {
  const now = Date.now();
  const e = (ref, daysAgo, kesReceived, sats) => ({ ref, kesReceived, sats, status: "completed",
    at: new Date(now - daysAgo * DAY).toISOString(), confirmedAt: new Date(now - daysAgo * DAY + 6e4).toISOString() });
  return {
    "demo-shop-1": { consent: "consent-demo-1", currency: "KES", entries: [
      e("aa".repeat(32), 2, 450, 990), e("bb".repeat(32), 9, 1200, 2640), e("cc".repeat(32), 40, 800, 1760),
    ] },
    "demo-shop-2": { consent: "consent-demo-2", currency: "KES", entries: [
      e("dd".repeat(32), 5, 300, 660),
    ] },
  };
}

export async function GET(request) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/lenders/sandbox/sales") return json({ success: false, error: "Not found." }, 404);
  if (!sandboxOn()) return json({ success: false, error: "The lender sandbox isn't switched on." }, 501);
  const bearer = String(request.headers.get("Authorization") || "").replace(/^Bearer /i, "");
  if (!safeEqual(bearer, env("LENDER_SANDBOX_KEY"))) return json({ success: false, error: "A test key is required." }, 401);
  const ip = clientIp(request);
  if ((await hit(`rl:lend:${ip}`, 3600)) > 100) return json({ success: false, error: "Too many requests. Try again later." }, 429);
  if ((await hit(`rl:lend:all:${new Date().toISOString().slice(0, 13)}`, 3600)) > 1000) return json({ success: false, error: "Too many requests. Try again later." }, 429);
  const seller = sellers()[clean(url.searchParams.get("seller"), 64)];
  if (!seller) return json({ success: false, error: "Unknown seller." }, 404);
  if (!safeEqual(clean(url.searchParams.get("consent"), 128), seller.consent)) return json({ success: false, error: "Seller consent is required." }, 403);
  const days = Math.min(Math.max(parseInt(url.searchParams.get("days") || "30", 10) || 30, 1), 90);
  const since = Date.now() - days * DAY;
  const entries = seller.entries.filter((x) => Date.parse(x.at) >= since);
  return json({ success: true, seller: clean(url.searchParams.get("seller"), 64), currency: seller.currency, windowDays: days,
    sales: { count: entries.length, totalKes: entries.reduce((t, x) => t + x.kesReceived, 0) }, entries });
}

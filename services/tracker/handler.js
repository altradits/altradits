// Tracker service handler: GET only, and the query string changes nothing.
// The payload is computed from GitHub public activity and cached in the
// service store; no input ticks a verdict by hand.
import { tracker } from "./lib/tracker.js";
import { hit } from "./lib/store.js";
import { clientIp } from "./lib/http.js";
import { RULES, STEPS } from "./data/tracker.js";
import { REMEMBERED } from "./data/remembrance.js";

const ALLOWED_ORIGINS = new Set(["https://altradits.com", "http://localhost:8137", "http://127.0.0.1:8137"]);
const reply = (body, status = 200, origin = "") => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(body), { status, headers });
};

export async function GET(request) {
  const origin = request.headers.get("origin") || "";
  const ip = clientIp(request);
  if ((await hit(`rl:tracker:${ip}`, 600)) > 120) return reply({ error: "Too many requests." }, 429, origin);
  try {
    return reply({ ...(await tracker()), rules: RULES, stepInfo: STEPS, remembrance: REMEMBERED }, 200, origin);
  } catch {
    return reply({ error: "GitHub can't be reached right now. Try again soon." }, 503, origin);
  }
}

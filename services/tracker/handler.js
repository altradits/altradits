// Tracker service handler: GET only. Without ?user= it serves the public
// tracker payload. With ?user=<github username> it serves that student's
// own Builder Path payload, computed from their public GitHub activity the
// same way. No input ticks a verdict by hand, whatever the query says.
import { tracker, trackerFor, studentPayload, validGhUser } from "./lib/tracker.js";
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
  if ((await hit(`rl:tracker:${ip}`, 600)) > (new URL(request.url).searchParams.has("user") ? 60 : 120)) return reply({ error: "Too many requests." }, 429, origin);
  const user = new URL(request.url).searchParams.get("user") || "";
  try {
    if (user) {
      if (!validGhUser(user)) return reply({ error: "That GitHub username does not look right." }, 400, origin);
      return reply({ ok: true, student: true, ...studentPayload(await trackerFor(user), user) }, 200, origin);
    }
    return reply({ ...(await tracker()), rules: RULES, stepInfo: STEPS, remembrance: REMEMBERED }, 200, origin);
  } catch (e) {
    return reply({ error: e.status === 400 ? e.message : "GitHub can't be reached right now. Try again soon." }, e.status === 400 ? 400 : 503, origin);
  }
}

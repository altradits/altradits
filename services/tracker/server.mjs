// Tracker service: GET /api/tracker serves the open-source tracker payload
// (progress across projects not owned here, Builder Path, review log),
// computed from GitHub public activity and cached 30 minutes in-process.
// The altradits site proxies /api/tracker here; Stan's report reads it too.
import http from "node:http";
import { tracker } from "./lib/tracker.js";
import { hit } from "./lib/store.js";
import { RULES, STEPS } from "./data/tracker.js";
import { REMEMBERED } from "./data/remembrance.js";

const ALLOWED_ORIGINS = new Set(["https://altradits.com", "http://localhost:8137", "http://127.0.0.1:8137"]);

function send(res, status, body, origin) {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  res.writeHead(status, headers).end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const origin = req.headers.origin || "";
  if (url.pathname === "/healthz") { res.writeHead(200, { "Content-Type": "text/plain" }).end("ok"); return; }
  if (url.pathname !== "/api/tracker") { send(res, 404, { error: "Not found" }, origin); return; }
  if (req.method !== "GET") { send(res, 405, { error: "Method not allowed" }, origin); return; }
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || "";
  if ((await hit(`rl:tracker:${ip}`, 600)) > 120) { send(res, 429, { error: "Too many requests." }, origin); return; }
  try { send(res, 200, { ...(await tracker()), rules: RULES, stepInfo: STEPS, remembrance: REMEMBERED }, origin); }
  catch { send(res, 503, { error: "GitHub can't be reached right now. Try again soon." }, origin); }
});

const port = Number(process.env.PORT || 8642);
server.listen(port, process.env.HOST || "127.0.0.1", () => console.log(`tracker service on ${process.env.HOST || "127.0.0.1"}:${port}`));

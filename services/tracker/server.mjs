// Tracker service: GET /api/tracker serves the open-source tracker payload
// (progress across projects not owned here, Builder Path, review log),
// computed from GitHub public activity and cached 30 minutes in-process.
// The altradits site proxies /api/tracker here; Stan's report reads it too.
import http from "node:http";
import { GET } from "./handler.js";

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
  const headers = { ...req.headers, "x-remote-addr": req.socket.remoteAddress || "" };
  delete headers.host;
  const request = new Request(url, { method: "GET", headers });
  try {
    const response = await GET(request);
    const body = Buffer.from(await response.arrayBuffer());
    const out = { "Cache-Control": "no-store" };
    for (const h of ["content-type", "access-control-allow-origin"]) {
      const v = response.headers.get(h);
      if (v) out[h] = v;
    }
    res.writeHead(response.status, out).end(body);
  } catch {
    send(res, 503, { error: "GitHub can't be reached right now. Try again soon." }, origin);
  }
});

const port = Number(process.env.PORT || 8642);
server.listen(port, process.env.HOST || "127.0.0.1", () => console.log(`tracker service on ${process.env.HOST || "127.0.0.1"}:${port}`));

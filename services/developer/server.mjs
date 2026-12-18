// Developer API service: the versioned JSON API for builders (accounts,
// keys, destinations, invoices, webhooks, topups, sandbox), formerly
// api/dev.js in the main server. The altradits site proxies /api/dev here;
// keys and invoices persist through lib/store.js (DATA_DIR or Redis env).
import http from "node:http";
import { GET, POST } from "./handler.js";

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/healthz") { res.writeHead(200, { "Content-Type": "text/plain" }).end("ok"); return; }
  // The site proxy forwards /api/dev/...; the main admin calls /v1/... directly.
  if (url.pathname.startsWith("/v1/")) url.pathname = `/api/dev${url.pathname}`;
  if (url.pathname !== "/api/dev" && !url.pathname.startsWith("/api/dev/")) { res.writeHead(404).end("Not found"); return; }
  const handler = req.method === "GET" ? GET : req.method === "POST" ? POST : null;
  if (!handler) { res.writeHead(405).end("Method not allowed"); return; }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 100_000) { res.writeHead(413, { "Content-Type": "application/json" }).end('{"error":"That file is too large."}'); return; }
    chunks.push(c);
  }
  const headers = { ...req.headers, "x-remote-addr": req.socket.remoteAddress || "" };
  delete headers.host;
  const request = new Request(url, {
    method: req.method,
    headers,
    body: req.method === "GET" ? undefined : Buffer.concat(chunks),
  });
  try {
    const response = await handler(request);
    const body = Buffer.from(await response.arrayBuffer());
    const out = { "Cache-Control": "no-store" };
    const ct = response.headers.get("content-type");
    if (ct) out["Content-Type"] = ct;
    res.writeHead(response.status, out).end(body);
  } catch {
    res.writeHead(500, { "Content-Type": "application/json" }).end('{"ok":false,"code":"server_error","error":"Internal server error."}');
  }
});

const port = Number(process.env.PORT || 8643);
server.listen(port, process.env.HOST || "127.0.0.1", () => console.log(`developer API service on ${process.env.HOST || "127.0.0.1"}:${port}`));

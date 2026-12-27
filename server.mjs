// The whole site in one Node process: static pages + api/*.js handlers.
// Production: HostAfrica "Setup Node.js App" (Passenger) starts it via app.cjs.
// Local:      npm run dev, then open http://localhost:3000
import { clientIp, etagMatches, adminAuthed } from "./lib/http.js";
import { deployedHead } from "./lib/deployed.js";
import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const PORT = Number(process.env.PORT) || 3000;
const PROD = process.env.NODE_ENV === "production";
const ROOT_REAL = (() => { try { return fs.realpathSync(ROOT); } catch { return ROOT; } })();

// Minimal .env loader (no dependency). In production prefer the panel's
// environment variables; a .env here would sit inside public_html.
try {
  for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch { /* no .env */ }
// "dev" stand-ins only on a developer's own machine. Anywhere Passenger runs the
// app (the live server), or NODE_ENV is production, a missing secret stays
// missing: the admin then refuses everyone instead of accepting "dev".
const SERVER = PROD || Boolean(process.env.PASSENGER_APP_ENV) || typeof globalThis.PhusionPassenger !== "undefined";
if (!SERVER) {
  for (const k of ["ADMIN_TOKEN"]) {
    if (!process.env[k]) { process.env[k] = "dev"; console.log(`${k} not set: using "dev" locally`); }
  }
} else {
  for (const k of ["ADMIN_TOKEN", "SITE_URL"]) if (!process.env[k]) console.error(`${k} is not set: ${k === "ADMIN_TOKEN" ? "the admin stays locked" : "links use https://altradits.com"}. Set it in DirectAdmin → Setup Node.js App.`);
  if (process.env.ADMIN_TOKEN && process.env.ADMIN_TOKEN.length < 24) console.error("ADMIN_TOKEN is short: use a long random one (openssl rand -hex 32).");
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".json": "application/json", ".ico": "image/x-icon", ".txt": "text/plain", ".xml": "application/xml; charset=utf-8", ".woff2": "font/woff2", ".ttf": "font/ttf", ".webmanifest": "application/manifest+json", ".mp3": "audio/mpeg", ".pdf": "application/pdf", ".wasm": "application/wasm" };
// Only these paths are ever served: never .git, .env, lib/, data files.
<<<<<<< HEAD
const PUBLIC = /^\/(404\.html|index\.html|admin\.html|library\.html|players\.html|friends\.html|portfolio\.html|donate\.html|roam\.html|bluechat\.html|bitcoin\.html|wallet\.html|wallet-guide\.html|bitcoin-core\.html|contact\.html|receipt\.html|bitcoin-core-checklist\.html|whitepaper-companion\.html|lightning-node\.html|send-to-kenya\.html|vuka\.html|lightning\.html|merchant-licensing\.html|docs\/developer-openapi\.json|robots\.txt|sitemap\.xml|llms\.txt|yebente\/choose\.(?:html|js|css)|yebente\/app\/(?:index\.html|manifest\.webmanifest|sw\.js|assets\/[\w.-]+|fonts\/[\w.-]+|icons\/[\w.-]+)|selfcustody\/(?:index\.html|manifest\.webmanifest|sw\.js|assets\/[\w.-]+|fonts\/[\w.-]+|icons\/[\w.-]+)|ktown\/(?:index\.html|pay\.html|terms\.html|manifest\.webmanifest|icons\/[\w.-]+\.(?:png|svg)|[\w.-]+\.(?:js|css))|ndalashi\/(?:index\.html|shops\.html|orders\.html|manifest\.webmanifest|sw\.js|[\w.-]+\.js|icons\/[\w.-]+\.png)|via-alpina\/(?:index\.html|app\.js|style\.css|img\/[\w.-]+\.(?:jpg|png|svg))|via-alpina-v2\/(?:index\.html|app\.js|style\.css|img\/[\w.-]+\.(?:jpg|png|svg))|assets\/[\w.-]+|assets\/marketing\/(?:(?:\d{4}-\d{2}|templates)\/)?[\w-][\w.-]*|assets\/players\/[\w-]+\.png|\.well-known\/acme-challenge\/[\w-]+)$/;
=======
const PUBLIC = /^\/(404\.html|index\.html|admin\.html|library\.html|players\.html|friends\.html|portfolio\.html|donate\.html|roam\.html|bluechat\.html|bitcoin\.html|wallet\.html|wallet-guide\.html|bitcoin-core\.html|contact\.html|receipt\.html|bitcoin-core-checklist\.html|whitepaper-companion\.html|lightning-node\.html|send-to-kenya\.html|lightning\.html|merchant-licensing\.html|docs\/developer-openapi\.json|robots\.txt|sitemap\.xml|llms\.txt|yebente\/choose\.(?:html|js|css)|yebente\/app\/(?:index\.html|manifest\.webmanifest|sw\.js|assets\/[\w.-]+|fonts\/[\w.-]+|icons\/[\w.-]+)|selfcustody\/(?:index\.html|manifest\.webmanifest|sw\.js|assets\/[\w.-]+|fonts\/[\w.-]+|icons\/[\w.-]+)|ktown\/(?:index\.html|pay\.html|terms\.html|manifest\.webmanifest|icons\/[\w.-]+\.(?:png|svg)|[\w.-]+\.(?:js|css))|ndalashi\/(?:index\.html|shops\.html|orders\.html|manifest\.webmanifest|sw\.js|[\w.-]+\.js|icons\/[\w.-]+\.png)|rent\/(?:index\.html|manifest\.webmanifest|sw\.js|[\w.-]+\.(?:js|css|webmanifest)|icons\/[\w.-]+\.(?:png|svg))|via-alpina\/(?:index\.html|app\.js|style\.css|img\/[\w.-]+\.(?:jpg|png|svg))|bluechat\/(?:index\.html|manifest\.webmanifest|sw\.js|[\w.-]+\.(?:js|css)|icons\/[\w.-]+\.(?:png|svg))|vuka\/(?:index\.html|manifest\.webmanifest|sw\.js|[\w.-]+\.(?:js|css)|icons\/[\w.-]+\.(?:png|svg))|assets\/[\w.-]+|assets\/marketing\/(?:(?:\d{4}-\d{2}|templates)\/)?[\w-][\w.-]*|assets\/players\/[\w-]+\.png|\.well-known\/acme-challenge\/[\w-]+)$/;
>>>>>>> origin/main
// HSTS: browsers that have visited once only ever use HTTPS here (no includeSubDomains,
// so other subdomains such as mail are unaffected). COOP: no other site keeps a handle
// on our windows.
const SECURITY = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "X-Frame-Options": "SAMEORIGIN",
  "Strict-Transport-Security": "max-age=31536000", "Cross-Origin-Opener-Policy": "same-origin", "Permissions-Policy": "camera=(), microphone=(), geolocation=()" };

// Pages that show client or admin data get a Content Security Policy: only our
// own scripts (and each page's inline script, by hash) can run, so even if some
// text slipped through unescaped it couldn't run or send the admin token away.
const cspCache = new Map();
function cspFor(file) {
  const mtime = fs.statSync(file).mtimeMs;
  const hit = cspCache.get(file);
  if (hit?.mtime === mtime) return hit.csp;
  const html = fs.readFileSync(file, "utf8");
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => `'sha256-${crypto.createHash("sha256").update(m[1]).digest("base64")}'`);
  const csp = [`default-src 'self'`, `script-src 'self' ${hashes.join(" ")}`, `style-src 'self' 'unsafe-inline'`, `font-src 'self'`,
    `img-src 'self' data: blob: https:`, `media-src 'self' data: blob:`, `frame-src 'self' blob:`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`].join("; ");
  cspCache.set(file, { mtime, csp });
  return csp;
}

// Static files: compressed once per version (brotli, else gzip) and kept in
// memory, with an ETag so a repeat visit gets "304 Not Modified" instead of
// the whole file again.
const COMPRESSIBLE = /\.(html|js|css|svg|json|xml|txt)$/;
const packed = new Map();
function sendStatic(req, res, file, headers) {
  // A symlink inside a public folder must never reach outside the site.
  try { if (!fs.realpathSync(file).startsWith(ROOT_REAL + path.sep)) { res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found"); return; } }
  catch { /* missing: the stat below answers 404 */ }
  let st;
  try { st = fs.statSync(file); } catch { res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found"); return; }
  const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  headers.ETag = etag;
  headers["Last-Modified"] = st.mtime.toUTCString();
  const compressible = COMPRESSIBLE.test(file) && st.size > 1024;
  if (compressible) headers.Vary = "Accept-Encoding";
  if (etagMatches(req.headers["if-none-match"], etag)) { res.writeHead(304, headers).end(); return; }
  const accept = String(req.headers["accept-encoding"] || "");
  const enc = compressible ? (/\bbr\b/.test(accept) ? "br" : /\bgzip\b/.test(accept) ? "gzip" : null) : null;
  let body;
  if (enc) {
    let hit = packed.get(`${file}|${enc}`);
    if (hit?.etag !== etag) {
      const raw = fs.readFileSync(file);
      hit = { etag, body: enc === "br" ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : zlib.gzipSync(raw, { level: 9 }) };
      packed.set(`${file}|${enc}`, hit);
    }
    body = hit.body;
    headers["Content-Encoding"] = enc;
  } else body = fs.readFileSync(file);
  headers["Content-Length"] = body.length;
  res.writeHead(200, headers).end(req.method === "HEAD" ? undefined : body);
}

const YEBENTE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://api.blink.sv https://api.coinbase.com https://open.er-api.com https://bitcoin.co.ke wss://relay.getalby.com wss://nos.lol wss://relay.primal.net wss://relay.snort.social; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const SELFCUSTODY_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-HqohXxkSF8P6Uwo55j5bQce+K4zbAI/tYogK7fbLzC4=' 'sha256-Y2EcanczZHHSrTdTgM8vgHLjkoODCfb0gSOd0LY63e0='; worker-src 'self'; style-src 'self'  https://fonts.googleapis.com 'sha256-GqF2RFdQdQLWOYxnw6azfvsmP9TcbbZMJparIC9ZVS4='; img-src 'self' data:; font-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; connect-src 'self' https://0.spark.lightspark.com https://2.spark.flashnet.xyz https://api.lightspark.com https://spark-operator.breez.technology https://mempool.space; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const NDALASHI_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-M8tDPMlxnvsf4hDvxurBDKKAyghQnTK4DtVSVb0TQ5g='; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https:; connect-src 'self' https://0.spark.lightspark.com https://2.spark.flashnet.xyz https://api.lightspark.com https://spark-operator.breez.technology https://mempool.space; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function publicUrl(req) {
  // On the live server a visitor's Host headers must never decide the URL's
  // host: routing only needs the path, and self-referral filtering uses our own
  // host. Only a developer's machine trusts the request's headers.
  if (SERVER) {
    const host = (process.env.SITE_URL || "https://altradits.com").replace(/^https?:\/\//, "").replace(/\/.*$/, "").trim() || "altradits.com";
    return new URL(req.url, `https://${host}`);
  }
  const proto = (req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http")).split(",")[0].trim();
  const host = (req.headers["x-forwarded-host"] || req.headers.host || `localhost:${PORT}`).split(",")[0].trim();
  return new URL(req.url, `${proto}://${host}`);
}

// Addresses of the old task orders (the agency moved to altradits/chouMi).
const OLD_ORDERS = "bio captions schedule graphics reel newsletter blog product-copy try data-entry pdf-sheet sheet-cleanup slides sop inbox-cleanup meeting-notes invoices receipts job-post cv-screen booking trip subscriptions rsvp leads cold-email reply-templates faq reviews listings competitors suppliers email-signature site-fix google-profile business-email automation transcribe translate social-management content-writing short-video inbox-calendar data-docs bookkeeping-prep project-coordination hr-recruiting travel-life executive-assist events customer-support lead-generation ecommerce-ops host-assist website store-payments automation-ai translation lite core partner".split(" ");

const server = http.createServer(async (req, res) => {
  const url = publicUrl(req);
  try {
    if (url.pathname === "/healthz") { const sha = deployedHead(ROOT); res.writeHead(200, { "Content-Type": "text/plain" }).end(sha ? `ok ${sha}` : "ok"); if (adminAuthed(req.headers.authorization)) dueJobs(); return; }
    if (url.pathname === "/api/tracker") {
      if (req.method !== "GET") { res.writeHead(405).end("Method not allowed"); return; }
      try {
        const r = await fetch(`${process.env.TRACKER_SERVICE_URL || "http://127.0.0.1:8642"}/api/tracker`, { signal: AbortSignal.timeout(15000) });
        const body = Buffer.from(await r.arrayBuffer());
        res.writeHead(r.status, { "Content-Type": r.headers.get("content-type") || "application/json", "Cache-Control": "no-store" }).end(body);
      } catch { res.writeHead(502, { "Content-Type": "application/json" }).end('{"error":"Tracker is warming up. Try again in a moment."}'); }
      return;
    }
    if (url.pathname === "/api/dev" || url.pathname.startsWith("/api/dev/")) {
      try {
        const chunks = [];
        let size = 0;
        for await (const c of req) { size += c.length; if (size > 100_000) { res.writeHead(413, { "Content-Type": "application/json" }).end('{"error":"That file is too large."}'); return; } chunks.push(c); }
        const r = await fetch(`${process.env.DEVELOPER_SERVICE_URL || "http://127.0.0.1:8643"}${url.pathname}${url.search}`, {
          method: req.method,
          headers: { authorization: req.headers.authorization || "", "content-type": req.headers["content-type"] || "application/json", ...(req.headers["idempotency-key"] ? { "idempotency-key": req.headers["idempotency-key"] } : {}) },
          body: req.method === "GET" ? undefined : Buffer.concat(chunks),
          signal: AbortSignal.timeout(20000),
          redirect: "manual",
        });
        const body = Buffer.from(await r.arrayBuffer());
        res.writeHead(r.status, { "Content-Type": r.headers.get("content-type") || "application/json", "Cache-Control": "no-store" }).end(body);
      } catch (e) { res.writeHead(502, { "Content-Type": "application/json" }).end('{"ok":false,"code":"server_error","error":"Developer API is warming up. Try again in a moment."}'); }
      return;
    }
    // Self-Custody bridge: localhost-only passthrough to the operator's own
    // Wavelength wallets. Off unless YEBENTE_BRIDGE=1; the module enforces
    // Host/Origin guards and its per-start token on every route, so the
    // public domain only ever sees 403s here.
    // Self-Custody relay: dumb sealed-mailbox store-and-forward between
    // the hosted page and the operator's local bridge. Holds no keys and
    // no plaintext; memory only, capped and expiring. Off unless RELAY=1.
    if (url.pathname.startsWith("/relay/")) {
      const relay = await import("./lib/relay.mjs");
      try { return await relay.handleRelay(req, res, url.pathname); } catch { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end('{"error":"relay error"}'); return; }
    }
    if (url.pathname.startsWith("/bridge/")) {
      const bridge = await import("./lib/yebente-bridge.mjs");
      try { return await bridge.handleBridge(req, res, url.pathname); } catch { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end('{"error":"bridge error"}'); return; }
    }
    // Email backups for browser wallets: encrypted blobs only, keyed by
    // a password the server never sees. See docs/email-backup.md.
    if (url.pathname.startsWith("/api/email-backup/")) {
      const emb = await import("./lib/email-backup.mjs");
      try { return await emb.handleEmailBackup(req, res, url); } catch { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end('{"error":"email backup error"}'); return; }
    }
    // Lightning addresses (name@altradits.com): public LNURL-pay endpoints
    // minting delegated Spark invoices for registered browser wallets.
    if (url.pathname.startsWith("/api/lnaddr/") || url.pathname.startsWith("/.well-known/lnurlp/")) {
      const lnaddr = await import("./lib/lightning-address.mjs");
      try { if (await lnaddr.handleLightningAddress(req, res, url) !== false) return; } catch { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end('{"status":"ERROR","reason":"Lightning address error"}'); return; }
    }
    // Self-Custody rates: read-only same-origin price feed for conversions.
    if (url.pathname === "/api/rates" && req.method === "GET") {
      const bridge = await import("./lib/yebente-bridge.mjs");
      return bridge.handleRates(res);
    }
    // /api/<name>; only Ye₿ente's, kTown's, Ndalashi's, Via Alpina's, Rent's and the lender sandbox take a sub-path (/api/yebente/mpesa/stkpush…, /api/lenders/…).
    const api = url.pathname.match(/^\/api\/([a-z-]+)(\/[\w.\/-]+)?$/);
    if (api && api[2] && api[1] !== "yebente" && api[1] !== "ktown" && api[1] !== "ndalashi" && api[1] !== "via-alpina" && api[1] !== "rent" && api[1] !== "bluechat" && api[1] !== "lenders") { res.writeHead(404).end("Not found"); return; }
    if (api) {
      const file = path.join(ROOT, "api", `${api[1]}.js`);
      if (!fs.existsSync(file)) { res.writeHead(404).end("Not found"); return; }
      const handler = (await import(file))[req.method];
      if (!handler) { res.writeHead(405).end("Method not allowed"); return; }
      const chunks = [];
      let size = 0;
      // Posted pictures (custom calendar posts) run to ~700 KB, but only a
      // request already carrying the admin token may buffer ~1 MB; the 413
      // loop below holds everyone else at 100 KB.
      const limit = api[1] === "admin" && adminAuthed(req.headers.authorization) ? 1_000_000 : 100_000;
      for await (const c of req) { size += c.length; if (size > limit) { res.writeHead(413, { "Content-Type": "application/json" }).end('{"error":"That file is too large."}'); return; } chunks.push(c); }
      const request = new Request(url, {
        method: req.method, headers: { ...req.headers, "x-remote-addr": req.socket.remoteAddress || "" },
        body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
      });
      const response = await handler(request);
      // Security watch (lib/attacks.js): what was turned away, recorded after the reply is decided.
      const kind = response.status === 429 ? "rate_limited"
        : response.status === 401 && api[1] === "admin" ? "admin_token_guess"
        : (response.status === 403 && (api[1] === "deploy" || /^\/mpesa\/callback\//.test(api[2] || ""))) ? "secret_guess" : null;
      if (kind) {
        const where = `${req.method} ${url.pathname.replace(/(\/mpesa\/callback\/).*/, "$1…")}`; // never the path secret, never the query
        import("./lib/attacks.js").then((a) => a.recordAttack(kind, { where, ip: clientIp(request) })).catch(() => {});
      }
      res.writeHead(response.status, { ...SECURITY, ...Object.fromEntries(response.headers) });
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    // Static content answers only GET and HEAD; state changes live under /api/.
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end("Method not allowed"); return; }
    // kTown QR codes: k-<id> is a merchant's LNURL-pay front for their Tando
    // address. Before Ye₿ente's rule below, which would also match the name.
    const ktown = url.pathname.match(/^\/\.well-known\/lnurlp\/(k-[A-Za-z0-9_-]{6,64})$/);
    if (ktown && req.method === "GET") {
      const { GET } = await import("./api/ktown.js");
      const r = await GET(new Request(new URL(`/api/ktown/lnurlp/${ktown[1].slice(2)}`, url), { headers: { ...req.headers, "x-remote-addr": req.socket.remoteAddress || "" } }));
      res.writeHead(r.status, { ...SECURITY, ...Object.fromEntries(r.headers) }).end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    // handle@altradits.com: Lightning address lookups go to Ye₿ente's wallets.
    const lnaddr = url.pathname.match(/^\/\.well-known\/lnurlp\/([a-z0-9._-]{3,20})$/i);
    if (lnaddr && req.method === "GET") {
      const { GET } = await import("./api/yebente.js");
      const r = await GET(new Request(new URL(`/api/yebente/lnurlp/${lnaddr[1].toLowerCase()}`, url), { headers: { ...req.headers, "x-remote-addr": req.socket.remoteAddress || "" } }));
      res.writeHead(r.status, { ...SECURITY, ...Object.fromEntries(r.headers) }).end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    // Clean addresses: /library, /journey… for pages. Old *.html addresses
    // redirect to the clean ones; pages that sold tasks and kits (the agency
    // moved to altradits/chouMi) redirect to their nearest page here.
    const GONE = { cv: "library", products: "library", templates: "library", va: "", hunt: "", join: "", team: "", portal: "", proposal: "", collect: "", hourly: "", "bitcoin-setup": "bitcoin", wallet: "",
      // Old order links (one per task), shared in posts and emails: home.
      ...Object.fromEntries(OLD_ORDERS.map((s) => [s, ""])) };
    const old = url.pathname.match(/^\/([a-z-]+)(?:\.html|\/)?$/);
    if (old && req.method === "GET" && old[1] in GONE) { res.writeHead(301, { Location: `/${GONE[old[1]]}` }).end(); return; }
    if (/^\/(?:r|h)\/[a-z0-9]{4,12}\/?$/.test(url.pathname) && req.method === "GET") { res.writeHead(301, { Location: "/" }).end(); return; }
    const oldPage = url.pathname.match(/^\/(library|players|friends|portfolio|admin|donate|roam|bluechat|bitcoin|bitcoin-core|contact|receipt|wallet-guide|bitcoin-core-checklist|whitepaper-companion|lightning-node|send-to-kenya|vuka|lightning|merchant-licensing)\.html$/);
    if (oldPage && req.method === "GET") { res.writeHead(301, { Location: `/${oldPage[1]}${url.search}` }).end(); return; }
    const page = url.pathname.match(/^\/(library|players|friends|portfolio|admin|donate|roam|bluechat|bitcoin|bitcoin-core|contact|receipt|wallet-guide|bitcoin-core-checklist|whitepaper-companion|lightning-node|send-to-kenya|vuka|lightning|merchant-licensing)\/?$/);
    // Developer: the OpenAPI contract as JSON, for agents and codegen.
    const oas = url.pathname.match(/^\/developer\/openapi\.json$/) ? "/docs/developer-openapi.json" : null;
    // Both wallet workers and Vuka are scoped to their slashed address (/yebente/,
    // /self-custody/, /vuka/), so the bare address redirects there first; otherwise
    // the offline shell never controls the page people actually open.
    if ((url.pathname === "/vuka" || url.pathname === "/yebente" || url.pathname === "/self-custody" || url.pathname === "/rent") && req.method === "GET") { res.writeHead(301, { Location: `${url.pathname}/${url.search}` }).end(); return; }
    // BlueChat worker is scoped to /bluechat/ so the installed app boots offline.
    if ((url.pathname === "/bluechat" || url.pathname === "/bluechat.html") && req.method === "GET") { res.writeHead(301, { Location: `/bluechat/${url.search}` }).end(); return; }
    // Ye₿ente: /yebente opens the wallet choice; the built custodial app lives in yebente/app, served at /yebente/app.
    const yb = url.pathname.match(/^\/yebente(?:\/(?:index\.html)?)?$/) ? "/yebente/choose.html" : url.pathname.match(/^\/yebente\/app(?:\/(?:index\.html)?)?$/) ? "/yebente/app/index.html" : url.pathname.match(/^\/yebente\/(manifest\.webmanifest|sw\.js|(?:assets|fonts|icons)\/[\w.-]+)$/)?.[1];
    const ybChoose = url.pathname.match(/^\/yebente\/(choose\.(?:html|js|css))$/)?.[1];
    // kTown: the merchant app at /ktown, the terms at /ktown/terms, the pay
    // page at /k/<id> (any id shape; unknown ids show "unknown" on the page).
    const kt = url.pathname.match(/^\/ktown(?:\/(?:index\.html)?)?$/) ? "/ktown/index.html"
      : url.pathname.match(/^\/ktown\/terms\/?$/) ? "/ktown/terms.html"
      : url.pathname.match(/^\/k\/[A-Za-z0-9_-]{1,80}\/?$/) ? "/ktown/pay.html" : null;
    // Ndalashi: the phone-number till at /ndalashi.
    const nd = url.pathname.match(/^\/ndalashi\/orders\/?$/) ? "/ndalashi/orders.html" : url.pathname.match(/^\/ndalashi\/shops\/?$/) ? "/ndalashi/shops.html" : url.pathname.match(/^\/ndalashi(?:\/(?:index\.html)?)?$/) ? "/ndalashi/index.html" : null;
    // Rent: monthly Bitcoin rental management PWA at /rent/.
    const rn = url.pathname.match(/^\/rent(?:\/(?:index\.html)?)?$/) ? "/rent/index.html" : null;
    // BlueChat: installable Bluetooth mesh PWA in bluechat/, served at /bluechat/.
    const bcApp = url.pathname.match(/^\/bluechat\/(?:index\.html)?$/) ? "/bluechat/index.html" : null;
    // Vuka: live KES <-> sats installable app at /vuka/.
    const vk = url.pathname.match(/^\/vuka\/(?:index\.html)?$/) ? "/vuka/index.html" : null;
    // Self-Custody: the Wavelength wallet in selfcustody/, served at /self-custody.
    const scFile = url.pathname.match(/^\/self-custody\/(manifest\.webmanifest|sw\.js|(?:assets|fonts|icons)\/[\w.-]+)$/)?.[1];
    const sc = url.pathname.match(/^\/self-custody(?:\/(?:spark\/)?(?:index\.html)?)?$/) ? "/selfcustody/index.html" : scFile ? `/selfcustody/${scFile}` : null;
    // Via Alpina: the lodge's own booking site at /via-alpina, hosted here
    // like kTown; its API creates the bitcoin invoices (api/via-alpina.js).
    const va = url.pathname.match(/^\/via-alpina(?:\/(?:index\.html)?)?$/) ? "/via-alpina/index.html" : null;
<<<<<<< HEAD
    const va2 = url.pathname.match(/^\/via-alpina-v2(?:\/(?:index\.html)?)?$/) ? "/via-alpina-v2/index.html" : null;
    const rel = va ? va : va2 ? va2 : kt ? kt : nd ? nd : sc ? sc : oas ? oas : ybChoose ? `/yebente/${ybChoose}` : yb ? (yb.startsWith("/") ? yb : `/yebente/app/${yb}`) : page ? `/${page[1]}.html` : url.pathname === "/" ? "/index.html" : url.pathname;
=======
    const rel = va ? va : kt ? kt : nd ? nd : rn ? rn : bcApp ? bcApp : vk ? vk : sc ? sc : oas ? oas : ybChoose ? `/yebente/${ybChoose}` : yb ? (yb.startsWith("/") ? yb : `/yebente/app/${yb}`) : page ? `/${page[1]}.html` : url.pathname === "/" ? "/index.html" : url.pathname;
>>>>>>> origin/main
    // Unknown addresses: a page miss answers our 404 page (still a 404); a
    // missing file answers plain text, as before.
    if (!PUBLIC.test(rel)) {
      const last = url.pathname.split("/").pop() || "";
      if (!last.includes(".") || last.endsWith(".html")) {
        res.writeHead(404, { ...SECURITY, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
        res.end(req.method === "HEAD" ? undefined : fs.readFileSync(path.join(ROOT, "404.html")));
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
      return;
    }
    const file = path.join(ROOT, rel);
    const headers = { ...SECURITY, "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" };
    if (rel === "/admin.html") Object.assign(headers, { "X-Robots-Tag": "noindex", "Content-Security-Policy": cspFor(file) });
    // Ye₿ente: the same policy as yebente/app/.htaccess (Apache serves it in production).
    if (rel === "/yebente/app/index.html") Object.assign(headers, { "Content-Security-Policy": YEBENTE_CSP, "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Permissions-Policy": "camera=(self), microphone=(), geolocation=()" });
    // Self-Custody: same policy as selfcustody/.htaccess (Apache serves it in production).
    if (rel === "/selfcustody/index.html") Object.assign(headers, { "Content-Security-Policy": SELFCUSTODY_CSP, "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Permissions-Policy": "camera=(self), microphone=(), geolocation=()" });
    // Ndalashi: shop-wallet checkout calls only the pinned Spark hosts (same policy as ndalashi/.htaccess).
    if (rel === "/ndalashi/index.html") Object.assign(headers, { "Content-Security-Policy": NDALASHI_CSP, "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
    if (rel === "/vuka/index.html") Object.assign(headers, { "Content-Security-Policy": cspFor(file), "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
    if (rel === "/ndalashi/shops.html" || rel === "/ndalashi/orders.html") Object.assign(headers, { "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)" });
    // Dynamic HTML-escaped Open Graph preview for shared shop or item links (/ndalashi/shops?id=...&item=...).
    if (rel === "/ndalashi/shops.html" && req.method === "GET" && url.searchParams.get("id")) {
      try {
        const { getShop } = await import("./lib/ndalashi.js");
        const shop = await getShop(url.searchParams.get("id"));
        if (shop) {
          const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
          const itemQ = String(url.searchParams.get("item") || "").trim().toLowerCase();
          const hit = itemQ ? (shop.catalog || []).find((c) => c.name.toLowerCase() === itemQ) : null;
          const sectorNames = {
            retail: "Retail", supermarket: "Supermarket", pharmacy: "Pharmacy", hardware: "Hardware",
            restaurant: "Food & Dining", salon: "Salon & Spa", garage: "Garage & Auto",
            supplier: "Supplier", wholesaler: "Wholesale", manufacturer: "Manufacturer", solo_service: "Services",
            ngo: "Community & NGO",
          };
          const sectorLbl = sectorNames[shop.industry] || "";
          const title = hit
            ? `${hit.name} · KSh ${Number(hit.price).toLocaleString("en-US")} · ${shop.name}`
            : `${shop.name}${shop.town ? ` (${shop.town})` : ""} · Ndalashi`;
          const descParts = [];
          if (hit) {
            descParts.push(`Order ${hit.name} from ${shop.name} with Bitcoin Lightning.`);
          } else {
            if (sectorLbl) descParts.push(sectorLbl);
            if (shop.town) descParts.push(shop.town);
            descParts.push(`${(shop.catalog || []).length} items ready to order with Bitcoin Lightning`);
            if (shop.completedOrders > 0) descParts.push(`${shop.completedOrders} verified orders`);
          }
          const desc = descParts.join(" · ");
          let html = fs.readFileSync(file, "utf8");
          html = html
            .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
            .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*"/g, `$1${esc(title)}"`)
            .replace(/(<meta (?:name="description"|property="og:description"|name="twitter:description") content=")[^"]*"/g, `$1${esc(desc)}"`);
          res.writeHead(200, { ...headers, "Cache-Control": "no-cache" });
          res.end(html);
          return;
        }
      } catch { /* fall back to static shops.html */ }
    }
    // BlueChat scans cards and codes with the camera; nothing else leaves the device.
    if (rel === "/bluechat.html") Object.assign(headers, { "Permissions-Policy": "camera=(self), microphone=(), geolocation=()" });
    if (rel === "/yebente/app/index.html") headers.Link = "</yebente/fonts/BananaYeti-Extrabold.woff2>; rel=preload; as=font; type=font/woff2; crossorigin";
    if (rel === "/selfcustody/index.html") headers.Link = "</self-custody/fonts/BananaYeti-Extrabold.woff2>; rel=preload; as=font; type=font/woff2; crossorigin";
    // Font files never change under the same name: keep them a year.
<<<<<<< HEAD
    headers["Cache-Control"] = rel.startsWith("/selfcustody/assets/") && rel.endsWith(".js") ? "public, max-age=0, must-revalidate" : rel.endsWith(".woff2") || rel.startsWith("/yebente/app/assets/") || rel.startsWith("/yebente/app/fonts/") || rel.startsWith("/selfcustody/fonts/") ? "public, max-age=31536000, immutable" : rel.endsWith(".webmanifest") ? "public, max-age=86400" : rel.startsWith("/assets/") || rel.startsWith("/yebente/app/icons/") || rel.startsWith("/selfcustody/icons/") || rel.startsWith("/ktown/icons/") || rel.startsWith("/via-alpina/img/") || rel.startsWith("/via-alpina-v2/img/") ? "public, max-age=2592000" : "no-cache";
=======
    headers["Cache-Control"] = rel.startsWith("/selfcustody/assets/") && rel.endsWith(".js") ? "public, max-age=0, must-revalidate" : rel.endsWith(".woff2") || rel.startsWith("/yebente/app/assets/") || rel.startsWith("/yebente/app/fonts/") || rel.startsWith("/selfcustody/fonts/") ? "public, max-age=31536000, immutable" : rel.endsWith(".webmanifest") ? "public, max-age=86400" : rel.startsWith("/assets/") || rel.startsWith("/yebente/app/icons/") || rel.startsWith("/selfcustody/icons/") || rel.startsWith("/ktown/icons/") || rel.startsWith("/vuka/icons/") || rel.startsWith("/rent/icons/") || rel.startsWith("/via-alpina/img/") ? "public, max-age=2592000" : "no-cache";
>>>>>>> origin/main
    if (rel.endsWith(".html")) import("./lib/visits.js").then((v) => v.recordVisit(req, url, rel)).catch(() => {});
    sendStatic(req, res, file, headers);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500).end("Server error");
  }
});
server.listen(PORT, () => console.log(`Altradits running on port ${PORT}${PROD ? "" : `: http://localhost:${PORT}  (admin: /admin)`}`));

// Daily, after 06:00 UTC: backup, clean-up and Stan's report to Stanley. The deploy cron pings /healthz
// every 5 minutes, which keeps this process (and timer) alive.
async function maybeRunDaily() {
  if (new Date().getUTCHours() < 6) return;
  const { claimDaily } = await import("./lib/jobs.js");
  if (!(await claimDaily())) return; // one run a day, however many pings arrive
  const { backupNow } = await import("./lib/backup.js");
  console.log("daily backup", await backupNow().catch((e) => `failed: ${e.message}`));
  const { autoClean } = await import("./lib/cleanup.js");
  console.log("daily clean-up", await autoClean().catch((e) => `failed: ${e.message}`));
  await fetch(`${process.env.TRACKER_SERVICE_URL || "http://127.0.0.1:8642"}/api/tracker`, { signal: AbortSignal.timeout(15000) }).then((r) => r.text()).catch((e) => console.error("tracker warm", e.message)); // fresh for Stan's report
  const { sendStanReport } = await import("./lib/stan.js");
  console.log("Stan's report", await sendStanReport().then((r) => r.status).catch((e) => `failed: ${e.message}`));
}
setInterval(() => maybeRunDaily().catch((e) => console.error("daily", e)), 10 * 60 * 1000).unref();
// Hourly, once the node is connected: channel alerts, and whether the node can
// pay every Ye₿ente wallet. The last run is kept in the store, so a restarted
// app neither skips nor repeats it.
async function maybeRunHourly() {
  const { claimHourly } = await import("./lib/jobs.js");
  if (!(await claimHourly())) return; // one run an hour, however many pings arrive
  if (process.env.LND_REST_URL) {
    import("./lib/channels.js").then((c) => c.watchChannels()).catch((e) => console.error("channels", e.message));
    import("./lib/attacks.js").then((a) => a.checkSolvency()).catch((e) => console.error("solvency", e.message));
  }
  import("./lib/bounces.js").then((b) => b.checkBounces()).then((r) => r.bounced && console.log("bounces", r)).catch((e) => console.error("bounces", e.message));
  // kTown: confirm recent pending payments for every shop, not only when a shop opens its app.
  import("./lib/ktown.js").then((k) => k.confirmAllPending()).catch((e) => console.error("ktown confirm", e.message));
}
setInterval(() => maybeRunHourly().catch((e) => console.error("hourly", e)), 10 * 60 * 1000).unref();
// Builder Path reminder to Stanley: once per Nairobi clock hour while today's
// task is open (lib/builder-reminder.js). Checked every 5 minutes so each email
// lands within a few minutes of the hour.
setInterval(() => import("./lib/builder-reminder.js").then((b) => b.maybeSendBuilderReminder()).catch((e) => console.error("builder reminder", e.message)), 5 * 60 * 1000).unref();
// Ye₿ente wallets: credit invoices paid while the app was closed, and flip email
// changes whose 48 hours are up (every 2 minutes). The email flip needs no node.
setInterval(() => {
  if (!["on", "true", "yes", "1"].includes(String(process.env.YEBENTE_WALLETS || "").trim().replace(/^["']|["']$/g, "").toLowerCase())) return;
  import("./lib/ywallet.js").then((y) => y.effectiveEmailChanges()).catch((e) => console.error("yebente email changes", e.message));
  if (process.env.LND_REST_URL) import("./lib/ywallet.js").then((y) => Promise.all([y.settleOpen(), y.reconcilePayments()])).catch((e) => console.error("yebente settle", e.message));
  // Direct M-Pesa payouts with no answer yet: ask Safaricom for their status (#510). Needs no node.
  import("./lib/mpesa-b2c.js").then((b) => b.b2cConfigured() && import("./lib/ywallet.js").then((y) => y.reconcileMobile())).catch((e) => console.error("yebente b2c", e.message));
  // Open M-Pesa buys the callback never answered: ask Daraja, or expire them.
  import("./api/yebente.js").then((a) => a.reconcileBuys()).catch((e) => console.error("yebente buys", e.message));
  // Vuka live ramp: reconcile open STK pushes, hold invoices, LND payouts and B2C/B2B payouts.
  import("./lib/vuka.js").then((v) => v.reconcileVuka()).catch((e) => console.error("vuka reconcile", e.message));
}, 2 * 60 * 1000).unref();
// Every 5 minutes (and on every /healthz ping from deploy/cron.sh): Deadman's
// Switch file/.htaccess integrity check and node total balance check.
async function maybeRunDeadmanChecks() {
  const { runDeadmanChecks } = await import("./lib/deadman.js");
  await runDeadmanChecks({ rootDir: ROOT });
}
setInterval(() => maybeRunDeadmanChecks().catch((e) => console.error("deadman check", e)), 5 * 60 * 1000).unref();

// Once, after the agency moved to altradits/chouMi: its records (test orders
// included) are archived to one owner-only file, then removed from the store.
if (SERVER) setTimeout(() => import("./lib/cleanup.js").then((c) => c.retireAgency()).then((r) => !r.already && console.log("agency records retired", r)).catch((e) => console.error("retire", e.message)), 30 * 1000).unref();

// The host stops an idle app, so the 10-minute timers alone can miss a day.
// Every /healthz ping (the deploy cron, every 5 minutes) also runs what's due.
let checking = false;
function dueJobs() {
  if (checking) return;
  checking = true;
  // Developer webhooks: retry queued deliveries (a cheap no-op when the queue is empty).
  const devWebhooks = fetch(`${process.env.DEVELOPER_SERVICE_URL || "http://127.0.0.1:8643"}/v1/admin/pump-webhooks`, { method: "POST", headers: { Authorization: `Bearer ${process.env.ADMIN_TOKEN || ""}`, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(15000) }).then(async (r) => { if (!r.ok) throw new Error(`dev service ${r.status}`); }).catch((e) => console.error("dev webhooks", e.message));
  const builderReminder = import("./lib/builder-reminder.js").then((b) => b.maybeSendBuilderReminder()).catch((e) => console.error("builder reminder", e.message));
  const vukaReconcile = import("./lib/vuka.js").then((v) => v.reconcileVuka()).catch((e) => console.error("vuka reconcile", e.message));
  Promise.allSettled([maybeRunDaily(), maybeRunHourly(), maybeRunDeadmanChecks(), devWebhooks, builderReminder, vukaReconcile]).then((r) => r.forEach((x) => x.status === "rejected" && console.error("due jobs", x.reason))).finally(() => { checking = false; });
}

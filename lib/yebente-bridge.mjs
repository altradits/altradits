// Self-Custody localhost bridge: opt-in passthrough to the operator's own
// local Wavelength wallets (stage v0.2 inside-the-wallet proof). Ported from
// altradits/yebente server.mjs so the wallet can be developed from this repo
// and served at /self-custody. OFF unless YEBENTE_BRIDGE=1. Localhost Host
// and Origin guards plus a per-start token stay in force: on the public
// domain every bridge route answers 403. It holds no keys and no funds.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import net from "node:net";
import os from "node:os";
import { privateIp, publicFetch } from "./netsafe.js";
import { BOLTZ_API, createReverseSwap, generateReverseKeyMaterial, getReverseLimits, getSwapStatus } from "./boltz.mjs";
import { createRequire } from "node:module";

// Vendored QR encoder (MIT, see lib/qr/LICENSE in the Ye₿ente repo copy here).
const requireCjs = createRequire(import.meta.url);
const QRCodeCore = requireCjs("./qr/core/qrcode.js");
const QRSvg = requireCjs("./qr/renderer/svg-tag.js");

const SECURITY_HEADERS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=()" };
const json = (res, status, body) => res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));

const BRIDGE_ON = process.env.YEBENTE_BRIDGE === "1";
const WAVE_CLI = process.env.WAVE_CLI || "wavecli";
const TOKEN = crypto.randomBytes(24).toString("hex");
// Constant-time token check. Hashing first keeps both sides the same
// length, so timingSafeEqual never throws on a wrong-length guess.
function tokenMatches(given) {
  const a = crypto.createHash("sha256").update(String(given || "")).digest();
  const b = crypto.createHash("sha256").update(TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
}
// One network per bridge instance: mixing Signet and mainnet wallets
// behind one page invites sending on the wrong network. Signet is the
// default. Mainnet additionally needs YEBENTE_BRIDGE_MAINNET=1, so real
// coins can never ride in on a copied Signet command.
const BRIDGE_NETWORK = process.env.BRIDGE_NETWORK || "signet";
if (BRIDGE_NETWORK !== "signet" && BRIDGE_NETWORK !== "mainnet") {
  throw new Error(`Invalid BRIDGE_NETWORK "${BRIDGE_NETWORK}": use signet or mainnet`);
}
if (BRIDGE_NETWORK === "mainnet" && process.env.YEBENTE_BRIDGE_MAINNET !== "1") {
  throw new Error("BRIDGE_NETWORK=mainnet also needs YEBENTE_BRIDGE_MAINNET=1 (explicit mainnet opt-in)");
}
const WALLET_ID_RE = /^[a-z0-9_-]+$/;
function envSuffix(id) { return id.toUpperCase().replace(/-/g, "_"); }
function configuredWalletIds() {
  const ids = [];
  for (const part of (process.env.BRIDGE_WALLETS || "").split(",")) {
    const id = part.trim();
    if (!id) continue;
    if (!WALLET_ID_RE.test(id)) throw new Error(`Invalid wallet id "${id}" in BRIDGE_WALLETS: use lowercase letters, digits, _ or -`);
    if (ids.includes(id)) throw new Error(`Duplicate wallet id "${id}" in BRIDGE_WALLETS`);
    ids.push(id);
  }
  return ids;
}
function buildWallets() {
  const wallets = new Map();
  // BRIDGE_WALLETS lists every wallet this bridge serves. Unset means the
  // default wallet1 alone, as before. Naming wallet3 alone serves only
  // wallet3: no phantom default slot calling wavecli at a datadir that
  // was never created (the missing-tls.cert noise).
  const configured = configuredWalletIds();
  for (const id of configured.length ? configured : ["wallet1"]) {
    const suffix = id === "wallet1" ? "W1" : envSuffix(id);
    const datadir = process.env[`BRIDGE_${suffix}_DATADIR`];
    const rpc = process.env[`BRIDGE_${suffix}_RPC`];
    wallets.set(id, [
      `--network=${BRIDGE_NETWORK}`,
      ...(datadir ? [`--datadir=${datadir}`] : []),
      ...(rpc ? [`--rpcserver=${rpc}`] : []),
    ]);
  }
  return wallets;
}
const WALLETS = buildWallets();
// Display labels only: ids stay as configured for routes, env names
// and stored choices. BRIDGE_W1_LABEL names the default wallet;
// BRIDGE_<ID>_LABEL names an extra one. Unset means the page
// falls back to "Wallet N", and a per-device name on the page wins over
// this label.
function walletLabels() {
  const labels = new Map();
  const pick = (env) => {
    const v = String(process.env[env] || "").trim().slice(0, 32);
    return v || null;
  };
  labels.set("wallet1", pick("BRIDGE_W1_LABEL"));
  for (const id of configuredWalletIds()) labels.set(id, pick(`BRIDGE_${envSuffix(id)}_LABEL`));
  return labels;
}
const WALLET_LABELS = walletLabels();
const bridgePasswords = new Map();
function walletPasswordFile(walletId) {
  let perWallet = "";
  if (walletId === "wallet1") perWallet = process.env.BRIDGE_W1_PASSWORD_FILE || "";
  else perWallet = process.env[`BRIDGE_${envSuffix(walletId)}_PASSWORD_FILE`] || "";
  return perWallet || process.env.BRIDGE_PASSWORD_FILE || "";
}
function walletDatadir(walletId) {
  const suffix = walletId === "wallet1" ? "W1" : envSuffix(walletId);
  return process.env[`BRIDGE_${suffix}_DATADIR`] || path.join(os.homedir(), ".waved");
}
const restoreBusy = new Set();
function password(walletId) {
  // Cache only a found password: a missing file at startup must not block
  // sign-in forever when the operator creates the file later.
  if (bridgePasswords.has(walletId)) return bridgePasswords.get(walletId);
  // Per-wallet files first (BRIDGE_W1_PASSWORD_FILE for wallet1,
  // BRIDGE_<ID>_PASSWORD_FILE for an extra wallet), then the shared
  // BRIDGE_PASSWORD_FILE fallback.
  const file = walletPasswordFile(walletId);
  let pw = "";
  try { pw = file ? fs.readFileSync(file, "utf8").trim() : ""; } catch { pw = ""; }
  if (pw) bridgePasswords.set(walletId, pw);
  return pw;
}
function runWave(walletId, args, timeoutMs = 60000, extraEnv = {}) {
  return new Promise((resolve) => {
    execFile(WAVE_CLI, [...(WALLETS.get(walletId) || []), ...args], {
      timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, ...extraEnv },
    }, (err, stdout, stderr) => {
      const out = `${stdout || ""}${stderr || ""}`;
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out });
    });
  });
}
// Spawn variant for the one call that must deliver a secret on stdin
// (restore password). execFile ignores the input option in this runtime,
// which would hang the child waiting for a line that never arrives.
function runWaveWithInput(walletId, args, timeoutMs, input) {
  return new Promise((resolve) => {
    const child = spawn(WAVE_CLI, [...(WALLETS.get(walletId) || []), ...args], { env: { ...process.env } });
    let out = "";
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code: typeof code === "number" ? code : 1, out });
    };
    const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } }, timeoutMs);
    const pump = (d) => { out += d; if (out.length > 4 * 1024 * 1024) { try { child.kill("SIGKILL"); } catch { /* gone */ } } };
    child.stdout.on("data", pump);
    child.stderr.on("data", pump);
    child.on("error", () => finish(1));
    child.on("close", (code) => finish(code));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}
function parseLoose(text) {
  // wavecli send prints phase lines before its JSON and may print more after
  // it, so extract the first balanced JSON value instead of parsing to EOF.
  const start = text.search(/[[{]/);
  if (start < 0) return null;
  const open = text[start], close = open === "{" ? "}" : "]";
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) { try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; } }
    }
  }
  return null;
}
function waveJson(res, r, fallbackMsg) {
  const data = parseLoose(r.out);
  if (data && !data.error) return json(res, 200, data);
  const msg = data?.error?.message || r.out.trim().slice(0, 300) || fallbackMsg;
  return json(res, 502, { error: msg });
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    let done = false;
    let over = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    req.on("data", (chunk) => {
      // Once over the limit, resolve null at once (the handler answers 400)
      // and discard the rest of the upload. Destroying the socket here
      // would RST the connection before that 400 reaches the client.
      if (over) return;
      data += chunk;
      if (data.length > 65536) { over = true; data = ""; finish(null); }
    });
    req.on("end", () => { try { finish(JSON.parse(data || "{}")); } catch { finish(null); } });
    req.on("error", () => finish(null));
  });
}
async function getInfo(walletId) {
  const r = await runWave(walletId, ["getinfo"], 20000);
  return parseLoose(r.out);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- LNURL-pay / Lightning address resolution (send side) ------------------
// The page cannot fetch LNURL endpoints itself (mixed content and CORS), so
// the localhost bridge resolves them: metadata first, then the invoice for
// a chosen amount.
const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function bech32DecodePayload(str) {
  const s = String(str || "").trim().toLowerCase();
  const sep = s.lastIndexOf("1");
  if (sep < 1 || s.length < sep + 8) return null;
  const hrp = s.slice(0, sep);
  if (!/^[a-z0-9]+$/.test(hrp)) return null;
  const data = [];
  for (const c of s.slice(sep + 1)) {
    const v = BECH32_CHARSET.indexOf(c);
    if (v < 0) return null;
    data.push(v);
  }
  const hrpExpand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
  let chk = 1;
  for (const v of [...hrpExpand, ...data]) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3][i];
  }
  if (chk !== 1) return null;
  let acc = 0, bits = 0;
  const bytes = [];
  for (const v of data.slice(0, -6)) {
    acc = ((acc << 5) | v) >>> 0;
    bits += 5;
    while (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 0xff); }
  }
  if (bits >= 5) return null;
  return Buffer.from(bytes).toString("utf8");
}
// Segwit address checksum (BIP-173 bech32 for witness v0, BIP-350
// bech32m for v1+). The shape regex alone accepted an address with a
// corrupted final character, and the daemon preview priced it. Verify
// the polymod checksum and witness program length here, server side,
// before any wavecli call can price or send to a bad address.
function segwitAddressOk(addr) {
  const s = String(addr || "").trim().toLowerCase();
  const sep = s.lastIndexOf("1");
  if (sep < 1 || s.length < 14 || s.length > 90) return false;
  const hrp = s.slice(0, sep);
  if (!["bc", "tb", "bcrt"].includes(hrp)) return false;
  const data = [];
  for (const c of s.slice(sep + 1)) {
    const v = BECH32_CHARSET.indexOf(c);
    if (v < 0) return false;
    data.push(v);
  }
  if (data.length < 7) return false;
  const ver = data[0];
  if (ver > 16) return false;
  const hrpExpand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
  let chk = 1;
  for (const v of [...hrpExpand, ...data]) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3][i];
  }
  if (chk !== (ver === 0 ? 1 : 0x2bc830a3)) return false;
  let acc = 0, bits = 0;
  const bytes = [];
  for (const v of data.slice(1, -6)) {
    acc = ((acc << 5) | v) >>> 0;
    bits += 5;
    while (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 0xff); }
  }
  if (bits >= 5) return false;
  if (bits > 0 && (acc & ((1 << bits) - 1)) !== 0) return false;
  if (bytes.length < 2 || bytes.length > 40) return false;
  if (ver === 0 && bytes.length !== 20 && bytes.length !== 32) return false;
  return true;
}
// Boltz reverse receive: the destination is always the daemon's own
// boarding address for this wallet, re-derived per create. A client
// supplied address is never used for settlement here.
function findBoardingAddress(data) {
  const wantPrefix = BRIDGE_NETWORK === "mainnet" ? "bc1" : "tb1";
  const seen = new Set();
  const walk = (v) => {
    if (typeof v === "string") {
      const s = v.trim().toLowerCase();
      return s.startsWith(wantPrefix) && segwitAddressOk(s) ? s : null;
    }
    if (!v || typeof v !== "object" || seen.has(v)) return null;
    seen.add(v);
    for (const child of Object.values(v)) { const hit = walk(child); if (hit) return hit; }
    return null;
  };
  return walk(data);
}
// Persisted per-swap secrets (0600 JSON, keyed by preimage hash before
// the create call and by swap id after). The record must exist before
// any invoice is issued: an unpersisted invoice strands payer funds.
const BOLTZ_STATE_FILE = String(process.env.BOLTZ_STATE_FILE || path.join(os.homedir(), ".yebente-boltz-swaps.json"));
function loadBoltzRecords() {
  try {
    const parsed = JSON.parse(fs.readFileSync(BOLTZ_STATE_FILE, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function saveBoltzRecords(records) {
  fs.mkdirSync(path.dirname(BOLTZ_STATE_FILE), { recursive: true });
  const tmp = `${BOLTZ_STATE_FILE}.tmp${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(records) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, BOLTZ_STATE_FILE);
  fs.chmodSync(BOLTZ_STATE_FILE, 0o600);
}
function persistBoltzRecord(key, record) {
  const records = loadBoltzRecords();
  records[key] = record;
  saveBoltzRecords(records);
}
// Lifecycle hygiene only: in direct-payment mode Boltz pays the boarding
// address itself, so the poller just retires records at terminal status.
let boltzWatcherTimer = null;
let boltzWatcherBusy = false;
async function pollBoltzSwaps() {
  if (boltzWatcherBusy) return;
  boltzWatcherBusy = true;
  try {
    const records = loadBoltzRecords();
    let changed = false;
    for (const [key, rec] of Object.entries(records)) {
      if (!rec || typeof rec.id !== "string" || !rec.id) continue;
      let status = "";
      try { status = await getSwapStatus({ baseUrl: BOLTZ_API, id: rec.id }); } catch { continue; }
      if (status === "invoice.settled" || status === "swap.expired" || status === "transaction.refunded") {
        delete records[key]; changed = true;
      }
    }
    if (changed) { try { saveBoltzRecords(records); } catch { /* hygiene only */ } }
  } finally { boltzWatcherBusy = false; }
}
function ensureBoltzWatcher() {
  if (boltzWatcherTimer) return;
  boltzWatcherTimer = setInterval(() => { void pollBoltzSwaps(); }, 30000);
  boltzWatcherTimer.unref?.();
}
function lnurlInputUrl(input) {
  const s = String(input || "").trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (/^lnurl1[0-9a-z]+$/i.test(s)) return bech32DecodePayload(s);
  const at = s.match(/^([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)$/);
  if (at) return `https://${at[2]}/.well-known/lnurlp/${encodeURIComponent(at[1])}`;
  return null;
}
function guardedUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.username || u.password) return null;
  const host = String(u.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  const loopback = host === "127.0.0.1" || host === "localhost" || host.endsWith(".localhost") || host === "::1";
  if (u.protocol === "http:") return loopback ? u : null;
  if (u.protocol !== "https:") return null;
  if (loopback) return null;
  if (net.isIP(host) && privateIp(host)) return null;
  return u;
}
function plainErr(msg) { return Object.assign(new Error(msg), { plain: true }); }
function plainFetchError(e) {
  if (e && e.plain) return e.message;
  if (e && (e.name === "AbortError" || e.name === "TimeoutError")) return "timed out after 8 seconds";
  if (e instanceof SyntaxError) return "answered something that is not JSON";
  return "no reply";
}
async function fetchJsonCapped(u) {
  // Every hop is checked before it is followed: a redirect may only land on
  // another guarded address, and non-loopback hops go through the shared
  // public fetch, which refuses private addresses at connection time (so a
  // public name answering with a private IP never gets connected to).
  let current = u;
  for (let hop = 0; hop <= 3; hop++) {
    let r;
    try {
      r = current.protocol === "http:"
        ? await fetch(current, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" }, redirect: "manual" })
        : await publicFetch(current, { timeout: 8000, headers: { Accept: "application/json" }, maxBytes: 65536 });
    } catch (e) {
      if (e && /public website/.test(e.message || "")) throw plainErr("that address isn't a public website");
      throw e;
    }
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get("location");
      let next = null;
      if (loc) { try { next = guardedUrl(new URL(loc, current)); } catch { next = null; } }
      if (!next) throw plainErr("the endpoint redirected somewhere unsafe");
      if (hop === 3) throw plainErr("the endpoint redirected too many times");
      current = next;
      continue;
    }
    if (!r.ok) throw plainErr("the endpoint answered " + r.status);
    if (Number(r.headers.get("content-length") || 0) > 65536) throw plainErr("the endpoint reply is too large");
    const text = await r.text();
    if (text.length > 65536) throw plainErr("the endpoint reply is too large");
    return JSON.parse(text);
  }
  throw plainErr("the endpoint redirected too many times");
}



// Relay pairing: the hosted page cannot reach this loopback bridge, so an
// operator can pair it through the dumb relay in lib/relay.mjs. The
// pairing string (ye-relay1:mailbox:secret) is a spend-capable credential
// exactly like an NWC connection string: anyone holding it can drive this
// bridge until the operator pairs again. The bridge re-registers its
// mailbox automatically if the relay loses it, so a server restart never
// strands the page. Envelopes are sealed
// with AES-256-GCM under a key derived from the secret; the relay only
// ever sees ciphertext. Sealed requests run through the same handleBridge
// guards with the bridge's own token, and /bridge/session plus
// /bridge/relay-pair are never reachable through the relay.
const RELAY_URL = String(process.env.RELAY_URL || "https://altradits.com").replace(/\/+$/, "");
const RELAY_POLL_MS = Number(process.env.RELAY_POLL_MS || 1500);
let relayPair = null;
let relayTimer = null;
// Idempotency for sealed requests: a retried envelope (same id) must not
// run twice. Results are cached for 10 minutes and replayed instead, so
// a lost relay answer can be re-asked for safely, even for a send.
const RELAY_SEEN_TTL_MS = 10 * 60 * 1000;
const relaySeen = new Map();
function relaySeenPrune() {
  const cut = Date.now() - RELAY_SEEN_TTL_MS;
  for (const [id, seen] of relaySeen) if (seen.at < cut) relaySeen.delete(id);
}

function relayKeys(secret) {
  return {
    encKey: crypto.createHash("sha256").update(`ye-relay-enc:${secret}`).digest(),
    auth: crypto.createHash("sha256").update(`ye-relay-auth:${secret}`).digest("hex"),
  };
}

function sealPayload(encKey, obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(obj), "utf8"), cipher.final()]);
  return Buffer.concat([iv, ct, cipher.getAuthTag()]).toString("base64");
}

function unsealPayload(encKey, payload) {
  const buf = Buffer.from(String(payload), "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encKey, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(buf.length - 16));
  return JSON.parse(Buffer.concat([decipher.update(buf.subarray(12, buf.length - 16)), decipher.final()]).toString("utf8"));
}

function dispatchSealed(method, path, bodyObj) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    req.headers = { host: "127.0.0.1", "x-ye-bridge-token": TOKEN, "content-type": "application/json" };
    req.socket = { remoteAddress: "127.0.0.1" };
    req.yeSealed = true;
    const chunks = [];
    let settled = false;
    const res = {
      headersSent: false,
      status: 200,
      writeHead(status) { this.status = status; this.headersSent = true; return this; },
      end(data) {
        if (settled) return;
        settled = true;
        chunks.push(data || "");
        let body = {};
        try { body = JSON.parse(chunks.join("")); } catch { body = {}; }
        resolve({ status: this.status, body });
      },
    };
    handleBridge(req, res, path).catch(() => res.end(JSON.stringify({ error: "bridge error" })));
    const payload = bodyObj === undefined ? "" : JSON.stringify(bodyObj);
    setTimeout(() => {
      if (payload) req.emit("data", Buffer.from(payload));
      req.emit("end");
    }, 0);
  });
}

async function relayTick() {
  const pair = relayPair;
  if (!pair || pair.busy) return;
  pair.busy = true;
  try {
    const u = `${RELAY_URL}/relay/poll?mailbox=${pair.mailbox}&box=bridge&after=${pair.after}`;
    const r = await publicFetch(u, { headers: { "x-relay-auth": pair.auth }, signal: AbortSignal.timeout(10000) });
    if (r.status === 404) { await createRelayMailbox(pair); return; }
    if (!r.ok) return;
    const data = await r.json().catch(() => null);
    if (typeof data?.latest === "number" && data.latest < pair.after) pair.after = 0;
    for (const ev of data?.events || []) {
      pair.after = Math.max(pair.after, ev.seq);
      let msg;
      try { msg = unsealPayload(pair.encKey, ev.payload); } catch { continue; }
      const path = String(msg.path || "");
      if (!path.startsWith("/bridge/") || path === "/bridge/session" || path === "/bridge/relay-pair" || /^\/bridge\/[a-z0-9_-]+\/restore$/.test(path)) continue;
      const opId = typeof msg.id === "string" && msg.id ? msg.id : null;
      relaySeenPrune();
      let out = opId ? relaySeen.get(opId) : null;
      if (out) {
        out = { status: out.status, body: out.body };
      } else if (typeof msg.ts === "number" && Date.now() - msg.ts > 120000) {
        // Sealed long before the bridge could poll it (or replayed):
        // never execute work from an old envelope.
        out = { status: 408, body: { error: "Stale sealed request. Send it again." } };
      } else {
        out = await dispatchSealed(msg.method === "POST" ? "POST" : "GET", path, msg.body);
        if (opId) relaySeen.set(opId, { at: Date.now(), status: out.status, body: out.body });
      }
      const payload = sealPayload(pair.encKey, { id: msg.id, ts: Date.now(), nonce: crypto.randomBytes(16).toString("hex"), status: out.status, body: out.body });
      const replyBody = JSON.stringify({ mailbox: pair.mailbox, box: "page", payload });
      const replyHeaders = { "Content-Type": "application/json", "x-relay-auth": pair.auth };
      let sentReply = await publicFetch(`${RELAY_URL}/relay/send`, {
        method: "POST",
        headers: replyHeaders,
        body: replyBody,
        signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      if (sentReply && sentReply.status === 404 && await createRelayMailbox(pair)) {
        await publicFetch(`${RELAY_URL}/relay/send`, {
          method: "POST",
          headers: replyHeaders,
          body: replyBody,
          signal: AbortSignal.timeout(10000),
        }).catch(() => null);
      }
    }
  } catch { /* relay down or mailbox gone: retry next tick */ }
  finally { pair.busy = false; }
}

function startRelayPoller() {
  if (relayTimer) return;
  relayTimer = setInterval(() => { void relayTick(); }, Math.max(100, RELAY_POLL_MS));
  relayTimer.unref?.();
}

// Registering the mailbox is idempotent on the relay (same mailbox and
// auth returns ok), so the bridge can simply re-register whenever the
// relay has forgotten it: after a server restart that lost state, after
// the 24 hour mailbox expiry, or when a reply send answers 404. The
// pairing string the page holds never changes, so re-pairing is never
// needed again.
async function createRelayMailbox(pair) {
  const created = await publicFetch(`${RELAY_URL}/relay/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mailbox: pair.mailbox, auth: pair.auth }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (created && created.ok) { pair.after = 0; return true; }
  return false;
}

// Optional operator-side persistence: with RELAY_PAIR_FILE set, a minted
// pairing is saved there (mode 600) and reloaded at startup, so even a
// bridge restart keeps the same pairing string working. Anyone holding
// the file can spend from the paired wallet, same as the string itself.
const RELAY_PAIR_FILE = String(process.env.RELAY_PAIR_FILE || "");
let relayPairTried = false;
function saveRelayPairFile(pairing) {
  if (!RELAY_PAIR_FILE) return;
  try {
    fs.mkdirSync(path.dirname(RELAY_PAIR_FILE), { recursive: true });
    const tmp = `${RELAY_PAIR_FILE}.tmp${process.pid}`;
    fs.writeFileSync(tmp, pairing + "\n", { mode: 0o600 });
    fs.renameSync(tmp, RELAY_PAIR_FILE);
    fs.chmodSync(RELAY_PAIR_FILE, 0o600);
  } catch { /* the pairing was still returned to the caller */ }
}
function loadRelayPairFile() {
  if (relayPair || relayPairTried || !RELAY_PAIR_FILE) return;
  relayPairTried = true;
  try {
    const parts = fs.readFileSync(RELAY_PAIR_FILE, "utf8").trim().split(":");
    if (parts[0] !== "ye-relay1" || parts.length !== 3) return;
    const { encKey, auth } = relayKeys(parts[2]);
    relayPair = { mailbox: parts[1], secret: parts[2], encKey, auth, after: 0, busy: false };
    startRelayPoller();
  } catch { /* no saved pairing yet */ }
}
loadRelayPairFile();

async function handleBridge(req, res, pathname) {
  if (!BRIDGE_ON) return json(res, 404, { error: "Not found" });
  // Localhost only: the Host header must name this machine. The per-start
  // token below keeps other local processes and websites out of the bridge.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || "")) return json(res, 403, { error: "Forbidden" });
  // Browsers send Origin on cross-origin requests. A website on another
  // origin must not mint a session or drive the bridge from the visitor's
  // browser; the wallet page itself always runs on a localhost origin.
  const origin = req.headers.origin;
  if (origin) {
    let ownOrigin = false;
    try { const u = new URL(origin); ownOrigin = u.hostname === "localhost" || u.hostname === "127.0.0.1"; } catch { ownOrigin = false; }
    if (!ownOrigin) return json(res, 403, { error: "Forbidden" });
  }
  if (pathname === "/bridge/session" && req.method === "GET") {
    var remoteAddr = (req.socket && req.socket.remoteAddress) || "";
    var loopback = req.yeSealed === true || remoteAddr === "127.0.0.1" || remoteAddr === "::1" || remoteAddr === "::ffff:127.0.0.1" || remoteAddr.indexOf("127.") === 0;
    if (!loopback) return json(res, 403, { error: "Forbidden" });
    return json(res, 200, { token: TOKEN });
  }
  if (!tokenMatches(req.headers["x-ye-bridge-token"])) return json(res, 401, { error: "Unauthorized" });

  if (pathname === "/bridge/relay-pair" && req.method === "POST") {
    const mailbox = crypto.randomBytes(16).toString("hex");
    const secret = crypto.randomBytes(32).toString("hex");
    const { encKey, auth } = relayKeys(secret);
    const pair = { mailbox, secret, encKey, auth, after: 0, busy: false };
    if (!(await createRelayMailbox(pair))) return json(res, 502, { error: "Relay unreachable. Is RELAY=1 on the server?" });
    relayPair = pair;
    relayPairTried = true;
    startRelayPoller();
    const pairing = `ye-relay1:${mailbox}:${secret}`;
    saveRelayPairFile(pairing);
    return json(res, 200, { pairing, relayUrl: RELAY_URL });
  }

  if (pathname === "/bridge/status" && req.method === "GET") {
    const wallets = [];
    for (const id of WALLETS.keys()) {
      const info = await getInfo(id);
      wallets.push({
        id,
        label: WALLET_LABELS.get(id) || null,
        ready: !!info && info.wallet_state === "WALLET_STATE_READY",
        state: info?.wallet_state || "unknown",
        network: info?.network || BRIDGE_NETWORK,
        blockHeight: info?.block_height ?? null,
      });
    }
    return json(res, 200, { bridge: true, network: BRIDGE_NETWORK, wallets });
  }

  if (pathname === "/bridge/qr" && req.method === "POST") {
    const body = await readBody(req);
    if (body === null) return json(res, 400, { error: "Bad JSON" });
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 1600) return json(res, 400, { error: "text must be 1 to 1600 characters" });
    try {
      const data = QRCodeCore.create(text, { errorCorrectionLevel: "H" });
      return json(res, 200, { svg: QRSvg.render(data, { margin: 2 }) });
    } catch {
      return json(res, 400, { error: "text does not fit in a QR code" });
    }
  }

  if (pathname === "/bridge/resolve" && req.method === "POST") {
    const body = await readBody(req);
    if (body === null) return json(res, 400, { error: "Bad JSON" });
    const metaUrl = guardedUrl(lnurlInputUrl(body.input) || "");
    if (!metaUrl) return json(res, 400, { error: "Enter an LNURL, a Lightning address like name@domain, or an https LNURL URL" });
    let meta;
    try { meta = await fetchJsonCapped(metaUrl); }
    catch (e) { return json(res, 502, { error: "That address could not be reached: " + plainFetchError(e) + "." }); }
    if (!meta || meta.tag !== "payRequest" || typeof meta.callback !== "string") return json(res, 502, { error: "That endpoint does not offer LNURL-pay" });
    const cbUrl = guardedUrl(meta.callback);
    if (!cbUrl) return json(res, 502, { error: "That endpoint gave an unsafe callback address" });
    const minS = Number.isInteger(meta.minSendable) ? meta.minSendable : null;
    const maxS = Number.isInteger(meta.maxSendable) ? meta.maxSendable : null;
    if (body.amt === undefined) return json(res, 200, { kind: "metadata", minSendable: minS, maxSendable: maxS });
    const amt = Number(body.amt);
    if (!Number.isInteger(amt) || amt < 1) return json(res, 400, { error: "amt must be a whole number of sats" });
    const msat = amt * 1000;
    if (minS !== null && msat < minS) return json(res, 400, { error: "Amount is below this endpoint's minimum" });
    if (maxS !== null && msat > maxS) return json(res, 400, { error: "Amount is above this endpoint's maximum" });
    cbUrl.searchParams.set("amount", String(msat));
    let invData;
    try { invData = await fetchJsonCapped(cbUrl); }
    catch (e) { return json(res, 502, { error: "No invoice came back: " + plainFetchError(e) + "." }); }
    const pr = typeof invData?.pr === "string" ? invData.pr : typeof invData?.invoice === "string" ? invData.invoice : "";
    if (!/^ln[A-Za-z0-9]{20,2000}$/.test(pr)) return json(res, 502, { error: "That endpoint answered without a valid invoice" });
    return json(res, 200, { invoice: pr, amountSat: amt });
  }

  const m = pathname.match(/^\/bridge\/([a-z0-9_-]+)\/(balance|recv|send|activity|unlock|restore)$/);
  if (!m || req.method !== "POST") return json(res, 404, { error: "Not found" });
  const [, walletId, action] = m;
  if (!WALLETS.has(walletId)) return json(res, 404, { error: "Not found" });
  const body = await readBody(req);
  if (body === null) return json(res, 400, { error: "Bad JSON" });

  if (action === "restore") {
    // Restore-from-words runs only from the local page on this machine:
    // the relay guard above never forwards these paths, and sealed relay
    // envelopes are refused here too. The mnemonic goes to wavecli in a
    // 0600 temp file (deleted in every exit path) and the password on
    // stdin only. wavecli output is never returned: on create it can
    // print the mnemonic to stderr, and this endpoint must not echo it.
    if (req.yeSealed) return json(res, 403, { error: "Restore runs only on this machine, never through the relay" });
    if (restoreBusy.has(walletId)) return json(res, 409, { error: "A restore is already running for this wallet" });
    const words = String(body.mnemonic || "").trim().split(/\s+/).filter(Boolean);
    if (words.length !== 24 || !words.every((w) => /^[a-z]+$/.test(w))) return json(res, 400, { error: "mnemonic must be 24 lowercase words" });
    const pw = typeof body.password === "string" ? body.password : "";
    if (pw.length < 8) return json(res, 400, { error: "password must be at least 8 characters" });
    const before = await getInfo(walletId);
    if (before?.wallet_state === "WALLET_STATE_READY") return json(res, 409, { error: "This wallet already exists on this machine. Restore needs a fresh wallet." });
    restoreBusy.add(walletId);
    let tmpFile = "";
    try {
      const datadir = walletDatadir(walletId);
      fs.mkdirSync(datadir, { recursive: true });
      tmpFile = path.join(datadir, `.restore-${crypto.randomBytes(6).toString("hex")}.mnemonic`);
      const fd = fs.openSync(tmpFile, "wx", 0o600);
      try { fs.writeSync(fd, words.join(" ") + "\n"); } finally { fs.closeSync(fd); }
      const r = await runWaveWithInput(walletId, ["--timeout=0", "create", "--mnemonic-file", tmpFile, "--recover", "--password-stdin"], 600000, pw + "\n");
      const data = parseLoose(r.out);
      if (r.code !== 0 || (data && data.error)) {
        return json(res, 502, { error: "Restore did not finish. Check with wavecli getinfo on this machine." });
      }
    } catch {
      return json(res, 502, { error: "Restore did not finish. Check with wavecli getinfo on this machine." });
    } finally {
      restoreBusy.delete(walletId);
      if (tmpFile) { try { fs.rmSync(tmpFile, { force: true }); } catch { /* already gone */ } }
    }
    // Keep the operator password file in step when one is configured, so
    // the next bridge start can unlock without hand edits.
    let passwordFileUpdated = false;
    const pwFile = walletPasswordFile(walletId);
    if (pwFile) {
      try { fs.writeFileSync(pwFile, pw + "\n", { mode: 0o600 }); bridgePasswords.set(walletId, pw); passwordFileUpdated = true; } catch { passwordFileUpdated = false; }
    }
    return json(res, 200, { ok: true, wallet: walletId, network: BRIDGE_NETWORK, passwordFileUpdated });
  }

  if (action === "balance") {
    const r = await runWave(walletId, ["balance"]);
    return waveJson(res, r, "balance failed");
  }

  if (action === "activity") {
    const r = await runWave(walletId, ["activity", "--format", "json"]);
    return waveJson(res, r, "activity failed");
  }

  if (action === "recv") {
    if (body.onchain === true) {
      const r = await runWave(walletId, ["recv", "--onchain"]);
      return waveJson(res, r, "boarding address failed");
    }
    if (body.boltz === true) {
      const amt = Number(body.amt);
      if (!Number.isInteger(amt) || amt < 1 || amt > Number.MAX_SAFE_INTEGER) return json(res, 400, { error: "amt must be a whole number of sats" });
      const derived = await runWave(walletId, ["recv", "--onchain"]);
      const derivedData = parseLoose(derived.out);
      const boarding = derivedData && !derivedData.error ? findBoardingAddress(derivedData) : null;
      if (!boarding) return json(res, 502, { error: "boarding address failed" });
      const fallback = () => json(res, 200, { fallback: true, address: boarding, amountSat: amt, id: null, invoice: null, onchainAmount: null });
      if (BRIDGE_NETWORK !== "mainnet") return fallback();
      let limits;
      try { limits = await getReverseLimits({ baseUrl: BOLTZ_API }); }
      catch { return fallback(); }
      if (amt < limits.minimal || amt > limits.maximal) return fallback();
      const keyMat = generateReverseKeyMaterial(boarding);
      const record = {
        id: null,
        preimageHex: keyMat.preimageHex,
        claimPrivHex: keyMat.claimPrivHex,
        refundPrivHex: keyMat.refundPrivHex,
        destinationAddress: boarding,
        invoiceAmount: amt,
        onchainAmount: null,
        createdAt: new Date().toISOString(),
      };
      try { persistBoltzRecord(keyMat.preimageHashHex, record); }
      catch { return fallback(); }
      let created;
      try {
        created = await createReverseSwap({
          baseUrl: BOLTZ_API,
          invoiceAmountSat: amt,
          claimPublicKeyHex: keyMat.claimPublicKeyHex,
          preimageHashHex: keyMat.preimageHashHex,
          pairHash: limits.hash,
          destinationAddress: boarding,
          addressSignatureHex: keyMat.addressSignatureHex,
        });
      } catch { return fallback(); }
      record.id = created.id;
      record.onchainAmount = created.onchainAmount;
      try { persistBoltzRecord(created.id, record); }
      catch { return fallback(); }
      ensureBoltzWatcher();
      return json(res, 200, { invoice: created.invoice, amountSat: amt, onchainAmount: created.onchainAmount, expectedOnchainAmount: created.onchainAmount, id: created.id, address: boarding, timeoutBlockHeight: created.timeoutBlockHeight });
    }
    const amt = Number(body.amt);
    if (!Number.isInteger(amt) || amt < 1 || amt > Number.MAX_SAFE_INTEGER) return json(res, 400, { error: "amt must be a whole number of sats" });
    const args = ["recv", "--offchain", "--amt", String(amt)];
    if (typeof body.memo === "string" && body.memo.trim()) args.push("--memo", body.memo.trim().slice(0, 200));
    const r = await runWave(walletId, args, 120000);
    return waveJson(res, r, "invoice creation failed");
  }

  if (action === "send") {
    if (body.onchain === true) {
      const address = typeof body.address === "string" ? body.address.trim() : "";
      const amt = Number(body.amt);
      if (!/^((tb1|bcrt1|bc1q|bc1)[a-z0-9]{10,90})$/i.test(address) || !segwitAddressOk(address)) return json(res, 400, { error: "address must be a bech32 on-chain address" });
      if (!Number.isInteger(amt) || amt < 1 || amt > Number.MAX_SAFE_INTEGER) return json(res, 400, { error: "amt must be a whole number of sats" });
      const args = ["send", address, "--onchain", "--amt", String(amt), "--force"];
      if (body.preview === true) args.push("--dry-run");
      const r = await runWave(walletId, args, 330000);
      return waveJson(res, r, "on-chain send failed");
    }
    const invoice = typeof body.invoice === "string" ? body.invoice.trim() : "";
    if (!/^ln[A-Za-z0-9]{20,2000}$/.test(invoice)) return json(res, 400, { error: "invoice must be a BOLT-11 invoice" });
    const args = ["send", invoice, "--offchain", "--force"];
    if (body.preview === true) args.push("--dry-run");
    const r = await runWave(walletId, args, 330000);
    return waveJson(res, r, "send failed");
  }

  // action === "unlock": the password lives only in a server-side file the
  // operator controls (0600). It is never sent to or stored by the browser.
  const pw = password(walletId);
  if (!pw) return json(res, 400, { error: "Set a bridge password file on the server to enable wallet sign-in" });
  await runWave(walletId, ["unlock"], 60000, { WAVED_WALLET_PASSWORD: pw });
  for (let i = 0; i < 10; i++) {
    const info = await getInfo(walletId);
    if (info?.wallet_state === "WALLET_STATE_READY") return json(res, 200, { ok: true, state: info.wallet_state });
    await sleep(2000);
  }
  return json(res, 502, { error: "Wallet not ready yet. Check with wavecli getinfo." });
}

const RATES_FRESH_MS = 5 * 60 * 1000;
const RATES_STALE_MS = 60 * 60 * 1000;
const RATES_EA = ["KES", "UGX", "TZS", "ETB", "RWF", "BIF", "SSP", "SOS", "CDF"];
let ratesCache = null;
let ratesInflight = null;
const MEMPOOL_API = (process.env.YEBENTE_MEMPOOL_API || "https://mempool.space/api").replace(/\/$/, "");
async function fetchBtcUsd(deadline) {
  const tries = [
    async (signal) => Number((await (await fetch(`${MEMPOOL_API}/v1/prices`, { signal })).json())?.USD),
    async (signal) => Number((await (await fetch("https://api.kraken.com/0/public/Ticker?pair=XBTUSD", { signal })).json())?.result?.XXBTZUSD?.c?.[0]),
    async (signal) => Number((await (await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd", { signal })).json())?.bitcoin?.usd),
    async (signal) => Number((await (await fetch("https://www.bitstamp.net/api/v2/ticker/btcusd", { signal })).json())?.last),
    async (signal) => Number((await (await fetch("https://blockchain.info/ticker", { signal })).json())?.USD?.last),
  ];
  for (const fn of tries) {
    const remain = deadline - Date.now();
    if (remain <= 0) break;
    try {
      const v = await fn(AbortSignal.timeout(Math.min(5000, remain)));
      if (v > 0) return v;
    } catch {}
  }
  return 0;
}
async function fetchRates() {
  const deadline = Date.now() + 9000;
  const usd = await fetchBtcUsd(deadline);
  if (!(usd > 0)) return null;
  const out = { USD: usd };
  try {
    const remain = deadline - Date.now();
    if (remain > 500) {
      const fx = await (await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(remain) })).json();
      for (const c of RATES_EA) {
        const per = Number(fx?.rates?.[c]);
        if (per > 0) out[c] = usd * per;
      }
    }
  } catch {}
  if (ratesCache?.rates?.USD > 0) {
    for (const c of RATES_EA) {
      if (!(out[c] > 0) && ratesCache.rates[c] > 0) out[c] = ratesCache.rates[c] * (usd / ratesCache.rates.USD);
    }
  }
  return out;
}
function getRates() {
  if (ratesCache && Date.now() - ratesCache.at < RATES_FRESH_MS) return Promise.resolve(ratesCache.rates);
  if (!ratesInflight) {
    ratesInflight = fetchRates().then((rates) => {
      if (rates && rates.USD > 0) ratesCache = { rates, at: Date.now() };
      if (ratesCache && Date.now() - ratesCache.at < RATES_STALE_MS) return ratesCache.rates;
      return null;
    }).catch(() => (ratesCache && Date.now() - ratesCache.at < RATES_STALE_MS ? ratesCache.rates : null))
      .finally(() => { ratesInflight = null; });
  }
  return ratesInflight;
}

// Read-only price feed for the wallet page (converted amounts). Same-origin
// only; the page CSP allows connect-src 'self' and nothing else.
async function handleRates(res) {
  const rates = await getRates();
  if (!rates) return json(res, 502, { error: "rates unavailable" });
  // Public price data: edge-cacheable for 30s so repeat wallet views skip the origin round trip. Errors stay no-store.
  return res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": "application/json", "Cache-Control": "public, max-age=30, s-maxage=30" }).end(JSON.stringify(rates));
}

export { handleBridge, handleRates, getRates, BRIDGE_ON, BRIDGE_NETWORK };

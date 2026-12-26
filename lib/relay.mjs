import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Dumb sealed-mailbox relay for the Self-Custody bridge. It stores opaque
// encrypted payloads in memory only: no keys, no plaintext wallet
// operations. A browser page and the operator's local bridge exchange
// sealed envelopes here so the hosted page at /self-custody can drive a
// bridge running anywhere, while the public server itself never touches
// wallet keys or funds. OFF unless RELAY=1. Mailboxes expire after 24
// hours, events after 10 minutes, and every box is capped, so an abused
// relay fills memory for minutes, not disks for good. The mailbox
// registry itself (auth hashes, creation times, sequence counters; never
// payloads) persists in a mode 600 state file, so a server restart or
// deploy does not strand a paired page. The bridge also re-registers
// its mailbox if the relay ever loses it.
export const RELAY_ON = process.env.RELAY === "1";

const EVENT_TTL_MS = 10 * 60 * 1000;
const MAILBOX_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_MAILBOXES = 200;
const MAX_PER_BOX = 100;
const MAX_PAYLOAD = 65536;
const ID_RE = /^[a-f0-9]{32}$/;
const AUTH_RE = /^[a-f0-9]{64}$/;
const BOXES = ["bridge", "page"];

const mailboxes = new Map();
const createHits = new Map();

const STATE_FILE = process.env.RELAY_STATE_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".data", "relay-mailboxes.json");

function saveState() {
  if (!RELAY_ON) return;
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const data = {};
    for (const [id, mb] of mailboxes) data[id] = { auth: mb.auth, createdAt: mb.createdAt, seq: mb.seq };
    const tmp = `${STATE_FILE}.tmp${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(tmp, STATE_FILE);
    fs.chmodSync(STATE_FILE, 0o600);
  } catch { /* persistence is best effort; memory stays authoritative */ }
}

function loadState() {
  if (!RELAY_ON) return;
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    const now = Date.now();
    for (const [id, v] of Object.entries(data)) {
      if (!ID_RE.test(id) || !v || !AUTH_RE.test(String(v.auth || ""))) continue;
      if (!Number.isFinite(v.createdAt) || now - v.createdAt > MAILBOX_TTL_MS) continue;
      const counter = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
      mailboxes.set(id, {
        auth: v.auth,
        createdAt: v.createdAt,
        seq: { bridge: counter(v.seq?.bridge), page: counter(v.seq?.page) },
        boxes: { bridge: [], page: [] },
      });
    }
  } catch { /* first boot or unreadable state: start empty */ }
}
loadState();

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(JSON.stringify(body));
}

function sweep(now) {
  let changed = false;
  for (const [id, mb] of mailboxes) {
    if (now - mb.createdAt > MAILBOX_TTL_MS) { mailboxes.delete(id); changed = true; continue; }
    for (const box of BOXES) mb.boxes[box] = mb.boxes[box].filter((e) => now - e.ts <= EVENT_TTL_MS);
  }
  if (changed) saveState();
  for (const [ip, hits] of createHits) {
    const fresh = hits.filter((t) => now - t <= 60000);
    if (fresh.length) createHits.set(ip, fresh); else createHits.delete(ip);
  }
}

function authOk(given, storedHex) {
  // Both sides are already SHA-256 hex digests of the mailbox token, so
  // compare the decoded bytes directly in constant time.
  if (!given || !storedHex) return false;
  const a = Buffer.from(String(given), "hex");
  const b = Buffer.from(storedHex, "hex");
  return a.length === 32 && b.length === 32 && crypto.timingSafeEqual(a, b);
}

function readJson(req) {
  return new Promise((resolve) => {
    let data = "";
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 90000) { data = ""; finish(null); }
    });
    req.on("end", () => { try { finish(JSON.parse(data || "{}")); } catch { finish(null); } });
    req.on("error", () => finish(null));
  });
}

function getMailbox(req, res, id) {
  const mb = mailboxes.get(id);
  if (!mb) { json(res, 404, { error: "Unknown mailbox" }); return null; }
  if (!authOk(req.headers["x-relay-auth"], mb.auth)) { json(res, 403, { error: "Forbidden" }); return null; }
  return mb;
}

export async function handleRelay(req, res, pathname) {
  if (!RELAY_ON) return json(res, 404, { error: "Not found" });
  const now = Date.now();
  sweep(now);
  if (pathname === "/relay/create" && req.method === "POST") {
    const ip = req.socket?.remoteAddress || "";
    const hits = [...(createHits.get(ip) || []), now];
    createHits.set(ip, hits);
    if (hits.length > 10) return json(res, 429, { error: "Too many mailboxes" });
    const body = await readJson(req);
    if (!body || !ID_RE.test(String(body.mailbox || "")) || !AUTH_RE.test(String(body.auth || ""))) {
      return json(res, 400, { error: "mailbox and auth are required" });
    }
    if (mailboxes.has(body.mailbox)) {
      // Idempotent re-register: the bridge re-creates its mailbox after a
      // relay restart or expiry, with the same auth. Same mailbox and
      // same auth is the same pairing, so that is not a conflict.
      if (authOk(body.auth, mailboxes.get(body.mailbox).auth)) return json(res, 201, { ok: true, existed: true });
      return json(res, 409, { error: "Mailbox exists" });
    }
    if (mailboxes.size >= MAX_MAILBOXES) return json(res, 429, { error: "Relay full" });
    mailboxes.set(body.mailbox, { auth: body.auth, createdAt: now, seq: { bridge: 0, page: 0 }, boxes: { bridge: [], page: [] } });
    saveState();
    return json(res, 201, { ok: true });
  }
  if (pathname === "/relay/send" && req.method === "POST") {
    const body = await readJson(req);
    if (!body) return json(res, 413, { error: "Too large" });
    const mb = getMailbox(req, res, String(body.mailbox || ""));
    if (!mb) return;
    if (!BOXES.includes(body.box) || typeof body.payload !== "string" || !body.payload || body.payload.length > MAX_PAYLOAD) {
      return json(res, 400, { error: "box and payload are required" });
    }
    const seq = ++mb.seq[body.box];
    mb.boxes[body.box].push({ seq, payload: body.payload, ts: now });
    saveState();
    if (mb.boxes[body.box].length > MAX_PER_BOX) mb.boxes[body.box].shift();
    return json(res, 202, { seq });
  }
  if (pathname === "/relay/poll" && req.method === "GET") {
    const url = new URL(req.url, "http://127.0.0.1");
    const box = url.searchParams.get("box") || "";
    const after = Number(url.searchParams.get("after") || 0) || 0;
    if (!BOXES.includes(box)) return json(res, 400, { error: "Unknown box" });
    const mb = getMailbox(req, res, url.searchParams.get("mailbox") || "");
    if (!mb) return;
    const events = mb.boxes[box].filter((e) => e.seq > after).slice(0, 50);
    return json(res, 200, { events, next: events.length ? events[events.length - 1].seq : after, latest: mb.seq[box] });
  }
  return json(res, 404, { error: "Not found" });
}

// Email backups for browser Spark wallets.
//
// The server stores only an AES-GCM ciphertext of the recovery words,
// keyed by a password only the user knows (PBKDF2 client-side). Anyone
// can fetch the blob by email once it is confirmed; without the password
// it is unreadable. A backup made under a new email stays "pending"
// until the owner taps the confirmation link in that inbox: the same
// pending-until-confirmed pattern as custodial Ye₿ente emails
// (lib/ywallet.js setEmail), reusing lib/email.js. That proves the inbox
// is really theirs and stops anyone parking a junk blob under somebody
// else's address. Overwriting an existing backup requires the same
// password (checked via a salted SHA-256 verifier), so strangers cannot
// poison a backup. Losing both the words and the backup password means
// the backup is lost too: that is the price of the server holding no
// key. See docs/email-backup.md.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { rateOk } from "./lightning-address.mjs";

const BACKUP_FILE = String(process.env.EMAIL_BACKUP_FILE || path.join(os.homedir(), ".altradits-email-backups.json"));
const CONFIRM_MS = 48 * 3600e3;

function httpError(status, message, code) {
  const e = new Error(message);
  e.status = status;
  if (code) e.code = code;
  return e;
}

export function validEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

function validField(v, max) {
  return typeof v === "string" && v.length > 0 && v.length <= max && /^[A-Za-z0-9+/=_-]+$/.test(v);
}

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

function loadStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(BACKUP_FILE, "utf8"));
    if (parsed && typeof parsed === "object" && parsed.backups && typeof parsed.backups === "object") return parsed;
  } catch { /* first run */ }
  return { backups: {} };
}

function saveStore(store) {
  fs.mkdirSync(path.dirname(BACKUP_FILE), { recursive: true });
  const tmp = `${BACKUP_FILE}.tmp${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(store) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, BACKUP_FILE);
  fs.chmodSync(BACKUP_FILE, 0o600);
}

function verifierMatches(a, b) {
  const ba = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

export function storeBackup(rawEmail, blob, verifier) {
  const email = validEmail(rawEmail);
  if (!email) throw httpError(400, "Enter a valid email address.");
  const { salt, iv, cipher } = blob || {};
  if (!validField(salt, 128) || !validField(iv, 128) || !validField(cipher, 8192) || !validField(verifier, 128)) {
    throw httpError(400, "Backup data is malformed.");
  }
  const store = loadStore();
  const existing = store.backups[email];
  if (existing && !verifierMatches(existing.verifier, verifier)) {
    throw httpError(409, "A backup already exists for this email with a different password. Recover it first or use another email.");
  }
  const updatedAt = new Date().toISOString();
  if (existing && existing.confirmedAt) {
    store.backups[email] = { salt, iv, cipher, verifier, confirmedAt: existing.confirmedAt, updatedAt };
    saveStore(store);
    return { email, saved: true, pending: false };
  }
  // New email, or one still waiting for its confirmation tap: (re)issue
  // the link. A pending backup cannot be fetched yet.
  const token = crypto.randomBytes(24).toString("base64url");
  store.backups[email] = {
    salt, iv, cipher, verifier,
    pendingHash: sha256(token),
    pendingExpiresAt: new Date(Date.now() + CONFIRM_MS).toISOString(),
    updatedAt,
  };
  saveStore(store);
  return { email, saved: true, pending: true, token };
}

export function confirmBackupToken(token) {
  const t = String(token || "");
  if (!/^[\w-]{20,128}$/.test(t)) return false;
  const h = sha256(t);
  const store = loadStore();
  for (const [email, rec] of Object.entries(store.backups)) {
    if (rec.pendingHash && verifierMatches(rec.pendingHash, h)) {
      if (Date.parse(rec.pendingExpiresAt) < Date.now()) return false;
      const { pendingHash, pendingExpiresAt, ...rest } = rec;
      store.backups[email] = { ...rest, confirmedAt: new Date().toISOString() };
      saveStore(store);
      return true;
    }
  }
  return false;
}

export function fetchBackup(rawEmail) {
  const email = validEmail(rawEmail);
  if (!email) throw httpError(400, "Enter a valid email address.");
  const rec = loadStore().backups[email];
  if (!rec) throw httpError(404, "No backup found for that email.", "not_found");
  if (!rec.confirmedAt) {
    if (rec.pendingExpiresAt && Date.parse(rec.pendingExpiresAt) < Date.now()) {
      throw httpError(403, "That confirmation link has expired. Resend it below and open the new email.", "unconfirmed_expired");
    }
    throw httpError(403, "That backup is not confirmed yet. Open the confirmation link in your email (check spam too), then try again.", "unconfirmed");
  }
  return { email, salt: rec.salt, iv: rec.iv, cipher: rec.cipher };
}

// Where a backup stands, for the restore form's live state line. The
// ciphertext is fetchable by email by design and unreadable without the
// password, so revealing none/pending/confirmed leaks nothing extra.
// This is the recovery-resend pattern the best wallets use (Muun sends a
// fresh verification link at recovery time): a stale or expired
// confirmation must never dead-end a locked-out user.
export function backupStatus(rawEmail) {
  const email = validEmail(rawEmail);
  if (!email) throw httpError(400, "Enter a valid email address.");
  const rec = loadStore().backups[email];
  if (!rec) return { state: "none" };
  if (rec.confirmedAt) return { state: "confirmed", updatedAt: rec.updatedAt };
  return {
    state: "pending",
    expired: Boolean(rec.pendingExpiresAt && Date.parse(rec.pendingExpiresAt) < Date.now()),
    expiresAt: rec.pendingExpiresAt || null,
  };
}

// Issue a fresh confirmation link for a pending backup (rotating the
// token, so old links die). The handler sends the email; a locked-out
// user can re-confirm from the restore screen with no wallet access.
export function resendConfirmation(rawEmail) {
  const email = validEmail(rawEmail);
  if (!email) throw httpError(400, "Enter a valid email address.");
  const store = loadStore();
  const rec = store.backups[email];
  if (!rec) return { state: "none" };
  if (rec.confirmedAt) return { state: "confirmed" };
  const token = crypto.randomBytes(24).toString("base64url");
  rec.pendingHash = sha256(token);
  rec.pendingExpiresAt = new Date(Date.now() + CONFIRM_MS).toISOString();
  rec.updatedAt = new Date().toISOString();
  saveStore(store);
  return { state: "pending", email, token };
}

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

async function readBodyText(req, limit = 16384) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw httpError(413, "That request is too large.");
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJsonBody(req) {
  return JSON.parse((await readBodyText(req)) || "{}");
}

function clientIp(req) {
  return String(req.socket?.remoteAddress || "unknown");
}

function siteBase() {
  return String(process.env.SITE_URL || "https://altradits.com").replace(/\/$/, "");
}

async function sendConfirmEmail(email, token) {
  const { sendEmail } = await import("./email.js");
  const rec = await sendEmail({
    to: email,
    subject: "Confirm your Ye₿ente backup email",
    kind: "wallet",
    text: "Hi,\n\nConfirm this address so your encrypted Ye₿ente wallet backup works. Tap the button below, then you can restore your wallet with this email and your backup password if you ever lose your phone. The link works for 48 hours.\n\nDidn't ask for this? Ignore this email: no backup becomes active without it.",
    cta: { label: "Confirm my email", url: `${siteBase()}/api/email-backup/confirm?t=${token}` },
  });
  return Boolean(rec && rec.status === "sent");
}

// The small page the confirmation link opens. GET only shows the button:
// mail scanners prefetch links, and a prefetch must never confirm.
function confirmPage(res, status, title, text, extra = "") {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ye₿ente</title><body style="font:17px/1.6 system-ui,sans-serif;background:#141117;color:#F3ECF2;margin:0;display:grid;place-items:center;min-height:100vh"><main style="background:#221E27;border:1px solid #3F3846;border-radius:24px;padding:2rem;max-width:26rem;margin:1rem"><h1 style="margin:0 0 .5rem;font-size:1.4rem">${title}</h1><p style="margin:0 0 1rem;color:#CBC2CF">${text}</p>${extra}<p style="margin:1rem 0 0"><a href="/self-custody" style="color:#DDB8FF">Open Your Keys</a></p></main>`);
}

export async function handleEmailBackup(req, res, url) {
  try {
    if (url.pathname === "/api/email-backup/confirm") {
      if (req.method === "GET") {
        const t = String(url.searchParams.get("t") || "");
        if (!/^[\w-]{20,128}$/.test(t)) {
          confirmPage(res, 410, "Link not recognised", "This link has expired or was already used. Save the backup again in Settings.");
          return;
        }
        confirmPage(res, 200, "Confirm your backup email", "Tap the button to confirm this email for your encrypted Ye₿ente backup.", `<form method="post" action="/api/email-backup/confirm"><input type="hidden" name="t" value="${t}"><button style="font:600 1rem system-ui;padding:.7rem 1.2rem;border-radius:999px;border:0;background:#DDB8FF;color:#141117;cursor:pointer">Confirm my email</button></form>`);
        return;
      }
      if (req.method === "POST") {
        if (!rateOk(`embconfirm:${clientIp(req)}`, 30, 3600_000)) { confirmPage(res, 429, "Too many attempts", "Try again in an hour."); return; }
        const raw = await readBodyText(req);
        let token = "";
        if (raw.trim().startsWith("{")) {
          try { const b = JSON.parse(raw); token = String(b.token || b.t || ""); } catch { /* malformed JSON: no token */ }
        } else {
          token = String(new URLSearchParams(raw).get("t") || "");
        }
        const ok = confirmBackupToken(token);
        confirmPage(res, ok ? 200 : 410, ok ? "Email confirmed" : "Link not recognised", ok ? "Your encrypted backup can now be recovered with this email and your backup password." : "This link has expired or was already used. Save the backup again in Settings.");
        return;
      }
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }
    if (req.method !== "POST") { sendJson(res, 405, { error: "Method not allowed" }); return; }
    if (url.pathname === "/api/email-backup/store") {
      if (!rateOk(`embstore:${clientIp(req)}`, 10, 60_000)) { sendJson(res, 429, { error: "Too many tries. Wait a minute and try again." }); return; }
      const body = await readJsonBody(req);
      const r = storeBackup(body.email, body, body.verifier);
      let emailed = false;
      if (r.pending) {
        try { emailed = await sendConfirmEmail(r.email, r.token); } catch { emailed = false; }
      }
      sendJson(res, 200, { email: r.email, saved: true, pending: r.pending, emailed });
      return;
    }
    if (url.pathname === "/api/email-backup/status") {
      if (!rateOk(`embstatus:${clientIp(req)}`, 20, 60_000)) { sendJson(res, 429, { error: "Too many tries. Wait a minute and try again." }); return; }
      const body = await readJsonBody(req);
      sendJson(res, 200, backupStatus(body.email));
      return;
    }
    if (url.pathname === "/api/email-backup/resend") {
      if (!rateOk(`embresend:${clientIp(req)}`, 20, 60_000)) { sendJson(res, 429, { error: "Too many tries. Wait a minute and try again." }); return; }
      const body = await readJsonBody(req);
      if (!rateOk(`embresendmail:${String(body.email || "").toLowerCase().slice(0, 254)}`, 5, 3600_000)) { sendJson(res, 429, { error: "Too many confirmation emails. Wait a bit and try again." }); return; }
      const r = resendConfirmation(body.email);
      let emailed = false;
      if (r.token) {
        try { emailed = await sendConfirmEmail(r.email, r.token); } catch { emailed = false; }
      }
      sendJson(res, 200, { state: r.state, emailed });
      return;
    }
    if (url.pathname === "/api/email-backup/fetch") {
      if (!rateOk(`embfetch:${clientIp(req)}`, 20, 60_000)) { sendJson(res, 429, { error: "Too many tries. Wait a minute and try again." }); return; }
      const body = await readJsonBody(req);
      sendJson(res, 200, fetchBackup(body.email));
      return;
    }
    sendJson(res, 404, { error: "Not found" });
  } catch (e) {
    const status = e && Number.isInteger(e.status) ? e.status : 500;
    sendJson(res, status, { error: String(e.message || "Email backup error."), ...(e.code ? { code: e.code } : {}) });
  }
}

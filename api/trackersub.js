// Tracker student access: a student gives their email and GitHub username,
// pays a 20 sats invoice (QR shown on the tracker page, sent to Altradits'
// node), and only then is their personal Builder Path unlocked: their own
// tracker view and daily email reminders of what to do today.
//
//   POST { email, github }        -> { status: "pending", sats, bolt11, qr, paymentHash, token }
//   POST { token, paymentHash }   -> confirm payment -> { status: "active", student, builder }
//   GET  ?status=1&token=&hash=   -> same poll, for the page's "I've paid" button
//   GET  ?view=1&token=           -> active student's tracker, for the mail link
//   GET  ?token=&email=           -> unsubscribe
//
// Payment is confirmed against the invoice itself (invoicePaid), never by
// hand. The one manual path needs TRACKSUB_OPERATOR_CODE and says so.
import crypto from "node:crypto";
import { json, readBody, clean, newId, EMAIL_RE, clientIp } from "../lib/http.js";
import { getJSON, setJSON, pushId, hit } from "../lib/store.js";
import { sendEmail } from "../lib/email.js";
import { validGhUser } from "../services/tracker/lib/tracker.js";

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 32);
const keyFor = (email) => `ts:${sha(email)}`;
const tokenKey = (token) => `tstoken:${sha(token)}`;
export const UNLOCK_SATS = Math.max(1, Number(process.env.TRACKSUB_SATS || 20));

const site = () => (process.env.SITE_URL || "https://altradits.com").replace(/\/$/, "");
export const unsubUrl = (rec) => `${site()}/api/trackersub?token=${encodeURIComponent(rec.token)}&email=${encodeURIComponent(rec.email)}`;
export const studentUrl = (rec) => `${site()}/tracker?student=${encodeURIComponent(rec.token)}`;

// Invoicer seam (tests inject a stub; production uses this Altradits node's
// own Lightning, invoice or Lightning-address fallback included).
let invoicer = null;
export function setTracksubInvoicer(f) { invoicer = f; }
async function makeInvoice(github) {
  if (invoicer) return invoicer.create({ sats: UNLOCK_SATS, github });
  const { createInvoice, qrSvg } = await import("../lib/lightning.js");
  const inv = await createInvoice({ sats: UNLOCK_SATS, memo: `Tracker student access 20 sats: ${github}` });
  return { ...inv, qr: await qrSvg(inv.bolt11).catch(() => null) };
}
async function invoiceSettled(rec) {
  if (!rec.invoice) return false;
  if (invoicer) return invoicer.paid(rec.invoice);
  const { invoicePaid } = await import("../lib/lightning.js");
  return invoicePaid(rec.invoice);
}

async function studentPayload(github) {
  const base = String(process.env.TRACKER_SERVICE_URL || "http://127.0.0.1:8642").replace(/\/$/, "");
  const r = await fetch(`${base}/api/tracker?user=${encodeURIComponent(github)}`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`tracker ${r.status}`);
  return r.json();
}

async function loadByToken(token) {
  const email = await getJSON(tokenKey(token));
  if (!email) return null;
  const rec = await getJSON(keyFor(email));
  return rec && rec.token === token ? rec : null;
}

async function confirm(rec, operatorCode = "") {
  if (rec.status === "active") return "active";
  const want = String(process.env.TRACKSUB_OPERATOR_CODE || "");
  let paid;
  if (want && operatorCode === want) paid = true;
  else paid = await invoiceSettled(rec).catch(() => false);
  if (paid === null) return "manual";
  if (paid !== true) return "pending";
  rec.status = "active";
  rec.active = true;
  rec.paidAt = new Date().toISOString();
  await setJSON(keyFor(rec.email), rec);
  await sendEmail({
    to: rec.email, kind: "wallet", fromDept: "growth",
    subject: "Your Builder Path tracker is unlocked",
    text: `Your 20 sats payment opened your student tracker for @${rec.github}.\n\nOpen it here (this link is your key, keep it private):\n${studentUrl(rec)}\n\nYou'll get one mail each morning with that day's task. Unsubscribe: ${unsubUrl(rec)}`,
    cta: { label: "Open my tracker", url: studentUrl(rec) },
  }).catch(() => {});
  return "active";
}

async function confirmReply(rec, operatorCode) {
  const state = await confirm(rec, operatorCode);
  if (state !== "active") return json({ ok: true, status: state });
  let builder = null;
  try { builder = await studentPayload(rec.github); } catch { /* the page can retry */ }
  return json({ ok: true, status: "active", student: { github: rec.github, email: rec.email }, sats: UNLOCK_SATS, builder });
}

export async function POST(request) {
  if ((await hit(`rl:tracksub:${clientIp(request)}`, 3600)) > 20) return json({ error: "Too many tries. Try again in an hour." }, 429);
  const body = await readBody(request).catch(() => ({}));
  if (body.token) {
    const rec = await loadByToken(clean(body.token, 64));
    if (!rec) return json({ error: "That link does not match a student. Subscribe first." }, 403);
    return confirmReply(rec, clean(body.operatorCode || "", 128));
  }
  const email = clean(body.email, 254).toLowerCase();
  const github = clean(body.github, 39);
  if (!EMAIL_RE.test(email)) return json({ error: "That email address does not look right." }, 400);
  if (!validGhUser(github)) return json({ error: "That GitHub username does not look right. Use the name on your github.com profile." }, 400);

  let rec = await getJSON(keyFor(email));
  if (rec?.status === "active" && rec.github.toLowerCase() === github.toLowerCase()) return json({ ok: true, already: true, status: "active" });
  if (!rec) {
    rec = { email, github, token: newId(12), createdAt: new Date().toISOString(), lastSentDate: null };
    await pushId("tracksubs", sha(email));
  }
  rec.github = github;
  rec.email = email;
  let inv;
  try {
    inv = await makeInvoice(github);
  } catch (e) {
    return json({ error: `Payments are warming up. Try again in a moment. (${e.message})` }, 503);
  }
  rec.status = "pending";
  rec.active = false;
  delete rec.unsubscribedAt;
  rec.paymentHash = inv.paymentHash;
  rec.invoice = { provider: inv.provider, paymentHash: inv.paymentHash, verifyUrl: inv.verifyUrl || null, bolt11: inv.bolt11, expiresAt: inv.expiresAt || null };
  rec.invoiceAt = new Date().toISOString();
  await setJSON(keyFor(email), rec);
  await setJSON(tokenKey(rec.token), email);
  await sendEmail({
    to: email, kind: "wallet", fromDept: "growth",
    subject: "Tracker student access: pay 20 sats to unlock",
    text: `Almost in, @${github}. Your student tracker unlocks when this ${UNLOCK_SATS} sats invoice is paid:\n\n${inv.bolt11}\n\nThen open ${site()}/tracker and tap "I've paid". Your mornings will bring that day's Builder Path task by mail.\n\nNot you? Ignore this mail. Unsubscribe: ${unsubUrl(rec)}`,
    cta: { label: "Open the tracker", url: `${site()}/tracker` },
  }).catch(() => {});
  return json({ ok: true, status: "pending", sats: UNLOCK_SATS, bolt11: inv.bolt11, qr: inv.qr || null, paymentHash: inv.paymentHash, token: rec.token, github, expiresAt: inv.expiresAt || null });
}

export async function GET(request) {
  const u = new URL(request.url);
  const token = clean(u.searchParams.get("token") || "", 64);
  if (!token) return json({ error: "Missing student token." }, 400);
  const rec = await loadByToken(token);
  if (!rec) return json({ error: "That link does not match a student." }, 403);
  if (u.searchParams.get("status") === "1") return confirmReply(rec, "");
  if (u.searchParams.get("view") === "1") {
    if (rec.status !== "active") return json({ ok: true, status: rec.status || "pending" });
    let builder = null;
    try { builder = await studentPayload(rec.github); } catch { /* retry on the page */ }
    return json({ ok: true, status: "active", student: { github: rec.github, email: rec.email }, builder });
  }
  // Plain token+email link: unsubscribe.
  const email = clean(u.searchParams.get("email") || "", 254).toLowerCase();
  if (email && email !== rec.email) return json({ error: "That unsubscribe link does not match." }, 403);
  rec.status = "unsubscribed";
  rec.active = false;
  rec.unsubscribedAt = new Date().toISOString();
  await setJSON(keyFor(rec.email), rec);
  return json({ ok: true, unsubscribed: true });
}

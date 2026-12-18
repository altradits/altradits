// Tracker student subscription: a daily commitment fee, sponsored-program
// style. A student gives their email and GitHub username, previews today's
// Builder Path task for free, and pays for access by the day: every new
// day is a new invoice, or a package covers many days at once. Payment goes
// to Altradits' own node by Lightning invoice (QR on the tracker page).
// Only paid days unlock the personal tracker and the morning reminders.
//
//   POST { email, github, package? } -> { status, preview, sats, bolt11, qr, paymentHash, token }
//   POST { token, operatorCode? }    -> confirm payment -> { status, student, paidUntil, builder }
//   GET  ?status=1&token=            -> same poll, for the page's "I've paid" button
//   GET  ?view=1&token=              -> active: full tracker. Else: free preview.
//   GET  ?token=&email=              -> unsubscribe
//
// Payment is confirmed against the invoice itself (invoicePaid), never by
// hand. The one manual path needs TRACKSUB_OPERATOR_CODE and says so.
import crypto from "node:crypto";
import { json, readBody, clean, newId, EMAIL_RE, clientIp } from "../lib/http.js";
import { getJSON, setJSON, pushId, hit } from "../lib/store.js";
import { sendEmail, OWNER_EMAIL } from "../lib/email.js";
import { searchFaq, studentTeam, FALLBACK_ANSWER } from "../lib/student-help.js";
import { signatureFor } from "../lib/team.js";
import { validGhUser } from "../services/tracker/lib/tracker.js";
import { dayAt, phaseAt } from "../data/builder-path.js";
import { nairobiClock } from "../lib/builder-reminder.js";

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 32);
const keyFor = (email) => `ts:${sha(email)}`;
const tokenKey = (token) => `tstoken:${sha(token)}`;

// Daily commitment: 20 sats per day. Packages reward paying ahead.
export const PACKAGES = [
  { id: "day", days: 1, sats: 20, label: "1 day · 20 sats" },
  { id: "week", days: 7, sats: 100, label: "7 days · 100 sats (save 40)" },
  { id: "month", days: 30, sats: 400, label: "30 days · 400 sats (save 200)" },
];
export const packageFor = (id) => PACKAGES.find((p) => p.id === id) || PACKAGES[0];

const addDays = (dateStr, n) => new Date(Date.parse(`${dateStr}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const todayStr = () => nairobiClock().date;
// Effective standing today: legacy one-time records (no paidUntil) stay active.
export function effectiveStatus(rec, today = todayStr()) {
  if (!rec || rec.status === "unsubscribed") return "unsubscribed";
  if (rec.paidUntil) return rec.paidUntil >= today ? "active" : "expired";
  return rec.status === "active" ? "active" : "pending";
}

const site = () => (process.env.SITE_URL || "https://altradits.com").replace(/\/$/, "");
export const unsubUrl = (rec) => `${site()}/api/trackersub?token=${encodeURIComponent(rec.token)}&email=${encodeURIComponent(rec.email)}`;
export const studentUrl = (rec) => `${site()}/tracker?student=${encodeURIComponent(rec.token)}`;

// What a student sees before paying: today's task title and a first taste
// of the work, the phase, and how the packages unlock the rest.
export function previewFor(today = todayStr()) {
  const day = dayAt(today);
  return {
    today,
    phase: phaseAt(today)?.name || null,
    task: day ? { title: day.title, type: day.type, teaser: day.type === "rest" ? "A rest day: nothing due." : `${String(day.what).slice(0, 180)}…` } : null,
    packages: PACKAGES,
    note: "Pay for today (or a package) to see the full task, how it counts, your streak and calendar, and to get tomorrow's task by mail each morning.",
  };
}

// Invoicer seam (tests inject a stub; production uses this Altradits node's
// own Lightning, invoice or Lightning-address fallback included).
let invoicer = null;
export function setTracksubInvoicer(f) { invoicer = f; }
async function makeInvoice(github, pkg) {
  if (invoicer) return invoicer.create({ sats: pkg.sats, days: pkg.days, github });
  const { createInvoice, qrSvg } = await import("../lib/lightning.js");
  const inv = await createInvoice({ sats: pkg.sats, memo: `Tracker student ${pkg.days}d (${pkg.sats} sats): ${github}` });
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

// Confirm the pending invoice. A settled invoice extends paidUntil by the
// package days from today (or from the current paidUntil when still ahead),
// exactly once per invoice.
async function confirm(rec, operatorCode = "") {
  const today = todayStr();
  if (effectiveStatus(rec, today) === "active" && rec.invoiceApplied === rec.paymentHash) return "active";
  const want = String(process.env.TRACKSUB_OPERATOR_CODE || "");
  let paid;
  if (want && operatorCode === want) paid = true;
  else paid = await invoiceSettled(rec).catch(() => false);
  if (paid === null) return "manual";
  if (paid !== true) return effectiveStatus(rec, today);
  if (rec.invoiceApplied !== rec.paymentHash) {
    const days = Number(rec.invoiceDays || 1);
    const base = rec.paidUntil && rec.paidUntil >= today ? rec.paidUntil : today;
    rec.paidUntil = addDays(base, days - 1) === base && days === 1 ? today : addDays(base, days - 1);
    // paidUntil is the last covered day, inclusive.
    rec.invoiceApplied = rec.paymentHash;
    rec.lastPaidAt = new Date().toISOString();
  }
  const wasActive = rec.status === "active";
  rec.status = "active";
  rec.active = true;
  await setJSON(keyFor(rec.email), rec);
  if (!wasActive || rec.paidUntil === today) {
    await sendEmail({
      to: rec.email, kind: "wallet", fromDept: "growth",
      subject: "Your Builder Path student tracker is unlocked",
      text: `Paid through ${rec.paidUntil}. Your tracker: ${studentUrl(rec)}\n\nOpen it here (this link is your key, keep it private):\n${studentUrl(rec)}\n\nOne mail each morning with that day's task while your days last. Unsubscribe: ${unsubUrl(rec)}`,
      cta: { label: "Open my tracker", url: studentUrl(rec) },
    }).catch(() => {});
  }
  return "active";
}

async function confirmReply(rec, operatorCode) {
  const state = await confirm(rec, operatorCode);
  if (state !== "active") return json({ ok: true, status: state, paidUntil: rec.paidUntil || null, preview: previewFor(), packages: PACKAGES });
  let builder = null;
  try { builder = await studentPayload(rec.github); } catch { /* the page can retry */ }
  return json({ ok: true, status: "active", student: { github: rec.github, email: rec.email }, paidUntil: rec.paidUntil || null, builder });
}


// Student care team: paid students ask, the answer bank answers. No AI
// model is called. Unmatched questions are recorded once and alert the
// team inbox, so the bank grows from real questions each week.
async function askStudentTeam(body) {
  const rec = await loadByToken(clean(body.token || "", 64));
  if (!rec) return json({ error: "That link does not match a student. Subscribe first." }, 403);
  const state = effectiveStatus(rec);
  if (state !== "active") return json({ error: "Asking the student team is part of a paid day. Today's preview is free; pay to unlock answers and morning reminders.", status: state, preview: previewFor(), packages: PACKAGES }, 402);
  if ((await hit(`rl:trackask:${sha(rec.email)}`, 3600)) > 30) return json({ error: "Too many questions in an hour. Try again later." }, 429);
  const question = clean(body.question, 500);
  if (question.length < 8) return json({ error: "Ask a little more: a full sentence helps us match you to the right answer." }, 400);
  const team = studentTeam();
  const entry = searchFaq(question);
  if (entry) {
    const owner = entry.owner;
    const member = [team.head, ...team.staff].find((m) => m.name === owner);
    return json({ ok: true, found: true, answer: entry.answer, question: entry.question, links: entry.links,
      answeredBy: { name: owner, title: member?.title || "", signature: signatureFor("growth", owner) }, team });
  }
  const id = sha(`${rec.email}|${question.toLowerCase()}`);
  if (!(await getJSON(`studentq:${id}`))) {
    await setJSON(`studentq:${id}`, { email: rec.email, github: rec.github, question, at: new Date().toISOString(), answered: false });
    await pushId("studentq", id);
  }
  if ((await hit(`rl:studentq-alert:${id}`, 86400)) === 1) {
    await sendEmail({
      to: OWNER_EMAIL, kind: "owner", fromDept: "growth", sender: signatureFor("growth", "Esther Omondi"),
      subject: `[Student question] ${question.slice(0, 80)}`,
      text: `@${rec.github} (${rec.email}) asked a question that is not in the student answer bank:\n\n${question}\n\nRecorded for the weekly answer-bank review. Add an approved answer to data/student-faq.js and this stops coming up.`,
    }).catch(() => {});
  }
  return json({ ok: true, found: false, answer: FALLBACK_ANSWER, links: [{ label: "Contact form: Learning Bitcoin and students", url: `${site()}/contact?topic=learn` }], team });
}

export async function POST(request) {
  if ((await hit(`rl:tracksub:${clientIp(request)}`, 3600)) > 20) return json({ error: "Too many tries. Try again in an hour." }, 429);
  const body = await readBody(request).catch(() => ({}));
  if (body.question) return askStudentTeam(body);
  if (body.token) {
    const rec = await loadByToken(clean(body.token, 64));
    if (!rec) return json({ error: "That link does not match a student. Subscribe first." }, 403);
    return confirmReply(rec, clean(body.operatorCode || "", 128));
  }
  const email = clean(body.email, 254).toLowerCase();
  const github = clean(body.github, 39);
  const pkg = packageFor(clean(body.package || "day", 16));
  if (!EMAIL_RE.test(email)) return json({ error: "That email address does not look right." }, 400);
  if (!validGhUser(github)) return json({ error: "That GitHub username does not look right. Use the name on your github.com profile." }, 400);

  const today = todayStr();
  let rec = await getJSON(keyFor(email));
  if (rec && effectiveStatus(rec, today) === "active" && rec.github.toLowerCase() === github.toLowerCase())
    return json({ ok: true, already: true, status: "active", paidUntil: rec.paidUntil || null });
  if (!rec) {
    rec = { email, github, token: newId(12), createdAt: new Date().toISOString(), lastSentDate: null };
    await pushId("tracksubs", sha(email));
  }
  rec.github = github;
  rec.email = email;
  let inv;
  try {
    inv = await makeInvoice(github, pkg);
  } catch (e) {
    return json({ error: `Payments are warming up. Try again in a moment. (${e.message})` }, 503);
  }
  rec.status = rec.paidUntil ? effectiveStatus(rec, today) : "pending";
  rec.active = rec.status === "active";
  delete rec.unsubscribedAt;
  rec.paymentHash = inv.paymentHash;
  rec.invoiceDays = pkg.days;
  rec.invoiceSats = pkg.sats;
  rec.invoice = { provider: inv.provider, paymentHash: inv.paymentHash, verifyUrl: inv.verifyUrl || null, bolt11: inv.bolt11, expiresAt: inv.expiresAt || null };
  rec.invoiceAt = new Date().toISOString();
  await setJSON(keyFor(email), rec);
  await setJSON(tokenKey(rec.token), email);
  const preview = previewFor(today);
  await sendEmail({
    to: email, kind: "wallet", fromDept: "growth",
    subject: `Tracker student access: ${pkg.sats} sats unlocks ${pkg.days} day${pkg.days === 1 ? "" : "s"}`,
    text: `Almost in, @${github}. Today's Builder Path task: ${preview.task?.title || "see the tracker"}.\n\nPay ${pkg.sats} sats to unlock ${pkg.days} day${pkg.days === 1 ? "" : "s"} of your student tracker:\n\n${inv.bolt11}\n\nThen open ${site()}/tracker and tap "I've paid". Each morning brings that day's task while your days last; every new day is a new invoice unless a package covers it.\n\nNot you? Ignore this mail. Unsubscribe: ${unsubUrl(rec)}`,
    cta: { label: "Open the tracker", url: `${site()}/tracker` },
  }).catch(() => {});
  return json({ ok: true, status: rec.status, preview, sats: pkg.sats, days: pkg.days, bolt11: inv.bolt11, qr: inv.qr || null, paymentHash: inv.paymentHash, token: rec.token, github, paidUntil: rec.paidUntil || null, expiresAt: inv.expiresAt || null });
}

export async function GET(request) {
  const u = new URL(request.url);
  const token = clean(u.searchParams.get("token") || "", 64);
  if (!token) return json({ error: "Missing student token." }, 400);
  const rec = await loadByToken(token);
  if (!rec) return json({ error: "That link does not match a student." }, 403);
  if (u.searchParams.get("status") === "1") return confirmReply(rec, "");
  if (u.searchParams.get("view") === "1") {
    const state = effectiveStatus(rec);
    if (state !== "active") return json({ ok: true, status: state, paidUntil: rec.paidUntil || null, preview: previewFor(), packages: PACKAGES, student: { github: rec.github } });
    let builder = null;
    try { builder = await studentPayload(rec.github); } catch { /* retry on the page */ }
    return json({ ok: true, status: "active", paidUntil: rec.paidUntil || null, student: { github: rec.github, email: rec.email }, builder });
  }
  const email = clean(u.searchParams.get("email") || "", 254).toLowerCase();
  if (email && email !== rec.email) return json({ error: "That unsubscribe link does not match." }, 403);
  rec.status = "unsubscribed";
  rec.active = false;
  rec.unsubscribedAt = new Date().toISOString();
  await setJSON(keyFor(rec.email), rec);
  return json({ ok: true, unsubscribed: true });
}

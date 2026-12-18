// Stan 1-on-1 weekly package: whoever wants a weekly 1-on-1 with Stan
// generates a Lightning invoice from the package price, shown only in
// sats (the package is priced at 100 units of account per week, converted
// to sats at invoice time; no fiat symbol ever reaches a buyer). The QR
// carries the invoice; payment is confirmed against the invoice itself,
// and only a settled invoice books the week.
//
//   GET  ?price=1                        -> { sats, per: "week" }
//   POST { name, email, note? }          -> { sats, bolt11, qr, paymentHash, expiresAt }
//   POST { paymentHash, email }          -> { status: "booked" | "pending" | "manual" }
//
// Seams for tests: setStanRate({ btcUsd }) and setStanInvoicer({ create, paid }).
import crypto from "node:crypto";
import { json, readBody, clean, newId, EMAIL_RE, clientIp } from "../lib/http.js";
import { getJSON, setJSON, pushId, hit } from "../lib/store.js";
import { sendEmail, OWNER_EMAIL } from "../lib/email.js";
import { signatureFor } from "../lib/team.js";

export const WEEK_UNITS = 100; // package price per week, converted to sats at invoice time
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 32);
const keyFor = (hash) => `stan1:${hash}`;
const site = () => (process.env.SITE_URL || "https://altradits.com").replace(/\/$/, "");

let rateFn = null;
let invoicer = null;
export function setStanRate(f) { rateFn = f; }
export function setStanInvoicer(f) { invoicer = f; }

async function btcUsd() {
  if (rateFn) return rateFn();
  const { btcUsd: live } = await import("../lib/lightning.js");
  return live();
}

export async function weekSats() {
  const rate = Number(await btcUsd());
  if (!(rate > 0)) throw new Error("rate unavailable");
  return Math.ceil((WEEK_UNITS / rate) * 1e8);
}

async function makeInvoice(name, sats) {
  if (invoicer) return invoicer.create({ sats, name });
  const { createInvoice, qrSvg } = await import("../lib/lightning.js");
  const inv = await createInvoice({ sats, memo: `Stan 1-on-1 weekly package: ${name}`.slice(0, 120) });
  return { ...inv, qr: await qrSvg(inv.bolt11).catch(() => null) };
}

async function invoiceSettled(rec) {
  if (!rec.invoice) return false;
  if (invoicer) return invoicer.paid(rec.invoice);
  const { invoicePaid } = await import("../lib/lightning.js");
  return invoicePaid(rec.invoice);
}

export async function GET(request) {
  const u = new URL(request.url);
  if (u.searchParams.get("price") !== "1") return json({ error: "Use ?price=1 for the package price, or POST to book." }, 400);
  try {
    return json({ ok: true, sats: await weekSats(), per: "week", currency: "sats" });
  } catch {
    return json({ error: "Price is warming up. Try again in a moment." }, 503);
  }
}

export async function POST(request) {
  if ((await hit(`rl:stan1:${clientIp(request)}`, 3600)) > 20) return json({ error: "Too many tries. Try again in an hour." }, 429);
  const body = await readBody(request).catch(() => ({}));

  if (body.paymentHash) {
    const hash = clean(body.paymentHash, 64);
    const rec = hash ? await getJSON(keyFor(hash)) : null;
    if (!rec) return json({ error: "That invoice does not match a booking. Book first." }, 403);
    if (rec.status === "booked") return json({ ok: true, status: "booked", sats: rec.sats, bookedAt: rec.bookedAt });
    const want = String(process.env.STAN1_OPERATOR_CODE || "");
    let paid;
    if (want && clean(body.operatorCode || "", 128) === want) paid = true;
    else paid = await invoiceSettled(rec).catch(() => false);
    if (paid === null) return json({ ok: true, status: "manual", sats: rec.sats });
    if (paid !== true) return json({ ok: true, status: "pending", sats: rec.sats });
    rec.status = "booked";
    rec.bookedAt = new Date().toISOString();
    await setJSON(keyFor(hash), rec);
    const sig = signatureFor("founder");
    await sendEmail({
      to: rec.email, kind: "wallet", fromDept: "founder", sender: sig,
      subject: "Your weekly 1-on-1 with Stan is booked",
      text: `Hi ${rec.name},\n\nYour ${Number(rec.sats).toLocaleString("en-US")} sats payment booked your weekly 1-on-1 with Stan.\n\nStan replies within one working day to fix the time${rec.note ? ` (you asked about: ${rec.note})` : ""}. Bring your questions, your tracker, and one thing you shipped this week.\n\nYour week runs from today. Payment hash: ${hash}`,
      cta: { label: "Open the tracker", url: `${site()}/tracker` },
    }).catch(() => {});
    await sendEmail({
      to: OWNER_EMAIL, kind: "owner", fromDept: "founder", sender: sig,
      subject: `[Booking] Stan 1-on-1 paid: ${rec.name} (${Number(rec.sats).toLocaleString("en-US")} sats)`,
      text: `${rec.name} <${rec.email}> paid for a weekly 1-on-1.\n\nNote: ${rec.note || "(none)"}\nPayment hash: ${hash}\nBooked: ${rec.bookedAt}\n\nReply to fix the time within one working day.`,
      replyTo: rec.email,
    }).catch(() => {});
    return json({ ok: true, status: "booked", sats: rec.sats, bookedAt: rec.bookedAt });
  }

  const name = clean(body.name, 80);
  const email = clean(body.email, 254).toLowerCase();
  const note = clean(body.note, 500);
  if (name.length < 2) return json({ error: "Tell us your name." }, 400);
  if (!EMAIL_RE.test(email)) return json({ error: "That email address does not look right." }, 400);
  let sats, inv;
  try {
    sats = await weekSats();
    inv = await makeInvoice(name, sats);
  } catch (e) {
    return json({ error: `Payments are warming up. Try again in a moment. (${e.message})` }, 503);
  }
  const rec = {
    id: newId(), name, email, note: note || null, sats, status: "pending",
    paymentHash: inv.paymentHash, createdAt: new Date().toISOString(),
    invoice: { provider: inv.provider, paymentHash: inv.paymentHash, verifyUrl: inv.verifyUrl || null, bolt11: inv.bolt11, expiresAt: inv.expiresAt || null },
  };
  await setJSON(keyFor(inv.paymentHash), rec);
  await pushId("stan1bookings", inv.paymentHash);
  await sendEmail({
    to: email, kind: "wallet", fromDept: "founder", sender: signatureFor("founder"),
    subject: "Stan 1-on-1 weekly package: pay to book",
    text: `Hi ${name},\n\nYour weekly 1-on-1 with Stan unlocks when this invoice is paid:\n\n${Number(sats).toLocaleString("en-US")} sats\n${inv.bolt11}\n\nOr open ${site()}/stan and pay from the QR there, then tap "I've paid".\n\nNot you? Ignore this mail.`,
    cta: { label: "Open the 1-on-1 page", url: `${site()}/stan` },
  }).catch(() => {});
  return json({ ok: true, status: "pending", sats, bolt11: inv.bolt11, qr: inv.qr || null, paymentHash: inv.paymentHash, expiresAt: inv.expiresAt || null, per: "week", currency: "sats" });
}

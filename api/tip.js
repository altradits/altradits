// Support Stanley's open-source work in sats: an invoice on our own node, any
// amount. Nothing is sold and nothing is asked of the payer.
// POST /api/tip { sats }     -> { bolt11, qr, hash, sats, expiresAt }
// GET  /api/tip?hash=        -> { paid } (only for invoices made here)
// GET  /api/tip              -> { address, qr }: the public Lightning address, for when the node is offline
import { json, readBody, clean, clientIp } from "../lib/http.js";
import { hit, getJSON, setJSON, increment, locked } from "../lib/store.js";
import { createInvoice, invoicePaid, qrSvg, PAYMENTS, btcKes, usdToSats } from "../lib/lightning.js";
import { registerTip } from "../lib/branta.js";

export const TIP = { min: 10, max: 5_000_000 };

// Sats for a tip body: a plain sats amount, or a KES/USD amount the
// server converts at its own live price. Conversion failures (or bad
// local amounts) throw before any invoice exists, never an invented rate.
export async function tipSatsFor(body) {
  const cur = clean(body?.currency, 8).toUpperCase();
  if (cur === "KES" || cur === "USD") {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw Object.assign(new Error("Enter an amount."), { status: 400 });
    if (cur === "KES") return Math.ceil((amount / (await btcKes())) * 1e8);
    return usdToSats(amount);
  }
  return Number(body?.sats);
}

export async function POST(request) {
  const body = await readBody(request);
  let sats;
  try { sats = await tipSatsFor(body); }
  catch (e) { return json({ error: e.message || "The price didn't answer. Try again in a minute." }, e.status === 400 ? 400 : 503); }
  if (!(Number.isInteger(sats) && sats >= TIP.min && sats <= TIP.max)) return json({ error: `Choose a whole number of sats from ${TIP.min} to ${TIP.max.toLocaleString("en-US")}.` }, 400);
  if ((await hit(`rl:tip:${clientIp(request)}`, 3600)) > 20) return json({ error: "Too many invoices. Try again in an hour." }, 429);
  if ((await hit(`rl:tip:all:${new Date().toISOString().slice(0, 13)}`, 3600)) > 200) return json({ error: "Busy right now. Please try again in a few minutes." }, 429);
  let inv;
  const name = clean(body.name, 40).replace(/\s+/g, " ").trim();
  const message = clean(body.message, 120).replace(/\s+/g, " ").trim();
  const monthly = body.monthly === true;
  const memo = (`Support for Stanley's open-source Bitcoin work` + (name ? ` from ${name}` : "") + (message ? ` - ${message}` : "")).slice(0, 240);
  try { inv = await createInvoice({ sats, memo, nodeOnly: true }); }
  catch { return json({ error: "The node is offline. Use the Lightning address below instead.", offline: true }, 503); }
  const branta = await registerTip({ bolt11: inv.bolt11, description: memo, ttlSeconds: (Date.parse(inv.expiresAt) - Date.now()) / 1000 });
  await setJSON(`tip:${inv.paymentHash}`, { sats, at: inv.createdAt, ...(branta ? { branta } : {}), ...(name ? { name } : {}), ...(monthly ? { monthly: true } : {}) });
  const out = { bolt11: inv.bolt11, qr: await qrSvg(`lightning:${inv.bolt11}`.toUpperCase()), hash: inv.paymentHash, sats, expiresAt: inv.expiresAt };
  if (branta?.verifyUrl) out.verifyUrl = branta.verifyUrl;
  if (monthly) out.monthly = true;
  return json(out);
}

export async function GET(request) {
  const hash = clean(new URL(request.url).searchParams.get("hash"), 64);
  if (!hash) return json({ address: PAYMENTS.lightningAddress, qr: await qrSvg(`lightning:${PAYMENTS.lightningAddress}`.toUpperCase()) });
  if ((await hit(`rl:tipcheck:${clientIp(request)}`, 600)) > 300) return json({ error: "Too many checks." }, 429);
  if (!/^[0-9a-f]{64}$/.test(hash) || !(await getJSON(`tip:${hash}`))) return json({ error: "Unknown invoice." }, 404);
  const rec = await getJSON(`tip:${hash}`);
  if (rec.paidAt) return json({ paid: true, receipt: rec.receipt || null, monthly: rec.monthly === true, sats: rec.sats });
  const paid = (await invoicePaid({ provider: "lnd", paymentHash: hash })) === true;
  if (paid) {
    // Mint the donor receipt number once, at the paid stamp, on the same
    // sequence as contact receipts; /api/receipt unlocks it by hash.
    // Serialize per invoice and re-read inside the lock: simultaneous
    // polls must not mint two numbers for one payment.
    return locked(`tip-mint:${hash}`, async () => {
      const fresh = (await getJSON(`tip:${hash}`)) || rec;
      if (fresh.paidAt) return json({ paid: true, receipt: fresh.receipt || null, monthly: fresh.monthly === true, sats: fresh.sats });
      const paidAt = new Date().toISOString();
      const year = paidAt.slice(0, 4);
      const receipt = fresh.receipt || `ALT-${year}-${String(await increment(`receipt:no:${year}`)).padStart(4, "0")}`;
      await setJSON(`tip:${hash}`, { ...fresh, paidAt, receipt }); // for the statement (lib/statement.js)
      return json({ paid: true, receipt, monthly: fresh.monthly === true, sats: fresh.sats });
    });
  }
  return json({ paid });
}

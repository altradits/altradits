// Roam quotes (docs/roam.md): one wallet, every corridor, both directions.
// Off-ramp: sats out to a mobile-money number priced in the destination
// currency. On-ramp: local money in to sats. Quoting moves no money and
// creates no obligation: partner quotes fetch an unpaid LNURL invoice and
// read the exact sats inside its BOLT11; direct quotes compute from the
// live rate through the same guard as a real send (quoteMobile). Rails are
// ranked health first (lib/rails.js railsWithHealth), then cheapest sats.
// A down or failing rail stays listed with its reason, so the traveler
// sees the whole market and the wallet opens on one that works. Paying
// keeps the existing guards: maxSats at wallet/send, record-before-pay on
// direct rails, rescue-before-pay only (docs/roam.md).
import { railsWithHealth } from "./rails.js";

const err = (m, s) => Object.assign(new Error(m), { status: s });

let hooks = null;
export const setRoamHooks = (h) => { hooks = h || null; }; // tests
const deps = async () => {
  if (hooks) return hooks;
  const ln = await import("./lightning.js");
  const netsafe = await import("./netsafe.js");
  const bk = await import("./bitika.js");
  return {
    fetch: async (u, o) => {
      const res = await netsafe.publicFetch(u, o);
      return { status: res.status, ok: res.ok, body: await res.json().catch(() => null) };
    },
    msats: (pr) => ln.bolt11Msats(pr),
    hash: (pr) => ln.bolt11PaymentHash(pr),
    quoteMobile: async (w, kes) => (await import("./ywallet.js")).quoteMobile(w, kes),
    bitikaOn: () => bk.bitikaOn(),
    bitikaQuote: (kes) => bk.quoteSats(kes),
    bitikaFee: (kes) => bk.feeKes(kes),
  };
};

// The number this rail pays, or null when it cannot pay that number at all.
// Stored form is international: dial + subscriber digits, no leading zero.
export function phoneForRail(rail, raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("0")) d = rail.dial + d.slice(1);
  else if (!d.startsWith(rail.dial)) d = rail.dial + d;
  const sub = d.slice(rail.dial.length);
  if (sub.length !== rail.digits) return null;
  if (Array.isArray(rail.starts) && rail.starts.length && !rail.starts.some((s) => sub.startsWith(s))) return null;
  return d;
}

async function partnerOffQuote(rail, phone, amountLocal, d) {
  const opts = { signal: AbortSignal.timeout(6000), maxBytes: 65536 };
  const r1 = await d.fetch(`https://${rail.host}/.well-known/lnurlp/${phone}`, opts);
  const pay = r1?.body || r1;
  if (!pay || pay.tag !== "payRequest" || typeof pay.callback !== "string" || !pay.callback) {
    throw err("That partner did not answer properly.", 502);
  }
  let cb;
  try { cb = new URL(pay.callback); } catch { throw err("That partner did not answer properly.", 502); }
  // The callback must stay on the rail's own host (same hardening as kTown).
  if (cb.protocol !== "https:" || cb.username || cb.password || cb.hostname.toLowerCase() !== String(rail.host).toLowerCase()) {
    throw err("That partner pointed somewhere unsafe. Not quoted.", 502);
  }
  // Whole local units in the amount parameter (Tando shape). The invoice
  // that comes back is the truth: its sats are parsed, never assumed, and
  // checked against the partner's own currency multiplier when it gives one.
  cb.searchParams.set("amount", String(Math.round(amountLocal)));
  // Currency mode when the partner offers one (Tando shape): without it
  // the amount reads as millisats and the callback refuses.
  const curCode = String(pay.currency?.code || "").toUpperCase();
  if (/^[A-Z]{3}$/.test(curCode)) cb.searchParams.set("currency", curCode);
  const r2 = await d.fetch(cb.href, opts);
  const inv = r2?.body || r2;
  const pr = String(inv?.pr || inv?.payment_request || inv?.invoice || "");
  const msats = d.msats(pr);
  if (!msats || msats % 1000) throw err("That partner did not answer properly.", 502);
  const sats = msats / 1000;
  const mult = Number(pay.currency?.multiplier);
  let feeSats = null;
  if (Number.isFinite(mult) && mult > 0) {
    const expected = (amountLocal * mult) / 1000;
    if (sats < expected * 0.5 || sats > expected * 2) throw err("That partner answered with a different amount.", 502);
    feeSats = Math.max(0, Math.round(sats - expected));
  }
  return { ok: true, sats, feeSats, deliverLocal: amountLocal, invoice: pr, hash: d.hash ? d.hash(pr) : null };
}

async function directOffQuote(rail, amountLocal, wallet, d) {
  if (rail.provider === "airtel") throw err("Airtel payouts are not live yet.", 501);
  if (!wallet) throw err("Sign in to quote the direct rail.", 401);
  const q = await d.quoteMobile(wallet, amountLocal);
  const base = Math.ceil(((amountLocal / q.rate) * 1e8).toFixed(6));
  return { ok: true, sats: q.sats, feeSats: Math.max(0, q.sats - base), deliverLocal: amountLocal };
}

export async function offQuotes({ wallet = null, currency, phone, amountLocal }) {
  const cur = String(currency || "KES").toUpperCase();
  const rawAmount = Number(amountLocal);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) throw err("Enter an amount to send.", 400);
  const amount = Math.round(rawAmount);
  if (amount <= 0) throw err("Enter an amount to send.", 400);
  const d = await deps();
  const rails = (await railsWithHealth()).filter((r) => r.currency === cur);
  const quotes = [];
  for (const rail of rails) {
    const base = { railId: rail.id, partner: rail.partner, name: rail.name, country: rail.country, currency: cur, down: Boolean(rail.down) };
    const p = phoneForRail(rail, phone);
    if (!p) {
      quotes.push({ ...base, ok: false, error: "That number does not fit this rail." });
      continue;
    }
    try {
      const q = rail.direct ? await directOffQuote(rail, amount, wallet, d) : await partnerOffQuote(rail, p, amount, d);
      quotes.push({ ...base, ...q, phone: p });
    } catch (e) {
      quotes.push({ ...base, ok: false, error: String(e?.message || "Not answering right now.").slice(0, 200) });
    }
  }
  const working = quotes.filter((q) => q.ok && !q.down).sort((a, b) => a.sats - b.sats);
  const rest = quotes.filter((q) => !working.includes(q));
  const ordered = [...working, ...rest];
  return { currency: cur, amountLocal: amount, quotes: ordered, bestRailId: working[0]?.railId || null };
}

export async function onQuotes({ currency, amountLocal }) {
  const cur = String(currency || "KES").toUpperCase();
  const rawAmount = Number(amountLocal);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) throw err("Enter an amount to spend.", 400);
  const amount = Math.round(rawAmount);
  if (amount <= 0) throw err("Enter an amount to spend.", 400);
  const d = await deps();
  const quotes = [];
  if (cur === "KES" && d.bitikaOn()) {
    try {
      const sats = await d.bitikaQuote(amount);
      if (!sats) throw err("Bitika could not quote that amount right now.", 502);
      quotes.push({ railId: "bitika", partner: "Bitika", name: "M-Pesa", country: "Kenya", currency: cur,
        ok: true, down: false, sats, feeLocal: d.bitikaFee(amount), spendLocal: amount });
    } catch (e) {
      quotes.push({ railId: "bitika", partner: "Bitika", name: "M-Pesa", country: "Kenya", currency: cur,
        ok: false, down: false, error: String(e?.message || "Not answering right now.").slice(0, 200) });
    }
  }
  quotes.sort((a, b) => (b.sats || 0) - (a.sats || 0));
  return { currency: cur, amountLocal: amount, quotes, bestRailId: quotes.find((q) => q.ok)?.railId || null };
}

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
import crypto from "node:crypto";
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
      const ct = String(res.headers?.get?.("content-type") || res.headers?.["content-type"] || "");
      return { status: res.status, ok: res.ok, json: /json/i.test(ct), body: /json/i.test(ct) ? await res.json().catch(() => null) : null };
    },
    msats: (pr) => ln.bolt11Msats(pr),
    hash: (pr) => ln.bolt11PaymentHash(pr),
    expiry: (pr) => (typeof ln.bolt11ExpiryUnix === "function" ? ln.bolt11ExpiryUnix(pr) : null),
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

const reqId = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
const maskBody = (r) => {
  let s;
  try { s = JSON.stringify(r?.body || r || ""); } catch { s = "unprintable"; }
  // Never log a full number or invoice: runs of 4+ digits and long tokens go.
  return s.replace(/\d{4,}/g, "[number]").replace(/[A-Za-z0-9+/]{40,}={0,2}/g, "[invoice]").slice(0, 240);
};
function partnerReason(body, fallback) {
  const r = String(body?.reason || "").replace(/[\u0000-\u001F]+/g, " ").trim().slice(0, 160);
  return r || fallback;
}
// HTTP status classes map to distinct, honest answers. Validation (400/422)
// passes the partner's own words through; the rest stays generic so no
// partner internals leak to the traveler.
function statusError(status, body) {
  const s = Number(status) || 0;
  if (s === 429) return err("That partner is busy. Try again in a minute.", 502);
  if (s === 401 || s === 403) return err("That partner is misconfigured on our side. Not quoted.", 502);
  if (s >= 500) return err("That partner is having trouble right now.", 502);
  return err(partnerReason(body, "That partner did not answer properly."), s >= 400 ? s : 502);
}
const isTimeout = (e) => /timeout|timed out|abort|aborted/i.test(String(e?.message || e || ""));

// Identical partner quotes are cached for a few seconds so rapid repeat
// checks (double taps, retries) do not burn partner limits. Errors are
// never cached, and only partner (wallet-free) rails use the cache.
const quoteCache = new Map();
const CACHE_TTL_MS = 12000;
function cacheKey(rail, phone, amountLocal) {
  const ph = crypto.createHash("sha256").update(String(phone)).digest("hex").slice(0, 16);
  return `${rail.id}|${rail.currency}|${ph}|${amountLocal}`;
}

async function partnerOffQuote(rail, phone, amountLocal, d, rid) {
  const startedAt = Date.now();
  const logFail = (stage, r) => {
    console.error(JSON.stringify({ t: "roam_quote_fail", id: rid, partner: rail.partner, rail: rail.id, stage, status: r?.status ?? null, latencyMs: Date.now() - startedAt, body: maskBody(r) }));
  };
  const key = cacheKey(rail, phone, amountLocal);
  const hit0 = quoteCache.get(key);
  if (hit0 && Date.now() - hit0.at < CACHE_TTL_MS) return hit0.quote;
  const opts = { signal: AbortSignal.timeout(6000), maxBytes: 65536 };
  let r1;
  try { r1 = await d.fetch(`https://${rail.host}/.well-known/lnurlp/${phone}`, opts); }
  catch (e) { logFail("payrequest", { status: 0, body: { reason: String(e?.message || e) } }); throw err(isTimeout(e) ? "That partner did not answer in time. Try again." : "That partner did not answer. Try again.", 502); }
  const pay = r1?.body || r1;
  if (pay?.status === "ERROR" || r1?.status >= 400) {
    logFail("payrequest", r1);
    throw statusError(r1?.status, pay);
  }
  if (!pay || pay.tag !== "payRequest" || typeof pay.callback !== "string" || !pay.callback) {
    logFail("payrequest", r1);
    throw err("That partner did not answer properly.", 502);
  }
  // The rail states its local-currency limits (Tando: KES 15–50,000, in
  // lib/rails.js) and the partner echoes them. Say so before calling, so
  // a 1 KES test names its minimum instead of failing at the callback.
  const cur = pay.currency || {};
  const curCode = String(cur.code || "").toUpperCase();
  const curSym = /^[A-Z]{3}$/.test(curCode) ? curCode : String(pay.currency?.name || "local units");
  const minS = Number(rail.minLocal ?? cur.minSendable), maxS = Number(rail.maxLocal ?? cur.maxSendable);
  if (Number.isFinite(minS) && minS > 0 && amountLocal < minS) {
    throw err(`The minimum on this rail is ${Math.round(minS)} ${curSym}.`, 400);
  }
  if (Number.isFinite(maxS) && maxS > 0 && amountLocal > maxS) {
    throw err(`The maximum on this rail is ${Math.round(maxS)} ${curSym}.`, 400);
  }
  let cb;
  try { cb = new URL(pay.callback); } catch { logFail("callback-url", r1); throw err("That partner did not answer properly.", 502); }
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
  if (/^[A-Z]{3}$/.test(curCode)) cb.searchParams.set("currency", curCode);
  let r2;
  try { r2 = await d.fetch(cb.href, opts); }
  catch (e) { logFail("callback", { status: 0, body: { reason: String(e?.message || e) } }); throw err(isTimeout(e) ? "That partner did not answer in time. Try again." : "That partner did not answer. Try again.", 502); }
  const inv = r2?.body || r2;
  if (r2?.status >= 400 || inv?.status === "ERROR") {
    logFail("callback", r2);
    throw statusError(r2?.status, inv);
  }
  const pr = String(inv?.pr || inv?.payment_request || inv?.invoice || "");
  const msats = d.msats(pr);
  if (!msats || msats % 1000) { logFail("invoice", r2); throw err("That partner did not answer properly.", 502); }
  // Content check: a 200 with a non-JSON body is not a quote.
  if (r2 && "json" in r2 && r2.json === false) { logFail("invoice", r2); throw err("That partner did not answer properly.", 502); }
  const sats = msats / 1000;
  const mult = Number(pay.currency?.multiplier);
  let feeSats = null;
  if (Number.isFinite(mult) && mult > 0) {
    const expected = (amountLocal * mult) / 1000;
    if (sats < expected * 0.5 || sats > expected * 2) throw err("That partner answered with a different amount.", 502);
    feeSats = Math.max(0, Math.round(sats - expected));
  }
  const expUnix = d.expiry ? d.expiry(pr) : null;
  const quote = { ok: true, sats, feeSats, deliverLocal: amountLocal, invoice: pr, hash: d.hash ? d.hash(pr) : null,
    expiresAt: expUnix ? new Date(expUnix * 1000).toISOString() : null, expiresUnix: expUnix || null };
  quoteCache.set(key, { quote, at: Date.now() });
  return quote;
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
      const q = rail.direct ? await directOffQuote(rail, amount, wallet, d) : await partnerOffQuote(rail, p, amount, d, reqId());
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

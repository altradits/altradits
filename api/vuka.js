// Vuka sandbox API backing the working demo wallet at /vuka. Sandbox
// only: fake M-Pesa and fake Lightning advance by elapsed time on
// poll, and no real money moves. The production-grade Go service in
// yebente-ramp/ is the reference implementation; this file mirrors
// its contract for the page demo (same sandbox peg KES 12,000,000
// per BTC, 0.50 percent spread, 1 percent fee, integer sats and KES
// cents only, Idempotency-Key required on POSTs, same error codes).
// Switched on always, but inert beyond the demo: the only accepted
// key is the published sandbox test key.
//
//   GET  health            {ok, sandbox, demo_api_key}
//   POST quotes            direction + kes_amount_cents | sats_amount
//   POST orders            quote_id + phone_number + destination
//   GET  orders/<id>       poll; advances funded, settling, settled
import { json, readBody, clientIp, safeEqual, newId } from "../lib/http.js";
import { getJSON, setJSON, hit } from "../lib/store.js";
import crypto from "node:crypto";

export const DEMO_KEY = "sk_test_vuka_demo_0000000000000000";
const RATE_CENTS_PER_BTC = 1_200_000_000;
const SATS_PER_BTC = 100_000_000;
const SPREAD_BPS = 50;
const FEE_BPS = 100;
const BPS = 10_000;
const MIN_KES_CENTS = 1_500;
const MAX_KES_CENTS = 5_000_000;
const MIN_SATS = 1_000;
const MAX_SATS = 250_000_000;
const QUOTE_TTL_MS = 60_000;
// Fake-rail timings on poll: funded, then settling, then settled.
const STAGE_MS = [1_000, 2_000, 3_000];
const STAGES = ["pending_payment", "funded", "settling", "settled"];

const sub = (request) => {
  try { return decodeURIComponent(new URL(request.url).pathname.replace(/^\/api\/vuka\/?/, "")); }
  catch { return null; }
};
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const ipKey = (request) => sha(clientIp(request) || "").slice(0, 16);
const errBody = (code, message) => ({ error: { code, message, request_id: `req_${newId(6)}` } });
const fail = (status, code, message) => json(errBody(code, message), status);
const quoteKey = (id) => `vkquote:${id}`;
const orderKey = (id) => `vkorder:${id}`;
const idemKey = (k) => `vkidem:${sha(k).slice(0, 32)}`;

function authed(request) {
  const key = String(request.headers.get("x-api-key") || "");
  return safeEqual(key, DEMO_KEY);
}

function normalizePhone(raw) {
  const s = String(raw || "").replace(/[\s+]/g, "");
  if (/^0[71]\d{8}$/.test(s)) return "254" + s.slice(1);
  if (/^[71]\d{8}$/.test(s)) return "254" + s;
  if (/^254[71]\d{8}$/.test(s)) return s;
  return null;
}

// Integer-only quote math with sequential flooring, mirroring
// yebente-ramp/internal/quotes (fee is the residual of its step).
function onrampMath(kesCents) {
  const satsMid = Number(BigInt(kesCents) * BigInt(SATS_PER_BTC) / BigInt(RATE_CENTS_PER_BTC));
  const afterSpread = Math.floor(satsMid * (BPS - SPREAD_BPS) / BPS);
  const net = Math.floor(afterSpread * (BPS - FEE_BPS) / BPS);
  return { satsMid, net, feeSats: afterSpread - net };
}

function offrampMath(sats) {
  const kesMid = Number(BigInt(sats) * BigInt(RATE_CENTS_PER_BTC) / BigInt(SATS_PER_BTC));
  const afterSpread = Math.floor(kesMid * (BPS - SPREAD_BPS) / BPS);
  const netRaw = Math.floor(afterSpread * (BPS - FEE_BPS) / BPS);
  let feeKes = afterSpread - netRaw;
  const wholeNet = Math.floor(netRaw / 100) * 100;
  feeKes += netRaw - wholeNet;
  return { wholeNet, feeKes };
}

const invalidAmount = (message) => ({ status: 400, body: errBody("invalid_amount", message) });

async function createQuote(body) {
  const direction = String(body?.direction || "");
  let priced;
  if (direction === "onramp") {
    const kes = body?.kes_amount_cents;
    if (!Number.isSafeInteger(kes) || kes <= 0 || kes % 100 !== 0) {
      return invalidAmount("On-ramp KES must be whole shillings.");
    }
    if (kes < MIN_KES_CENTS || kes > MAX_KES_CENTS) {
      return invalidAmount("Amount outside KES 15 to 50,000.");
    }
    const { net, feeSats } = onrampMath(kes);
    if (net <= 0) return invalidAmount("Amount too small.");
    priced = { kes_amount_cents: kes, sats_amount: net, fee_sats: feeSats, fee_kes_cents: 0 };
  } else if (direction === "offramp_phone" || direction === "offramp_till" || direction === "offramp_paybill") {
    const sats = body?.sats_amount;
    if (!Number.isSafeInteger(sats) || sats < MIN_SATS || sats > MAX_SATS) {
      return invalidAmount("Sats amount outside the supported range.");
    }
    const { wholeNet, feeKes } = offrampMath(sats);
    if (wholeNet < MIN_KES_CENTS || wholeNet > MAX_KES_CENTS) {
      return invalidAmount("Amount outside KES 15 to 50,000.");
    }
    priced = { kes_amount_cents: wholeNet, sats_amount: sats, fee_sats: 0, fee_kes_cents: feeKes };
  } else {
    return invalidAmount("Unknown direction.");
  }
  const now = Date.now();
  const rec = {
    id: `vq_${newId(9)}`,
    direction,
    ...priced,
    spread_bps: SPREAD_BPS,
    fee_bps: FEE_BPS,
    btc_kes_rate: "12000000.00",
    expires_at: new Date(now + QUOTE_TTL_MS).toISOString(),
    created_at: new Date(now).toISOString(),
    consumed: false,
    _expiresAt: now + QUOTE_TTL_MS,
  };
  await setJSON(quoteKey(rec.id), rec);
  const { consumed, _expiresAt, ...pub } = rec;
  return { status: 201, body: pub };
}

function publicOrder(o) {
  const { _createdAt, ...pub } = o;
  return pub;
}

// Sandbox hold invoice: plausible shape only. The fake payer settles
// it on poll after the funded stage; no wallet can or should pay it.
function fakeHoldInvoice(sats, seed) {
  return `lnbcrt${sats}n1sandbox${sha(seed).slice(0, 48)}`;
}

async function createOrder(body) {
  const quoteId = String(body?.quote_id || "").trim();
  const quote = quoteId ? await getJSON(quoteKey(quoteId)) : null;
  if (!quote) return { status: 404, body: errBody("quote_not_found", "Quote not found.") };
  if (Date.now() > quote._expiresAt) {
    return { status: 409, body: errBody("quote_expired", "Quote has expired") };
  }
  if (quote.consumed) {
    return { status: 409, body: errBody("quote_consumed", "Quote already consumed") };
  }
  const phone = normalizePhone(body?.phone_number);
  if (!phone) return invalidAmount("Enter a Kenya phone like 0712345678.");
  const dest = {};
  if (quote.direction === "onramp") {
    const bolt11 = String(body?.bolt11_invoice || "").trim();
    const lightningAddress = String(body?.lightning_address || "").trim();
    if (!bolt11 && !lightningAddress) {
      return invalidAmount("Enter a Lightning address or invoice.");
    }
    if (bolt11) dest.bolt11_invoice = bolt11.slice(0, 4000);
    if (lightningAddress) dest.lightning_address = lightningAddress.slice(0, 200);
  } else if (quote.direction === "offramp_till") {
    const till = String(body?.till_number || "").trim();
    if (!till) return invalidAmount("Enter the till number.");
    dest.till_number = till.slice(0, 40);
  } else if (quote.direction === "offramp_paybill") {
    const paybill = String(body?.paybill_number || "").trim();
    const accountRef = String(body?.account_ref || "").trim();
    if (!paybill || !accountRef) return invalidAmount("Enter the paybill number and account reference.");
    dest.paybill_number = paybill.slice(0, 40);
    dest.account_ref = accountRef.slice(0, 60);
  }
  quote.consumed = true;
  await setJSON(quoteKey(quote.id), quote);
  const now = Date.now();
  const order = {
    id: `vo_${newId(9)}`,
    quote_id: quote.id,
    direction: quote.direction,
    state: "pending_payment",
    kes_amount_cents: quote.kes_amount_cents,
    sats_amount: quote.sats_amount,
    fee_sats: quote.fee_sats,
    fee_kes_cents: quote.fee_kes_cents,
    phone_number: phone,
    ...dest,
    created_at: new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
    _createdAt: now,
  };
  if (quote.direction !== "onramp") order.payment_request = fakeHoldInvoice(quote.sats_amount, order.id);
  await setJSON(orderKey(order.id), order);
  return { status: 201, body: publicOrder(order) };
}

async function loadOrder(id) {
  const o = await getJSON(orderKey(id));
  if (!o) return null;
  const elapsed = Date.now() - (o._createdAt || 0);
  let idx = STAGES.indexOf(o.state);
  if (idx < 0) return o;
  while (idx < STAGES.length - 1 && elapsed >= STAGE_MS[idx]) idx++;
  const next = STAGES[idx];
  if (next !== o.state) {
    o.state = next;
    o.updated_at = new Date().toISOString();
    await setJSON(orderKey(id), o);
  }
  return o;
}

async function idempotent(request, body, compute) {
  const key = String(request.headers.get("idempotency-key") || "").trim();
  if (!key) {
    return fail(400, "idempotency_key_required", "POST requires an Idempotency-Key header.");
  }
  const storeKey = idemKey(`${DEMO_KEY}:${key}`);
  const hash = sha(`${request.method} ${new URL(request.url).pathname} ${JSON.stringify(body ?? {})}`);
  const prev = await getJSON(storeKey);
  if (prev) {
    if (prev.hash !== hash) {
      return fail(409, "idempotency_key_reuse", "This Idempotency-Key was used with a different request.");
    }
    return json(prev.body, prev.status);
  }
  const res = await compute();
  if (res.status < 400) await setJSON(storeKey, { hash, status: res.status, body: res.body });
  return json(res.body, res.status);
}

export async function GET(request) {
  try {
    const path = sub(request);
    if (path === null) return fail(404, "not_found", "Not found.");
    if (path === "" || path === "health") {
      return json({ ok: true, sandbox: true, demo_api_key: DEMO_KEY });
    }
    if (!authed(request)) return fail(401, "invalid_api_key", "Invalid API key.");
    const m = path.match(/^orders\/([A-Za-z0-9_-]{1,80})$/);
    if (m) {
      const o = await loadOrder(m[1]);
      if (!o) return fail(404, "order_not_found", "Order not found.");
      return json(publicOrder(o));
    }
    return fail(404, "not_found", "Not found.");
  } catch (e) {
    console.error("vuka-sandbox", e.message);
    return fail(500, "internal_error", "Internal server error.");
  }
}

export async function POST(request) {
  try {
    const path = sub(request);
    if (path !== "quotes" && path !== "orders") return fail(404, "not_found", "Not found.");
    if ((await hit(`rl:vk:${ipKey(request)}`, 60)) > 120) {
      return fail(429, "rate_limited", "Too many requests. Try again later.");
    }
    if (!authed(request)) return fail(401, "invalid_api_key", "Invalid API key.");
    const body = await readBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return fail(400, "invalid_amount", "Request body must be a JSON object.");
    }
    return await idempotent(request, body, () => (path === "quotes" ? createQuote(body) : createOrder(body)));
  } catch (e) {
    console.error("vuka-sandbox", e.message);
    return fail(500, "internal_error", "Internal server error.");
  }
}

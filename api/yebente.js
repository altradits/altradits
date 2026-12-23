// Ye₿ente (https://github.com/altradits/yebente), served at /yebente. Its API lives
// here at /api/yebente/<path> (server.mjs passes the path on).
//
// What runs depends on the environment, so nothing moves money until Stanley
// switches it on:
//   GET  health                      always
//   POST mpesa/hakikisha/c2b         with Daraja credentials, signed in to a wallet (a read-only name lookup)
//   POST mpesa/stkpush               off: it took shillings and delivered nothing (buy into a wallet instead)
//   POST mpesa/query                  off: buys are checked through wallet/buy/<id> (signed in)
//   POST mpesa/callback/<secret>     Safaricom's STK result (secret: YEBENTE_CALLBACK_SECRET)
//   POST lightning/create-invoice    off: anyone could fill the node with invoices; wallet/invoice instead
//   GET  lightning/invoice-status/x  off (same)
// Ye₿ente wallets (custodial, on the Altradits node; lib/ywallet.js):
//   POST wallet/create {pin, handle?, email?, device} -> {wallet, session, deviceId, recovery} (words shown once)
//   POST wallet/restore {recovery, pin, device}  new PIN: other phones signed out, 24 h hold
//   POST wallet/unlock/options {deviceId} -> {challenge, rpId, credentials} (one-time, 60 s)
//   POST wallet/unlock {deviceId, signature, pin | passkey} -> {session}   a trusted phone opens
//   POST wallet/login/start {email}       an 8-digit code to a confirmed email (same reply either way)
//   POST wallet/login/finish {email, code, pin, device}  a new phone: no reset, no hold
//   POST wallet/device/register {pin, device}  an older token moves to a device key
//   POST wallet/lock, wallet/device/remove {deviceId, pin}
//   GET  wallet/me, wallet/history, wallet/security  (Authorization: Bearer <session>)
//   GET  rails                           Send Mobile's switched-on payout options (lib/rails.js)
//   POST address/resolve {to}          a Lightning address's limits, looked up server-side (open, rate-limited)
//   POST address/invoice {to, sats, comment?}  an exact-amount invoice from the address (open, rate-limited)
//   POST wallet/send {to, sats, pin}      a Ye₿ente handle (free), a Lightning address
//                                          (incl. phone@bitcoin.co.ke = M-Pesa) or an invoice
//                                          (rail payments add maxSats: the invoice must fit the quote)
//   POST wallet/mobile/quote {kes}        sats for a direct M-Pesa payout (YEBENTE_B2C=on, #510)
//   POST wallet/mobile {phone, kes, pin}  Ye₿ente pays the phone from its own M-Pesa shortcode
//   POST wallet/roam/off-quote {currency, phone, amountLocal}  every off-ramp rail for that currency, ranked (lib/roam.js)
//   POST wallet/roam/on-quote {currency, amountLocal}          every buy rail for that currency, most sats first
//   GET  wallet/mobile/<id>               pending, completed (with the M-Pesa code) or failed (sats back)
//   POST b2c/(result|status|timeout)/<secret>  Safaricom's B2C answers (secret: YEBENTE_B2C_CALLBACK_SECRET)
//   POST wallet/invoice {sats}            an invoice on the node for this wallet
//   POST wallet/passkey/options|add|off   fingerprint / face approval instead of the PIN (send {passkey})
//   GET  wallet/invoice/<hash>            credited once paid
//   POST wallet/email {email, pin}       a recovery email (confirmed by a link; a change takes 48 h)
//   POST wallet/email/cancel {pin}       a trusted phone cancels the pending email change
//   GET  wallet/email-confirm?t=          the link in that email (a button; POST confirms)
//   GET  wallet/email-change-cancel?t=    the old address cancels the pending change (a button; POST cancels, no login)
//   GET  wallet/freeze?t=                 the freeze link in every security email (a button; POST freezes, no login)
//   POST wallet/recover-email {email}     a one-time recovery link (#recover=) to each wallet confirmed with it
//   POST wallet/recover-email/finish {token, pin, device}  new PIN, other phones signed out, 24 h hold
//   POST wallet/recovery-case {handle, contactKind, contact, phones, lastTx, balanceGuess}  file an assisted case (same reply either way)
//   POST wallet/recovery-case/finish {code, pin, device}  new PIN on a one-time support code, same guards
//   POST wallet/recovery/cancel {pin}    a trusted phone cancels the pending email recovery (its links die)
//   POST wallet/pin/change {pin, newPin}  a new PIN on a trusted phone (never the current one or the last 3)
//   POST wallet/buy {kes, phone}          M-Pesa STK Push for sats into this wallet (YEBENTE_MPESA_BUY=on)
//   GET  wallet/buy/<checkoutRequestId>   credited once Safaricom confirms
//   POST wallet/buy/bitika {kes, phone}   M-Pesa or Airtel Money through Bitika (YEBENTE_BITIKA_BUY=on):
//                                          quote + start, answers {code, sats, feeKes}
//   GET  wallet/buy/bitika/<code>         Bitika status, display only (sats arrive through the Lightning address)
//   POST bitika/webhook/<secret>          Bitika's signed payment notice (secret: YEBENTE_BITIKA_HOOK_PATH)
//   POST wallet/card/order {kes, email}   card or bank checkout page for this wallet (YEBENTE_CARD_BUY=on)
//   GET  wallet/card/status/<trackingId>  credited once Pesapal confirms the exact shillings
//   GET  wallet/card/return?OrderTrackingId=  where Pesapal sends the buyer back (state only)
//   POST card/ipn/<secret>                Pesapal's payment notice (secret: PESAPAL_CALLBACK_SECRET)
//   GET  lnurlp/<handle> (= /.well-known/lnurlp/<handle>) and lnurl/<handle>?amount=
//                                          handle@altradits.com as a Lightning address
// The old unauthenticated payout paths (Lightning or on-chain disbursement,
// M-Pesa payout/B2B, reversals, standing orders, Telebirr) answer 501: a server
// that paid on request could be emptied by anyone. Money leaves only from a
// signed-in wallet with its PIN, after the ledger takes the sats (wallet/send,
// wallet/mobile).
import { json, readBody, clientIp, proxyShape } from "../lib/http.js";
import { getJSON, setJSON, hit, listIds } from "../lib/store.js";
import crypto from "node:crypto";

const env = (k) => String(process.env[k] || "").trim();
const DARAJA = () => (env("MPESA_ENVIRONMENT") === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke");
const darajaReady = () => Boolean(env("MPESA_CONSUMER_KEY") && env("MPESA_CONSUMER_SECRET"));
const switchOn = (k) => ["on", "true", "yes", "1"].includes(env(k).replace(/^["']|["']$/g, "").toLowerCase());
const buyOn = () => switchOn("YEBENTE_MPESA_BUY") && darajaReady() && Boolean(env("MPESA_SHORTCODE") && env("MPESA_PASSKEY") && env("YEBENTE_CALLBACK_SECRET").length >= 16);
// Which Buy provider the app offers. YEBENTE_BUY_PROVIDER pins one (bitika or
// mpesa); unset, Bitika wins while it is on, else Daraja STK, else none.
const pickProvider = (bitika, mpesa) => {
  const want = env("YEBENTE_BUY_PROVIDER").trim().replace(/^["']|["']$/g, "").toLowerCase();
  if (want === "bitika") return bitika ? "bitika" : null;
  if (want === "mpesa") return mpesa ? "mpesa" : null;
  if (bitika) return "bitika";
  return mpesa ? "mpesa" : null;
};
const site = () => (env("SITE_URL") || "https://altradits.com").replace(/\/$/, "");

const NOT_CONFIGURED = "M-Pesa credentials not configured. Set MPESA_CONSUMER_KEY and MPESA_CONSUMER_SECRET.";
const NO_NODE = "Lightning disbursement node is not configured.";
const off = (error) => json({ success: false, settled: false, configured: false, error }, 501);
// Legacy guest invoice paths stay off, but answer sign-in-required (401)
// instead of a server-shaped 501 the app reads as a dead end.
const off401 = (error) => json({ success: false, settled: false, configured: false, error }, 401);

function formatKenyanPhone(phone) {
  const clean = String(phone).replace(/[^0-9]/g, "");
  if (clean.startsWith("254") && clean.length === 12) return clean;
  if (clean.startsWith("0") && clean.length === 10) return `254${clean.slice(1)}`;
  if (clean.length === 9) return `254${clean}`;
  return clean;
}

// YYYYMMDDHHmmss in East Africa Time (UTC+3), as Daraja expects.
function timestamp() {
  const d = new Date(Date.now() + 3 * 3600e3);
  return d.toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

let token = null, tokenUntil = 0;
async function darajaToken() {
  if (token && Date.now() < tokenUntil) return token;
  if (!darajaReady()) throw new Error(NOT_CONFIGURED);
  const basic = Buffer.from(`${env("MPESA_CONSUMER_KEY")}:${env("MPESA_CONSUMER_SECRET")}`).toString("base64");
  const r = await fetch(`${DARAJA()}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${basic}` }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Failed to obtain M-Pesa access token: ${(await r.text()).slice(0, 200)}`);
  const d = await r.json();
  token = d.access_token;
  tokenUntil = Date.now() + Math.max(((parseInt(d.expires_in, 10) || 3599) - 60) * 1000, 60e3);
  return token;
}
async function daraja(path, payload) {
  const r = await fetch(`${DARAJA()}${path}`, {
    method: "POST", headers: { Authorization: `Bearer ${await darajaToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(20000),
  });
  const text = await r.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { errorMessage: text.slice(0, 200) }; }
  return { ok: r.ok, status: r.status, data };
}
const stkPassword = (ts) => Buffer.from(`${env("MPESA_SHORTCODE")}${env("MPESA_PASSKEY")}${ts}`).toString("base64");
const safeId = (s) => String(s || "").replace(/[^\w-]/g, "").slice(0, 80);

// Sends the STK prompt. Only for a wallet purchase (walletBuy below).
async function stkPush(request, body) {
  if (!buyOn()) return off(NOT_CONFIGURED);
  const { phone, amount, accountReference, transactionDesc } = body;
  if (!phone || !amount || Number(amount) <= 0) return json({ success: false, error: "Valid phone and amount are required." }, 400);
  const formatted = formatKenyanPhone(phone);
  if (!/^254[71]\d{8}$/.test(formatted)) return json({ success: false, error: "Valid phone and amount are required." }, 400);
  // A payment prompt lands on someone's phone: at most 5 an hour to one number, and a
  // generous cap per connection (many people share one: an office, Safaricom's mobile addresses).
  const ipKey = crypto.createHash("sha256").update(clientIp(request) || "").digest("hex").slice(0, 16);
  if ((await hit(`rl:yb:stkp:${formatted}`, 3600)) > 5) return json({ success: false, error: "Too many M-Pesa prompts to this number. Try again in an hour." }, 429);
  if ((await hit(`rl:yb:stk:${ipKey}`, 3600)) > 60) return json({ success: false, error: "Too many M-Pesa prompts from this network. Try again later." }, 429);
  const ts = timestamp();
  const { ok, data } = await daraja("/mpesa/stkpush/v1/processrequest", {
    BusinessShortCode: env("MPESA_SHORTCODE"), Password: stkPassword(ts), Timestamp: ts, TransactionType: "CustomerPayBillOnline",
    Amount: Math.round(Number(amount)), PartyA: formatted, PartyB: env("MPESA_SHORTCODE"), PhoneNumber: formatted,
    CallBackURL: `${site()}/api/yebente/mpesa/callback/${env("YEBENTE_CALLBACK_SECRET")}`,
    AccountReference: String(accountReference || "yebente").slice(0, 12), TransactionDesc: String(transactionDesc || "Bitcoin Settlement").slice(0, 13),
  });
  if (!ok || data.ResponseCode !== "0") return json({ success: false, error: data.errorMessage || data.ResponseDescription || "Failed to trigger STK Push." }, 400);
  return json({ success: true, merchantRequestId: data.MerchantRequestID, checkoutRequestId: data.CheckoutRequestID, responseCode: data.ResponseCode,
    responseDescription: data.ResponseDescription, customerMessage: data.CustomerMessage });
}

// Daraja's own answer for one STK push, normalized. The callback never credits
// by itself: every credit path goes through this answer (see callback below).
async function queryStkCore(checkoutRequestId) {
  const ts = timestamp();
  const { ok, data } = await daraja("/mpesa/stkpushquery/v1/query", { BusinessShortCode: env("MPESA_SHORTCODE"), Password: stkPassword(ts), Timestamp: ts, CheckoutRequestID: checkoutRequestId });
  const processing = String(data.ResultCode) === "49" || data.errorCode === "500.001.1001" || /being processed/i.test(`${data.errorMessage || ""} ${data.ResultDesc || ""}`);
  return { ok, processing, resultCode: data.ResultCode, responseCode: data.ResponseCode, resultDesc: data.ResultDesc || data.errorMessage || "Transaction verification in progress.", receipt: data.MpesaReceiptNumber ? String(data.MpesaReceiptNumber) : null };
}

async function stkQuery(request) {
  if (!buyOn()) return off(NOT_CONFIGURED);
  const checkoutRequestId = safeId((await readBody(request)).checkoutRequestId);
  if (!checkoutRequestId) return json({ success: false, error: "checkoutRequestId is required." }, 400);
  const cb = await getJSON(`yb:cb:${checkoutRequestId}`);
  if (cb) return json({ success: true, source: "callback", responseCode: "0", resultCode: cb.resultCode, resultDesc: cb.resultDesc, mpesaReceiptNumber: cb.mpesaReceiptNumber || null, amountKes: cb.amountKes ?? null, checkoutRequestId });
  const q = await queryStkCore(checkoutRequestId);
  if (q.processing) return json({ success: true, inProgress: true, source: "daraja_query", resultCode: 49, resultDesc: "The payment prompt is pending on your phone. Please enter your PIN.", checkoutRequestId });
  if (String(q.resultCode) === "0") return json({ success: true, source: "daraja_query", responseCode: q.responseCode || "0", resultCode: 0, resultDesc: q.resultDesc || "The service request is processed successfully.", checkoutRequestId, mpesaReceiptNumber: q.receipt });
  return json({ success: q.ok, source: "daraja_query", responseCode: q.responseCode, resultCode: q.resultCode, resultDesc: q.resultDesc, checkoutRequestId });
}

// The buy reconciler (server.mjs, every 2 minutes): every open buy is asked of
// Daraja directly, credited only on its confirmed success (amount checked
// against the callback hint when one exists), and expired after a day.
export async function reconcileBuys() {
  if (!buyOn()) return { checked: 0, paid: 0, failed: 0, expired: 0 };
  const yw = await import("../lib/ywallet.js");
  let checked = 0, paid = 0, failed = 0, expired = 0;
  for (const id of await listIds("ywbuyopen", 500)) {
    const b = await getJSON(`ywbuy:${id}`);
    if (!b || b.state !== "pending") continue;
    checked++;
    if ((await yw.expireBuy(id)) === "expired") { expired++; continue; }
    try {
      const hint = await getJSON(`yb:cb:${id}`);
      const q = await queryStkCore(id);
      if (q.processing) continue;
      if (String(q.resultCode) === "0") { await yw.finishBuy(id, { resultCode: 0, receipt: q.receipt || hint?.mpesaReceiptNumber || null, amountKes: hint?.amountKes ?? undefined }); paid++; }
      else { await yw.finishBuy(id, { resultCode: q.resultCode, receipt: null }); failed++; }
    } catch {}
  }
  return { checked, paid, failed, expired };
}

// Safaricom posts the STK result here. Only a hint is kept (no phone number),
// and only when the secret in the path matches: the hint triggers a Daraja
// query, and only that answer can credit, so a forged callback pays nothing.
const isoOrNull = (v) => { const t = Date.parse(v || ""); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

// Starts a card or bank deposit for a signed-in wallet: quoted like M-Pesa,
// so the same limits and node checks apply, but only 3 orders an hour.
async function cardOrder(request, w, body) {
  const yw = await import("../lib/ywallet.js");
  const pp = await import("../lib/pesapal.js");
  if (!pp.pesapalOn()) return off(NOT_CONFIGURED);
  if ((await hit(`rl:yb:cardo:${w.id}`, 3600)) > 3) return json({ success: false, error: "Only a few card orders an hour. Try again later." }, 429);
  const quote = await yw.quoteBuy(w, body.kes);
  const order = await pp.submitOrder({ kes: quote.kes, email: body.email || w.email, handle: w.handle, site: site() });
  await yw.startCardBuy(w, quote, order.trackingId, order.merchantRef, String(body.email || w.email || "").trim().toLowerCase(), isoOrNull(quote.expiresAt));
  return json({ success: true, trackingId: order.trackingId, redirectUrl: order.redirectUrl, satsAmount: quote.sats, kes: quote.kes, rate: quote.rate });
}

// Safaricom's B2C answers for direct Send Mobile payouts (#510). The secret
// path is the gate; even then an answer only settles a payout this server
// started and is still waiting on (lib/ywallet.js finishMobile). A timeout
// notice changes nothing: the status query settles it.
async function b2cCallback(request, kind, secret) {
  const { callbackSecret, parseResult } = await import("../lib/mpesa-b2c.js");
  const want = callbackSecret();
  if (!want || secret.length !== want.length || !crypto.timingSafeEqual(Buffer.from(secret), Buffer.from(want))) {
    if (want && secret) {
      const { recordAttack } = await import("../lib/attacks.js");
      await recordAttack("secret_guess", { where: "/api/yebente/b2c", detail: "wrong B2C callback secret" }).catch(() => {});
    }
    return json({ ResultCode: 1, ResultDesc: "Rejected" }, 403);
  }
  if ((await hit(`rl:yb:b2c:${ipKey(request)}`, 3600)) > 500) return json({ ResultCode: 1, ResultDesc: "Too many" }, 429);
  if (kind !== "timeout") {
    const r = parseResult(await readBody(request));
    if (/^ym[\w-]{8,40}$/.test(r.originatorId)) await (await import("../lib/ywallet.js")).finishMobile(r.originatorId, r).catch((e) => console.error("yebente b2c", e.message));
  }
  return json({ ResultCode: 0, ResultDesc: "Accepted" });
}

// Pesapal's server-to-server payment notice: only a Completed answer for the
// exact shillings quoted credits the wallet. Anything else stays pending.
async function cardIpn(request, secret) {
  const want = env("PESAPAL_CALLBACK_SECRET");
  if (!want || secret.length !== want.length || !crypto.timingSafeEqual(Buffer.from(secret), Buffer.from(want))) {
    if (want && secret) {
      const { recordAttack } = await import("../lib/attacks.js");
      await recordAttack("secret_guess", { where: "/api/yebente/card/ipn", detail: "wrong card IPN secret" }).catch(() => {});
    }
    return json({ success: false, error: "Rejected" }, 403);
  }
  if ((await hit(`rl:yb:ipn:${ipKey(request)}`, 3600)) > 200) return json({ success: false, error: "Too many notices." }, 429);
  const pp = await import("../lib/pesapal.js");
  const { finishCardBuy } = await import("../lib/ywallet.js");
  const body = await readBody(request);
  const q = new URL(request.url).searchParams;
  const id = safeId(body.OrderTrackingId || body.orderTrackingId || body.OrderMerchantReference || q.get("OrderTrackingId") || q.get("orderTrackingId"));
  if (!id) return json({ success: false, error: "No order given." }, 400);
  try { await finishCardBuy(id, await pp.orderStatus(id)); } catch { /* unclear: stays pending */ }
  return json({ success: true });
}

// ---- buying sats with M-Pesa or Airtel Money through Bitika (lib/bitika.js)
//
// A quote plus a collect call: Bitika charges the phone and pays the wallet's
// own Lightning address. The record only carries the display status; sats are
// credited when the invoice settles, never by a Bitika answer.
async function bitikaBuy(request, w, body) {
  const bk = await import("../lib/bitika.js");
  const yw = await import("../lib/ywallet.js");
  if (!bk.bitikaOn()) return json({ success: false, settled: false, configured: false, error: "Buying with M-Pesa is paused right now." }, 501);
  const kes = Number(body.kes);
  if (!Number.isInteger(kes) || kes < bk.MIN_KES || kes > bk.MAX_KES) return json({ success: false, error: `Buy between ${bk.MIN_KES} and ${bk.MAX_KES.toLocaleString("en-US")} KES with Bitika.` }, 400);
  const phone = formatKenyanPhone(body.phone);
  if (!/^254[71]\d{8}$/.test(phone)) return json({ success: false, error: "Enter a Kenyan M-Pesa or Airtel Money number." }, 400);
  // A payment prompt lands on someone's phone: at most 5 an hour to one
  // number, 10 an hour per wallet, and a generous cap per connection.
  if ((await hit(`rl:yb:bitp:${phone}`, 3600)) > 5) return json({ success: false, error: "Too many M-Pesa prompts to this number. Try again in an hour." }, 429);
  if ((await hit(`rl:yb:bitw:${w.id}`, 3600)) > 10) return json({ success: false, error: "Too many buys. Try again in an hour." }, 429);
  if ((await hit(`rl:yb:biti:${ipKey(request)}`, 3600)) > 60) return json({ success: false, error: "Too many M-Pesa prompts from this network. Try again later." }, 429);
  const quote = await yw.quoteBuy(w, kes); // wallet cap, daily limit (Bitika buys count too), node check
  const sats = (await bk.quoteSats(kes)) || quote.sats; // Bitika's own figure when it answers, else the wallet quote
  const phoneHash = crypto.createHash("sha256").update(phone).digest("hex");
  // One record per tap burst, made under the ledger lock: a double tap finds
  // the first tap's record and reuses its Idempotency-Key (same key and same
  // payload answers from the first request, never a second charge).
  const rec = await yw._internal.withLedger(() => bk.claimOrCreate({ walletId: w.id, kes, sats, feeKes: bk.feeKes(kes), phoneHash }));
  if (rec.code) return json({ success: true, code: rec.code, sats: rec.sats, feeKes: rec.feeKes, kes: rec.kes });
  try {
    const r = await bk.collect({ kes, phone, lightningAddress: `${w.handle}@${yw.DOMAIN()}`, idem: rec.idem });
    const done = await bk.attachCode(rec.id, r.code, r.status);
    return json({ success: true, code: done.code, sats: done.sats, feeKes: done.feeKes, kes: done.kes });
  } catch (e) {
    // A definitive answer means nothing started: the record closes, and the
    // next try starts fresh. Anything else stays open, so a retry reuses the
    // same key instead of risking a second charge.
    if (e.definitive) await bk.setStatus(rec.id, "failed");
    return json({ success: false, starting: !e.definitive, error: e.message }, e.status || 500);
  }
}

// One Bitika buy's display status, for its own wallet only. Asks Bitika and
// stores the answer; the browser never sees the key and never calls Bitika.
async function bitikaStatus(request, w, code) {
  const bk = await import("../lib/bitika.js");
  const rec = await bk.recordByCode(code);
  if (!rec || rec.walletId !== w.id) return json({ success: false, error: "Not found" }, 404);
  if ((await hit(`rl:yb:bitq:${w.id}`, 600)) > 60) return json({ success: false, error: "Too many checks. Try again later." }, 429);
  if (bk.isOpenState(rec.state) && bk.bitikaOn()) {
    try {
      const s = await bk.txStatus(code);
      await bk.applyRemoteStatus(code, s.status);
    } catch { /* unclear answer: the stored status stands */ }
  }
  const now = (await bk.getRecord(rec.id)) || rec;
  return json({ success: true, code: now.code, state: now.state, sats: now.sats, kes: now.kes, feeKes: now.feeKes,
    inProgress: bk.isOpenState(now.state), message: bk.stateMessage(now.state, now.code) });
}

// Bitika's signed payment notice. Verified exactly as documented, answered
// fast, and only the display status moves. Unknown codes are ignored.
async function bitikaWebhook(request, secret) {
  const want = env("YEBENTE_BITIKA_HOOK_PATH");
  if (!want || secret.length !== want.length || !crypto.timingSafeEqual(Buffer.from(secret), Buffer.from(want))) {
    if (want && secret) {
      const { recordAttack } = await import("../lib/attacks.js");
      await recordAttack("secret_guess", { where: "/api/yebente/bitika/webhook", detail: "wrong bitika webhook secret" }).catch(() => {});
    }
    return json({ success: false, error: "Rejected" }, 403);
  }
  const bk = await import("../lib/bitika.js");
  if (!bk.bitikaOn()) return json({ success: false, error: "Not found" }, 404);
  if ((await hit(`rl:yb:bitwh:${ipKey(request)}`, 3600)) > 200) return json({ success: false, error: "Too many notices." }, 429);
  const raw = await request.text(); // raw first: the signature covers the exact bytes
  if (!bk.verifyWebhook(raw, request.headers.get("x-bitika-signature"), env("BITIKA_WEBHOOK_SECRET"))) {
    const { recordAttack } = await import("../lib/attacks.js");
    await recordAttack("secret_guess", { where: "/api/yebente/bitika/webhook", detail: "bad bitika webhook signature" }).catch(() => {});
    return json({ success: false, error: "Rejected" }, 403);
  }
  let body = {};
  try { body = JSON.parse(raw); } catch { return json({ success: false, error: "No payment given." }, 400); }
  const code = String(body?.data?.transaction_code || "");
  const state = bk.webhookStatus(body);
  if (code && state) await bk.applyRemoteStatus(code, state);
  return json({ success: true });
}

async function callback(request, secret) {
  const want = env("YEBENTE_CALLBACK_SECRET");
  if (!want || secret.length !== want.length || !crypto.timingSafeEqual(Buffer.from(secret), Buffer.from(want))) {
    if (want && secret) {
      const { recordAttack } = await import("../lib/attacks.js");
      await recordAttack("secret_guess", { where: "/api/yebente/mpesa/callback", detail: "wrong callback secret" }).catch(() => {});
    }
    return json({ ResultCode: 1, ResultDesc: "Rejected" }, 403);
  }
  // Safaricom retries a flooding callback: cap the work one connection can cause.
  const ipKey = crypto.createHash("sha256").update(clientIp(request) || "").digest("hex").slice(0, 16);
  if ((await hit(`rl:yb:cb:${ipKey}`, 300)) > 120) return json({ ResultCode: 1, ResultDesc: "Busy" }, 429);
  const stk = (await readBody(request))?.Body?.stkCallback;
  const id = safeId(stk?.CheckoutRequestID);
  if (id) {
    const items = stk.CallbackMetadata?.Item || [];
    const receipt = items.find((i) => i?.Name === "MpesaReceiptNumber")?.Value;
    const amount = Number(items.find((i) => i?.Name === "Amount")?.Value);
    await setJSON(`yb:cb:${id}`, { resultCode: stk.ResultCode, resultDesc: String(stk.ResultDesc || "").slice(0, 200), mpesaReceiptNumber: receipt ? String(receipt) : null, amountKes: Number.isFinite(amount) ? amount : null, at: new Date().toISOString() });
    // Trigger only: ask Daraja now, and credit only on its confirmed success.
    try {
      const q = await queryStkCore(id);
      if (!q.processing && String(q.resultCode) === "0") {
        const { finishBuy } = await import("../lib/ywallet.js");
        await finishBuy(id, { resultCode: 0, receipt: q.receipt || (receipt ? String(receipt) : null), amountKes: Number.isFinite(amount) ? amount : undefined });
      }
    } catch {}
  }
  return json({ ResultCode: 0, ResultDesc: "Accepted" });
}

async function hakikisha(request) {
  if (!darajaReady()) return json({ success: false, verified: false, error: NOT_CONFIGURED }, 501);
  const w = await me(request); // each lookup uses the Daraja quota: wallet holders only
  if ((await hit(`rl:yb:hakw:${w.id}`, 3600)) > 20) return json({ success: false, verified: false, error: "Too many lookups. Try again in an hour." }, 429);
  const { shortCode, accountNumber, phone } = await readBody(request);
  const code = String(shortCode || "").trim();
  if (!/^\d{5,7}$/.test(code)) return json({ success: false, verified: false, error: "ShortCode is required." }, 400);
  // Each lookup uses the Daraja quota: at most 30 an hour from one connection.
  const ipKey = crypto.createHash("sha256").update(clientIp(request) || "").digest("hex").slice(0, 16);
  if ((await hit(`rl:yb:hak:${ipKey}`, 3600)) > 30) return json({ success: false, verified: false, error: `Safaricom C2B Hakikisha lookup failed for ShortCode ${code}.` }, 429);
  const url = env("MPESA_ENVIRONMENT") === "production" ? "https://api.safaricom.co.ke/c2b_hakikisha/v1/notify" : "https://sandbox.safaricom.co.ke/c2b_hakikisha/v1/notify";
  const { ok, data } = await daraja(url.replace(DARAJA(), ""), { ShortCode: code, AccountNumber: accountNumber ? String(accountNumber).trim() : "", PhoneNumber: phone ? formatKenyanPhone(phone) : "" });
  const name = data?.OrgName || data?.BusinessName || data?.name;
  if (!ok) return json({ success: false, verified: false, error: data.errorMessage || data.ResponseDescription || `Safaricom C2B Hakikisha lookup failed for ShortCode ${code}.` }, 400);
  if (!name) return json({ success: false, verified: false, error: `Safaricom merchant not found for ShortCode ${code}. Ensure the shortcode is active on Safaricom Daraja.` }, 404);
  return json({ success: true, verified: true, shortCode: code, name, accountNumber: accountNumber || "", provider: "Safaricom M-Pesa C2B Hakikisha", upstreamVerified: true });
}

// Whether the server reaches the node (cached a minute): null when no node is set.
async function nodeUp() {
  const { lightningMode, inboundSats } = await import("../lib/lightning.js");
  return lightningMode() === "lnd" ? (await inboundSats()) !== null : null;
}

// ---- handle@altradits.com: LNURL-pay (LUD-06/16), invoices from the node for that wallet
const lnurlReply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });
async function lnurlPay(request, handle, callback) {
  const yw = await import("../lib/ywallet.js");
  const w = yw.walletsOn() && (await yw.walletByHandle(handle));
  if (!w) return lnurlReply({ status: "ERROR", reason: "Unknown Lightning address." }, 404);
  const address = `${w.handle}@${yw.DOMAIN()}`;
  const metadata = JSON.stringify([["text/plain", `Pay ${address}`], ["text/identifier", address]]);
  // The same reply for every wallet, whatever it holds: the limits are the fixed
  // per-payment cap, and every refusal says the same thing. The most anyone can
  // learn is that a wallet is nearly full (one bit), never its balance.
  const L = yw.limits(), cap = L.maxPayment;
  const REFUSED = lnurlReply({ status: "ERROR", reason: "This Lightning address can't receive this payment right now." });
  if (!callback) return lnurlReply({ tag: "payRequest", callback: `${site()}/api/yebente/lnurl/${w.handle}`, minSendable: 1000, maxSendable: cap * 1000, metadata, commentAllowed: 0 });
  if ((await hit(`rl:yb:lnurl:${w.id}`, 600)) > 60 || (await hit(`rl:yb:lnurlip:${ipKey(request)}`, 600)) > 30) return lnurlReply({ status: "ERROR", reason: "Too many requests." });
  const msats = Number(new URL(request.url).searchParams.get("amount"));
  if (!Number.isInteger(msats) || msats < 1000 || msats % 1000 || msats > cap * 1000) return lnurlReply({ status: "ERROR", reason: `Send between 1 and ${cap.toLocaleString("en-US")} sats.` });
  if (w.balance + (await yw.incoming(w.id)) > L.maxBalance - cap) return REFUSED;
  try {
    const descriptionHash = crypto.createHash("sha256").update(metadata).digest("hex");
    const inv = await yw.invoiceFor(w, msats / 1000, { descriptionHash, expiry: 600, via: "lnurl" });
    return lnurlReply({ pr: inv.invoice, routes: [] });
  } catch {
    return REFUSED;
  }
}

// ---- the app's Lightning-address lookups (lib/lnaddr.js): the wallet page
// never calls outside hosts itself, so its policy stays narrow. Open (Send
// Sats works before any wallet exists), with per-network and per-wallet quotas.
async function addressSession(request) {
  const t = bearer(request);
  if (!t) return null;
  try { return await (await import("../lib/ywallet.js")).walletForToken(t); } catch { return null; }
}
async function addressResolve(request) {
  const body = await readBody(request);
  const w = await addressSession(request);
  if (w && (await hit(`rl:yb:lnrs:${w.id}`, 600)) > 120) return json({ success: false, error: "Too many lookups. Try again later." }, 429);
  if ((await hit(`rl:yb:lnrsi:${ipKey(request)}`, 600)) > 60) return json({ success: false, error: "Too many lookups from this network. Try again later." }, 429);
  const { resolveLnAddress } = await import("../lib/lnaddr.js");
  return json({ success: true, ...(await resolveLnAddress(body.to)) });
}
async function addressInvoice(request) {
  const body = await readBody(request);
  const w = await addressSession(request);
  if (w && (await hit(`rl:yb:lnis:${w.id}`, 600)) > 60) return json({ success: false, error: "Too many invoices. Try again later." }, 429);
  if ((await hit(`rl:yb:lnisi:${ipKey(request)}`, 600)) > 30) return json({ success: false, error: "Too many invoices from this network. Try again later." }, 429);
  const { lnAddressInvoice } = await import("../lib/lnaddr.js");
  const { pr } = await lnAddressInvoice(body.to, body.sats, body.comment);
  return json({ success: true, invoice: pr });
}

// ---- wallets
const bearer = (request) => String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
async function me(request) {
  const { walletForToken } = await import("../lib/ywallet.js");
  const w = await walletForToken(bearer(request));
  if (!w) throw Object.assign(new Error("Sign in to your wallet again."), { status: 401 });
  return w;
}
const ipKey = (request) => crypto.createHash("sha256").update(clientIp(request) || "").digest("hex").slice(0, 16);
async function walletPost(request, action) {
  const yw = await import("../lib/ywallet.js");
  const body = await readBody(request);
  if (action === "create") {
    // Per network, generous (an office or a mobile network shares one address), and an overall cap.
    if ((await hit(`rl:yb:create:${ipKey(request)}`, 3600)) > 40) return json({ success: false, error: "Too many new wallets from this network. Try again in an hour." }, 429);
    if ((await hit(`rl:yb:create:all:${new Date().toISOString().slice(0, 13)}`, 3600)) > 500) return json({ success: false, error: "Many people are joining right now. Try again in a few minutes." }, 429);
    return json({ success: true, ...(await yw.createWallet({ pin: body.pin, handle: body.handle, email: body.email, site: site(), device: body.device })) });
  }
  if (action === "restore") {
    if ((await hit(`rl:yb:restore:${ipKey(request)}`, 3600)) > 40) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    return json({ success: true, ...(await yw.restoreWallet({ recovery: body.recovery, pin: body.pin, device: body.device })) });
  }
  if (action === "email") {
    const w = await me(request);
    await yw._internal.withLedger(() => yw._internal.checkPin(w, body.pin));
    if ((await hit(`rl:yb:email:${w.id}`, 3600)) > 5) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    return json({ success: true, ...(await yw.setEmail(w, body.email, site(), { confirmTypo: body.confirmTypo === true })) });
  }
  if (action === "email/cancel") {
    const w = await me(request);
    if ((await hit(`rl:yb:emailc:${w.id}`, 3600)) > 20) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    return json({ success: true, ...(await yw.cancelPendingEmailChange(w, body.pin)) });
  }
  if (action === "recover-email") {
    const email = String(body.email || "").trim().toLowerCase();
    if ((await hit(`rl:yb:rec:${ipKey(request)}`, 3600)) > 20 || (await hit(`rl:yb:rece:${crypto.createHash("sha256").update(email).digest("hex").slice(0, 16)}`, 3600)) > 3)
      return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    await sameTime(() => yw.requestEmailRecovery(email, site(), { confirmTypo: body.confirmTypo === true }));
    return json({ success: true, message: "If that email is confirmed for a Ye₿ente wallet, a recovery link is on its way." });
  }
  if (action === "recover-email/finish") {
    if ((await hit(`rl:yb:recf:${ipKey(request)}`, 3600)) > 30) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    return json({ success: true, ...(await yw.finishEmailRecovery({ token: String(body.token || ""), pin: body.pin, device: body.device })) });
  }
  if (action === "recovery-case") {
    if ((await hit(`rl:yb:ac:${ipKey(request)}`, 3600)) > 10) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    const h = String(body.handle || "").trim().toLowerCase();
    if (h && (await hit(`rl:yb:ach:${crypto.createHash("sha256").update(h).digest("hex").slice(0, 16)}`, 86400)) > 3)
      return json({ success: false, error: "Too many attempts. Try again tomorrow." }, 429);
    await yw.fileAssistedCase({ handle: body.handle, contactKind: body.contactKind, contact: body.contact, phones: body.phones, lastTx: body.lastTx, balanceGuess: body.balanceGuess });
    return json({ success: true, message: "Received. Support will reach out on the contact you gave." });
  }
  if (action === "recovery-case/finish") {
    if ((await hit(`rl:yb:acf:${ipKey(request)}`, 3600)) > 30) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    return json({ success: true, ...(await yw.finishAssistedRecovery({ code: body.code, pin: body.pin, device: body.device })) });
  }
  if (action === "recovery/cancel") {
    const w = await me(request);
    if ((await hit(`rl:yb:recc:${w.id}`, 3600)) > 20) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    return json({ success: true, ...(await yw.cancelEmailRecovery(w, body.pin)) });
  }
  if (action === "pin/change") {
    const w = await me(request);
    if ((await hit(`rl:yb:pinc:${w.id}`, 3600)) > 20) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    return json({ success: true, ...(await yw.changePin(w, body.pin, body.newPin)) });
  }
  if (action === "buy") {
    const w = await me(request);
    if (!buyOn()) return off(NOT_CONFIGURED);
    const quote = await yw.quoteBuy(w, body.kes);
    const r = await stkPush(request, { phone: body.phone, amount: quote.kes, accountReference: "YEBENTE", transactionDesc: "Buy Sats" });
    const d = await r.json();
    if (!d.success) return json(d, r.status);
    await yw.startBuy(w, quote, d.checkoutRequestId);
    return json({ ...d, satsAmount: quote.sats, kes: quote.kes, rate: quote.rate });
  }
  if (action === "buy/bitika") {
    const w = await me(request);
    return await bitikaBuy(request, w, body);
  }
  if (action === "invoice") {
    const w = await me(request);
    if ((await hit(`rl:yb:inv:${w.id}`, 3600)) > 60) return json({ success: false, error: "Too many invoices. Try again later." }, 429);
    return json({ success: true, ...(await yw.invoiceFor(w, body.sats)) });
  }
  if (action === "card/order") {
    const w = await me(request);
    return await cardOrder(request, w, body);
  }
  if (action === "send") {
    const w = await me(request);
    if ((await hit(`rl:yb:send:${w.id}`, 3600)) > 60) return json({ success: false, error: "Too many payments. Try again later." }, 429);
    // A handle (free, in the ledger), a Lightning address or an invoice (paid by the node).
    const pin = body.passkey ? await yw.passkeyPass(w, body.passkey) : body.pin;
    const maxSats = Number.isInteger(body.maxSats) && body.maxSats > 0 ? body.maxSats : undefined;
    return json({ success: true, ...(await yw.payOut({ from: w, to: body.to, sats: body.sats, pin, maxSats })) });
  }
  if (action === "mobile/quote") {
    const w = await me(request);
    if ((await hit(`rl:yb:mq:${w.id}`, 600)) > 60) return json({ success: false, error: "Too many quotes. Try again later." }, 429);
    return json({ success: true, ...(await yw.quoteMobile(w, body.kes)) });
  }
  if (action === "mobile") {
    const w = await me(request);
    if ((await hit(`rl:yb:send:${w.id}`, 3600)) > 60) return json({ success: false, error: "Too many payments. Try again later." }, 429);
    const pin = body.passkey ? await yw.passkeyPass(w, body.passkey) : body.pin;
    return json({ success: true, ...(await yw.sendMobile({ from: w, phone: body.phone, kes: body.kes, pin })) });
  }
  if (action === "roam/off-quote" || action === "roam/on-quote") {
    const roam = await import("../lib/roam.js");
    const amountLocal = body.amountLocal ?? body.kes;
    if (action === "roam/off-quote" && !bearer(request)) {
      // Public partner quotes: no wallet needed, partner rails only.
      // Direct rails answer with their own sign-in line per rail, and
      // the partner invoice can be paid from any wallet (Your keys too).
      if ((await hit(`rl:yb:roip:${ipKey(request)}`, 600)) > 20) return json({ success: false, error: "Too many quotes. Try again later." }, 429);
      const r = await roam.offQuotes({ wallet: null, currency: body.currency, phone: body.phone, amountLocal });
      return json({ success: true, ...r });
    }
    const w = await me(request);
    if ((await hit(`rl:yb:ro:${w.id}`, 600)) > 60) return json({ success: false, error: "Too many quotes. Try again later." }, 429);
    const r = action === "roam/off-quote"
      ? await roam.offQuotes({ wallet: w, currency: body.currency, phone: body.phone, amountLocal })
      : await roam.onQuotes({ currency: body.currency, amountLocal });
    return json({ success: true, ...r });
  }
  // ---- staying signed in, safely (lib/ywallet.js "staying signed in on your own phone")
  if (action === "unlock/options") {
    if ((await hit(`rl:yb:unl:${ipKey(request)}`, 3600)) > 120) return json({ success: false, error: "Too many attempts. Try again later." }, 429);
    return json({ success: true, ...(await yw.unlockOptions(String(body.deviceId || ""))) });
  }
  if (action === "unlock") {
    if ((await hit(`rl:yb:unl2:${ipKey(request)}`, 3600)) > 60) return json({ success: false, error: "Too many attempts. Try again later." }, 429);
    return json({ success: true, ...(await yw.unlock({ deviceId: String(body.deviceId || ""), signature: body.signature, pin: body.pin, passkey: body.passkey })) });
  }
  if (action === "login/start") {
    const email = String(body.email || "").trim().toLowerCase();
    if ((await hit(`rl:yb:ls:${ipKey(request)}`, 3600)) > 10 || (await hit(`rl:yb:lse:${crypto.createHash("sha256").update(email).digest("hex").slice(0, 16)}`, 3600)) > 3)
      return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    await sameTime(() => yw.startLogin(email, { confirmTypo: body.confirmTypo === true }));
    return json({ success: true, message: "If that email belongs to a Ye₿ente wallet, a login code is on its way." });
  }
  if (action === "login/finish") {
    if ((await hit(`rl:yb:lf:${ipKey(request)}`, 3600)) > 20) return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
    return json({ success: true, ...(await yw.finishLogin({ email: body.email, code: body.code, pin: body.pin, device: body.device })) });
  }
  if (action === "device/register") {
    const w = await me(request), s = yw.sessionOf(w);
    if (!s?.legacy) return json({ success: false, error: "This phone already has its security key." }, 409);
    return json({ success: true, ...(await yw.moveToDeviceKey(w, s.legacy, { pin: body.pin, device: body.device })) });
  }
  if (action === "lock") {
    const w = await me(request), s = yw.sessionOf(w);
    if (s?.hash) await yw.lockSession(s.hash);
    return json({ success: true });
  }
  if (action === "device/remove") {
    const w = await me(request), s = yw.sessionOf(w);
    return json({ success: true, ...(await yw.removeDevice(w, String(body.deviceId || ""), body.pin, s?.deviceId)) });
  }
  if (action.startsWith("passkey/")) {
    // Fingerprint / face approval: turned on with the PIN, per phone.
    const w = await me(request);
    if ((await hit(`rl:yb:pk:${w.id}`, 3600)) > 120) return json({ success: false, error: "Too many attempts. Try again later." }, 429);
    if (action === "passkey/options") return json({ success: true, ...(await yw.passkeyOptions(w)) });
    if (action === "passkey/add") return json({ success: true, ...(await yw.addPasskey(w, body)) });
    if (action === "passkey/off") return json({ success: true, ...(await yw.removePasskeys(w, body.pin)) });
  }
  return json({ success: false, error: "Not found" }, 404);
}
async function walletGet(request, action) {
  const yw = await import("../lib/ywallet.js");
  const w = await me(request);
  if (action === "me") {
    // Credit anything paid while the app was closed before showing the balance.
    // Each check can ask the node: 120 an hour per wallet is plenty for an app.
    if ((await hit(`rl:yb:me:${w.id}`, 3600)) > 120) return json({ success: false, error: "Too many requests. Try again later." }, 429);
    for (const h of await listIds("ywinvopen", 200)) { const inv = await getJSON(`ywinv:${h}`); if (inv?.walletId === w.id) await yw.settleInvoice(h).catch(() => {}); }
    const current = (await yw.walletForToken(bearer(request))) || w;
    return json({ success: true, wallet: { ...yw.publicWallet(current), hold: await yw.holdInfo(current.id) } });
  }
  const buy = action.match(/^buy\/([\w-]{6,80})$/);
  if (buy) {
    const rec = await getJSON(`ywbuy:${buy[1]}`);
    if (!rec || rec.walletId !== w.id) return json({ success: false, error: "That M-Pesa purchase isn't in this wallet." }, 404);
    // Each check asks Daraja: a few a minute per wallet is plenty.
    if (rec.state === "pending" && buyOn() && (await hit(`rl:yb:bq:${w.id}`, 600)) <= 60) {
      // Ask Daraja directly (never the callback hint alone): credit only on
      // its confirmed success, amount-checked against the hint when one exists.
      const hint = await getJSON(`yb:cb:${buy[1]}`);
      const q = await queryStkCore(buy[1]);
      if (!q.processing && String(q.resultCode) === "0") await yw.finishBuy(buy[1], { resultCode: 0, receipt: q.receipt || hint?.mpesaReceiptNumber || null, amountKes: hint?.amountKes ?? undefined });
      else if (!q.processing && q.resultCode !== undefined && q.resultCode !== null) await yw.finishBuy(buy[1], { resultCode: q.resultCode, receipt: null });
    }
    const now = await getJSON(`ywbuy:${buy[1]}`);
    return json({ success: true, state: now.state, resultCode: now.state === "paid" ? 0 : now.state === "failed" ? 1 : 49, mpesaReceiptNumber: now.receipt || null, satsAmount: now.sats, inProgress: now.state === "pending" });
  }
  const bitika = action.match(/^buy\/bitika\/([\w-]{3,80})$/);
  if (bitika) return await bitikaStatus(request, w, bitika[1]);
  const mob = action.match(/^mobile\/(ym[\w-]{8,40})$/);
  if (mob) {
    if ((await hit(`rl:yb:mobq:${w.id}`, 600)) > 120) return json({ success: false, error: "Too many checks. Try again later." }, 429);
    return json({ success: true, ...(await yw.mobileView(mob[1], w.id)) });
  }
  const card = action.match(/^card\/status\/([\w-]{8,80})$/);
  if (card) {
    const rec = await getJSON(`ywcard:${card[1]}`);
    if (!rec || rec.walletId !== w.id) return json({ success: false, error: "That card top-up isn't in this wallet." }, 404);
    if ((await hit(`rl:yb:cardq:${w.id}`, 600)) > 60) return json({ success: false, error: "Too many checks. Try again later." }, 429);
    const pp = await import("../lib/pesapal.js");
    let st = { state: "pending", kes: null };
    try { st = await pp.orderStatus(card[1]); } catch { /* unclear answer: stays pending */ }
    const state = await yw.finishCardBuy(card[1], st);
    return json({ success: true, state, paid: state === "paid", satsAmount: rec.sats });
  }
  const inv = action.match(/^invoice\/([0-9a-f]{64})$/);
  if (inv) {
    const rec = await getJSON(`ywinv:${inv[1]}`);
    if (!rec || rec.walletId !== w.id) return json({ success: false, error: "That invoice isn't in this wallet." }, 404);
    if ((await hit(`rl:yb:invq:${w.id}`, 600)) > 60) return json({ success: false, error: "Too many checks. Try again later." }, 429);
    const state = await yw.settleInvoice(inv[1]);
    return json({ success: true, settled: state === "settled", paid: state === "settled", state, satsAmount: rec.sats });
  }
  // One payment out's result: the app asks while it waits, so nobody is left guessing.
  const pay = action.match(/^payment\/([0-9a-f]{64})$/);
  if (pay) {
    if ((await hit(`rl:yb:pay:${w.id}`, 3600)) > 2000) return json({ success: false, error: "Too many checks. Try again later." }, 429);
    return json({ success: true, ...(await yw.paymentForWallet(w.id, pay[1])) });
  }
  if (action === "history") return json({ success: true, entries: await yw.history(w.id) });
  if (action === "security") return json({ success: true, ...yw.securityInfo(w, yw.sessionOf(w)?.deviceId), hold: await yw.holdInfo(w.id) });
  return json({ success: false, error: "Not found" }, 404);
}

// The small pages the email links open (no app needed).
const emailPage = (status, title, text, extra = "") => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ye₿ente</title><body style="font:17px/1.6 system-ui,sans-serif;background:#141117;color:#F3ECF2;margin:0;display:grid;place-items:center;min-height:100vh"><main style="background:#221E27;border:1px solid #3F3846;border-radius:24px;padding:2rem;max-width:26rem;margin:1rem"><h1 style="margin:0 0 .5rem;font-size:1.4rem">${title}</h1><p style="margin:0 0 1rem;color:#CBC2CF">${text}</p>${extra}<p style="margin:1rem 0 0"><a href="/yebente" style="color:#DDB8FF">Open Ye₿ente</a></p></main>`,
  { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" } });
async function confirmEmailPost(request) {
  if ((await hit(`rl:yb:emailcf:${ipKey(request)}`, 3600)) > 30)
    return emailPage(429, "Too many attempts", "Try again in an hour.");
  const { confirmEmail } = await import("../lib/ywallet.js");
  const form = await request.formData().catch(() => null);
  const ok = await confirmEmail(String(form?.get("t") || ""));
  return ok ? emailPage(200, "Email confirmed", "You can now log in with this email on a new phone, or recover your wallet if you lose yours.")
    : emailPage(410, "Link not recognised", "This link has expired or was already used. Add the email again in Settings.");
}
// The old address cancels a pending email change: no login, and the pages name
// nothing about the account. Guessing is pointless (256-bit tokens, 30 tries an hour).
async function emailChangeCancelPost(request) {
  if ((await hit(`rl:yb:emailcx:${ipKey(request)}`, 3600)) > 30)
    return emailPage(429, "Too many attempts", "Try again in an hour.");
  const { cancelEmailChangeToken } = await import("../lib/ywallet.js");
  const form = await request.formData().catch(() => null);
  const ok = await cancelEmailChangeToken(String(form?.get("t") || ""));
  return ok ? emailPage(200, "Email change cancelled", "Your email stays as it is. Nothing else changed.")
    : emailPage(410, "Link not recognised", "This link has expired, was already used, or the change already took effect.");
}
// The freeze link's button: no login, idempotent, and the pages name nothing
// about the account. Guessing is pointless (256-bit tokens, 30 tries an hour).
async function freezePost(request) {
  if ((await hit(`rl:yb:freeze:${ipKey(request)}`, 3600)) > 30)
    return emailPage(429, "Too many attempts", "Try again in an hour.");
  const { freezeWallet } = await import("../lib/ywallet.js");
  const form = await request.formData().catch(() => null);
  const ok = await freezeWallet(String(form?.get("t") || ""));
  return ok ? emailPage(200, "Sending is frozen", "Every phone is signed out. Receiving still works. Log in again on your phone to unfreeze it. If you already logged in again, sending is back on.")
    : emailPage(410, "Link not recognised", "This link has expired. Use the link in your newest security email.");
}
// Replies about an email address take the same time whether or not it has a wallet.
async function sameTime(fn, ms = 1200) {
  const t = Date.now();
  await fn();
  const left = ms - (Date.now() - t);
  if (left > 0) await new Promise((r) => setTimeout(r, left));
}

const PAYOUTS = /^(lightning\/disburse|bitcoin\/disburse|mpesa\/(payout|b2b|reversal|ratiba|balance|transaction-status|kyc|c2b\/register|hakikisha\/b2b)|telebirr\/(deposit|payout|query\/[\w-]+))$/;
const sub = (request) => decodeURIComponent(new URL(request.url).pathname.replace(/^\/api\/yebente\//, ""));

export async function GET(request) {
  const path = sub(request);
  if (path === "health") {
    const bk = await import("../lib/bitika.js");
    const pp = await import("../lib/pesapal.js");
    const { railsOn } = await import("../lib/rails.js");
    const provider = pickProvider(bk.bitikaOn(), buyOn());
    // Which controls the app shows: the same switches that gate the
    // endpoints, so a button is shown only when its feature can complete
    // for a real user right now. Sandbox and test providers count only
    // with YEBENTE_SHOW_TEST_FEATURES=on (for Stanley's own testing).
    // Only booleans leave here: never which keys exist, never their values.
    const node = await nodeUp(), connected = node === true, wallets = switchOn("YEBENTE_WALLETS");
    const showTest = switchOn("YEBENTE_SHOW_TEST_FEATURES");
    const realBuy = bk.bitikaLive() || (buyOn() && env("MPESA_ENVIRONMENT") === "production");
    const realCard = pp.pesapalLive();
    const features = {
      buy: realBuy || (showTest && (bk.bitikaOn() || buyOn())),
      cardTopup: realCard || (showTest && pp.pesapalOn()),
      // Direct M-Pesa (#510) pays from the shortcode, not the node: it works with the node down.
      sendMobile: (railsOn().length > 0 && connected) || (wallets && railsOn().some((r) => r.direct)),
      receive: wallets && connected,
      send: wallets && connected,
      external: switchOn("YEBENTE_EXTERNAL_WALLETS"),
    };
    // Set up, but the node can't be reached right now (its tunnel drops now and
    // then): the app keeps these buttons on screen, greyed out, instead of an
    // empty wallet, and turns them back on when the node answers again.
    // Only a node that is set up and silent (false), never one not set up (null).
    const down = node === false;
    const paused = {
      sendMobile: railsOn().length > 0 && down && !railsOn().some((r) => r.direct),
      receive: wallets && down,
      send: wallets && down,
    };
    return json({ status: "ok", service: "yebente", wallets, environment: env("MPESA_ENVIRONMENT") === "production" ? "production" : "sandbox", configured: darajaReady(), buy: buyOn(), buyProvider: provider, bitikaSandbox: provider === "bitika" ? bk.bitikaSandbox() : false, deposits: false, node, features, paused, proxy: proxyShape(request), timestamp: Date.now() });
  }
  if (path.startsWith("lightning/invoice-status/")) return off401("Create a Ye₿ente wallet first.");
  if (path === "wallet/email-confirm") {
    // Opening the link only shows a button: mail scanners open every link, and must not confirm for the owner.
    const t = String(new URL(request.url).searchParams.get("t") || "").replace(/[^\w-]/g, "").slice(0, 64);
    return emailPage(200, "Confirm your email", "Press the button to confirm this email for your Ye₿ente wallet.",
      `<form method="post" action="/api/yebente/wallet/email-confirm"><input type="hidden" name="t" value="${t}"><button style="font:600 1rem system-ui;padding:.7rem 1.2rem;border-radius:999px;border:0;background:#DDB8FF;color:#141117;cursor:pointer">Confirm my email</button></form>`);
  }
  if (path === "wallet/email-change-cancel") {
    // Opening the link only shows a button: mail scanners open every link, and must not cancel for the owner.
    const t = String(new URL(request.url).searchParams.get("t") || "").replace(/[^\w-]/g, "").slice(0, 128);
    return emailPage(200, "Cancel email change", "Press the button to cancel the pending email change. Your email stays as it is.",
      `<form method="post" action="/api/yebente/wallet/email-change-cancel"><input type="hidden" name="t" value="${t}"><button style="font:600 1rem system-ui;padding:.7rem 1.2rem;border-radius:999px;border:0;background:#DDB8FF;color:#141117;cursor:pointer">Cancel the change</button></form>`);
  }
  if (path === "wallet/freeze") {
    // Opening the link only shows a button: mail scanners open every link, and must not freeze for the owner.
    const t = String(new URL(request.url).searchParams.get("t") || "").replace(/[^\w-]/g, "").slice(0, 128);
    return emailPage(200, "Freeze sending", "Press the button to freeze sending from this wallet. Every phone will be signed out. Receiving still works.",
      `<form method="post" action="/api/yebente/wallet/freeze"><input type="hidden" name="t" value="${t}"><button style="font:600 1rem system-ui;padding:.7rem 1.2rem;border-radius:999px;border:0;background:#DDB8FF;color:#141117;cursor:pointer">Freeze sending</button></form>`);
  }
  // Send Mobile's switched-on payout options (lib/rails.js): the app draws one button each.
  if (path === "rails") return json({ success: true, rails: await (await import("../lib/rails.js")).railsWithHealth() });
  // Manual rails (data/manual-rails.js): pay-by-hand instructions for the Help
  // card when no automated rail can settle. Open data, no wallet needed.
  if (path === "manual-rails") return json({ success: true, rails: (await import("../data/manual-rails.js")).MANUAL_RAILS });
  // Where the card provider sends the buyer back: the state only, never amounts.
  if (path === "wallet/card/return") {
    if ((await hit(`rl:yb:cardr:${ipKey(request)}`, 3600)) > 60)
      return emailPage(429, "Too many tries", "Try again in an hour.");
    const t = String(new URL(request.url).searchParams.get("OrderTrackingId") || new URL(request.url).searchParams.get("orderTrackingId") || "").replace(/[^\w-]/g, "").slice(0, 80);
    let state = null;
    if (t && await getJSON(`ywcard:${t}`)) {
      const pp = await import("../lib/pesapal.js");
      const { finishCardBuy } = await import("../lib/ywallet.js");
      try { state = await finishCardBuy(t, await pp.orderStatus(t)); } catch { state = "pending"; }
    }
    return state === "paid" ? emailPage(200, "Payment received", "Open the app to see your new balance.")
      : state === "failed" ? emailPage(200, "Payment didn't go through", "No money left your wallet. Try again from the app.")
      : state === "pending" ? emailPage(200, "Still processing", "Card payments can take a minute. Open the app to see your new balance.")
      : emailPage(200, "Link not recognised", "Open the app to check your balance.");
  }
  const lp = path.match(/^lnurlp\/([a-z0-9._-]{3,20})$/) || path.match(/^lnurl\/([a-z0-9._-]{3,20})$/);
  if (lp) return lnurlPay(request, lp[1], path.startsWith("lnurl/"));
  const wg = path.match(/^wallet\/(me|history|security|payment\/[0-9a-f]{64}|invoice\/[0-9a-f]{64}|buy\/bitika\/[\w-]{3,80}|buy\/[\w-]{6,80}|card\/status\/[\w-]{8,80}|mobile\/ym[\w-]{8,40})$/);
  if (wg) { try { return await walletGet(request, wg[1]); } catch (e) { if (!e.status) throw e; return json({ success: false, error: e.message }, e.status); } }
  if (PAYOUTS.test(path)) return off(NO_NODE);
  return json({ success: false, error: "Not found" }, 404);
}

export async function POST(request) {
  const path = sub(request);
  try {
    if (path === "mpesa/stkpush") return off("Create a Ye₿ente wallet first.");
    if (path === "mpesa/query") return off("Check a purchase from your wallet.");
    if (path === "mpesa/hakikisha/c2b") return await hakikisha(request);
    if (path === "lightning/create-invoice") return off401("Create a Ye₿ente wallet first.");
    if (path === "wallet/email-confirm") return await confirmEmailPost(request);
    if (path === "address/resolve") return await addressResolve(request);
    if (path === "address/invoice") return await addressInvoice(request);
    if (path === "wallet/email-change-cancel") return await emailChangeCancelPost(request);
    if (path === "wallet/freeze") return await freezePost(request);
    const wp = path.match(/^wallet\/(create|restore|send|mobile\/quote|mobile|roam\/off-quote|roam\/on-quote|invoice|buy\/bitika|buy|card\/order|email|email\/cancel|recover-email|recover-email\/finish|recovery\/cancel|recovery-case|recovery-case\/finish|pin\/change|passkey\/(?:options|add|off)|unlock\/options|unlock|login\/start|login\/finish|device\/register|device\/remove|lock)$/);
    if (wp) return await walletPost(request, wp[1]);
    const cb = path.match(/^mpesa\/callback\/([\w-]{16,128})$/);
    if (cb) return await callback(request, cb[1]);
    const bwh = path.match(/^bitika\/webhook\/([\w-]{16,128})$/);
    if (bwh) return await bitikaWebhook(request, bwh[1]);
    const ipn = path.match(/^card\/ipn\/([\w-]{16,128})$/);
    if (ipn) return await cardIpn(request, ipn[1]);
    const b2c = path.match(/^b2c\/(result|status|timeout)\/([\w-]{16,128})$/);
    if (b2c) return await b2cCallback(request, b2c[1], b2c[2]);
    if (path.startsWith("lightning/") || path.startsWith("bitcoin/")) return off(NO_NODE);
    if (PAYOUTS.test(path)) return off(NOT_CONFIGURED);
    return json({ success: false, error: "Not found" }, 404);
  } catch (err) {
    if (err.status) return json({ success: false, error: err.message, ...(err.typoHint ? { typoHint: err.typoHint } : {}) }, err.status);
    // An unexpected fault: a short reference ties what the person saw to the log line.
    const ref = crypto.randomBytes(4).toString("hex").toUpperCase();
    console.error("yebente", ref, path, err.message);
    return json({ success: false, ref, error: `Ye₿ente hit an unexpected problem on its side (reference ${ref}). Check your balance and history before trying again. If it keeps happening, send this reference to support.` }, 500);
  }
}

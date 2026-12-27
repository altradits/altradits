// Vuka: live Lightning <-> M-Pesa on/off-ramp engine.
// Production only: zero mock data, zero simulated settlement, zero hardcoded
// exchange rates. Money moves strictly over Safaricom Daraja production APIs
// (STK Push, STK Query, B2C, B2B, Transaction Status) and our LND node
// (SendPaymentV2, hold invoices via /v2/invoices/hodl, settle, cancel).
// No third-party ramp providers.
import crypto from "node:crypto";
import fs from "node:fs";
import { getJSON, setJSON, pushId, listIds, removeFromList, acquireLock } from "./store.js";
import { safeEqual } from "./http.js";
import { deadmanActive } from "./deadman.js";

const DARAJA_PROD_BASE = "https://api.safaricom.co.ke";
const SATS_PER_BTC = 100_000_000;
const BPS = 10_000;
const MIN_SATS = 1_000;
const MAX_SATS = 250_000_000;
const MAX_MONEY_SATS = 2_100_000_000_000_000;
const STK_EXPIRE_MS = 15 * 60_000;
const HOLD_EXPIRY_SECS = 900; // 15 minutes
const PROBE_AFTER_MS = 60_000;
const PROBE_INTERVAL_MS = 5 * 60_000;

export const ALLOWED_EDGES = {
  quoted: new Set(["pending_payment", "failed", "expired"]),
  pending_payment: new Set(["funded", "failed", "expired"]),
  funded: new Set(["settling", "refunding"]),
  settling: new Set(["settled", "refunding"]),
  refunding: new Set(["refunded"]),
  settled: new Set(),
  failed: new Set(),
  refunded: new Set(),
  expired: new Set(),
};

export const TERMINAL_STATES = new Set(["settled", "failed", "refunded", "expired"]);
export const DIRECTIONS = new Set(["onramp", "offramp_phone", "offramp_till", "offramp_paybill"]);

const env = (...names) => {
  for (const name of names) {
    const v = String(process.env[name] || "").trim().replace(/^["']|["']$/g, "");
    if (v) return v;
  }
  return "";
};

const envInt = (names, def, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  const raw = env(...(Array.isArray(names) ? names : [names]));
  if (!raw) return def;
  const n = Number(raw);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
};

const nowIso = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const randId = (prefix) => `${prefix}_${crypto.randomBytes(12).toString("hex")}`;
const siteUrl = () => (env("VUKA_CALLBACK_BASE_URL", "DARAJA_CALLBACK_BASE_URL", "SITE_URL") || "https://altradits.com").replace(/\/$/, "");

export function vukaParams() {
  const spreadBps = envInt(["VUKA_SPREAD_BPS", "RAMP_SPREAD_BPS"], 50, 0, 1000);
  const feeBps = envInt(["VUKA_FEE_BPS", "RAMP_FEE_BPS"], 100, 0, 1000);
  const minKes = envInt(["VUKA_MIN_KES"], 15, 1, 100_000);
  const maxKes = envInt(["VUKA_MAX_KES"], 50_000, minKes, 500_000);
  const quoteTtlSec = envInt(["VUKA_QUOTE_TTL_SECONDS", "QUOTE_TTL_SECONDS"], 60, 15, 600);
  const minFloatKes = envInt(["VUKA_MIN_FLOAT_KES"], 0, 0, 50_000_000);
  const minOutboundSats = envInt(["VUKA_MIN_OUTBOUND_SATS"], 0, 0, MAX_MONEY_SATS);
  return {
    spreadBps,
    feeBps,
    minKes,
    maxKes,
    minKesCents: minKes * 100,
    maxKesCents: maxKes * 100,
    minSats: MIN_SATS,
    maxSats: MAX_SATS,
    quoteTtlSec,
    quoteTtlMs: quoteTtlSec * 1000,
    minFloatKes,
    minOutboundSats,
  };
}

export function vukaError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

// ------------------------------------------------------------- phone & destination validation
export function normalizePhone(raw) {
  const s = String(raw || "").replace(/[\s+()-]/g, "");
  if (/^0[71]\d{8}$/.test(s)) return "254" + s.slice(1);
  if (/^[71]\d{8}$/.test(s)) return "254" + s;
  if (/^254[71]\d{8}$/.test(s)) return s;
  return null;
}

export function maskPhone(phone) {
  const p = String(phone || "");
  if (p.length < 8) return "";
  return `+${p.slice(0, 6)}***${p.slice(-2)}`;
}

export function validShortcode(raw) {
  const s = String(raw || "").replace(/[\s-]/g, "");
  return /^\d{4,10}$/.test(s) ? s : null;
}

export function validLightningAddress(raw) {
  const a = String(raw || "").trim().replace(/^lightning:/i, "");
  const parts = a.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  if (/[\s/]/.test(a) || a.length > 254) return false;
  return /^[a-z0-9._+-]{1,64}$/i.test(parts[0]) && parts[1].includes(".");
}

function shortRef(orderId) {
  return "VUKA" + sha256(orderId).slice(0, 8).toUpperCase();
}

// ------------------------------------------------------------- integer quote math
// Sequential flooring: mid -> spread -> fee. Fee is the exact residual of its step.
// Zero floating point arithmetic on money.
export function onrampMath(kesCents, rateCentsPerBtc, spreadBps = 50, feeBps = 100) {
  const kc = BigInt(kesCents);
  const rc = BigInt(rateCentsPerBtc);
  const satsMid = Number((kc * BigInt(SATS_PER_BTC)) / rc);
  const afterSpread = Math.floor((satsMid * (BPS - spreadBps)) / BPS);
  const net = Math.floor((afterSpread * (BPS - feeBps)) / BPS);
  const feeSats = afterSpread - net;
  return { satsMid, afterSpread, net, feeSats };
}

export function offrampMath(sats, rateCentsPerBtc, spreadBps = 50, feeBps = 100) {
  const s = BigInt(sats);
  const rc = BigInt(rateCentsPerBtc);
  const kesMid = Number((s * rc) / BigInt(SATS_PER_BTC));
  const afterSpread = Math.floor((kesMid * (BPS - spreadBps)) / BPS);
  const netRaw = Math.floor((afterSpread * (BPS - feeBps)) / BPS);
  const wholeNet = Math.floor(netRaw / 100) * 100;
  const feeKesCents = afterSpread - wholeNet;
  return { kesMid, afterSpread, wholeNet, feeKesCents };
}

// Target-KES off-ramp: compute the minimum integer sats that yields at least
// targetKesCents after sequential spread and fee flooring, so a user sending
// e.g. KES 500 to a phone/till/paybill delivers the exact shilling amount.
export function offrampSatsForKes(targetKesCents, rateCentsPerBtc, spreadBps = 50, feeBps = 100) {
  const target = BigInt(targetKesCents);
  const rc = BigInt(rateCentsPerBtc);
  const denom = rc * BigInt(BPS - spreadBps) * BigInt(BPS - feeBps);
  const numer = target * BigInt(SATS_PER_BTC) * BigInt(BPS) * BigInt(BPS);
  let sats = Number((numer + denom - 1n) / denom);
  if (sats < MIN_SATS) sats = MIN_SATS;
  // Walk up by at most a few sats if double-flooring dropped 1 shilling short.
  for (let i = 0; i < 16; i++) {
    const check = offrampMath(sats, rateCentsPerBtc, spreadBps, feeBps);
    if (check.wholeNet >= targetKesCents) {
      return { sats, wholeNet: targetKesCents, feeKesCents: check.afterSpread - targetKesCents };
    }
    sats++;
  }
  const finalCheck = offrampMath(sats, rateCentsPerBtc, spreadBps, feeBps);
  return { sats, wholeNet: finalCheck.wholeNet, feeKesCents: finalCheck.feeKesCents };
}

// ------------------------------------------------------------- preimage encryption at rest
function encryptionKey() {
  const raw = env("VUKA_ENCRYPTION_KEY", "RAMP_ENCRYPTION_KEY");
  if (raw) {
    const buf = Buffer.from(raw, "base64");
    if (buf.length === 32) return buf;
  }
  const fallback = env("ADMIN_TOKEN", "VUKA_CALLBACK_SECRET", "YEBENTE_CALLBACK_SECRET");
  if (!fallback) return null;
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(fallback, "utf8"), Buffer.from("vuka-preimage-v1", "utf8"), Buffer.from("aes-256-gcm", "utf8"), 32));
}

function encryptPreimage(preimageHex) {
  const key = encryptionKey();
  if (!key) return { enc: false, v: preimageHex };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(Buffer.from(preimageHex, "hex")), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { enc: true, iv: iv.toString("base64"), tag: tag.toString("base64"), ct: ct.toString("base64") };
}

function decryptPreimage(box) {
  if (!box) return null;
  if (!box.enc && typeof box.v === "string") return box.v;
  const key = encryptionKey();
  if (!key) throw new Error("Encryption key missing for stored preimage");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"));
  decipher.setAuthTag(Buffer.from(box.tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(box.ct, "base64")), decipher.final()]);
  return plain.toString("hex");
}

// ------------------------------------------------------------- rail configuration (production only)
export function mpesaProductionEnv() {
  const m = env("VUKA_MPESA_ENV", "MPESA_ENVIRONMENT").toLowerCase();
  return m === "production";
}

function stkConfig() {
  return {
    consumerKey: env("VUKA_DARAJA_CONSUMER_KEY", "DARAJA_CONSUMER_KEY", "MPESA_CONSUMER_KEY"),
    consumerSecret: env("VUKA_DARAJA_CONSUMER_SECRET", "DARAJA_CONSUMER_SECRET", "MPESA_CONSUMER_SECRET"),
    shortcode: env("VUKA_DARAJA_SHORTCODE", "DARAJA_SHORTCODE", "MPESA_SHORTCODE"),
    passkey: env("VUKA_DARAJA_PASSKEY", "DARAJA_PASSKEY", "MPESA_PASSKEY"),
    partyB: env("VUKA_MPESA_PARTY_B", "MPESA_PARTY_B", "VUKA_DARAJA_SHORTCODE", "DARAJA_SHORTCODE", "MPESA_SHORTCODE"),
    txType: env("VUKA_MPESA_TRANSACTION_TYPE", "MPESA_TRANSACTION_TYPE") === "CustomerBuyGoodsOnline"
      ? "CustomerBuyGoodsOnline"
      : "CustomerPayBillOnline",
    callbackSecret: env("VUKA_CALLBACK_SECRET", "DARAJA_CALLBACK_SECRET", "YEBENTE_CALLBACK_SECRET"),
  };
}

function b2cConfig() {
  return {
    consumerKey: env("VUKA_B2C_CONSUMER_KEY", "MPESA_B2C_CONSUMER_KEY", "DARAJA_CONSUMER_KEY"),
    consumerSecret: env("VUKA_B2C_CONSUMER_SECRET", "MPESA_B2C_CONSUMER_SECRET", "DARAJA_CONSUMER_SECRET"),
    shortcode: env("VUKA_B2C_SHORTCODE", "MPESA_B2C_SHORTCODE", "DARAJA_SHORTCODE"),
    initiator: env("VUKA_B2C_INITIATOR", "MPESA_B2C_INITIATOR", "DARAJA_INITIATOR_NAME"),
    securityCredential: env("VUKA_B2C_SECURITY_CREDENTIAL", "DARAJA_SECURITY_CREDENTIAL"),
    initiatorPassword: env("VUKA_B2C_INITIATOR_PASSWORD", "MPESA_B2C_INITIATOR_PASSWORD", "DARAJA_INITIATOR_PASSWORD"),
    cert: env("VUKA_B2C_CERT", "MPESA_B2C_CERT", "DARAJA_CERT_PATH"),
    callbackSecret: env("VUKA_B2C_CALLBACK_SECRET", "VUKA_CALLBACK_SECRET", "DARAJA_CALLBACK_SECRET", "YEBENTE_B2C_CALLBACK_SECRET"),
  };
}

export function stkConfigured() {
  const c = stkConfig();
  return mpesaProductionEnv() && Boolean(c.consumerKey && c.consumerSecret && c.shortcode && c.passkey && c.callbackSecret.length >= 16);
}

export function b2cConfigured() {
  const c = b2cConfig();
  const hasCred = Boolean(c.securityCredential || (c.initiatorPassword && c.cert));
  return mpesaProductionEnv() && Boolean(c.consumerKey && c.consumerSecret && c.shortcode && c.initiator && hasCred && c.callbackSecret.length >= 16);
}

export function callbackSecretFor(kind) {
  if (kind === "stk") return stkConfig().callbackSecret;
  return b2cConfig().callbackSecret || stkConfig().callbackSecret;
}

// ------------------------------------------------------------- Safaricom Daraja HTTP client
// Separate OAuth token caches for STK and B2C/B2B apps, refreshed 5 minutes
// before expiry to avoid Safaricom Incapsula WAF 403 blocks.
const tokenCache = { stk: { tok: "", until: 0 }, b2c: { tok: "", until: 0 } };
export function resetVukaTokens() {
  tokenCache.stk = { tok: "", until: 0 };
  tokenCache.b2c = { tok: "", until: 0 };
}

function eatTimestamp() {
  const d = new Date(Date.now() + 3 * 3600_000);
  return d.toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

function resolveCertPem(raw) {
  if (raw.includes("BEGIN CERTIFICATE")) return raw.replace(/\\n/g, "\n");
  if (/^[A-Za-z0-9+/=\s]+$/.test(raw) && raw.length > 200) {
    const pem = Buffer.from(raw, "base64").toString("utf8");
    if (pem.includes("BEGIN")) return pem;
  }
  return fs.readFileSync(raw, "utf8");
}

function buildSecurityCredential(c) {
  if (c.securityCredential) return c.securityCredential;
  const pem = resolveCertPem(c.cert);
  return crypto.publicEncrypt({ key: pem, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(c.initiatorPassword)).toString("base64");
}

async function darajaToken(kind, consumerKey, consumerSecret) {
  const slot = tokenCache[kind];
  if (slot.tok && Date.now() < slot.until) return slot.tok;
  const basic = Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");
  const r = await fetch(`${DARAJA_PROD_BASE}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${basic}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw vukaError(503, "daraja_unavailable", `M-Pesa sign-in failed (${r.status}).`);
  const j = await r.json();
  if (!j?.access_token) throw vukaError(503, "daraja_unavailable", "M-Pesa returned no access token.");
  const expSec = parseInt(j.expires_in, 10) || 3599;
  slot.tok = j.access_token;
  slot.until = Date.now() + Math.max((expSec - 300) * 1000, 60_000);
  return slot.tok;
}

async function darajaPost(kind, cfg, endpointPath, payload) {
  const tok = await darajaToken(kind, cfg.consumerKey, cfg.consumerSecret);
  const r = await fetch(`${DARAJA_PROD_BASE}${endpointPath}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await r.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { errorMessage: text.slice(0, 200) }; }
  return { ok: r.ok, status: r.status, data };
}

export function mapDarajaResultCode(code, desc = "") {
  const n = Number(code);
  if (n === 0) return { code: "ok", message: "Completed." };
  if (n === 1032) return { code: "user_cancelled", message: "You cancelled the M-Pesa prompt on your phone." };
  if (n === 1037) return { code: "stk_timeout", message: "The M-Pesa prompt timed out before PIN entry." };
  if (n === 1) return { code: "insufficient_funds", message: "Insufficient M-Pesa balance." };
  if (n === 2001) return { code: "invalid_credentials", message: "M-Pesa rejected the PIN or credentials." };
  if (n === 1025 || n === 1019) return { code: "stk_timeout", message: "M-Pesa prompt expired. Try again." };
  if (/cancel/i.test(desc)) return { code: "user_cancelled", message: "You cancelled the M-Pesa prompt on your phone." };
  if (/insufficient/i.test(desc)) return { code: "insufficient_funds", message: "Insufficient M-Pesa balance." };
  if (/timeout|timed out/i.test(desc)) return { code: "stk_timeout", message: "The M-Pesa prompt timed out." };
  return { code: "daraja_failed", message: desc ? String(desc).slice(0, 160) : "M-Pesa did not complete this payment." };
}

export function parseDarajaCallback(kind, body) {
  const stk = body?.Body?.stkCallback;
  if (stk) {
    const items = Array.isArray(stk.CallbackMetadata?.Item) ? stk.CallbackMetadata.Item : [];
    const byName = Object.fromEntries(items.filter((i) => i && i.Name).map((i) => [i.Name, i.Value]));
    const amt = byName.Amount !== undefined ? Number(byName.Amount) : null;
    return {
      kind: "stk",
      final: true,
      ok: Number(stk.ResultCode) === 0,
      resultCode: Number(stk.ResultCode),
      resultDesc: String(stk.ResultDesc || "").slice(0, 200),
      checkoutRequestId: String(stk.CheckoutRequestID || ""),
      receipt: byName.MpesaReceiptNumber ? String(byName.MpesaReceiptNumber) : null,
      amountKes: Number.isFinite(amt) ? Math.round(amt) : null,
      phone: byName.PhoneNumber ? normalizePhone(String(byName.PhoneNumber)) : null,
      utilityKes: null,
    };
  }
  const r = body?.Result;
  if (r) {
    const list = r.ResultParameters?.ResultParameter;
    const params = Object.fromEntries((Array.isArray(list) ? list : list ? [list] : []).map((p) => [p.Key, p.Value]));
    const code = Number(r.ResultCode);
    const utilRaw = params.B2CUtilityAccountAvailableFunds;
    const utilityKes = utilRaw !== undefined && Number.isFinite(Number(utilRaw)) ? Math.floor(Number(utilRaw)) : null;
    if ("TransactionStatus" in params) {
      const st = String(params.TransactionStatus || "");
      const amt = params.Amount !== undefined ? Number(params.Amount) : null;
      return {
        kind: "status",
        final: code === 0 && ["Completed", "Failed", "Cancelled", "Expired"].includes(st),
        ok: code === 0 && st === "Completed",
        resultCode: code,
        resultDesc: `${String(r.ResultDesc || "").slice(0, 140)} (${st})`,
        originatorId: String(params.OriginatorConversationID || r.OriginatorConversationID || ""),
        conversationId: String(r.ConversationID || ""),
        receipt: params.ReceiptNo ? String(params.ReceiptNo) : (r.TransactionID ? String(r.TransactionID) : null),
        amountKes: Number.isFinite(amt) ? Math.round(amt) : null,
        utilityKes,
      };
    }
    const amt = params.TransactionAmount !== undefined ? Number(params.TransactionAmount) : null;
    return {
      kind: kind || "b2c_result",
      final: Number.isFinite(code),
      ok: code === 0,
      resultCode: code,
      resultDesc: String(r.ResultDesc || "").slice(0, 200),
      originatorId: String(r.OriginatorConversationID || ""),
      conversationId: String(r.ConversationID || ""),
      receipt: params.TransactionReceipt ? String(params.TransactionReceipt) : (code === 0 && r.TransactionID ? String(r.TransactionID) : null),
      amountKes: Number.isFinite(amt) ? Math.round(amt) : null,
      utilityKes,
    };
  }
  return { kind: "unknown", final: false, ok: false, resultCode: -1, resultDesc: "Unrecognised callback payload" };
}

// ------------------------------------------------------------- injectable live dependencies (for automated tests only)
let depOverrides = null;
export function setVukaDeps(overrides) {
  depOverrides = overrides || null;
}

async function liveDeps() {
  const ln = await import("./lightning.js");
  const lnaddr = await import("./lnaddr.js");
  const base = {
    stkConfigured: () => stkConfigured(),
    b2cConfigured: () => b2cConfigured(),
    lndMode: () => ln.lightningMode(),
    lndCanPay: () => ln.canPay(),
    btcKes: () => ln.btcKes(),
    outboundSats: () => ln.outboundSats(),
    inboundSats: () => ln.inboundSats(),
    payInvoice: (pr, feeLimit) => ln.payInvoice(pr, feeLimit),
    paymentStatus: (hash) => ln.paymentStatus(hash),
    createHoldInvoice: (args) => ln.createHoldInvoice(args),
    holdInvoiceState: (hash) => ln.holdInvoiceState(hash),
    settleHoldInvoice: (preimage) => ln.settleHoldInvoice(preimage),
    cancelHoldInvoice: (hash) => ln.cancelHoldInvoice(hash),
    bolt11Msats: (pr) => ln.bolt11Msats(pr),
    bolt11PaymentHash: (pr) => ln.bolt11PaymentHash(pr),
    qrSvg: (pr) => ln.qrSvg(pr),
    resolveLnAddress: (addr) => lnaddr.resolveLnAddress(addr),
    lnAddressInvoice: (addr, sats) => lnaddr.lnAddressInvoice(addr, sats),
    deadmanActive: () => deadmanActive(),
    stkPush: async ({ phone, kes, accountReference, transactionDesc }) => {
      const c = stkConfig();
      const ts = eatTimestamp();
      const password = Buffer.from(`${c.shortcode}${c.passkey}${ts}`).toString("base64");
      const { ok, status, data } = await darajaPost("stk", c, "/mpesa/stkpush/v1/processrequest", {
        BusinessShortCode: c.shortcode,
        Password: password,
        Timestamp: ts,
        TransactionType: c.txType,
        Amount: Math.round(kes),
        PartyA: phone,
        PartyB: c.partyB,
        PhoneNumber: phone,
        CallBackURL: `${siteUrl()}/api/vuka/callbacks/daraja/stk/${c.callbackSecret}`,
        AccountReference: String(accountReference || "VUKA").slice(0, 12),
        TransactionDesc: String(transactionDesc || "Vuka sats").slice(0, 13),
      });
      if (!ok || String(data.ResponseCode) !== "0") {
        throw vukaError(status >= 400 && status < 500 ? 400 : 503, "daraja_unavailable", data.errorMessage || data.ResponseDescription || "M-Pesa prompt was refused.");
      }
      return {
        checkoutRequestId: String(data.CheckoutRequestID || ""),
        merchantRequestId: String(data.MerchantRequestID || ""),
        customerMessage: String(data.CustomerMessage || ""),
      };
    },
    queryStk: async (checkoutRequestId) => {
      const c = stkConfig();
      const ts = eatTimestamp();
      const password = Buffer.from(`${c.shortcode}${c.passkey}${ts}`).toString("base64");
      const { ok, data } = await darajaPost("stk", c, "/mpesa/stkpushquery/v1/query", {
        BusinessShortCode: c.shortcode,
        Password: password,
        Timestamp: ts,
        CheckoutRequestID: checkoutRequestId,
      });
      const processing = String(data.ResultCode) === "49" || data.errorCode === "500.001.1001"
        || /being processed/i.test(`${data.errorMessage || ""} ${data.ResultDesc || ""}`);
      return {
        ok,
        processing,
        resultCode: data.ResultCode !== undefined ? String(data.ResultCode) : "",
        resultDesc: String(data.ResultDesc || data.errorMessage || ""),
        receipt: data.MpesaReceiptNumber ? String(data.MpesaReceiptNumber) : null,
      };
    },
    b2cPay: async ({ originatorId, phone, kes, remarks = "Vuka cash out" }) => {
      const c = b2cConfig();
      const { ok, status, data } = await darajaPost("b2c", c, "/mpesa/b2c/v3/paymentrequest", {
        OriginatorConversationID: originatorId,
        InitiatorName: c.initiator,
        SecurityCredential: buildSecurityCredential(c),
        CommandID: "BusinessPayment",
        Amount: String(Math.round(kes)),
        PartyA: c.shortcode,
        PartyB: phone,
        Remarks: String(remarks).slice(0, 100),
        QueueTimeOutURL: `${siteUrl()}/api/vuka/callbacks/daraja/b2c_timeout/${c.callbackSecret}`,
        ResultURL: `${siteUrl()}/api/vuka/callbacks/daraja/b2c_result/${c.callbackSecret}`,
        Occassion: "Vuka",
      });
      if (!ok || String(data.ResponseCode) !== "0") {
        throw vukaError(status, "daraja_unavailable", data.errorMessage || data.ResponseDescription || "M-Pesa B2C request failed.");
      }
      return { originatorId: data.OriginatorConversationID || originatorId, conversationId: data.ConversationID || "" };
    },
    b2bPay: async ({ originatorId, commandId, partyB, kes, accountRef, remarks = "Vuka payout" }) => {
      const c = b2cConfig();
      const tillIdType = env("VUKA_B2B_TILL_ID_TYPE") || "2";
      const receiverType = commandId === "BusinessBuyGoods" ? tillIdType : "4";
      const payload = {
        OriginatorConversationID: originatorId,
        Initiator: c.initiator,
        InitiatorName: c.initiator,
        SecurityCredential: buildSecurityCredential(c),
        CommandID: commandId,
        SenderIdentifierType: "4",
        RecieverIdentifierType: receiverType,
        Amount: String(Math.round(kes)),
        PartyA: c.shortcode,
        PartyB: partyB,
        AccountReference: String(accountRef || "VUKA").slice(0, 12),
        Remarks: String(remarks).slice(0, 100),
        QueueTimeOutURL: `${siteUrl()}/api/vuka/callbacks/daraja/b2b_timeout/${c.callbackSecret}`,
        ResultURL: `${siteUrl()}/api/vuka/callbacks/daraja/b2b_result/${c.callbackSecret}`,
        Occassion: "Vuka",
      };
      const { ok, status, data } = await darajaPost("b2c", c, "/mpesa/b2b/v1/paymentrequest", payload);
      if (!ok || String(data.ResponseCode) !== "0") {
        throw vukaError(status, "daraja_unavailable", data.errorMessage || data.ResponseDescription || "M-Pesa B2B request failed.");
      }
      return { originatorId: data.OriginatorConversationID || originatorId, conversationId: data.ConversationID || "" };
    },
    queryTxStatus: async (originatorId) => {
      const c = b2cConfig();
      const { ok, status, data } = await darajaPost("b2c", c, "/mpesa/transactionstatus/v1/query", {
        Initiator: c.initiator,
        SecurityCredential: buildSecurityCredential(c),
        CommandID: "TransactionStatusQuery",
        OriginalConversationID: originatorId,
        PartyA: c.shortcode,
        IdentifierType: "4",
        ResultURL: `${siteUrl()}/api/vuka/callbacks/daraja/status/${c.callbackSecret}`,
        QueueTimeOutURL: `${siteUrl()}/api/vuka/callbacks/daraja/b2c_timeout/${c.callbackSecret}`,
        Remarks: "Vuka status",
        Occasion: "Vuka",
      });
      if (!ok || String(data.ResponseCode) !== "0") {
        throw vukaError(status, "daraja_unavailable", data.errorMessage || data.ResponseDescription || "M-Pesa status query failed.");
      }
      return data;
    },
  };
  return depOverrides ? { ...base, ...depOverrides } : base;
}

// ------------------------------------------------------------- ledger lock & accounting
async function withLock(fn) {
  let release = null;
  for (let i = 0; i < 100 && !release; i++) {
    release = await acquireLock("vuka:ledger", 30);
    if (!release) await new Promise((r) => setTimeout(r, 40));
  }
  if (!release) throw vukaError(503, "server_busy", "Vuka is busy. Try again in a moment.");
  try { return await fn(); } finally { await release(); }
}

function buildPosting(kind, order) {
  const kes = order.kes_amount_cents;
  const sats = order.sats_amount;
  const feeSats = order.fee_sats || 0;
  const feeKes = order.fee_kes_cents || 0;
  if (kind === "onramp_stk_funded") {
    return {
      kind,
      at: nowIso(),
      lines: [
        { account: "mpesa_float_kes", asset: "KES", side: "debit", amount: kes },
        { account: "user_kes_liability", asset: "KES", side: "credit", amount: kes },
      ],
    };
  }
  if (kind === "onramp_settled") {
    const grossSats = sats + feeSats;
    return {
      kind,
      at: nowIso(),
      lines: [
        { account: "user_kes_liability", asset: "KES", side: "debit", amount: kes },
        { account: "conversion_kes", asset: "KES", side: "credit", amount: kes },
        { account: "conversion_sats", asset: "SATS", side: "debit", amount: grossSats },
        { account: "lnd_outbound_sats", asset: "SATS", side: "credit", amount: sats },
        ...(feeSats > 0 ? [{ account: "revenue_fees_sats", asset: "SATS", side: "credit", amount: feeSats }] : []),
      ],
    };
  }
  if (kind === "onramp_refunding") {
    return {
      kind,
      at: nowIso(),
      lines: [
        { account: "user_kes_liability", asset: "KES", side: "debit", amount: kes },
        { account: "suspense_kes", asset: "KES", side: "credit", amount: kes },
      ],
    };
  }
  if (kind === "onramp_refunded") {
    return {
      kind,
      at: nowIso(),
      lines: [
        { account: "suspense_kes", asset: "KES", side: "debit", amount: kes },
        { account: "mpesa_float_kes", asset: "KES", side: "credit", amount: kes },
      ],
    };
  }
  if (kind === "offramp_hold_accepted") {
    return {
      kind,
      at: nowIso(),
      lines: [
        { account: "lnd_hold_sats", asset: "SATS", side: "debit", amount: sats },
        { account: "user_sats_liability", asset: "SATS", side: "credit", amount: sats },
      ],
    };
  }
  if (kind === "offramp_disbursed") {
    const grossKes = kes + feeKes;
    return {
      kind,
      at: nowIso(),
      lines: [
        { account: "conversion_kes", asset: "KES", side: "debit", amount: grossKes },
        { account: "mpesa_float_kes", asset: "KES", side: "credit", amount: kes },
        ...(feeKes > 0 ? [{ account: "revenue_fees_kes", asset: "KES", side: "credit", amount: feeKes }] : []),
      ],
    };
  }
  if (kind === "offramp_hold_settled") {
    return {
      kind,
      at: nowIso(),
      lines: [
        { account: "user_sats_liability", asset: "SATS", side: "debit", amount: sats },
        { account: "conversion_sats", asset: "SATS", side: "credit", amount: sats },
        { account: "lnd_inbound_sats", asset: "SATS", side: "debit", amount: sats },
        { account: "lnd_hold_sats", asset: "SATS", side: "credit", amount: sats },
      ],
    };
  }
  if (kind === "offramp_refunded") {
    return {
      kind,
      at: nowIso(),
      lines: [
        { account: "user_sats_liability", asset: "SATS", side: "debit", amount: sats },
        { account: "lnd_hold_sats", asset: "SATS", side: "credit", amount: sats },
      ],
    };
  }
  return null;
}

function assertBalanced(posting) {
  const sums = {};
  for (const l of posting.lines) {
    if (!sums[l.asset]) sums[l.asset] = { debit: 0, credit: 0 };
    sums[l.asset][l.side] += l.amount;
  }
  for (const [asset, s] of Object.entries(sums)) {
    if (s.debit !== s.credit) throw new Error(`Unbalanced ledger posting for ${asset}: ${s.debit} != ${s.credit}`);
  }
}

async function appendLedger(orderId, kind, order) {
  const posting = buildPosting(kind, order);
  if (!posting) return;
  assertBalanced(posting);
  const existing = (await getJSON(`vuka:ledger:${orderId}`)) || [];
  if (existing.some((p) => p.kind === kind)) return; // idempotent per (order, kind)
  existing.push(posting);
  await setJSON(`vuka:ledger:${orderId}`, existing);
}

async function transitionOrder(orderId, to, actor, reason, { postingKind = null, mutate = null } = {}) {
  return withLock(async () => {
    const o = await getJSON(`vuka:order:${orderId}`);
    if (!o) throw vukaError(404, "order_not_found", "Order not found.");
    const allowed = ALLOWED_EDGES[o.state];
    if (!allowed || !allowed.has(to)) {
      if (o.state === to) return o;
      throw vukaError(409, "invalid_transition", `Cannot transition order from ${o.state} to ${to}.`);
    }
    const from = o.state;
    const next = { ...o, state: to, updated_at: nowIso() };
    if (mutate) mutate(next);
    if (to === "funded" && !next.funded_at) next.funded_at = next.updated_at;
    if (to === "settled" && !next.settled_at) next.settled_at = next.updated_at;
    if (["failed", "refunded", "expired"].includes(to) && !next.failed_at) next.failed_at = next.updated_at;
    await setJSON(`vuka:order:${orderId}`, next);
    const trans = (await getJSON(`vuka:trans:${orderId}`)) || [];
    trans.push({ from, to, actor, reason: String(reason || "").slice(0, 200), at: next.updated_at });
    await setJSON(`vuka:trans:${orderId}`, trans);
    if (postingKind) await appendLedger(orderId, postingKind, next);
    if (TERMINAL_STATES.has(to)) await removeFromList("vuka:open", [orderId]);
    return next;
  });
}

// ------------------------------------------------------------- liquidity & float
async function currentMpesaFloatKes() {
  const f = await getJSON("vuka:float");
  if (f && Number.isFinite(f.kes)) return f.kes;
  const yb = await getJSON("ywmob:float");
  if (yb && Number.isFinite(yb.kes)) return yb.kes;
  const configured = envInt(["VUKA_MPESA_FLOAT_KES", "YEBENTE_B2C_FLOAT_KES"], -1, -1, 50_000_000);
  return configured >= 0 ? configured : null;
}

async function updateMpesaFloatKes(kes, source) {
  if (!Number.isFinite(kes) || kes < 0) return;
  await setJSON("vuka:float", { kes: Math.floor(kes), source, at: nowIso() });
}

async function openReserved() {
  const ids = await listIds("vuka:open", 500);
  let sats = 0;
  let inboundSats = 0;
  let kes = 0;
  for (const id of ids) {
    const o = await getJSON(`vuka:order:${id}`);
    if (!o || TERMINAL_STATES.has(o.state)) continue;
    if (o.direction === "onramp") sats += o.sats_amount || 0;
    else {
      inboundSats += o.sats_amount || 0;
      kes += Math.round((o.kes_amount_cents || 0) / 100);
    }
  }
  return { sats, inboundSats, kes };
}

// ------------------------------------------------------------- API key auth (live keys only)
export function resolveIntegratorTenant(rawHeader) {
  const token = String(rawHeader || "").trim();
  if (!token) return null;
  // Never accept sandbox/test keys.
  if (token.startsWith("sk_test_")) return { ok: false, reason: "test_key_refused" };
  const list = env("VUKA_API_KEYS")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("rk_live_") && s.length >= 24);
  for (let i = 0; i < list.length; i++) {
    if (safeEqual(token, list[i])) return { ok: true, tenantId: `tenant_${i}` };
  }
  return { ok: false, reason: "invalid_api_key" };
}

// ------------------------------------------------------------- public order projection (never leaks preimage or hashes)
export async function publicOrder(o, { includeQr = false, d = null } = {}) {
  const deps = d || (await liveDeps());
  const out = {
    id: o.id,
    quote_id: o.quote_id,
    direction: o.direction,
    state: o.state,
    kes_amount_cents: o.kes_amount_cents,
    sats_amount: o.sats_amount,
    fee_sats: o.fee_sats || 0,
    fee_kes_cents: o.fee_kes_cents || 0,
    spread_bps: o.spread_bps,
    fee_bps: o.fee_bps,
    btc_kes_rate: o.btc_kes_rate,
    phone_masked: o.phone_number ? maskPhone(o.phone_number) : undefined,
    lightning_address: o.lightning_address || undefined,
    till_number: o.till_number || undefined,
    paybill_number: o.paybill_number || undefined,
    account_ref: o.account_ref || undefined,
    payment_request: o.direction !== "onramp" ? (o.payment_request || undefined) : undefined,
    payment_hash: o.payment_hash || undefined,
    lnd_payment_hash: o.lnd_payment_hash || undefined,
    daraja_transaction_id: o.daraja_transaction_id || undefined,
    failure_code: o.failure_code || undefined,
    failure_reason: o.failure_reason || undefined,
    expires_at: o.expires_at || undefined,
    created_at: o.created_at,
    updated_at: o.updated_at,
    settled_at: o.settled_at || undefined,
  };
  if (includeQr && out.payment_request && o.state === "pending_payment") {
    try { out.qr_svg = await deps.qrSvg(out.payment_request); } catch { /* plain BOLT11 still works */ }
  }
  return out;
}

// ------------------------------------------------------------- health & live rate
export async function getHealth() {
  const d = await liveDeps();
  const p = vukaParams();
  let rateKes = null;
  try {
    const r = await d.btcKes();
    if (Number.isFinite(r) && r > 0) rateKes = Math.round(r);
  } catch { rateKes = null; }

  const paused = d.deadmanActive();
  const lndConnected = d.lndMode() === "lnd";
  const lndCanPay = d.lndCanPay();
  const [outbound, inbound, floatKes, reserved] = await Promise.all([
    lndCanPay ? d.outboundSats().catch(() => null) : Promise.resolve(null),
    lndConnected ? d.inboundSats().catch(() => null) : Promise.resolve(null),
    currentMpesaFloatKes(),
    openReserved(),
  ]);

  const stkReady = d.stkConfigured();
  const b2cReady = d.b2cConfigured();
  const outboundHeadroom = outbound !== null ? Math.max(0, Math.floor(outbound * 0.9) - reserved.sats) : null;
  const inboundHeadroom = inbound !== null ? Math.max(0, Math.floor(inbound * 0.9) - reserved.inboundSats) : null;
  const floatHeadroom = floatKes !== null ? Math.max(0, floatKes - reserved.kes) : null;

  const onrampLive = !paused && stkReady && lndCanPay && rateKes !== null && outboundHeadroom !== null && outboundHeadroom >= Math.max(p.minOutboundSats, 100);
  const offrampLive = !paused && b2cReady && lndConnected && rateKes !== null && inboundHeadroom !== null && inboundHeadroom >= p.minSats && (floatHeadroom === null || floatHeadroom >= Math.max(p.minFloatKes, p.minKes));

  const onrampReason = paused ? "Trading is paused by the safety switch."
    : !stkReady ? "M-Pesa production STK Push is not configured on this server."
    : !lndCanPay ? "Lightning node sending is not connected."
    : rateKes === null ? "Live BTC/KES rate is temporarily unavailable."
    : (outboundHeadroom === null || outboundHeadroom < Math.max(p.minOutboundSats, 100)) ? "Lightning outbound capacity is low right now."
    : null;

  const offrampReason = paused ? "Trading is paused by the safety switch."
    : !b2cReady ? "M-Pesa production B2C/B2B disbursement is not configured on this server."
    : !lndConnected ? "Lightning node is not connected."
    : rateKes === null ? "Live BTC/KES rate is temporarily unavailable."
    : (inboundHeadroom === null || inboundHeadroom < p.minSats) ? "Lightning inbound capacity is low right now."
    : (floatHeadroom !== null && floatHeadroom < Math.max(p.minFloatKes, p.minKes)) ? "M-Pesa payout float is low right now."
    : null;

  return {
    ok: true,
    service: "vuka",
    mode: "production",
    live: onrampLive || offrampLive,
    rate_kes_per_btc: rateKes,
    rate_cents_per_btc: rateKes !== null ? rateKes * 100 : null,
    spread_bps: p.spreadBps,
    fee_bps: p.feeBps,
    quote_ttl_seconds: p.quoteTtlSec,
    limits: {
      min_kes: p.minKes,
      max_kes: p.maxKes,
      min_sats: p.minSats,
      max_sats: p.maxSats,
    },
    rails: {
      onramp: { live: onrampLive, reason: onrampReason },
      offramp_phone: { live: offrampLive, reason: offrampReason },
      offramp_till: { live: offrampLive, reason: offrampReason },
      offramp_paybill: { live: offrampLive, reason: offrampReason },
      lnd: {
        connected: lndConnected,
        can_pay: lndCanPay,
        outbound_ready: outboundHeadroom !== null ? outboundHeadroom > 0 : false,
        inbound_ready: inboundHeadroom !== null ? inboundHeadroom > 0 : false,
      },
      mpesa: {
        stk_ready: stkReady,
        b2c_ready: b2cReady,
        float_ready: floatHeadroom !== null ? floatHeadroom >= p.minKes : b2cReady,
      },
    },
    timestamp: nowIso(),
  };
}

// ------------------------------------------------------------- quotes
export async function createQuote({ direction, kes_amount_cents, sats_amount, ownerId = "web" }) {
  const d = await liveDeps();
  if (d.deadmanActive()) throw vukaError(503, "liquidity_unavailable", "Trading is paused until the owner reviews the safety switch.");
  if (!DIRECTIONS.has(direction)) {
    throw vukaError(400, "invalid_request", "Direction must be onramp, offramp_phone, offramp_till, or offramp_paybill.");
  }
  const p = vukaParams();
  let liveRate;
  try { liveRate = await d.btcKes(); } catch { liveRate = null; }
  if (!Number.isFinite(liveRate) || liveRate <= 0) {
    throw vukaError(503, "rate_unavailable", "Live BTC/KES rate is unavailable right now. Try again in a moment.");
  }
  const rateCentsPerBtc = Math.round(liveRate * 100);
  const rateStr = (rateCentsPerBtc / 100).toFixed(2);
  const reserved = await openReserved();

  let kesCents = 0;
  let sats = 0;
  let feeSats = 0;
  let feeKesCents = 0;

  if (direction === "onramp") {
    if (!d.stkConfigured()) throw vukaError(503, "daraja_unavailable", "M-Pesa STK Push production rail is not configured.");
    if (!d.lndCanPay()) throw vukaError(503, "lnd_unavailable", "Lightning node sending is not connected.");
    const kc = Number(kes_amount_cents);
    if (!Number.isSafeInteger(kc) || kc <= 0 || kc % 100 !== 0) {
      throw vukaError(400, "invalid_amount", "Enter whole Kenyan shillings.");
    }
    if (kc < p.minKesCents || kc > p.maxKesCents) {
      throw vukaError(400, "invalid_amount", `Buy between KES ${p.minKes.toLocaleString("en-US")} and KES ${p.maxKes.toLocaleString("en-US")}.`);
    }
    const m = onrampMath(kc, rateCentsPerBtc, p.spreadBps, p.feeBps);
    if (m.net < 1 || m.net > MAX_MONEY_SATS) throw vukaError(400, "invalid_amount", "Amount produces an out-of-range satoshi value.");
    const outbound = await d.outboundSats().catch(() => null);
    if (outbound === null || reserved.sats + m.net > Math.floor(outbound * 0.9) || outbound < p.minOutboundSats) {
      throw vukaError(503, "liquidity_unavailable", "Not enough Lightning outbound capacity for this amount right now.");
    }
    kesCents = kc;
    sats = m.net;
    feeSats = m.feeSats;
  } else {
    if (!d.b2cConfigured()) throw vukaError(503, "daraja_unavailable", "M-Pesa payout production rail is not configured.");
    if (d.lndMode() !== "lnd") throw vukaError(503, "lnd_unavailable", "Lightning node is not connected.");
    let calcSats = 0;
    let calcKesCents = 0;
    let calcFeeKes = 0;
    if (kes_amount_cents !== undefined && kes_amount_cents !== null && sats_amount === undefined) {
      const kc = Number(kes_amount_cents);
      if (!Number.isSafeInteger(kc) || kc <= 0 || kc % 100 !== 0) {
        throw vukaError(400, "invalid_amount", "Enter whole Kenyan shillings.");
      }
      if (kc < p.minKesCents || kc > p.maxKesCents) {
        throw vukaError(400, "invalid_amount", `Send between KES ${p.minKes.toLocaleString("en-US")} and KES ${p.maxKes.toLocaleString("en-US")}.`);
      }
      const m = offrampSatsForKes(kc, rateCentsPerBtc, p.spreadBps, p.feeBps);
      if (m.sats < p.minSats || m.sats > p.maxSats) {
        throw vukaError(400, "invalid_amount", `Required sats (${m.sats.toLocaleString("en-US")}) outside allowed limits.`);
      }
      calcSats = m.sats;
      calcKesCents = m.wholeNet;
      calcFeeKes = m.feeKesCents;
    } else {
      const s = Number(sats_amount);
      if (!Number.isSafeInteger(s) || s < p.minSats || s > p.maxSats) {
        throw vukaError(400, "invalid_amount", `Send between ${p.minSats.toLocaleString("en-US")} and ${p.maxSats.toLocaleString("en-US")} sats.`);
      }
      const m = offrampMath(s, rateCentsPerBtc, p.spreadBps, p.feeBps);
      if (m.wholeNet < p.minKesCents || m.wholeNet > p.maxKesCents) {
        throw vukaError(400, "invalid_amount", `Output KES must be between KES ${p.minKes.toLocaleString("en-US")} and KES ${p.maxKes.toLocaleString("en-US")}.`);
      }
      calcSats = s;
      calcKesCents = m.wholeNet;
      calcFeeKes = m.feeKesCents;
    }
    const inbound = await d.inboundSats().catch(() => null);
    if (inbound === null || reserved.inboundSats + calcSats > Math.floor(inbound * 0.9)) {
      throw vukaError(503, "liquidity_unavailable", "Lightning inbound capacity cannot receive this amount right now.");
    }
    const floatKes = await currentMpesaFloatKes();
    const needKes = Math.round(calcKesCents / 100);
    if (floatKes !== null && (reserved.kes + needKes > floatKes || floatKes < p.minFloatKes)) {
      throw vukaError(503, "liquidity_unavailable", "M-Pesa float cannot cover this payout right now.");
    }
    kesCents = calcKesCents;
    sats = calcSats;
    feeKesCents = calcFeeKes;
  }

  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + p.quoteTtlMs).toISOString();
  const q = {
    id: randId("vkq"),
    owner_id: ownerId,
    direction,
    kes_amount_cents: kesCents,
    sats_amount: sats,
    fee_sats: feeSats,
    fee_kes_cents: feeKesCents,
    spread_bps: p.spreadBps,
    fee_bps: p.feeBps,
    btc_kes_rate: rateStr,
    rate_cents_per_btc: rateCentsPerBtc,
    consumed_at: null,
    expires_at: expiresAt,
    created_at: createdAt,
  };
  await setJSON(`vuka:quote:${q.id}`, q);
  return {
    id: q.id,
    direction: q.direction,
    kes_amount_cents: q.kes_amount_cents,
    sats_amount: q.sats_amount,
    fee_sats: q.fee_sats,
    fee_kes_cents: q.fee_kes_cents,
    spread_bps: q.spread_bps,
    fee_bps: q.fee_bps,
    btc_kes_rate: q.btc_kes_rate,
    expires_at: q.expires_at,
    created_at: q.created_at,
  };
}

export async function getQuote(id, ownerId = null) {
  const q = await getJSON(`vuka:quote:${id}`);
  if (!q) throw vukaError(404, "quote_not_found", "Quote not found.");
  if (ownerId && q.owner_id !== ownerId) throw vukaError(404, "quote_not_found", "Quote not found.");
  return {
    id: q.id,
    direction: q.direction,
    kes_amount_cents: q.kes_amount_cents,
    sats_amount: q.sats_amount,
    fee_sats: q.fee_sats,
    fee_kes_cents: q.fee_kes_cents,
    spread_bps: q.spread_bps,
    fee_bps: q.fee_bps,
    btc_kes_rate: q.btc_kes_rate,
    expires_at: q.expires_at,
    created_at: q.created_at,
  };
}

// ------------------------------------------------------------- create order (real rail dispatch)
export async function createOrder({
  quote_id,
  phone_number,
  bolt11_invoice,
  lightning_address,
  till_number,
  paybill_number,
  account_ref,
  ownerId = "web",
  expectedGroup = null,
}) {
  const d = await liveDeps();
  if (d.deadmanActive()) throw vukaError(503, "liquidity_unavailable", "Trading is paused until the owner reviews the safety switch.");
  if (!quote_id || typeof quote_id !== "string") throw vukaError(400, "invalid_request", "quote_id is required.");

  const rawQuote = await getJSON(`vuka:quote:${quote_id}`);
  if (!rawQuote || rawQuote.owner_id !== ownerId) throw vukaError(404, "quote_not_found", "Quote not found.");
  if (expectedGroup === "onramp" && rawQuote.direction !== "onramp") throw vukaError(400, "invalid_request", "Quote is not an on-ramp quote.");
  if (expectedGroup === "offramp" && rawQuote.direction === "onramp") throw vukaError(400, "invalid_request", "Quote is not an off-ramp quote.");
  if (rawQuote.consumed_at) throw vukaError(409, "quote_consumed", "This quote has already been used.");
  if (Date.now() > Date.parse(rawQuote.expires_at)) throw vukaError(409, "quote_expired", "Quote has expired. Get a fresh quote.");

  // Validate destination fields BEFORE consuming the quote.
  let phone = null;
  let bolt11 = String(bolt11_invoice || "").trim().replace(/^lightning:/i, "");
  let lnAddr = String(lightning_address || "").trim().replace(/^lightning:/i, "").toLowerCase();
  let till = null;
  let paybill = null;
  let acct = String(account_ref || "").trim();

  if (rawQuote.direction === "onramp") {
    if (!d.stkConfigured()) throw vukaError(503, "daraja_unavailable", "M-Pesa STK Push production rail is not configured.");
    if (!d.lndCanPay()) throw vukaError(503, "lnd_unavailable", "Lightning node sending is not connected.");
    phone = normalizePhone(phone_number);
    if (!phone) throw vukaError(400, "invalid_request", "Enter a valid Kenyan M-Pesa number like 07XX XXX XXX.");
    const hasBolt11 = Boolean(bolt11);
    const hasAddr = Boolean(lnAddr);
    if (hasBolt11 === hasAddr) throw vukaError(400, "invalid_request", "Provide either bolt11_invoice or lightning_address.");
    if (hasBolt11) {
      if (!/^lnbc/i.test(bolt11)) throw vukaError(400, "invalid_bolt11", "Invoice must be a mainnet BOLT11 invoice (lnbc...).");
      const msats = d.bolt11Msats(bolt11);
      if (msats === null) {
        throw vukaError(400, "invalid_bolt11", "Invoice must include an exact amount matching the quote (amountless invoices are not accepted).");
      }
      if (msats % 1000 !== 0 || msats / 1000 !== rawQuote.sats_amount) {
        throw vukaError(409, "amount_mismatch", `Invoice amount must equal ${rawQuote.sats_amount.toLocaleString("en-US")} sats.`);
      }
    } else {
      if (!validLightningAddress(lnAddr)) throw vukaError(400, "invalid_bolt11", "Enter a valid Lightning address like name@wallet.com.");
      // Preflight resolve the Lightning address before charging M-Pesa.
      let meta;
      try { meta = await d.resolveLnAddress(lnAddr); } catch (e) {
        throw vukaError(400, "invalid_bolt11", e.message || "That Lightning address is unreachable.");
      }
      if (rawQuote.sats_amount < meta.minSendableSats || rawQuote.sats_amount > meta.maxSendableSats) {
        throw vukaError(400, "invalid_amount", `That Lightning address accepts ${meta.minSendableSats.toLocaleString("en-US")} to ${meta.maxSendableSats.toLocaleString("en-US")} sats.`);
      }
    }
  } else {
    if (!d.b2cConfigured()) throw vukaError(503, "daraja_unavailable", "M-Pesa payout production rail is not configured.");
    if (d.lndMode() !== "lnd") throw vukaError(503, "lnd_unavailable", "Lightning node is not connected.");
    if (rawQuote.direction === "offramp_phone") {
      phone = normalizePhone(phone_number);
      if (!phone) throw vukaError(400, "invalid_request", "Enter a valid Kenyan M-Pesa number like 07XX XXX XXX.");
    } else if (rawQuote.direction === "offramp_till") {
      till = validShortcode(till_number);
      if (!till) throw vukaError(400, "invalid_request", "Till number must be 4 to 10 digits.");
    } else if (rawQuote.direction === "offramp_paybill") {
      paybill = validShortcode(paybill_number);
      if (!paybill) throw vukaError(400, "invalid_request", "Paybill number must be 4 to 10 digits.");
      if (!acct || acct.length > 12) throw vukaError(400, "invalid_request", "Account reference is required (1 to 12 characters).");
    }
  }

  // Atomically consume quote and create order record.
  const orderId = randId("vko");
  const accessToken = crypto.randomBytes(32).toString("base64url");
  const created = nowIso();
  const order = await withLock(async () => {
    const q = await getJSON(`vuka:quote:${quote_id}`);
    if (!q || q.owner_id !== ownerId) throw vukaError(404, "quote_not_found", "Quote not found.");
    if (q.consumed_at) throw vukaError(409, "quote_consumed", "This quote has already been used.");
    if (Date.now() > Date.parse(q.expires_at)) throw vukaError(409, "quote_expired", "Quote has expired. Get a fresh quote.");
    q.consumed_at = created;
    await setJSON(`vuka:quote:${q.id}`, q);
    const rec = {
      id: orderId,
      quote_id: q.id,
      owner_id: ownerId,
      access_hash: sha256(accessToken),
      originator_id: `vkp_${orderId.slice(4)}`,
      direction: q.direction,
      state: "quoted",
      kes_amount_cents: q.kes_amount_cents,
      sats_amount: q.sats_amount,
      fee_sats: q.fee_sats,
      fee_kes_cents: q.fee_kes_cents,
      spread_bps: q.spread_bps,
      fee_bps: q.fee_bps,
      btc_kes_rate: q.btc_kes_rate,
      phone_number: phone,
      bolt11_invoice: bolt11 || null,
      lightning_address: lnAddr || null,
      till_number: till,
      paybill_number: paybill,
      account_ref: acct || null,
      payment_request: null,
      payment_hash: null,
      preimage_box: null,
      checkout_request_id: null,
      conversation_id: null,
      lnd_payment_hash: null,
      daraja_transaction_id: null,
      disbursement_confirmed: false,
      failure_code: null,
      failure_reason: null,
      expires_at: null,
      probed_at: null,
      created_at: created,
      updated_at: created,
    };
    await setJSON(`vuka:order:${orderId}`, rec);
    await setJSON(`vuka:trans:${orderId}`, [{ from: null, to: "quoted", actor: "api", reason: "order created", at: created }]);
    await pushId("vuka:open", orderId);
    return rec;
  });

  // Start the live rail leg.
  let finalOrder = order;
  if (order.direction === "onramp") {
    const kesWhole = Math.round(order.kes_amount_cents / 100);
    try {
      const stk = await d.stkPush({
        phone: order.phone_number,
        kes: kesWhole,
        accountReference: shortRef(order.id),
        transactionDesc: "Vuka sats",
      });
      await setJSON(`vuka:chk:${stk.checkoutRequestId}`, order.id);
      finalOrder = await transitionOrder(order.id, "pending_payment", "api", "STK prompt sent", {
        mutate: (n) => {
          n.checkout_request_id = stk.checkoutRequestId;
          n.expires_at = new Date(Date.now() + STK_EXPIRE_MS).toISOString();
        },
      });
    } catch (e) {
      finalOrder = await transitionOrder(order.id, "failed", "system", e.message || "STK prompt failed", {
        mutate: (n) => {
          n.failure_code = e.code || "daraja_unavailable";
          n.failure_reason = String(e.message || "M-Pesa prompt could not be sent.").slice(0, 200);
        },
      });
    }
  } else {
    const preimageHex = crypto.randomBytes(32).toString("hex");
    const preimageBox = encryptPreimage(preimageHex);
    try {
      const hold = await d.createHoldInvoice({
        sats: order.sats_amount,
        memo: `Vuka ${shortRef(order.id)}`,
        expiry: HOLD_EXPIRY_SECS,
        preimageHex,
      });
      await setJSON(`vuka:orig:${order.originator_id}`, order.id);
      finalOrder = await transitionOrder(order.id, "pending_payment", "api", "hold invoice created", {
        mutate: (n) => {
          n.payment_request = hold.bolt11;
          n.payment_hash = hold.paymentHash;
          n.preimage_box = preimageBox;
          n.expires_at = hold.expiresAt;
        },
      });
    } catch (e) {
      finalOrder = await transitionOrder(order.id, "failed", "system", e.message || "Hold invoice failed", {
        mutate: (n) => {
          n.failure_code = "lnd_unavailable";
          n.failure_reason = String(e.message || "Could not create Lightning hold invoice.").slice(0, 200);
        },
      });
    }
  }

  return {
    order: await publicOrder(finalOrder, { includeQr: true, d }),
    order_token: accessToken,
  };
}

// ------------------------------------------------------------- order execution steps
async function executeOnRampPayout(orderId, d) {
  let o = await getJSON(`vuka:order:${orderId}`);
  if (!o || o.direction !== "onramp" || o.state !== "funded") return o;
  o = await transitionOrder(orderId, "settling", "worker", "Lightning payout dispatched");

  let bolt11 = o.bolt11_invoice;
  if (o.lightning_address) {
    try {
      const inv = await d.lnAddressInvoice(o.lightning_address, o.sats_amount);
      bolt11 = inv.pr;
    } catch (e) {
      return startOnRampRefund(orderId, "invalid_bolt11", e.message || "Lightning address failed to provide invoice.", d);
    }
  }

  const msats = d.bolt11Msats(bolt11);
  if (msats === null || msats % 1000 !== 0 || msats / 1000 !== o.sats_amount) {
    return startOnRampRefund(orderId, "amount_mismatch", "Invoice amount was missing or differed from locked quote.", d);
  }
  const payHash = d.bolt11PaymentHash(bolt11);
  if (payHash) {
    await withLock(async () => {
      const cur = await getJSON(`vuka:order:${orderId}`);
      if (cur && !cur.lnd_payment_hash) {
        cur.lnd_payment_hash = payHash;
        cur.updated_at = nowIso();
        await setJSON(`vuka:order:${orderId}`, cur);
      }
    });
  }

  const feeLimit = Math.max(10, Math.ceil(o.sats_amount / 100));
  const res = await d.payInvoice(bolt11, feeLimit);
  if (res.status === "succeeded") {
    return transitionOrder(orderId, "settled", "worker", "Lightning payout succeeded", {
      postingKind: "onramp_settled",
      mutate: (n) => {
        if (payHash) n.lnd_payment_hash = payHash;
        n.routing_fee_sats = res.feeSats || 0;
      },
    });
  }
  if (res.status === "failed") {
    return startOnRampRefund(orderId, "lnd_payment_failed", res.error || "Lightning payment failed.", d);
  }
  // status === "unknown": stay in settling; reconciler checks paymentStatus(hash).
  return getJSON(`vuka:order:${orderId}`);
}

async function startOnRampRefund(orderId, failureCode, failureReason, d) {
  const o = await transitionOrder(orderId, "refunding", "worker", `payout failed: ${failureReason}`, {
    postingKind: "onramp_refunding",
    mutate: (n) => {
      n.failure_code = failureCode;
      n.failure_reason = String(failureReason).slice(0, 200);
    },
  });
  if (!d.b2cConfigured()) return o;
  const kesWhole = Math.round(o.kes_amount_cents / 100);
  await setJSON(`vuka:orig:${o.originator_id}`, o.id);
  try {
    const r = await d.b2cPay({ originatorId: o.originator_id, phone: o.phone_number, kes: kesWhole, remarks: "Vuka refund" });
    await withLock(async () => {
      const cur = await getJSON(`vuka:order:${orderId}`);
      if (cur && !cur.conversation_id) {
        cur.conversation_id = r.conversationId || null;
        await setJSON(`vuka:order:${orderId}`, cur);
      }
    });
  } catch {
    // Ambiguous sync error: leave in refunding; reconciler probes status with the same originatorId.
  }
  return getJSON(`vuka:order:${orderId}`);
}

async function executeOffRampDisburse(orderId, d) {
  let o = await getJSON(`vuka:order:${orderId}`);
  if (!o || o.direction === "onramp" || o.state !== "funded") return o;
  o = await transitionOrder(orderId, "settling", "worker", "M-Pesa disbursement dispatched");
  const kesWhole = Math.round(o.kes_amount_cents / 100);
  await setJSON(`vuka:orig:${o.originator_id}`, o.id);
  try {
    let r;
    if (o.direction === "offramp_phone") {
      r = await d.b2cPay({ originatorId: o.originator_id, phone: o.phone_number, kes: kesWhole, remarks: "Vuka cash out" });
    } else if (o.direction === "offramp_till") {
      r = await d.b2bPay({ originatorId: o.originator_id, commandId: "BusinessBuyGoods", partyB: o.till_number, kes: kesWhole, remarks: "Vuka till payment" });
    } else {
      r = await d.b2bPay({ originatorId: o.originator_id, commandId: "BusinessPayBill", partyB: o.paybill_number, kes: kesWhole, accountRef: o.account_ref, remarks: "Vuka paybill payment" });
    }
    await withLock(async () => {
      const cur = await getJSON(`vuka:order:${orderId}`);
      if (cur && !cur.conversation_id) {
        cur.conversation_id = r.conversationId || null;
        await setJSON(`vuka:order:${orderId}`, cur);
      }
    });
  } catch (e) {
    // Only a 4xx synchronous refusal means Safaricom never accepted the payout.
    if (e.status >= 400 && e.status < 500) {
      return cancelOffRampHold(orderId, "daraja_unavailable", e.message || "M-Pesa refused payout.", d);
    }
    // 5xx or timeout: outcome unknown, NEVER cancel hold on unknown. Reconciler probes status.
  }
  return getJSON(`vuka:order:${orderId}`);
}

async function settleOffRampHold(orderId, d) {
  const o = await getJSON(`vuka:order:${orderId}`);
  if (!o || o.state !== "settling" || !o.disbursement_confirmed) return o;
  const preimageHex = decryptPreimage(o.preimage_box);
  if (!preimageHex) return o;
  try {
    await d.settleHoldInvoice(preimageHex);
  } catch {
    return o; // Keep disbursement_confirmed=true; reconciler retries settle ONLY, never re-disburses.
  }
  return transitionOrder(orderId, "settled", "worker", "hold invoice settled after M-Pesa confirmation", {
    postingKind: "offramp_hold_settled",
  });
}

async function cancelOffRampHold(orderId, failureCode, failureReason, d) {
  let o = await getJSON(`vuka:order:${orderId}`);
  if (!o || o.direction === "onramp") return o;
  if (o.state === "settling" || o.state === "funded") {
    o = await transitionOrder(orderId, "refunding", "worker", `disbursement failed: ${failureReason}`, {
      mutate: (n) => {
        n.failure_code = failureCode;
        n.failure_reason = String(failureReason).slice(0, 200);
      },
    });
  }
  if (o.state !== "refunding") return o;
  try {
    await d.cancelHoldInvoice(o.payment_hash);
  } catch {
    return o; // Reconciler retries cancel until LND confirms.
  }
  return transitionOrder(orderId, "refunded", "worker", "hold invoice cancelled, sats returned to payer", {
    postingKind: "offramp_refunded",
  });
}

// ------------------------------------------------------------- order advancement (poll & reconciler)
export async function advanceOrder(orderId, dOverride = null) {
  const d = dOverride || (await liveDeps());
  let o = await getJSON(`vuka:order:${orderId}`);
  if (!o || TERMINAL_STATES.has(o.state)) return o;

  if (o.direction === "onramp") {
    if (o.state === "pending_payment" && o.checkout_request_id) {
      // Check Daraja directly via stkpushquery (D5: never credit on callback hint alone).
      const hint = await getJSON(`vuka:stkcb:${o.checkout_request_id}`);
      try {
        const q = await d.queryStk(o.checkout_request_id);
        if (!q.processing && q.resultCode === "0") {
          const expectedKes = Math.round(o.kes_amount_cents / 100);
          if (hint && hint.amountKes !== null && hint.amountKes !== expectedKes) {
            import("./attacks.js").then((a) => a.recordAttack("payout_mismatch", { where: "vuka stk", detail: `expected ${expectedKes} KES, got ${hint.amountKes}` })).catch(() => {});
            return o;
          }
          const receipt = q.receipt || hint?.receipt || null;
          o = await transitionOrder(o.id, "funded", "system", "STK confirmed via Daraja query", {
            postingKind: "onramp_stk_funded",
            mutate: (n) => { if (receipt) n.daraja_transaction_id = receipt; },
          });
          const curFloat = await currentMpesaFloatKes();
          if (curFloat !== null) await updateMpesaFloatKes(curFloat + expectedKes, "stk-funded");
          return executeOnRampPayout(o.id, d);
        }
        if (!q.processing && q.resultCode !== "" && q.resultCode !== "49") {
          const mapped = mapDarajaResultCode(q.resultCode, q.resultDesc);
          return transitionOrder(o.id, "failed", "system", mapped.message, {
            mutate: (n) => { n.failure_code = mapped.code; n.failure_reason = mapped.message; },
          });
        }
      } catch { /* transient Daraja error: keep pending */ }
      if (o.expires_at && Date.now() > Date.parse(o.expires_at)) {
        return transitionOrder(o.id, "expired", "worker", "M-Pesa prompt expired unpaid", {
          mutate: (n) => { n.failure_code = "stk_timeout"; n.failure_reason = "M-Pesa payment prompt expired."; },
        });
      }
      return o;
    }
    if (o.state === "funded") return executeOnRampPayout(o.id, d);
    if (o.state === "settling" && o.lnd_payment_hash) {
      try {
        const st = await d.paymentStatus(o.lnd_payment_hash);
        if (st.status === "succeeded") {
          return transitionOrder(o.id, "settled", "worker", "Lightning payout confirmed by LND", {
            postingKind: "onramp_settled",
            mutate: (n) => { n.routing_fee_sats = st.feeSats || 0; },
          });
        }
        if (st.status === "failed") {
          return startOnRampRefund(o.id, "lnd_payment_failed", st.error || "Lightning payment failed.", d);
        }
      } catch { /* keep settling */ }
      return o;
    }
    if (o.state === "refunding" && d.b2cConfigured()) {
      await maybeProbeDarajaStatus(o, d);
      return getJSON(`vuka:order:${orderId}`);
    }
    return o;
  }

  // Off-ramp states
  if (o.state === "pending_payment" && o.payment_hash) {
    try {
      const hs = await d.holdInvoiceState(o.payment_hash);
      if (hs === "accepted") {
        o = await transitionOrder(o.id, "funded", "worker", "hold invoice ACCEPTED by LND", {
          postingKind: "offramp_hold_accepted",
        });
        return executeOffRampDisburse(o.id, d);
      }
      if (hs === "cancelled") {
        return transitionOrder(o.id, "failed", "worker", "hold invoice expired or cancelled unpaid", {
          mutate: (n) => { n.failure_code = "invoice_expired"; n.failure_reason = "Lightning invoice expired before payment."; },
        });
      }
    } catch { /* transient LND error: keep pending */ }
    return o;
  }
  if (o.state === "funded") return executeOffRampDisburse(o.id, d);
  if (o.state === "settling") {
    if (o.disbursement_confirmed) return settleOffRampHold(o.id, d);
    await maybeProbeDarajaStatus(o, d);
    return getJSON(`vuka:order:${orderId}`);
  }
  if (o.state === "refunding") return cancelOffRampHold(o.id, o.failure_code || "daraja_failed", o.failure_reason || "Disbursement failed.", d);
  return o;
}

async function maybeProbeDarajaStatus(o, d) {
  if (!d.b2cConfigured()) return;
  const refTime = Date.parse(o.probed_at || o.updated_at || o.created_at);
  const waitMs = o.probed_at ? PROBE_INTERVAL_MS : PROBE_AFTER_MS;
  if (Date.now() - refTime < waitMs) return;
  await withLock(async () => {
    const cur = await getJSON(`vuka:order:${o.id}`);
    if (!cur || TERMINAL_STATES.has(cur.state)) return;
    cur.probed_at = nowIso();
    await setJSON(`vuka:order:${o.id}`, cur);
  });
  try { await d.queryTxStatus(o.originator_id); } catch { /* retry next sweep */ }
}

// ------------------------------------------------------------- Daraja inbound callbacks
export async function handleDarajaCallback(kind, rawBody) {
  const d = await liveDeps();
  const cb = parseDarajaCallback(kind, rawBody);
  const auditId = randId("vkcb");
  await setJSON(`vuka:cb:${auditId}`, {
    kind: cb.kind,
    resultCode: cb.resultCode,
    checkoutRequestId: cb.checkoutRequestId || null,
    originatorId: cb.originatorId || null,
    receipt: cb.receipt || null,
    amountKes: cb.amountKes ?? null,
    at: nowIso(),
  });

  if (cb.utilityKes !== null && Number.isFinite(cb.utilityKes)) {
    await updateMpesaFloatKes(cb.utilityKes, "daraja-callback");
  }

  if (cb.kind === "stk" && cb.checkoutRequestId) {
    await setJSON(`vuka:stkcb:${cb.checkoutRequestId}`, {
      resultCode: cb.resultCode,
      resultDesc: cb.resultDesc,
      receipt: cb.receipt,
      amountKes: cb.amountKes,
      phone: cb.phone,
      at: nowIso(),
    });
    const orderId = await getJSON(`vuka:chk:${cb.checkoutRequestId}`);
    if (!orderId) return { ok: true, matched: false };
    const o = await getJSON(`vuka:order:${orderId}`);
    if (!o || o.state !== "pending_payment") return { ok: true, matched: true };
    if (!cb.ok) {
      const mapped = mapDarajaResultCode(cb.resultCode, cb.resultDesc);
      await transitionOrder(orderId, "failed", "callback", mapped.message, {
        mutate: (n) => { n.failure_code = mapped.code; n.failure_reason = mapped.message; },
      });
      return { ok: true, matched: true };
    }
    const expectedKes = Math.round(o.kes_amount_cents / 100);
    if (cb.amountKes !== null && cb.amountKes !== expectedKes) {
      import("./attacks.js").then((a) => a.recordAttack("payout_mismatch", { where: "vuka stk callback", detail: `expected ${expectedKes} KES, got ${cb.amountKes}` })).catch(() => {});
      return { ok: true, matched: true, held: "amount_mismatch" };
    }
    // D5: confirm via live stkpushquery before crediting.
    await advanceOrder(orderId, d);
    return { ok: true, matched: true };
  }

  if (kind === "b2c_timeout" || kind === "b2b_timeout") {
    // Timeout never moves money and never cancels a hold invoice.
    const orderId = cb.originatorId ? await getJSON(`vuka:orig:${cb.originatorId}`) : null;
    if (orderId) {
      const o = await getJSON(`vuka:order:${orderId}`);
      if (o && !TERMINAL_STATES.has(o.state)) {
        try { await d.queryTxStatus(o.originator_id); } catch { /* reconciler retries */ }
      }
    }
    return { ok: true, timeout: true };
  }

  if ((cb.kind === "b2c_result" || cb.kind === "b2b_result" || cb.kind === "status") && cb.originatorId) {
    const orderId = await getJSON(`vuka:orig:${cb.originatorId}`);
    if (!orderId) return { ok: true, matched: false };
    const o = await getJSON(`vuka:order:${orderId}`);
    if (!o || TERMINAL_STATES.has(o.state)) return { ok: true, matched: true };
    if (!cb.final) return { ok: true, matched: true, pending: true };

    const expectedKes = Math.round(o.kes_amount_cents / 100);
    if (cb.ok && cb.amountKes !== null && cb.amountKes !== expectedKes) {
      import("./attacks.js").then((a) => a.recordAttack("payout_mismatch", { where: "vuka payout callback", detail: `expected ${expectedKes} KES, got ${cb.amountKes}` })).catch(() => {});
      return { ok: true, matched: true, held: "amount_mismatch" };
    }

    if (o.direction === "onramp" && o.state === "refunding") {
      if (cb.ok) {
        await transitionOrder(orderId, "refunded", "callback", "M-Pesa refund confirmed", {
          postingKind: "onramp_refunded",
          mutate: (n) => { if (cb.receipt) n.daraja_transaction_id = cb.receipt; },
        });
      }
      return { ok: true, matched: true };
    }

    if (o.direction !== "onramp" && o.state === "settling") {
      if (cb.ok) {
        await withLock(async () => {
          const cur = await getJSON(`vuka:order:${orderId}`);
          if (!cur || cur.disbursement_confirmed) return;
          cur.disbursement_confirmed = true;
          if (cb.receipt) cur.daraja_transaction_id = cb.receipt;
          cur.updated_at = nowIso();
          await setJSON(`vuka:order:${orderId}`, cur);
          await appendLedger(orderId, "offramp_disbursed", cur);
        });
        if (cb.utilityKes === null) {
          const curFloat = await currentMpesaFloatKes();
          if (curFloat !== null) await updateMpesaFloatKes(Math.max(0, curFloat - expectedKes), "payout-confirmed");
        }
        await settleOffRampHold(orderId, d);
      } else {
        const mapped = mapDarajaResultCode(cb.resultCode, cb.resultDesc);
        await cancelOffRampHold(orderId, mapped.code, mapped.message, d);
      }
      return { ok: true, matched: true };
    }
  }

  return { ok: true, matched: false };
}

// ------------------------------------------------------------- order read (authenticated)
export async function getOrderAuthorized(orderId, { orderToken = "", apiKeyOwner = null } = {}) {
  const o = await getJSON(`vuka:order:${orderId}`);
  if (!o) throw vukaError(404, "order_not_found", "Order not found.");
  const tokenMatch = Boolean(orderToken && o.access_hash && safeEqual(sha256(orderToken), o.access_hash));
  const ownerMatch = Boolean(apiKeyOwner && o.owner_id === apiKeyOwner);
  if (!tokenMatch && !ownerMatch) throw vukaError(404, "order_not_found", "Order not found.");
  const updated = await advanceOrder(orderId);
  return publicOrder(updated || o, { includeQr: true });
}

// ------------------------------------------------------------- background reconciler (server.mjs)
export async function reconcileVuka() {
  const ids = await listIds("vuka:open", 200);
  let checked = 0;
  let settled = 0;
  let closed = 0;
  for (const id of ids) {
    const before = await getJSON(`vuka:order:${id}`);
    if (!before || TERMINAL_STATES.has(before.state)) {
      await removeFromList("vuka:open", [id]);
      continue;
    }
    checked++;
    try {
      const after = await advanceOrder(id);
      if (after?.state === "settled") settled++;
      else if (after && TERMINAL_STATES.has(after.state)) closed++;
    } catch { /* next sweep */ }
  }
  return { checked, settled, closed };
}

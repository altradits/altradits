// Browser Spark wallet adapter for Your Keys (issue #913).
// The mnemonic is generated on this device by the Spark SDK, encrypted with
// AES-GCM under a device key kept in localStorage, and never sent anywhere
// by this code. The SDK itself talks only to the pinned Spark origins
// allowed by the page CSP. See docs/spark-browser-wallet.md.
const WALLET_KEY = "ye-spark-wallet";
const DEVICE_KEY = "ye-spark-device-key";
const NETWORK = "MAINNET";

const memoryStore = new Map();
function store() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch (e) { /* restricted storage: fall through to memory */ }
  return {
    getItem: (k) => (memoryStore.has(k) ? memoryStore.get(k) : null),
    setItem: (k, v) => memoryStore.set(k, String(v)),
    removeItem: (k) => memoryStore.delete(k),
  };
}

let sdkPromise = null;
function loadSdk() {
  if (!sdkPromise) sdkPromise = import("./spark-sdk.js?v=10");
  return sdkPromise;
}

let wallet = null;
let wordsCache = null;
const sparkAmounts = new Map();
const lnPreviews = new Map();
const withdrawQuotes = new Map();

function bytesToB64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(bin);
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function deviceKey(create) {
  const raw = store().getItem(DEVICE_KEY);
  if (raw) return crypto.subtle.importKey("jwk", JSON.parse(raw), { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  if (!create) return null;
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const jwk = await crypto.subtle.exportKey("jwk", key);
  store().setItem(DEVICE_KEY, JSON.stringify(jwk));
  return key;
}

async function encryptWords(words) {
  const key = await deviceKey(true);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(words);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return { cipher: bytesToB64(new Uint8Array(cipher)), iv: bytesToB64(iv) };
}

async function decryptWords(payload) {
  const key = await deviceKey(false);
  if (!key) throw new Error("This device has no key for the saved wallet.");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64ToBytes(payload.iv) },
    key,
    b64ToBytes(payload.cipher)
  );
  return new TextDecoder().decode(plain);
}

const PIN_ITERATIONS = 310000;

export function pinValid(pin) {
  return /^[0-9]{4,8}$/.test(String(pin || ""));
}

async function derivePinKey(pin, saltB64) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pin)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: b64ToBytes(saltB64), iterations: PIN_ITERATIONS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptWordsPin(words, pin) {
  const salt = bytesToB64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await derivePinKey(pin, salt);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(words));
  return { v: 2, salt, iv: bytesToB64(iv), cipher: bytesToB64(new Uint8Array(cipher)) };
}

async function decryptWordsPin(payload, pin) {
  const key = await derivePinKey(pin, payload.salt);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(payload.iv) }, key, b64ToBytes(payload.cipher));
  return new TextDecoder().decode(plain);
}

function storedPayload() {
  try { return JSON.parse(store().getItem(WALLET_KEY) || "null"); } catch (e) { return null; }
}

export function hasPinWallet() {
  const p = storedPayload();
  return !!(p && p.v === 2);
}

export async function setPin(pin) {
  if (!pinValid(pin)) throw new Error("PIN must be 4 to 8 digits.");
  const words = await recoveryWords();
  const enc = await encryptWordsPin(words, pin);
  store().setItem(WALLET_KEY, JSON.stringify(enc));
  store().removeItem(DEVICE_KEY);
  wordsCache = words;
}

export async function changePin(oldPin, newPin) {
  if (!pinValid(newPin)) throw new Error("PIN must be 4 to 8 digits.");
  const p = storedPayload();
  if (!p || p.v !== 2) throw new Error("No PIN is set on this wallet.");
  const words = await decryptWordsPin(p, oldPin);
  const enc = await encryptWordsPin(words, newPin);
  store().setItem(WALLET_KEY, JSON.stringify(enc));
  wordsCache = words;
}

export async function removePin(pin) {
  const p = storedPayload();
  if (!p || p.v !== 2) return;
  const words = await decryptWordsPin(p, pin);
  await persistWords(words);
  wordsCache = words;
}

export async function unlockWithPin(pin) {
  const p = storedPayload();
  if (!p || p.v !== 2) throw new Error("No PIN wallet on this device.");
  const words = await decryptWordsPin(p, pin);
  wordsCache = words;
  await initWallet(words);
  return {};
}

export function lockWallet() {
  wallet = null;
  wordsCache = null;
  sparkAmounts.clear();
  lnPreviews.clear();
  withdrawQuotes.clear();
}

async function persistWords(words) {
  const enc = await encryptWords(words);
  store().setItem(WALLET_KEY, JSON.stringify(enc));
}

export function hasStoredWallet() {
  try { return !!store().getItem(WALLET_KEY); } catch (e) { return false; }
}

export function forgetWallet() {
  wallet = null;
  wordsCache = null;
  sparkAmounts.clear();
  lnPreviews.clear();
  withdrawQuotes.clear();
  store().removeItem(WALLET_KEY);
  store().removeItem(DEVICE_KEY);
  store().removeItem("ye-spark-lnname");
  store().removeItem("ye-spark-words-saved");
  store().removeItem("ye-spark-setup-dismissed");
  store().removeItem("ye-spark-email");
}

async function initWallet(mnemonicOrSeed) {
  const { SparkWallet } = await loadSdk();
  const props = { options: { network: NETWORK, tokenOptimizationOptions: { enabled: false } } };
  if (mnemonicOrSeed) props.mnemonicOrSeed = mnemonicOrSeed;
  const result = await SparkWallet.getOrCreateWallet(props);
  wallet = result.wallet;
  if (result.mnemonic) wordsCache = result.mnemonic;
  return result;
}

export async function createWallet() {
  const result = await initWallet(undefined);
  if (!result.mnemonic) throw new Error("The wallet did not return recovery words. Nothing was saved.");
  wordsCache = result.mnemonic;
  await persistWords(result.mnemonic);
  return { mnemonic: result.mnemonic };
}

export function validWordsInput(text) {
  const words = String(text || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  return (words.length === 12 || words.length === 24) && words.every((w) => /^[a-z]{3,8}$/.test(w)) ? words.join(" ") : null;
}

export async function restoreWallet(text) {
  const words = validWordsInput(text);
  if (!words) throw new Error("Recovery words must be 12 or 24 words.");
  const result = await initWallet(words);
  wordsCache = words;
  await persistWords(words);
  return { mnemonic: words };
}

export async function openStoredWallet() {
  const raw = store().getItem(WALLET_KEY);
  if (!raw) throw new Error("No saved browser wallet on this device.");
  const parsed0 = JSON.parse(raw);
  if (parsed0 && parsed0.v === 2) {
    const needPin = new Error("PIN_REQUIRED");
    needPin.code = "NEED_PIN";
    throw needPin;
  }
  const words = await decryptWords(JSON.parse(raw));
  wordsCache = words;
  await initWallet(words);
  return {};
}

export async function recoveryWords() {
  if (wordsCache) return wordsCache;
  const raw = store().getItem(WALLET_KEY);
  if (!raw) throw new Error("No saved browser wallet on this device.");
  return decryptWords(JSON.parse(raw));
}

// The SDK's normalized transfer (SparkWallet.getTransfers) carries
// totalValue in sats plus valueReceivedByWallet/valueSentByWallet and
// per-receiver amountSats; the amount can also live on the linked
// request (LightningReceiveRequest.invoice). Read the real fields
// first, then the older shapes, then scan nested objects for an
// amount-like key, so a received payment never renders as zero.
const AMOUNT_KEYS = ["amountSats", "amountSat", "amount_sat", "totalValue", "totalAmount", "amountPaid", "paymentAmount", "amount", "value", "sats"];
function scanAmount(obj, depth) {
  if (!obj || typeof obj !== "object" || depth > 3) return 0;
  for (const k of AMOUNT_KEYS) {
    if (obj[k] !== undefined && obj[k] !== null) {
      const n = satsNumber(obj[k]);
      if (n) return n;
    }
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      const n = scanAmount(v, depth + 1);
      if (n) return n;
    }
  }
  return 0;
}
function pickTransferSats(t) {
  const received = satsNumber(t.valueReceivedByWallet);
  if (received) return received;
  const sent = satsNumber(t.valueSentByWallet);
  if (sent) return sent;
  const direct = satsNumber(t.totalValue ?? t.totalAmount ?? t.amount ?? t.value ?? t.amountSat ?? t.sats);
  if (direct) return direct;
  if (Array.isArray(t.receivers) && t.receivers.length) {
    const sum = t.receivers.reduce((acc, r) => acc + satsNumber(r.amountSats ?? r.amount), 0);
    if (sum) return sum;
  }
  const req = t.userRequest || t.request || {};
  const nested = satsNumber(req.amountSat ?? req.amount ?? req.amountPaid ?? req.totalAmount ?? req.value ?? req.sats ?? req.totalValue);
  if (nested) return nested;
  const deep = scanAmount(req, 0) || scanAmount(t.sparkInvoice, 0) || scanAmount(t, 0);
  if (deep) return deep;
  for (const src of [t, req]) {
    for (const [k, v] of Object.entries(src || {})) {
      if (/amount|sats/i.test(k) && !/msat/i.test(k) && v != null && typeof v !== "object") {
        const n = satsNumber(v);
        if (n) return n;
      }
    }
  }
  return 0;
}

function satsNumber(v) {
  if (v === undefined || v === null) return 0;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "object") {
    // CurrencyAmount { originalValue, originalUnit } — the SDK fee shape.
    if (v.originalValue !== undefined && v.originalUnit !== undefined) {
      const raw = Number(v.originalValue);
      if (!Number.isFinite(raw)) return 0;
      const u = String(v.originalUnit).toUpperCase();
      if (u === "MILLISATOSHI") return Math.round(raw / 1000);
      if (u === "BITCOIN") return Math.round(raw * 1e8);
      if (u === "MICROBITCOIN") return Math.round(raw * 100);
      if (u === "MILLIBITCOIN") return Math.round(raw * 1e5);
      if (u === "NANOBITCOIN") return Math.round(raw / 10);
      return raw;
    }
    for (const k of ["amount", "amount_sat", "amountSat", "sats", "value", "originalValue"]) {
      if (v[k] !== undefined && v[k] !== null) return satsNumber(v[k]);
    }
    return 0;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

let balanceTimeoutMs = 12000;
async function raceTimeout(promise, ms, fallback) {
  let timer = null;
  const slow = new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); });
  try { return await Promise.race([promise, slow]); } finally { clearTimeout(timer); }
}
export function cachedBalanceSats() {
  try {
    const v = store().getItem("ye-spark-balance");
    if (v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch { return null; }
}
// Balance must never spin forever: the SDK sync can crawl on a slow
// connection, especially right after a recovery. Race it, cache every
// success, and on timeout fall back to the last known balance (coded
// BALANCE_TIMEOUT when there is none, so the page can say so honestly).
export async function balanceSats() {
  const fallback = {};
  const bal = await raceTimeout(wallet.getBalance(), balanceTimeoutMs, fallback);
  if (bal === fallback) {
    const cached = cachedBalanceSats();
    if (cached !== null) return cached;
    const e = new Error("Balance is still loading from the network. Try refresh in a moment.");
    e.code = "BALANCE_TIMEOUT";
    throw e;
  }
  const n = satsNumber(bal.satsBalance && bal.satsBalance.available !== undefined ? bal.satsBalance.available : bal.balance);
  try { store().setItem("ye-spark-balance", String(n)); } catch {}
  return n;
}

export async function depositAddress() {
  return wallet.getStaticDepositAddress();
}

export async function sparkAddress() {
  const a = await wallet.getSparkAddress();
  if (typeof a === "string") return a;
  if (a && typeof a === "object") return String(a.address || a.sparkAddress || "");
  return String(a || "");
}

// Receive-request status for till checkout polling: "paid" once the
// Lightning receive completes, "failed" when it dies, else "pending".
export function receiveStatusFrom(raw) {
  const st = String(raw?.status || raw?.receiveRequest?.status || raw?.lightningReceiveRequest?.status || "").toUpperCase();
  if (/FAIL|EXPIRED|CANCEL/.test(st)) return "failed";
  if (/COMPLETE|PAID|SUCCEEDED|SETTLED|SUCCESS/.test(st)) return "paid";
  return st ? "pending" : "unknown";
}

export async function invoiceStatus(id) {
  if (!wallet || !id) return "unknown";
  try {
    return receiveStatusFrom(await wallet.getLightningReceiveRequest(id));
  } catch {
    return "unknown";
  }
}

export async function createInvoice(amountSats, memo) {
  const req = await wallet.createLightningInvoice({
    amountSats: Number(amountSats),
    expirySeconds: 3600,
    ...(memo ? { memo: String(memo).slice(0, 80) } : {}),
  });
  return { invoice: req.invoice.encodedInvoice, id: req.id, paymentHash: req.invoice.paymentHash };
}

export function isSparkAddress(text) {
  return /^spark1[0-9a-z]+$/i.test(String(text || "").trim());
}

export function rememberSparkAmount(address, amountSats) {
  sparkAmounts.set(String(address).trim(), Number(amountSats));
}
export function pendingSparkAmount(address) {
  return sparkAmounts.get(String(address).trim()) || 0;
}

export function lightningFeeCap(amountSats) {
  const amt = Math.max(0, Math.floor(Number(amountSats) || 0));
  return Math.max(10, Math.ceil(amt / 100));
}

// Bolt11 HRP amount of a fixed-amount invoice, in sats; 0 means the
// invoice carries no amount and the sender must supply one.
export function invoiceAmountSats(invoice) {
  const s = String(invoice || "").trim().toLowerCase().replace(/^(lightning|bitcoin):/, "");
  const m = s.match(/^ln(bc|tb|bcrt)([0-9]+)([munp])?1/);
  if (!m) return 0;
  const v = Number(m[2]);
  if (!Number.isFinite(v)) return 0;
  const unit = { m: 1e5, u: 100, n: 0.1, p: 0.0001 }[m[3] || ""] ?? 1e8;
  return Math.round(v * unit);
}

export async function previewLightning(invoice, amountSats) {
  let transferId;
  try {
    const sdk = await loadSdk();
    transferId = sdk.generateTransferId();
  } catch (e) {
    transferId = crypto.randomUUID();
  }
  const fixed = invoiceAmountSats(invoice);
  const amt = fixed > 0 ? fixed : Math.floor(Number(amountSats) || 0);
  if (!(amt > 0)) throw new Error("This invoice has no amount. Pay it from a wallet that can set the amount.");
  const feeSat = lightningFeeCap(amt);
  lnPreviews.set(invoice, { amountSats: amt, feeSat, transferId });
  return { amount_sat: amt, fee_sat: feeSat };
}

export async function payLightning(invoice) {
  const prev = lnPreviews.get(invoice);
  if (!prev) throw new Error("Review this payment again before confirming.");
  const payArgs = { invoice, maxFeeSats: prev.feeSat, transferId: prev.transferId };
  // Fixed-amount invoices are rejected by the server when the client also
  // supplies an amount; only zero-amount invoices may carry one.
  if (invoiceAmountSats(invoice) === 0) payArgs.amountSatsToSend = prev.amountSats;
  const res = await wallet.payLightningInvoice(payArgs);
  lnPreviews.delete(invoice);
  let feeSat = prev.feeSat;
  try {
    const id = res && (res.id || (res.transfer && res.transfer.id));
    if (id && typeof wallet.getLightningSendRequest === "function") {
      const settled = await wallet.getLightningSendRequest(id);
      if (settled) feeSat = satsNumber(settled.feeSats !== undefined ? settled.feeSats : settled.fee);
    }
  } catch (e) { /* the payment result still stands; fee display keeps the cap */ }
  return { amount_sat: prev.amountSats, fee_sat: feeSat, status: "COMPLETE", settlement: "settled" };
}

export async function previewSparkTransfer(address) {
  const amt = pendingSparkAmount(address);
  if (!(amt > 0)) throw new Error("Enter the amount to send first.");
  return { amount_sat: amt, fee_sat: 0 };
}

export async function sendSparkTransfer(address) {
  const amt = pendingSparkAmount(address);
  if (!(amt > 0)) throw new Error("Enter the amount to send first.");
  await wallet.transfer({ receiverSparkAddress: String(address).trim(), amountSats: amt });
  sparkAmounts.delete(String(address).trim());
  return { amount_sat: amt, fee_sat: 0, status: "COMPLETE", settlement: "settled" };
}

export async function previewWithdraw(address, amountSats) {
  const amt = Math.floor(Number(amountSats) || 0);
  if (!(amt > 0)) throw new Error("Enter the amount to withdraw.");
  const quote = await wallet.getWithdrawalFeeQuote({ amountSats: amt, withdrawalAddress: address });
  if (!quote || !quote.id) throw new Error("No withdrawal quote for that address and amount.");
  const feeSat = satsNumber(quote.userFeeFast) + satsNumber(quote.l1BroadcastFeeFast);
  withdrawQuotes.set(address, { quoteId: quote.id, feeSat, amountSats: amt });
  return { amount_sat: amt, fee_sat: feeSat };
}

export async function withdraw(address, amountSats) {
  const stored = withdrawQuotes.get(address);
  if (!stored) throw new Error("Review this withdrawal again before confirming.");
  await wallet.withdraw({
    onchainAddress: address,
    amountSats: stored.amountSats,
    exitSpeed: "FAST",
    feeQuoteId: stored.quoteId,
    feeAmountSats: stored.feeSat,
    deductFeeFromWithdrawalAmount: false,
  });
  withdrawQuotes.delete(address);
  return { amount_sat: stored.amountSats, fee_sat: stored.feeSat, status: "COMPLETE", settlement: "exit queued" };
}

export async function activityItems() {
  const res = await raceTimeout(wallet.getTransfers(50, 0), 15000, { transfers: [] });
  const list = (res && res.transfers) || [];
  return list.map((t) => {
    // The SDK returns bare transfers; direction lives in the linked
    // request type (LightningSendRequest, CoopExitRequest, ...).
    const typeStr = String(t.type || t.userRequest?.__typename || "").toUpperCase();
    const dir = String(t.direction || t.transferDirection || "").toUpperCase();
    let kind = "RECV";
    if (/EXIT|WITHDRAW|COOP|LEAVESSWAP/.test(typeStr)) kind = "EXIT";
    else if (/OUTGOING|SEND|PAY/.test(dir) || /OUTGOING|SEND|PAY/.test(typeStr)) kind = "SEND";
    else if (satsNumber(t.valueSentByWallet) > 0 && !satsNumber(t.valueReceivedByWallet)) kind = "SEND";
    else if (/DEPOSIT/.test(typeStr)) kind = "DEPOSIT";
    const rawAmt = Math.abs(pickTransferSats(t));
    const tsRaw = t.createdAt || t.createdTime || t.userRequest?.createdAt || t.userRequest?.createdTime || "";
    let ts = 0;
    if (tsRaw instanceof Date) ts = Math.floor(tsRaw.getTime() / 1000);
    else if (typeof tsRaw === "number" && tsRaw > 0) ts = Math.floor(tsRaw > 1e11 ? tsRaw / 1000 : tsRaw);
    else if (tsRaw) { const parsed = Date.parse(tsRaw); ts = Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0; }
    const rawStatus = String(t.status || t.state || t.transferStatus || "").toUpperCase();
    let status = "COMPLETE";
    if (/PEND|PROCESS|IN_FLIGHT|INFLIGHT|QUEUED|INITIATED/.test(rawStatus)) status = "PENDING";
    else if (/FAIL|ERROR|REJECT|CANCEL/.test(rawStatus)) status = "FAILED";
    // The sender ledger total (valueSentByWallet) is amount + rail fee.
    // The SDK fee field rarely survives normalization, so derive the rail
    // fee as total minus the destination amount (invoice amount or the
    // receiver edges) whenever the reported fee is missing. The service
    // fee is 0 on the Spark backend (serviceFeeSat in index.html).
    let reportedFee = satsNumber(t.fee ?? t.fees ?? t.userRequest?.fee ?? t.userRequest?.feeSats);
    let destSat = 0;
    if (kind === "SEND" || kind === "EXIT") {
      const encInv = String(t.userRequest?.encodedInvoice || "");
      if (encInv) destSat = invoiceAmountSats(encInv);
      if (!destSat && Array.isArray(t.receivers) && t.receivers.length) {
        const sum = t.receivers.reduce((acc, r) => acc + satsNumber(r.amountSats ?? r.amount), 0);
        if (sum) destSat = sum;
      }
      if (!destSat && t.totalValue) {
        const tv = Math.abs(satsNumber(t.totalValue));
        if (tv && tv < rawAmt) destSat = tv;
      }
      if (destSat && rawAmt > destSat && !reportedFee) reportedFee = rawAmt - destSat;
    }
    return {
      id: String(t.id || ""),
      kind,
      status,
      amount_sat: kind === "SEND" || kind === "EXIT" ? -rawAmt : rawAmt,
      fee_sat: reportedFee,
      dest_amount_sat: destSat || 0,
      service_fee_sat: 0,
      created_at_unix: Number.isFinite(ts) ? ts : 0,
      note: String(t.memo || t.description || t.note || "").slice(0, 120),
      counterparty: "",
      request_id: String(t.userRequest?.id || t.userRequestId || ""),
    };
  });
}

export function claimedLnName() {
  try { return store().getItem("ye-spark-lnname") || ""; } catch (e) { return ""; }
}

export async function registerLightningAddress(name) {
  const pubkey = String(await wallet.getIdentityPublicKey()).trim().toLowerCase();
  const res = await fetch("/api/lnaddr/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: String(name || "").trim().toLowerCase(), pubkey }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not claim that address.");
  try { store().setItem("ye-spark-lnname", data.name); } catch (e) { /* claim still stands server-side */ }
  return data.address;
}

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

// LNURL resolve for the browser wallet, mirroring the bridge's guarded
// fetch (lib/yebente-bridge.mjs): https only (loopback http allowed for
// local dev), no credentials, no private address literals, capped
// answers, redirects re-guarded at every hop. Browser fetch cannot do
// the connection-time DNS check the bridge does, so hostnames are
// guarded by shape and every hop is re-checked.
function bech32DecodePayloadText(str) {
  const s = String(str || "").trim().toLowerCase();
  const sep = s.lastIndexOf("1");
  if (sep < 1 || s.length < sep + 8) return null;
  const hrp = s.slice(0, sep);
  if (!/^[a-z0-9]+$/.test(hrp)) return null;
  const data = [];
  for (const c of s.slice(sep + 1)) {
    const v = BECH32_CHARSET.indexOf(c);
    if (v < 0) return null;
    data.push(v);
  }
  const hrpExpand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
  let chk = 1;
  for (const v of hrpExpand.concat(data)) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3][i];
  }
  if (chk !== 1) return null;
  let acc = 0, bits = 0;
  const bytes = [];
  for (const v of data.slice(0, -6)) {
    acc = ((acc << 5) | v) >>> 0;
    bits += 5;
    while (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 0xff); }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 0xff)) return null;
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function guardedClientUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.username || u.password) return null;
  const host = String(u.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  const loopback = host === "127.0.0.1" || host === "localhost" || host.endsWith(".localhost") || host === "::1";
  if (u.protocol === "http:") return loopback ? u : null;
  if (u.protocol !== "https:") return null;
  if (loopback || host.includes(":")) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224) return null;
  }
  return u;
}

async function fetchJsonGuardedClient(start) {
  let url = start;
  for (let hop = 0; hop <= 3; hop++) {
    const res = await fetch(url.toString(), { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      const next = loc ? guardedClientUrl(new URL(loc, url).toString()) : null;
      if (!next) throw new Error("That address redirected somewhere unsafe.");
      url = next;
      continue;
    }
    if (!res.ok) throw new Error("That address could not be reached.");
    const text = await res.text();
    if (text.length > 65536) throw new Error("That address answered with too much data.");
    try { return JSON.parse(text); } catch { throw new Error("That address answered something that is not JSON."); }
  }
  throw new Error("That address redirected too many times.");
}

export async function resolveLnurl(input, amountSats) {
  const s = String(input || "").trim();
  let metaUrl = null;
  if (/^https?:\/\//i.test(s)) metaUrl = guardedClientUrl(s);
  else if (/^lnurl1[0-9a-z]+$/i.test(s)) {
    const decoded = bech32DecodePayloadText(s);
    metaUrl = decoded ? guardedClientUrl(decoded) : null;
  } else {
    const at = s.match(/^([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)$/);
    if (at) metaUrl = guardedClientUrl(`https://${at[2]}/.well-known/lnurlp/${encodeURIComponent(at[1])}`);
  }
  if (!metaUrl) throw new Error("Enter an LNURL, a Lightning address like name@domain, or an https LNURL URL.");
  const meta = await fetchJsonGuardedClient(metaUrl);
  if (!meta || meta.tag !== "payRequest" || typeof meta.callback !== "string") throw new Error("That endpoint does not offer LNURL-pay.");
  const cbUrl = guardedClientUrl(meta.callback);
  if (!cbUrl) throw new Error("That endpoint gave an unsafe callback address.");
  const sats = Math.floor(Number(amountSats) || 0);
  if (!(sats > 0)) throw new Error("Enter the amount to send first.");
  const msat = sats * 1000;
  if (Number.isInteger(meta.minSendable) && msat < meta.minSendable) throw new Error("Amount is below this endpoint's minimum.");
  if (Number.isInteger(meta.maxSendable) && msat > meta.maxSendable) throw new Error("Amount is above this endpoint's maximum.");
  cbUrl.searchParams.set("amount", String(msat));
  const invData = await fetchJsonGuardedClient(cbUrl);
  const pr = typeof invData?.pr === "string" ? invData.pr : typeof invData?.invoice === "string" ? invData.invoice : "";
  if (!/^ln[A-Za-z0-9]{20,2000}$/.test(pr)) throw new Error("That endpoint answered without a valid invoice.");
  return pr;
}

export function isLightningAddress(input) {
  return /^[a-z0-9][a-z0-9._-]{2,29}@[a-z0-9.-]+$/i.test(String(input || "").trim());
}

export async function resolveLightningAddress(input, amountSats) {
  const m = String(input || "").trim().toLowerCase().match(/^([a-z0-9][a-z0-9._-]{2,29})@([a-z0-9.-]+)$/);
  if (!m) throw new Error("That is not a Lightning address.");
  if (m[2] !== "altradits.com" && m[2] !== location.hostname) throw new Error("Browser wallet Lightning addresses end in @altradits.com.");
  const metaRes = await fetch(`/.well-known/lnurlp/${encodeURIComponent(m[1])}`);
  const meta = await metaRes.json().catch(() => null);
  if (!metaRes.ok || !meta || meta.tag !== "payRequest" || !meta.callback) throw new Error("Lightning address not found.");
  const sats = Math.floor(Number(amountSats) || 0);
  if (!(sats > 0)) throw new Error("Enter the amount to send first.");
  const cb = new URL(meta.callback, location.href);
  cb.searchParams.set("amount", String(sats * 1000));
  const payRes = await fetch(cb.toString());
  const pay = await payRes.json().catch(() => null);
  if (!payRes.ok || !pay || !pay.pr) throw new Error((pay && pay.reason) || "Could not get an invoice for that address.");
  return pay.pr;
}

export function backupPasswordValid(password) {
  return String(password || "").length >= 10;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function validEmailClient(email) {
  const em = String(email || "").trim().toLowerCase();
  return em.length <= 254 && /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(em) ? em : null;
}

export async function saveEmailBackup(email, password) {
  const em = validEmailClient(email);
  if (!em) throw new Error("Enter a valid email address.");
  if (!backupPasswordValid(password)) throw new Error("Backup password must be at least 10 characters.");
  const words = await recoveryWords();
  const enc = await encryptWordsPin(words, String(password));
  const verifier = await sha256Hex(enc.salt + ":" + String(password));
  const res = await fetch("/api/email-backup/store", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: em, salt: enc.salt, iv: enc.iv, cipher: enc.cipher, verifier }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not save the backup.");
  try { store().setItem("ye-spark-email", em); } catch (e) {}
  return { email: em, pending: !!data.pending, emailed: data.emailed !== false };
}

export function savedEmail() {
  try { return store().getItem("ye-spark-email") || ""; } catch (e) { return ""; }
}

export async function recoverEmailBackup(email, password) {
  const em = validEmailClient(email);
  if (!em) throw new Error("Enter a valid email address.");
  const res = await fetch("/api/email-backup/fetch", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: em }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || "No backup found for that email."); if (data.code) err.code = data.code; throw err; }
  const words = await decryptWordsPin({ salt: data.salt, iv: data.iv, cipher: data.cipher }, String(password || ""));
  wordsCache = words;
  await initWallet(words);
  await persistWords(words);
  try { store().setItem("ye-spark-email", em); } catch (e) {}
  return words;
}

export async function emailBackupStatus(email) {
  const em = validEmailClient(email);
  if (!em) throw new Error("Enter a valid email address.");
  const res = await fetch("/api/email-backup/status", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: em }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || "Could not check the backup."); if (data.code) err.code = data.code; throw err; }
  return data;
}

export async function resendEmailBackup(email) {
  const em = validEmailClient(email);
  if (!em) throw new Error("Enter a valid email address.");
  const res = await fetch("/api/email-backup/resend", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: em }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || "Could not resend the confirmation email."); if (data.code) err.code = data.code; throw err; }
  return data;
}

export async function qrSvg(text) {
  const mod = await import("./qr-encoder.js");
  return mod.createQrSvg(String(text));
}

// Internals for tests (storage crypto roundtrip without a wallet).
export const _test = {
  encryptWords, decryptWords, validWordsInput, lightningFeeCap, isSparkAddress, isLightningAddress, encryptWordsPin, decryptWordsPin, pinValid, backupPasswordValid, receiveStatusFrom,
  setWallet(w) { wallet = w; },
  setBalanceTimeoutMs(ms) { balanceTimeoutMs = ms; },
  clearBalanceCache() { try { store().removeItem("ye-spark-balance"); } catch {} },
  clearPending() { sparkAmounts.clear(); lnPreviews.clear(); withdrawQuotes.clear(); },
};

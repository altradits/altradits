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

function satsNumber(v) {
  if (v === undefined || v === null) return 0;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "object") {
    for (const k of ["amount", "amount_sat", "amountSat", "sats", "value"]) {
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

export async function createInvoice(amountSats) {
  const req = await wallet.createLightningInvoice({
    amountSats: Number(amountSats),
    expirySeconds: 3600,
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
  return Math.max(2, Math.ceil(amt / 100));
}

export async function previewLightning(invoice, amountSats) {
  let transferId;
  try {
    const sdk = await loadSdk();
    transferId = sdk.generateTransferId();
  } catch (e) {
    transferId = crypto.randomUUID();
  }
  const amt = Math.floor(Number(amountSats) || 0);
  if (!(amt > 0)) throw new Error("This invoice has no amount. Pay it from a wallet that can set the amount.");
  const feeSat = lightningFeeCap(amt);
  lnPreviews.set(invoice, { amountSats: amt, feeSat, transferId });
  return { amount_sat: amt, fee_sat: feeSat };
}

export async function payLightning(invoice) {
  const prev = lnPreviews.get(invoice);
  if (!prev) throw new Error("Review this payment again before confirming.");
  const res = await wallet.payLightningInvoice({
    invoice,
    maxFeeSats: prev.feeSat,
    amountSatsToSend: prev.amountSats,
    transferId: prev.transferId,
  });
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
    const dir = String(t.direction || "").toUpperCase();
    let kind = "RECV";
    if (/EXIT|WITHDRAW|COOP|LEAVESSWAP/.test(typeStr)) kind = "EXIT";
    else if (/OUTGOING|SEND|PAY/.test(dir) || /OUTGOING|SEND|PAY/.test(typeStr)) kind = "SEND";
    else if (/DEPOSIT/.test(typeStr)) kind = "DEPOSIT";
    const rawAmt = Math.abs(satsNumber(t.totalAmount ?? t.amount ?? t.value ?? t.amountSat ?? t.sats));
    const tsRaw = t.createdAt || t.userRequest?.createdAt || "";
    const ts = tsRaw ? Math.floor(Date.parse(tsRaw) / 1000) : 0;
    return {
      id: String(t.id || ""),
      kind,
      status: "COMPLETE",
      amount_sat: kind === "SEND" || kind === "EXIT" ? -rawAmt : rawAmt,
      fee_sat: satsNumber(t.fee ?? t.fees ?? t.userRequest?.fee),
      created_at_unix: Number.isFinite(ts) ? ts : 0,
      note: "",
      counterparty: "",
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
  encryptWords, decryptWords, validWordsInput, lightningFeeCap, isSparkAddress, isLightningAddress, encryptWordsPin, decryptWordsPin, pinValid, backupPasswordValid,
  setWallet(w) { wallet = w; },
  setBalanceTimeoutMs(ms) { balanceTimeoutMs = ms; },
  clearBalanceCache() { try { store().removeItem("ye-spark-balance"); } catch {} },
  clearPending() { sparkAmounts.clear(); lnPreviews.clear(); withdrawQuotes.clear(); },
};

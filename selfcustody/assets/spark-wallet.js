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
  if (!sdkPromise) sdkPromise = import("./spark-sdk.js");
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
  if (typeof v === "object" && "amount" in v) return satsNumber(v.amount);
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function balanceSats() {
  const bal = await wallet.getBalance();
  return satsNumber(bal.satsBalance && bal.satsBalance.available !== undefined ? bal.satsBalance.available : bal.balance);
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
  const res = await wallet.getTransfers(50, 0);
  const list = (res && res.transfers) || [];
  return list.map((t) => {
    const dir = String(t.direction || t.type || "").toUpperCase();
    const typeStr = String(t.type || "").toUpperCase();
    let kind = "RECV";
    if (/EXIT|WITHDRAW|COOP/.test(typeStr)) kind = "EXIT";
    else if (/OUTGOING|SEND|PAY/.test(dir) || /OUTGOING|SEND|PAY/.test(typeStr)) kind = "SEND";
    else if (/DEPOSIT/.test(typeStr)) kind = "DEPOSIT";
    const ts = t.createdAt ? Math.floor(Date.parse(t.createdAt) / 1000) : 0;
    return {
      id: String(t.id || ""),
      kind,
      status: "COMPLETE",
      amount_sat: satsNumber(t.totalAmount),
      fee_sat: satsNumber(t.fee),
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

export async function qrSvg(text) {
  const mod = await import("./qr-encoder.js");
  return mod.createQrSvg(String(text));
}

// Internals for tests (storage crypto roundtrip without a wallet).
export const _test = {
  encryptWords, decryptWords, validWordsInput, lightningFeeCap, isSparkAddress, isLightningAddress,
  setWallet(w) { wallet = w; },
  clearPending() { sparkAmounts.clear(); lnPreviews.clear(); withdrawQuotes.clear(); },
};

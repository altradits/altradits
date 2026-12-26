// Lightning addresses for browser Spark wallets: name@altradits.com.
//
// Registration binds a name to the wallet's Spark identity pubkey. Anyone
// can then resolve /.well-known/lnurlp/<name> and mint a Lightning invoice
// for that pubkey through the callback below. Invoices are created with
// Spark delegated receive: this server's attestor wallet signs the receive
// request, but the payment credits leaves owned by the registered pubkey.
// The attestor mnemonic (MINTER_FILE, 0600) cannot spend user funds; it
// only attests receives. See docs/lightning-address.md.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ADDR_FILE = String(process.env.LIGHTNING_ADDR_FILE || path.join(os.homedir(), ".altradits-lightning-addresses.json"));
const MINTER_FILE = String(process.env.SPARK_MINTER_FILE || path.join(os.homedir(), ".altradits-spark-minter.json"));
const DOMAIN = "altradits.com";
const MIN_MSAT = 1000;
const MAX_MSAT = 25_000_000_000; // 25,000,000 sats
const RESERVED = new Set(["api", "admin", "support", "help", "www", "mail", "relay", "bridge", "yebente", "altradits", "lnaddr", "well-known", "contact", "noreply", "postmaster", "abuse", "security", "root", "webmaster"]);

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

export function validName(raw) {
  const name = String(raw || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(name)) return null;
  if (RESERVED.has(name)) return null;
  return name;
}

export function validPubkey(raw) {
  const pubkey = String(raw || "").trim().toLowerCase();
  if (!/^(02|03)[0-9a-f]{64}$/.test(pubkey)) return null;
  return pubkey;
}

function loadStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(ADDR_FILE, "utf8"));
    if (parsed && typeof parsed === "object" && parsed.names && typeof parsed.names === "object") return parsed;
  } catch { /* first run */ }
  return { names: {} };
}

function saveStore(store) {
  fs.mkdirSync(path.dirname(ADDR_FILE), { recursive: true });
  const tmp = `${ADDR_FILE}.tmp${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(store) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, ADDR_FILE);
  fs.chmodSync(ADDR_FILE, 0o600);
}

export function lookupName(raw) {
  const name = validName(raw);
  if (!name) return null;
  const rec = loadStore().names[name];
  return rec && typeof rec.pubkey === "string" ? rec.pubkey : null;
}

export function registerName(rawName, rawPubkey) {
  const name = validName(rawName);
  if (!name) throw httpError(400, "Names are 3 to 30 characters: letters, numbers, dot, underscore or hyphen.");
  const pubkey = validPubkey(rawPubkey);
  if (!pubkey) throw httpError(400, "That wallet key is not a Spark identity key.");
  const store = loadStore();
  const existing = store.names[name];
  if (existing) {
    if (existing.pubkey === pubkey) return { name, address: `${name}@${DOMAIN}`, pubkey, created: false };
    throw httpError(409, "That name is already taken.");
  }
  store.names[name] = { pubkey, createdAt: new Date().toISOString() };
  saveStore(store);
  return { name, address: `${name}@${DOMAIN}`, pubkey, created: true };
}

// Small in-memory per-key limiter (registration and invoice minting).
const buckets = new Map();
export function rateOk(key, max, windowMs) {
  const now = Date.now();
  const hit = buckets.get(key);
  if (!hit || now - hit.start >= windowMs) {
    buckets.set(key, { start: now, count: 1 });
    return true;
  }
  hit.count += 1;
  return hit.count <= max;
}

let minterWalletInstance = null;
let minterPromise = null;

async function loadMinterWallet() {
  const { SparkWallet } = await import("@buildonspark/spark-sdk");
  let stored = null;
  try { stored = JSON.parse(fs.readFileSync(MINTER_FILE, "utf8")); } catch { stored = null; }
  if (stored && typeof stored.mnemonic === "string" && stored.mnemonic.trim()) {
    const result = await SparkWallet.getOrCreateWallet({
      mnemonicOrSeed: stored.mnemonic,
      options: { network: "MAINNET", tokenOptimizationOptions: { enabled: false } },
    });
    return result.wallet;
  }
  const created = await SparkWallet.initialize({ options: { network: "MAINNET", tokenOptimizationOptions: { enabled: false } } });
  if (!created.mnemonic) throw new Error("Spark minter did not return recovery words.");
  fs.mkdirSync(path.dirname(MINTER_FILE), { recursive: true });
  const tmp = `${MINTER_FILE}.tmp${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ mnemonic: created.mnemonic, createdAt: new Date().toISOString() }) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, MINTER_FILE);
  fs.chmodSync(MINTER_FILE, 0o600);
  return created.wallet;
}

export async function mintOrderInvoiceFor(name, amountSats, memo) {
  const pubkey = lookupName(name);
  if (!pubkey) throw httpError(404, "Lightning address not found.");
  if (!minterWalletInstance) {
    if (!minterPromise) minterPromise = loadMinterWallet();
    minterWalletInstance = await minterPromise;
  }
  const req = await minterWalletInstance.createLightningInvoice({
    amountSats: Number(amountSats),
    expirySeconds: 3600,
    receiverIdentityPubkey: pubkey,
    memo: String(memo || `${name}@${DOMAIN}`).slice(0, 80),
  });
  return {
    id: String(req?.id || req?.invoice?.paymentHash || ""),
    pr: String(req?.invoice?.encodedInvoice || ""),
    paymentHash: String(req?.invoice?.paymentHash || ""),
  };
}

export async function mintInvoiceFor(name, amountSats) {
  const res = await mintOrderInvoiceFor(name, amountSats, `${name}@${DOMAIN}`);
  return res.pr;
}

export async function invoiceStatusFor(invoiceId) {
  if (!invoiceId) return "unknown";
  try {
    if (!minterWalletInstance) {
      if (!minterPromise) minterPromise = loadMinterWallet();
      minterWalletInstance = await minterPromise;
    }
    if (!minterWalletInstance || typeof minterWalletInstance.getLightningReceiveRequest !== "function") return "unknown";
    const raw = await minterWalletInstance.getLightningReceiveRequest(String(invoiceId));
    const st = String(raw?.status || raw?.receiveRequest?.status || raw?.lightningReceiveRequest?.status || "").toUpperCase();
    if (/FAIL|EXPIRED|CANCEL/.test(st)) return "failed";
    if (/COMPLETE|PAID|SUCCEEDED|SETTLED|SUCCESS/.test(st)) return "paid";
    return st ? "pending" : "unknown";
  } catch {
    return "unknown";
  }
}

function sendJson(res, status, obj, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(obj));
}

function clientIp(req) {
  return String(req.socket?.remoteAddress || "unknown");
}

async function readJsonBody(req, limit = 8192) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw httpError(413, "That request is too large.");
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function callbackBase(req) {
  const host = String(req.headers.host || DOMAIN).toLowerCase();
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(host)) return `https://${DOMAIN}`;
  const scheme = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ? "http" : "https";
  return `${scheme}://${host}`;
}

export async function handleLightningAddress(req, res, url) {
  const cors = { "Access-Control-Allow-Origin": "*" };
  try {
    if (url.pathname === "/api/lnaddr/register") {
      if (req.method !== "POST") { sendJson(res, 405, { error: "Method not allowed" }); return; }
      if (!rateOk(`reg:${clientIp(req)}`, 10, 60_000)) { sendJson(res, 429, { error: "Too many tries. Wait a minute and try again." }); return; }
      const body = await readJsonBody(req);
      const checkedName = validName(body.name);
      if (checkedName) {
        try {
          const yw = await import("./ywallet.js");
          if (yw.walletsOn && yw.walletsOn() && (await yw.walletByHandle(checkedName))) {
            throw httpError(409, "That name is already taken.");
          }
        } catch (e) {
          if (e && e.status) throw e;
          // Fail closed: while the custodial check is down, a Spark claim
          // could shadow a custodial name. Refuse; the user retries.
          throw httpError(503, "Name check unavailable. Try again.");
        }
      }
      const result = registerName(body.name, body.pubkey);
      sendJson(res, 200, result);
      return true;
    }
    const meta = url.pathname.match(/^\/.well-known\/lnurlp\/([^/]+)$/);
    if (meta && req.method === "GET") {
      const name = validName(decodeURIComponent(meta[1]));
      const pubkey = name ? lookupName(name) : null;
      // Not a Spark name: fall through so the custodial (and kTown) LNURL
      // handlers further down server.mjs keep resolving their addresses.
      if (!pubkey) return false;
      sendJson(res, 200, {
        tag: "payRequest",
        callback: `${callbackBase(req)}/api/lnaddr/callback?name=${encodeURIComponent(name)}`,
        minSendable: MIN_MSAT,
        maxSendable: MAX_MSAT,
        metadata: JSON.stringify([["text/plain", `Pay ${name}@${DOMAIN} with Ye₿ente`]]),
      }, { ...cors, "Cache-Control": "public, max-age=60" });
      return true;
    }
    if (url.pathname === "/api/lnaddr/callback") {
      if (req.method !== "GET") { sendJson(res, 405, { status: "ERROR", reason: "Method not allowed" }, cors); return; }
      if (!rateOk(`cb:${clientIp(req)}`, 20, 60_000)) { sendJson(res, 429, { status: "ERROR", reason: "Too many requests. Wait a minute and try again." }, cors); return; }
      const name = validName(url.searchParams.get("name") || "");
      const amountMsat = Number(url.searchParams.get("amount") || "");
      if (!name) { sendJson(res, 400, { status: "ERROR", reason: "Bad Lightning address." }, cors); return; }
      if (!Number.isInteger(amountMsat) || amountMsat < MIN_MSAT || amountMsat > MAX_MSAT || amountMsat % 1000 !== 0) {
        sendJson(res, 400, { status: "ERROR", reason: "Amount must be a whole number of satoshis." }, cors);
        return;
      }
      const pr = await mintInvoiceFor(name, amountMsat / 1000);
      sendJson(res, 200, { pr, routes: [] }, cors);
      return true;
    }
    sendJson(res, 404, { status: "ERROR", reason: "Not found." }, cors);
    return true;
  } catch (e) {
    const status = e && Number.isInteger(e.status) ? e.status : 500;
    if (url.pathname === "/api/lnaddr/register") sendJson(res, status, { error: String(e.message || "Could not claim that address.") });
    else sendJson(res, status, { status: "ERROR", reason: String(e.message || "Lightning address error.") }, cors);
  }
}

export const _test = {
  setMinterWallet(w) { minterWalletInstance = w; },
  validName,
  validPubkey,
};

// Boltz reverse-swap client (Lightning -> on-chain) for the Your Keys
// Receive journey. Server-side only: the browser talks to the loopback
// bridge, the bridge talks to Boltz. Every outbound call goes through
// the guarded public fetch in lib/netsafe.js; the base URL is operator
// configuration (BOLTZ_API env), never visitor input.
//
// Destination law: the on-chain destination is fixed at creation time in
// direct-payment mode -- the daemon-derived boarding address plus a
// signature by the per-swap claim key over sha256(address) -- so Boltz
// pays the boarding address itself once the invoice settles. The bridge
// persists the preimage and key material before the create call and
// polls the swap status for lifecycle hygiene; no claim transaction is
// built by this code. Key material never leaves this module except
// into the bridge's 0600 state file.
import crypto from "node:crypto";
import { publicFetch } from "./netsafe.js";

export const BOLTZ_API = (process.env.BOLTZ_API || "https://api.boltz.exchange").replace(/\/+$/, "");
const TIMEOUT_MS = 8000;
const MAX_BYTES = 65536;

export class BoltzError extends Error {
  constructor(message) { super(message); this.name = "BoltzError"; }
}

export function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || BOLTZ_API).replace(/\/+$/, "");
}

// The injectable seam takes (url, opts) with method/headers/body/
// timeout/maxBytes; the default binds the guarded public fetch.
function defaultFetchImpl(url, opts) {
  return publicFetch(url, opts);
}

export function isValidBoltzInvoice(invoice) {
  return typeof invoice === "string" && /^ln[A-Za-z0-9]{20,2000}$/.test(invoice);
}
export function isPositiveInt(v) {
  return Number.isInteger(v) && v >= 1 && v <= Number.MAX_SAFE_INTEGER;
}

async function readJsonResponse(res, what) {
  let text = "";
  try { text = await res.text(); }
  catch { throw new BoltzError(`${what}: unreadable reply`); }
  try { return JSON.parse(text); }
  catch { throw new BoltzError(`${what}: reply is not JSON`); }
}

export async function getReverseLimits({ baseUrl, fetchImpl = defaultFetchImpl } = {}) {
  const base = normalizeBaseUrl(baseUrl);
  let res;
  try {
    res = await fetchImpl(`${base}/v2/swap/reverse`, { method: "GET", headers: { Accept: "application/json" }, timeout: TIMEOUT_MS, maxBytes: MAX_BYTES });
  } catch { throw new BoltzError("limits: no reply"); }
  if (!res || res.status < 200 || res.status >= 300) throw new BoltzError("limits: bad status");
  const data = await readJsonResponse(res, "limits");
  const pair = data?.BTC?.BTC;
  const minimal = pair?.limits?.minimal, maximal = pair?.limits?.maximal;
  const hash = pair?.hash;
  const percentage = pair?.fees?.percentage;
  const minerFees = pair?.fees?.minerFees;
  if (typeof hash !== "string" || !hash || !isPositiveInt(minimal) || !isPositiveInt(maximal) || minimal > maximal ||
      !(typeof percentage === "number" && percentage >= 0) ||
      !(minerFees && typeof minerFees.claim === "number" && minerFees.claim >= 0 && typeof minerFees.lockup === "number" && minerFees.lockup >= 0) ||
      !(typeof pair?.rate === "number" && pair.rate > 0)) {
    throw new BoltzError("limits: unexpected shape");
  }
  return { hash, rate: pair.rate, minimal, maximal, percentage, minerFees: { claim: minerFees.claim, lockup: minerFees.lockup } };
}

export async function createReverseSwap({ baseUrl, fetchImpl = defaultFetchImpl, invoiceAmountSat, claimPublicKeyHex, preimageHashHex, pairHash, destinationAddress, addressSignatureHex } = {}) {
  if (!isPositiveInt(invoiceAmountSat)) throw new BoltzError("create: bad amount");
  for (const [name, v] of [["claimPublicKey", claimPublicKeyHex], ["preimageHash", preimageHashHex], ["address", destinationAddress], ["addressSignature", addressSignatureHex]]) {
    if (typeof v !== "string" || !v) throw new BoltzError(`create: missing ${name}`);
  }
  const body = {
    invoiceAmount: invoiceAmountSat,
    from: "BTC",
    to: "BTC",
    claimPublicKey: String(claimPublicKeyHex).toLowerCase(),
    preimageHash: String(preimageHashHex).toLowerCase(),
    ...(typeof pairHash === "string" && pairHash ? { pairHash } : {}),
    address: destinationAddress,
    addressSignature: String(addressSignatureHex).toLowerCase(),
  };
  const base = normalizeBaseUrl(baseUrl);
  let res;
  try {
    res = await fetchImpl(`${base}/v2/swap/reverse`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body), timeout: TIMEOUT_MS, maxBytes: MAX_BYTES });
  } catch { throw new BoltzError("create: no reply"); }
  if (!res || res.status < 200 || res.status >= 300) throw new BoltzError("create: bad status");
  const data = await readJsonResponse(res, "create");
  const invoice = data?.invoice, id = data?.id;
  const onchainAmount = data?.onchainAmount ?? null;
  const timeoutBlockHeight = data?.timeoutBlockHeight ?? null;
  if (!isValidBoltzInvoice(invoice) || typeof id !== "string" || !id) throw new BoltzError("create: bad invoice shape");
  if (onchainAmount !== null && !isPositiveInt(onchainAmount)) throw new BoltzError("create: bad onchainAmount");
  if (timeoutBlockHeight !== null && !isPositiveInt(timeoutBlockHeight)) throw new BoltzError("create: bad timeoutBlockHeight");
  return { id, invoice, onchainAmount, timeoutBlockHeight };
}

export async function getSwapStatus({ baseUrl, fetchImpl = defaultFetchImpl, id } = {}) {
  if (typeof id !== "string" || !id) throw new BoltzError("status: missing id");
  const base = normalizeBaseUrl(baseUrl);
  let res;
  try {
    res = await fetchImpl(`${base}/v2/swap/${encodeURIComponent(id)}`, { method: "GET", headers: { Accept: "application/json" }, timeout: TIMEOUT_MS, maxBytes: MAX_BYTES });
  } catch { throw new BoltzError("status: no reply"); }
  if (!res || res.status < 200 || res.status >= 300) throw new BoltzError("status: bad status");
  const data = await readJsonResponse(res, "status");
  if (typeof data?.status !== "string" || !data.status) throw new BoltzError("status: unexpected shape");
  return data.status;
}

const SECP256K1_P = BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f");
function makeKeypair() {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "secp256k1" });
  const jwk = privateKey.export({ format: "jwk" });
  const x = Buffer.from(jwk.x, "base64url");
  const y = Buffer.from(jwk.y, "base64url");
  const pubHex = `${(y[y.length - 1] & 1) ? "03" : "02"}${x.toString("hex").padStart(64, "0")}`;
  return { privHex: Buffer.from(jwk.d, "base64url").toString("hex"), pubHex };
}
function modPow(base, exp, mod) {
  let r = 1n, b = base % mod;
  while (exp > 0n) { if (exp & 1n) r = (r * b) % mod; b = (b * b) % mod; exp >>= 1n; }
  return r;
}
const SECP256K1_N = BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141");
const SECP256K1_G = [BigInt("0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"), BigInt("0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8")];
function modInt(a, m) { const r = a % m; return r >= 0n ? r : r + m; }
function pointAdd(p, q) {
  if (!p) return q;
  if (!q) return p;
  const [x1, y1] = p, [x2, y2] = q;
  let lam;
  if (x1 === x2) {
    if (modInt(y1 + y2, SECP256K1_P) === 0n) return null;
    lam = modInt(3n * x1 * x1 * modPow(2n * y1, SECP256K1_P - 2n, SECP256K1_P), SECP256K1_P);
  } else {
    lam = modInt((y2 - y1) * modPow(x2 - x1, SECP256K1_P - 2n, SECP256K1_P), SECP256K1_P);
  }
  const x3 = modInt(lam * lam - x1 - x2, SECP256K1_P);
  return [x3, modInt(lam * (x1 - x3) - y1, SECP256K1_P)];
}
function pointMul(k, point) {
  let result = null, addend = point, scalar = k;
  while (scalar > 0n) {
    if (scalar & 1n) result = pointAdd(result, addend);
    addend = pointAdd(addend, addend);
    scalar >>= 1n;
  }
  return result;
}
function liftX(x) {
  if (x >= SECP256K1_P) return null;
  const ySquared = modInt(x * x * x + 7n, SECP256K1_P);
  let y = modPow(ySquared, (SECP256K1_P + 1n) / 4n, SECP256K1_P);
  if (modInt(y * y, SECP256K1_P) !== ySquared) return null;
  if (y & 1n) y = SECP256K1_P - y;
  return [x, y];
}
function bytesToInt(b) { const h = Buffer.from(b).toString("hex"); return h ? BigInt("0x" + h) : 0n; }
function intToBytes32(v) { return Buffer.from(v.toString(16).padStart(64, "0"), "hex"); }
function taggedHash(tag, msg) {
  const tagHash = crypto.createHash("sha256").update(tag, "utf8").digest();
  return crypto.createHash("sha256").update(Buffer.concat([tagHash, tagHash, Buffer.from(msg)])).digest();
}
// BIP340 Schnorr over secp256k1: Boltz direct-payment mode binds the swap
// to the boarding address with a 64-byte Schnorr signature by the claim
// key over sha256(address), mirroring the official clients' signSchnorr.
export function schnorrSign(privKeyBytes, msgBytes) {
  const d0 = bytesToInt(privKeyBytes);
  if (d0 < 1n || d0 >= SECP256K1_N) throw new BoltzError("bad schnorr key");
  const msg = Buffer.from(msgBytes);
  if (msg.length !== 32) throw new BoltzError("bad schnorr message");
  const pub = pointMul(d0, SECP256K1_G);
  const d = (pub[1] & 1n) === 0n ? d0 : SECP256K1_N - d0;
  const px = intToBytes32(pub[0]);
  const auxHash = taggedHash("BIP0340/aux", crypto.randomBytes(32));
  const dBytes = intToBytes32(d);
  const t = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) t[i] = dBytes[i] ^ auxHash[i];
  const rand = modInt(bytesToInt(taggedHash("BIP0340/nonce", Buffer.concat([t, px, msg]))), SECP256K1_N);
  if (rand === 0n) throw new BoltzError("bad schnorr nonce");
  const rPoint = pointMul(rand, SECP256K1_G);
  const k = (rPoint[1] & 1n) === 0n ? rand : SECP256K1_N - rand;
  const rx = intToBytes32(rPoint[0]);
  const e = modInt(bytesToInt(taggedHash("BIP0340/challenge", Buffer.concat([rx, px, msg]))), SECP256K1_N);
  return Buffer.concat([rx, intToBytes32(modInt(k + e * d, SECP256K1_N))]);
}
export function schnorrVerify(pubKeyHex, msgBytes, sigBytes) {
  try {
    const hex = String(pubKeyHex || "").toLowerCase();
    const xHex = hex.length === 66 && /^(02|03)/.test(hex) ? hex.slice(2) : hex;
    if (!/^[0-9a-f]{64}$/.test(xHex)) return false;
    const msg = Buffer.from(msgBytes);
    const sig = Buffer.from(sigBytes);
    if (msg.length !== 32 || sig.length !== 64) return false;
    const px = BigInt("0x" + xHex);
    const pub = liftX(px);
    if (!pub) return false;
    const r = bytesToInt(sig.subarray(0, 32));
    const s = bytesToInt(sig.subarray(32, 64));
    if (r >= SECP256K1_P || s >= SECP256K1_N) return false;
    const e = modInt(bytesToInt(taggedHash("BIP0340/challenge", Buffer.concat([sig.subarray(0, 32), intToBytes32(px), msg]))), SECP256K1_N);
    const rPoint = pointAdd(pointMul(s, SECP256K1_G), pointMul(SECP256K1_N - e, pub));
    if (!rPoint || (rPoint[1] & 1n)) return false;
    return rPoint[0] === r;
  } catch { return false; }
}
// Per-swap key material. The claim key signs sha256(destinationAddress)
// so the create call binds the swap to the daemon boarding address; the
// preimage hash commits the bridge to the claim secret. All secrets are
// returned for the bridge state file only -- never logged, never sent
// anywhere except the public halves and the signature.
export function generateReverseKeyMaterial(destinationAddress) {
  const preimage = crypto.randomBytes(32);
  const preimageHashHex = crypto.createHash("sha256").update(preimage).digest("hex");
  const claim = makeKeypair();
  const refund = makeKeypair();
  const digest = crypto.createHash("sha256").update(String(destinationAddress || ""), "utf8").digest();
  const addressSignatureHex = schnorrSign(Buffer.from(claim.privHex, "hex"), digest).toString("hex");
  return {
    preimageHex: preimage.toString("hex"),
    preimageHashHex,
    claimPublicKeyHex: claim.pubHex,
    claimPrivHex: claim.privHex,
    refundPrivHex: refund.privHex,
    addressSignatureHex,
  };
}

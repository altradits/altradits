// kTown: QR payments in sats that land in the merchant's M-Pesa.
//
// A merchant signs up with an M-Pesa number, prints one QR, and sticks it on
// the counter. A customer with any Lightning wallet scans it and pays in sats.
// kTown never holds money and is not a wallet: it is a thin LNURL-pay front
// for the merchant's Tando address (2547XXXXXXXX@bitcoin.co.ke). The sats go
// straight to Tando, Tando pays KES to the M-Pesa number for a 1% fee.
//
//   kt:<id>           merchant { id, phone, shop, mpesaName, verified, claimed, paidCount,
//                                currency, lang, pin: {salt, hash}, failedPins, lockedUntil,
//                                agreedTerms: {version, at}, createdAt,
//                                securedBy?, securedAt? (Stanley secured it after a visit),
//                                tillUntil?, tillMonths?, tillPaidSats? (till subscription, below)
//                                sessionsFrom? (ms: sessions issued before it are ended, set by a PIN reset) }
//   kt:phone:<254..>  merchant id
//   kt:blocked:<254..> { at, by } (Stanley blocked this number from registering)
//   kt:tx:<id>        list of entry ids (newest first); kte:<entryId> entry
//   kt:pay:<hash>     entry id (one record per payment hash)
//   kt:sub:<hash>     till subscription { merchantId, sats, kes, rate, at, paidAt }
//   ktowns            list of live merchant ids (takeovers and releases remove theirs)
//   kts:<sha256>      session { merchantId, exp, at }
//
// A history entry carries only the merchant's own payment facts: the amount,
// the shillings expected and received, which path priced it (KES, or the
// wallet's own sats), the rate, the payer's fee, the payment hash, the M-Pesa
// code and the time. Nothing about who paid is ever stored, because it is
// never asked for and never read.
//
// Switched on with KTOWN=on (off: registration, settings and LNURL all refuse).
//
// Tando's API (checked live with read-only GET, Nov 2026; documented at
// https://bitcoin.co.ke/send-money-to-kenya/docs/developer-api.html):
//   GET /.well-known/lnurlp/<254..> answers payRequest with LUD-21 currency
//   {code KES, minSendable 15, maxSendable 50000, multiplier in msat per KES}.
//   GET <callback>?amount=<KES>&currency=KES returns an invoice that delivers
//   exactly that many shillings (the payer covers the 1% on top); without the
//   currency parameter the amount is millisats, the invoice matches it exactly,
//   and the fee comes out of the delivered shillings, floored to whole KES.
//   Wallets without currency support (or built to the newer unmerged drafts)
//   always land on that second path, about 1% short of their own conversion.
//   GET /api/payment/<hash> answers {success, transaction: {status, isPaid,
//   paymentNetworkReceipt, payToAccount, merchantName, ...}}; a payment counts
//   as settled only when status is completed, isPaid is true and
//   paymentNetworkReceipt (the M-Pesa code) is present. merchantName is the
//   M-Pesa registered name of the recipient.
import crypto from "node:crypto";
import net from "node:net";
import { getJSON, setJSON, pushId, listIds, getMany, acquireLock, deleteKeys, removeFromList } from "./store.js";
import { publicFetch } from "./netsafe.js";
import { oneLine, clean } from "./http.js";
import { switchOn } from "./ywallet.js";
import { encodeLnurl } from "./lnurl.js";
import { bolt11Msats, bolt11PaymentHash } from "./lightning.js";

export const ktownOn = () => switchOn("KTOWN");
// The merchant terms at /ktown/terms. Registration stores this version with
// the time it was agreed to. Approved by Stanley's lawyer; a change to the
// terms gets a new version here and on the page together.
export const KTOWN_TERMS_VERSION = "2026-11-06";
// The pilot help contact (a phone number or email Stanley sets in env),
// shown as plain text on the app and the pay page. Null when unset.
export const ktownHelp = () => clean(process.env.KTOWN_HELP || "", 120).replace(/\s+/g, " ").trim() || null;
const TANDO = "bitcoin.co.ke";
export const TANDO_FEE_PCT = 1;
const UNREACHABLE = "The payout service isn't reachable right now. Try again in a minute.";
const NOT_MPESA = "That number isn't set up for M-Pesa delivery.";

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const now = () => new Date().toISOString();
const newId = () => crypto.randomBytes(9).toString("base64url");
export const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

const HASH_RE = /^[0-9a-f]{64}$/i;
export const CURRENCIES = ["KES", "USD", "EUR", "UGX", "TZS"];
export const LANGS = ["en", "sw"];

let tandoFetch = (u, o) => publicFetch(u, o);
export const setKtownFetcher = (f) => { tandoFetch = f || ((u, o) => publicFetch(u, o)); }; // tests

// ---- phone numbers: 07.., +254 7.., 2547.. all become 254 plus 9 digits.
// Only Safaricom ranges resolve at Tando (7xx, 11x, 14x), like lib/rails.js.
export function normalizePhone(input) {
  const bad = "Enter an M-Pesa number, like 07XX XXX XXX.";
  let d = String(input || "").replace(/\D/g, "");
  if (d.startsWith("254")) d = d.slice(3);
  d = d.replace(/^0+/, "");
  if (d.length !== 9 || !(d.startsWith("7") || d.startsWith("11") || d.startsWith("14"))) throw err(bad);
  return `254${d}`;
}

const cleanName = (v, what) => {
  const name = oneLine(v, 60);
  if (!name) throw err(`${what} is needed.`);
  return name;
};

// A seller-owned Lightning address (sats-direct settlement): user@host,
// host lowercased. Resolution and limits are checked live at use time.
const LNADDR_RE = /^([a-z0-9._+-]+)@([a-z0-9.-]+\.[a-z]{2,})$/;
export function normalizeLnaddr(input) {
  const m = LNADDR_RE.exec(String(input || "").trim().toLowerCase());
  if (!m) throw err("Enter your Lightning address, like you@blink.sv.");
  return { user: m[1], domain: m[2] };
}

// A new PIN: 6 digits, and not one anyone would try first.
const EASY_PINS = new Set(["112233", "159753", "147258", "102030", "123321", "098765", "135790", "246810", "142536", "010203"]);
function choosePin(pin) {
  pin = String(pin || "");
  if (!/^\d{6}$/.test(pin)) throw err("Choose a 6-digit PIN.");
  const d = [...pin].map(Number), steps = d.slice(1).map((x, i) => x - d[i]);
  if (new Set(d).size <= 2 || steps.every((x) => x === 1) || steps.every((x) => x === -1) || /^(\d\d)\1\1$/.test(pin) || /^(\d{3})\1$/.test(pin) || EASY_PINS.has(pin))
    throw err("That PIN is easy to guess. Choose 6 digits that aren't a pattern.");
  return pin;
}
function pinHash(pin, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(String(pin), salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex") };
}
const pinOk = (m, pin) => {
  if (!/^\d{6}$/.test(String(pin || "")) || !m.pin?.salt) return false;
  const { hash } = pinHash(pin, m.pin.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(m.pin.hash, "hex"));
};

// ---- sessions: one token per shop phone, good for a year. The session is the
// merchant's identity: whoever holds it may change that merchant's settings.
const SESSION_MS = 365 * 864e5;
async function issueSession(merchantId) {
  const token = crypto.randomBytes(24).toString("base64url");
  await setJSON(`kts:${sha(token)}`, { merchantId, exp: Date.now() + SESSION_MS, at: Date.now() });
  return token;
}
export async function merchantForToken(token) {
  if (!token || token.length < 20) return null;
  const ses = await getJSON(`kts:${sha(token)}`);
  if (!ses || ses.exp < Date.now()) return null;
  const m = await getJSON(`kt:${ses.merchantId}`);
  // Its merchant is gone (taken over), or Stanley reset the PIN after this
  // session was issued: the session ends.
  if (!m || (m.sessionsFrom && !((ses.at || 0) >= m.sessionsFrom))) {
    await deleteKeys([`kts:${sha(token)}`]);
    return null;
  }
  return m;
}
// Ends one session (the app signs out): the token stops working at once.
export async function lockSession(token) {
  if (token && token.length >= 20) await deleteKeys([`kts:${sha(token)}`]);
}

// What the merchant's app may see: no phone number, no hashes, no counters.
export function publicMerchant(m, site) {
  const host = String(site || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return {
    id: m.id, shop: m.shop, mpesaName: m.mpesaName, verified: Boolean(m.verified), claimed: Boolean(m.claimed),
    currency: m.currency, lang: m.lang,
    settle: m.settle === "sats" ? "sats" : "mpesa",
    lnaddr: typeof m.lnaddr === "string" ? m.lnaddr : "",
    payUrl: `${site}/k/${m.id}`,
    lnurl: encodeLnurl(`${site}/.well-known/lnurlp/k-${m.id}`),
    address: `k-${m.id}@${host}`,
    till: tillStatus(m),
  };
}

// ---- registration and login
// No ID is ever asked: phone plus PIN, nothing else.
export async function registerMerchant({ phone, shop, mpesaName, pin, agree, lang, settle, lnaddr, ref, utm_source, utm_medium, utm_campaign }) {
  if (!ktownOn()) throw err("kTown isn't open yet.", 501);
  // An app copy from before the terms sends no agree at all: tell it to reload.
  if (agree === undefined) throw err("kTown has new terms. Close and reopen the app, then tick 'I agree'.", 400);
  if (agree !== true) throw err("Tick 'I agree' to the terms first.", 400);
  const full = normalizePhone(phone);
  if (await getJSON(`kt:blocked:${full}`)) throw err("This number is blocked from kTown.", 403);
  const cleanShop = cleanName(shop, "The shop name");
  // Signup asks only what it needs: name, phone, PIN. The M-Pesa name can
  // arrive later in Settings; verification and claiming wait for it.
  const cleanMpesa = oneLine(mpesaName, 60);
  choosePin(pin);
  // One sign-up per number at a time: two taps racing each other must not
  // both pass the check below and leave an orphaned merchant behind. The
  // loser waits for the winner, then hears the number is taken.
  let release = null;
  for (let i = 0; i < 40 && !release; i++) {
    release = await acquireLock(`kt:reg:${full}`, 60);
    if (!release) await new Promise((r) => setTimeout(r, 50));
  }
  if (!release) throw err("Many people are joining right now. Try again in a minute.", 503);
  try {
    // Re-checked inside the lock: a block landing mid-sign-up stops this registration too.
    if (await getJSON(`kt:blocked:${full}`)) throw err("This number is blocked from kTown.", 403);
    const taken = await getJSON(`kt:phone:${full}`);
    let replacing = false;
    if (taken) {
      const old = await getJSON(`kt:${taken}`);
      if (old && !takeoverEligible(old)) throw err("That number is already registered. Log in on the shop phone.", 409);
      // Takeover: a stale squat with no paid receipt gives way. The old record
      // goes (its sessions and QR end with it); its payment entries stay, kept.
      if (old) {
        replacing = true;
        await deleteKeys([`kt:${old.id}`]);
        await removeFromList("ktowns", [old.id]);
        await logNumber(`takeover ${full}`, "re-registered, replacing a stale unclaimed record");
      }
    }
    // The pilot cap: a takeover replaces its record, so only a new number counts.
    // Checked again once the record is in (below): two strangers signing up in
    // the same second both pass this check, and the recount stops the overshoot.
    if (!replacing && (await merchantCount()) >= maxMerchants()) {
      throw err("kTown is full for now.", 503);
    }
    // A sats-settling shop proves its Lightning address answers before it
    // is stored; anything else stays M-Pesa settlement (the default).
    const cleanSettle = settle === "sats" ? "sats" : "mpesa";
    let cleanLnaddr = "";
    if (cleanSettle === "sats") {
      const { user, domain } = normalizeLnaddr(lnaddr);
      await addressQuote(`${user}@${domain}`, { fresh: true });
      cleanLnaddr = `${user}@${domain}`;
    }
    // Activation proves the number works: its Tando address must answer with KES terms.
    await tandoQuote(full, { fresh: true });
    const id = newId();
    // Where the shop came from (#459): the post's ?ref= and utm tags, kept for
    // the pipeline. First-party only, capped, never shown back to the shop.
    const source = {};
    for (const [k, v] of [["ref", ref], ["utm_source", utm_source], ["utm_medium", utm_medium], ["utm_campaign", utm_campaign]]) {
      const s = clean(v, 64).replace(/\s+/g, " ").trim();
      if (s) source[k] = s;
    }
    const m = { id, phone: full, shop: cleanShop, mpesaName: cleanMpesa, verified: false, claimed: false, paidCount: 0, settle: cleanSettle, lnaddr: cleanLnaddr,
      currency: "KES", lang: LANGS.includes(String(lang || "").toLowerCase()) ? String(lang).toLowerCase() : "en", pin: pinHash(pin), failedPins: 0, lockedUntil: null,
      agreedTerms: { version: KTOWN_TERMS_VERSION, at: now() }, createdAt: now(), ...(Object.keys(source).length ? { source } : {}) };
    await setJSON(`kt:${id}`, m);
    await setJSON(`kt:phone:${full}`, id);
    await pushId("ktowns", id);
    const over = (await merchantCount()) > maxMerchants();
    if (!replacing && over) {
      // Over the cap after a race: this sign-up gives its place back.
      await deleteKeys([`kt:${id}`, `kt:phone:${full}`]);
      await removeFromList("ktowns", [id]);
      throw err("kTown is full for now.", 503);
    }
    return { merchant: m, session: await issueSession(id) };
  } finally {
    await release();
  }
}

// A registration may be taken over by a new sign-up for the same number when
// it never proved itself (unclaimed), is older than 48 hours, and has no paid
// receipt: a squat, or an abandoned try. Anything liveness shows (a claim, or
// money that landed) holds the number. Why this shape: docs/ktown.md.
const TAKEOVER_MS = 48 * 3600e3;
function takeoverEligible(m) {
  if (!m || m.claimed) return false;
  if (!(Date.now() - Date.parse(m.createdAt || 0) > TAKEOVER_MS)) return false;
  return (m.paidCount || 0) === 0;
}

// Every takeover, block and release lands in the Security watch (admin,
// Security view), where the number sits so Stanley can act on it.
async function logNumber(where, detail) {
  try {
    const { recordAttack } = await import("./attacks.js");
    await recordAttack("ktown_number", { where: `kTown ${where}`, detail });
  } catch { /* recording must never break the request it describes */ }
}

// The pilot cap: how many shops may register. KTOWN_MAX_MERCHANTS, 10 when
// unset or senseless. Only live merchants count (takeovers and releases
// remove theirs from the list), and health names only whether it is full.
export function maxMerchants() {
  const n = Number.parseInt(String(process.env.KTOWN_MAX_MERCHANTS || ""), 10);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, 100000) : 10;
}
// Records left from the removed artist face (face "studio") stay in the
// store but never count against the shop cap. The admin list still shows
// them, so Stanley can delete them from the dashboard (archived first).
export async function merchantCount() {
  const all = await getMany("kt", await listIds("ktowns", maxMerchants() + 51));
  return (all || []).filter((m) => m && m.face !== "studio").length;
}
export async function pilotFull() {
  return (await merchantCount()) >= maxMerchants();
}

// Stanley's list of signed-up shops (admin only): enough to find each shop on
// the street and print its poster. The phone shows only its last three digits.
export async function adminShops(site) {
  const shops = await getMany("kt", await listIds("ktowns", Math.max(maxMerchants(), 1) + 50));
  return shops
    .map((m) => ({ ...publicMerchant(m, site), phoneEnd: String(m.phone || "").slice(-3), paidCount: Number(m.paidCount) || 0, createdAt: m.createdAt || null,
      securedBy: m.securedBy || null, securedAt: m.securedAt || null }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// Stanley's squatter tools (admin-only routes in api/admin.js, which is the
// only caller). They work whether kTown is on or off, so he can prepare the
// pilot before it opens. Payment entries are never touched.
export async function blockPhone(phone) {
  const full = normalizePhone(phone);
  await setJSON(`kt:blocked:${full}`, { at: now(), by: "stanley" });
  await logNumber(`block ${full}`, "blocked from registering by Stanley");
  return full;
}
export async function unblockPhone(phone) {
  const full = normalizePhone(phone);
  if (!(await getJSON(`kt:blocked:${full}`))) throw err("That number isn't blocked.", 404);
  await deleteKeys([`kt:blocked:${full}`]);
  await logNumber(`unblock ${full}`, "unblocked by Stanley, may register again");
  return full;
}
// Releases a merchant record so its number can sign up again: the record,
// its sessions and its QR end (orphaned sessions die on next use); its
// payment entries stay in the store, kept, never deleted.
export async function releaseMerchantByPhone(phone) {
  const full = normalizePhone(phone);
  const id = await getJSON(`kt:phone:${full}`);
  const m = id && (await getJSON(`kt:${id}`));
  if (!m) throw err("No kTown merchant with that number.", 404);
  await deleteKeys([`kt:${m.id}`, `kt:phone:${full}`]);
  await removeFromList("ktowns", [m.id]);
  await logNumber(`release ${full}`, `released "${m.shop}" for re-registration by Stanley`);
  return { id: m.id, phone: full, shop: m.shop };
}

// Stanley deletes a shop from the dashboard. Nothing is lost: the shop's record
// is archived first (kt:archived:<id>, listed in ktarchived), and its payment
// entries stay where they are. Then the live record, its phone link and its
// place in the list go: its QR stops answering, its sessions die on next use,
// and the number may sign up again. The shop's exact name confirms it.
export async function deleteMerchant(id, confirmShop) {
  id = String(id || "");
  if (!ID_RE.test(id)) throw err("That shop isn't known.", 404);
  const m = await getJSON(`kt:${id}`);
  if (!m) throw err("That shop isn't known.", 404);
  if (String(confirmShop ?? "").trim() !== String(m.shop).trim()) throw err("Type the shop's name exactly to delete it.", 400);
  const { pin, ...kept } = m; // the PIN hash isn't needed once the shop is gone
  await setJSON(`kt:archived:${id}`, { ...kept, deletedAt: now(), deletedBy: "admin" });
  await pushId("ktarchived", id);
  await deleteKeys([`kt:${id}`, `kt:phone:${m.phone}`]);
  await removeFromList("ktowns", [id]);
  await logNumber(`delete ${m.phone}`, `"${m.shop}" deleted by Stanley; record archived, payments kept`);
  return { id, shop: m.shop, archived: true };
}

// Stanley secures a shop he visited (he prints its poster only then): it
// counts as claimed, so the 48-hour takeover can never take its number.
export async function secureMerchant(id) {
  id = String(id || "");
  if (!ID_RE.test(id)) throw err("That shop isn't known.", 404);
  const m = await getJSON(`kt:${id}`);
  if (!m) throw err("That shop isn't known.", 404);
  if (!m.securedAt) {
    m.claimed = true;
    m.securedBy = "admin";
    m.securedAt = now();
    await setJSON(`kt:${id}`, m);
    await logNumber(`secure ${m.phone}`, `"${m.shop}" secured by Stanley after a visit`);
  }
  return { id, claimed: true, securedBy: m.securedBy, securedAt: m.securedAt };
}

// A forgotten PIN: Stanley resets it. The shop keeps its id, so its posters
// keep working. A random temporary PIN replaces the old one (stored only as
// its hash, like registration), the lock clears, and every session of that
// shop ends. The PIN is returned once to the caller and never stored or
// logged in plain text; the merchant sets their own in Settings.
function tempPin() {
  for (;;) {
    const pin = String(crypto.randomInt(0, 1e6)).padStart(6, "0");
    try { return choosePin(pin); } catch { /* a pattern: draw again */ }
  }
}
export async function resetMerchantPin(id) {
  id = String(id || "");
  if (!ID_RE.test(id)) throw err("That shop isn't known.", 404);
  const m = await getJSON(`kt:${id}`);
  if (!m) throw err("That shop isn't known.", 404);
  const pin = tempPin();
  m.pin = pinHash(pin);
  m.failedPins = 0;
  m.lockedUntil = null;
  m.sessionsFrom = Date.now();
  await setJSON(`kt:${id}`, m);
  await logNumber(`pin reset ${m.phone}`, `PIN of "${m.shop}" reset by Stanley; its sessions ended`);
  return { id, shop: m.shop, pin };
}

const waitText = (until) => {
  const min = Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 60e3));
  return `${min} minutes`;
};
export async function loginMerchant({ phone, pin }) {
  if (!ktownOn()) throw err("kTown isn't open yet.", 501);
  const full = normalizePhone(phone);
  const id = await getJSON(`kt:phone:${full}`);
  const m = id && (await getJSON(`kt:${id}`));
  // Unknown numbers answer like a wrong PIN, after the same work, so the reply
  // does not say which numbers are registered.
  if (!m) { pinHash("000000", "0".repeat(32)); throw err("Wrong number or PIN.", 403); }
  if (m.lockedUntil && Date.parse(m.lockedUntil) > Date.now())
    throw err(`Too many wrong PINs. Try again in ${waitText(m.lockedUntil)}.`, 429);
  if (!pinOk(m, pin)) {
    m.failedPins = (m.failedPins || 0) + 1;
    if (m.failedPins >= 5) {
      m.lockedUntil = new Date(Date.now() + 15 * 60e3).toISOString();
      m.failedPins = 0;
      import("./attacks.js").then((a) => a.recordAttack("pin_guessing", { where: "kTown login", detail: "locked for 15 minutes" })).catch(() => {});
    }
    await setJSON(`kt:${m.id}`, m);
    const locked = m.lockedUntil && Date.parse(m.lockedUntil) > Date.now();
    throw err(locked ? "Wrong PIN. Try again in 15 minutes." : "Wrong number or PIN.", locked ? 429 : 403);
  }
  m.failedPins = 0; m.lockedUntil = null;
  await setJSON(`kt:${m.id}`, m);
  return { merchant: m, session: await issueSession(m.id) };
}

export async function updateSettings(m, patch) {
  if (!ktownOn()) throw err("kTown isn't open yet.", 501);
  const cur = await getJSON(`kt:${m.id}`);
  if (!cur) throw err("Sign in again.", 401);
  if (patch.shop !== undefined) cur.shop = cleanName(patch.shop, "The shop name");
  if (patch.mpesaName !== undefined) {
    const next = oneLine(patch.mpesaName, 60);
    if (next !== cur.mpesaName) { cur.mpesaName = next; cur.verified = false; } // a new name is checked by the next receipt
  }
  if (patch.settle !== undefined || patch.lnaddr !== undefined) {
    const want = patch.settle !== undefined ? patch.settle : cur.settle;
    if (want === "sats") {
      const { user, domain } = normalizeLnaddr(patch.lnaddr !== undefined ? patch.lnaddr : cur.lnaddr);
      await addressQuote(`${user}@${domain}`, { fresh: true });
      cur.settle = "sats"; cur.lnaddr = `${user}@${domain}`;
    } else {
      cur.settle = "mpesa";
      if (patch.lnaddr !== undefined) cur.lnaddr = "";
    }
  }
  if (patch.currency !== undefined) {
    const c = String(patch.currency || "").toUpperCase();
    if (!CURRENCIES.includes(c)) throw err("That currency isn't offered.");
    cur.currency = c;
  }
  if (patch.lang !== undefined) {
    const l = String(patch.lang || "").toLowerCase();
    if (!LANGS.includes(l)) throw err("That language isn't offered.");
    cur.lang = l;
  }
  await setJSON(`kt:${cur.id}`, cur);
  return cur;
}

// A signed-in shop phone sets a new PIN without the old one: holding the
// session is the ownership proof. A lost phone with a forgotten PIN needs
// Stanley (docs/ktown.md); kTown holds no money, so nothing is at risk meanwhile.
export async function changePin(m, pin) {
  if (!ktownOn()) throw err("kTown isn't open yet.", 501);
  const cur = await getJSON(`kt:${m.id}`);
  if (!cur) throw err("Sign in again.", 401);
  cur.pin = pinHash(choosePin(pin));
  cur.failedPins = 0; cur.lockedUntil = null;
  await setJSON(`kt:${cur.id}`, cur);
  return cur;
}

// ---- Tando: limits and rate (cached a minute), invoices, receipts.
// Every call goes through the public-address guard: https only, no redirects,
// public IPs only, 64 kB at most, JSON only.
async function tandoJson(url) {
  const r = await tandoFetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" }, maxBytes: 65536 })
    .catch(() => { throw err(UNREACHABLE, 502); });
  if (r.status >= 300 && r.status < 400) throw err(UNREACHABLE, 502);
  const type = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw err(UNREACHABLE, 502);
  const d = await r.json().catch(() => null);
  if (!d || typeof d !== "object" || Array.isArray(d)) throw err(UNREACHABLE, 502);
  return { status: r.status, ok: r.ok, body: d };
}

const quoteCache = new Map(); // phone -> { at, quote }
const QUOTE_TTL = 60e3;
export function clearQuoteCache() { quoteCache.clear(); } // tests
export async function tandoQuote(phone, { fresh = false } = {}) {
  const hit = quoteCache.get(phone);
  if (!fresh && hit && Date.now() - hit.at < QUOTE_TTL) return hit.quote;
  const { ok, body: pay } = await tandoJson(`https://${TANDO}/.well-known/lnurlp/${phone}`);
  if (!ok || pay.status === "ERROR") throw err(String(pay.reason || NOT_MPESA).slice(0, 200), 502);
  if (pay.tag !== "payRequest" || typeof pay.callback !== "string" || !pay.callback) throw err(UNREACHABLE, 502);
  let cb;
  try { cb = new URL(pay.callback); } catch { cb = null; }
  // The callback must stay on Tando: a reply pointing elsewhere is not followed.
  if (!cb || cb.protocol !== "https:" || cb.username || cb.password || cb.hostname.toLowerCase() !== TANDO) throw err(UNREACHABLE, 502);
  const c = pay.currency;
  const bad = () => { throw err(NOT_MPESA, 502); };
  if (!c || c.code !== "KES") bad(); // a claimed number points at a BTC wallet, not M-Pesa
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
  const quote = { callback: cb.href, minMsat: num(pay.minSendable), maxMsat: num(pay.maxSendable),
    kesMin: num(c.minSendable), kesMax: num(c.maxSendable), multiplier: num(c.multiplier) };
  if (![quote.minMsat, quote.maxMsat, quote.kesMin, quote.kesMax, quote.multiplier].every((n) => Number.isFinite(n) && n >= 0)
    || !(quote.multiplier > 0) || !(quote.maxMsat >= quote.minMsat) || !(quote.kesMax >= quote.kesMin)) bad();
  if (quoteCache.size > 500) quoteCache.clear();
  quoteCache.set(phone, { at: Date.now(), quote });
  return quote;
}

// Our LNURL-pay answer: the merchant's names, limits and rate.
// `verified` is an extra field wallets ignore; the pay page reads it to show
// whether the M-Pesa name is confirmed. Sats-settle sellers answer without
// the KES block: their wallets pay exact sats, nothing promises shillings.
export function payRequestJson(site, merchant, quote, apiBase = "/api/ktown") {
  const domain = String(site || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const out = {
    tag: "payRequest",
    callback: `${site}${apiBase}/lnurlp/${merchant.id}/cb`,
    minSendable: Math.floor(quote.minMsat),
    maxSendable: Math.floor(quote.maxMsat),
    metadata: JSON.stringify([["text/plain", `${merchant.mpesaName}\n${merchant.shop}`], ["text/identifier", `k-${merchant.id}@${domain}`]]),
    commentAllowed: 0,
    verified: Boolean(merchant.verified),
  };
  if (quote.kesMin !== undefined) {
    out.currency = { code: "KES", minSendable: Math.floor(quote.kesMin), maxSendable: Math.floor(quote.kesMax), multiplier: quote.multiplier };
  }
  return out;
}

const substitution = (detail, where = TANDO) => {
  import("./attacks.js").then((a) => a.recordAttack("invoice_substitution", { where, detail: String(detail).slice(0, 200) })).catch(() => {});
};

const urlHash = (u) => {
  const last = String(u || "").split("/").pop() || "";
  return HASH_RE.test(last) ? last.toLowerCase() : null;
};

// One invoice router: sellers on sats settle get an invoice from their own
// wallet (exact sats only, no KES promises); everyone else gets the Tando
// path. The work title rides along when the buyer picked one.
export async function invoiceFor(merchant, { amount, currency, work }) {
  if (merchant.settle === "sats" && merchant.lnaddr) {
    const mode = String(currency || "").trim().toUpperCase();
    if (mode === "KES") throw err("This seller takes sats. Send sats.", 400);
    const msats = Number(amount);
    if (!Number.isInteger(msats) || msats < 1) throw err("Send a whole number of sats.", 400);
    if (msats % 1000 !== 0) throw err("Send whole sats.", 400);
    return addressInvoice(merchant, { sats: msats / 1000, work });
  }
  return tandoInvoice(merchant, { amount, currency, work });
}

// An invoice for exactly the asked amount, from Tando's callback. In KES mode
// (a wallet that speaks LUD-21) the merchant receives exactly those shillings.
// In msat mode the invoice matches the millisats exactly and the merchant
// receives their KES value minus the 1%. Tando's reply is returned unchanged,
// so the sats go straight to Tando and on to M-Pesa.
//
// No grossing up anywhere: in KES mode Tando already delivers exactly, so
// asking for more would overcharge the payer; in msat mode LUD-06 requires
// the invoice to equal the millisats the wallet asked for, so the 1% cannot
// be added there either. What lands short is named honestly instead: the
// entry keeps which path priced it, and history shows quoted vs received.

// The payer's fee in KES, to two decimals: what the invoice is worth at the
// quoted rate minus what the merchant is owed. Never below zero: rate drift
// can only shrink the invoice's value, never bill the merchant.
export const kesFee = (msats, mult, kes) => Math.max(0, Math.round((msats / mult - kes) * 100) / 100);

const workTitle = (merchant, work) => {
  if (work === undefined || work === null || work === "") return null;
  const titles = Array.isArray(merchant.works) ? merchant.works.map((w) => w.title) : [];
  if (!titles.includes(work)) throw err("That work isn't on this seller's list.", 400);
  return work;
};

export async function tandoInvoice(merchant, { amount, currency, work }) {
  const workName = workTitle(merchant, work);
  const quote = await tandoQuote(merchant.phone, { fresh: true }); // the live rate, not a cached one
  const mode = String(currency || "").trim().toUpperCase();
  if (mode !== "" && mode !== "KES") throw err("Only KES amounts.", 400);
  const n = Number(amount);
  if (!Number.isInteger(n) || n < 1) throw err(mode === "KES" ? `Send between ${quote.kesMin} and ${quote.kesMax.toLocaleString("en-US")} KES.` : "Send a whole number of sats.", 400);
  let kesExpected, msatLo, msatHi;
  const cb = new URL(quote.callback);
  if (mode === "KES") {
    if (n < quote.kesMin || n > quote.kesMax) throw err(`Send between ${quote.kesMin} and ${quote.kesMax.toLocaleString("en-US")} KES.`, 400);
    cb.searchParams.set("amount", String(n));
    cb.searchParams.set("currency", "KES");
    kesExpected = n;
    // The invoice is the KES value in sats plus the 1% on top, at Tando's live
    // rate. The band allows the 1%, rounding up to whole sats, and the rate
    // moving in the seconds between our two calls.
    msatLo = Math.floor(n * quote.multiplier * 0.97);
    msatHi = Math.ceil(n * quote.multiplier * 1.05) + 1000;
  } else {
    if (n < quote.minMsat || n > quote.maxMsat) throw err(`Send between ${Math.ceil(quote.minMsat / 1000).toLocaleString("en-US")} and ${Math.floor(quote.maxMsat / 1000).toLocaleString("en-US")} sats.`, 400);
    cb.searchParams.set("amount", String(n));
    kesExpected = Math.floor((n / quote.multiplier) * (1 - TANDO_FEE_PCT / 100));
  }
  const { ok, body: inv } = await tandoJson(cb.href);
  if (!ok || inv.status === "ERROR") throw err(String(inv.reason || UNREACHABLE).slice(0, 200), 502);
  const pr = String(inv.pr || "").toLowerCase();
  const msats = bolt11Msats(pr);
  if (!pr || msats === null) { substitution(`unreadable invoice for ${mode === "KES" ? `${n} KES` : `${n} msat`}`); throw err(UNREACHABLE, 502); }
  if (mode === "KES") {
    // Tando echoes the priced shillings in `converted`: when present, it must be what we asked for.
    if (inv.converted != null && Number(inv.converted) !== n) {
      substitution(`asked ${n} KES, converted says ${inv.converted}`);
      throw err("The payout partner's invoice is for a different amount.", 502);
    }
    if (msats < msatLo || msats > msatHi) {
      substitution(`asked ${n} KES, invoice is ${msats} msat`);
      throw err("The payout partner's invoice is for a different amount.", 502);
    }
  } else if (msats !== n) {
    substitution(`asked ${n} msat, got ${msats}`);
    throw err("The payout partner's invoice is for a different amount.", 502);
  }
  const hash = bolt11PaymentHash(pr) || urlHash(inv.successAction?.url);
  if (!hash) throw err("The payout partner's invoice can't be tracked.", 502);
  // One record per payment hash: a repeated invoice reuses its first record.
  const seen = await getJSON(`kt:pay:${hash}`);
  const entry = (seen && (await getJSON(`kte:${seen}`))) || { id: newId(), merchantId: merchant.id, at: now(), status: "pending",
    hash, msats, sats: Math.round((msats / 1000) * 100) / 100, kesExpected,
    mode: mode === "KES" ? "kes" : "msat", mult: quote.multiplier, feeKes: kesFee(msats, quote.multiplier, kesExpected),
    ...(workName ? { work: workName } : {}),
    kesReceived: null, mpesaCode: null, merchantName: null, confirmedAt: null };
  if (!seen) {
    await setJSON(`kte:${entry.id}`, entry);
    await setJSON(`kt:pay:${hash}`, entry.id);
    await pushId(`kt:tx:${merchant.id}`, entry.id);
  }
  const out = { pr: inv.pr, routes: Array.isArray(inv.routes) ? inv.routes : [], paymentHash: entry.hash };
  const sa = inv.successAction;
  if (sa && typeof sa === "object" && typeof sa.url === "string" && sa.url.startsWith("https://") && sa.url.length <= 500)
    out.successAction = { tag: String(sa.tag || "url").slice(0, 20), description: String(sa.description || "").slice(0, 200), url: sa.url };
  return { invoice: out, entry };
}

// ---- seller-owned receive (N1): sats go straight to the seller's own
// Lightning address. Altradits never touches them: no conversion, no float,
// no custody at any step. Same callback rule as lib/lnaddr.js (plain https,
// no userinfo, never an IP literal, public host enforced at connect),
// sats amounts only, no KES mode.
const addrCache = new Map(); // address -> { at, quote }
export function clearAddressCache() { addrCache.clear(); } // tests
export async function addressQuote(lnaddr, { fresh = false } = {}) {
  const { user, domain } = normalizeLnaddr(lnaddr);
  const key = `${user}@${domain}`;
  const hit = addrCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < QUOTE_TTL) return hit.quote;
  const { ok, body: pay } = await tandoJson(`https://${domain}/.well-known/lnurlp/${encodeURIComponent(user)}`);
  if (!ok || pay.status === "ERROR") throw err("That Lightning address isn't answering.", 502);
  if (pay.tag !== "payRequest" || typeof pay.callback !== "string" || !pay.callback) throw err("That Lightning address isn't answering.", 502);
  let cb;
  try { cb = new URL(pay.callback); } catch { cb = null; }
  // The callback may name another host (real wallets do: WoS answers from
  // livingroomofsatoshi.com); it must still be plain https, without
  // userinfo, and never a bare IP literal. A hostile host is stopped at
  // connect time by the public-address guard. Same rule as lib/lnaddr.js.
  if (!cb || cb.protocol !== "https:" || cb.username || cb.password || !cb.hostname || net.isIP(cb.hostname.replace(/^\[|\]$/g, ""))) {
    throw err("That Lightning address isn't answering.", 502);
  }
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
  const quote = { callback: cb.href, minMsat: num(pay.minSendable), maxMsat: num(pay.maxSendable) };
  if (![quote.minMsat, quote.maxMsat].every((n) => Number.isFinite(n) && n >= 0) || !(quote.maxMsat >= quote.minMsat)) {
    throw err("That Lightning address isn't answering.", 502);
  }
  if (addrCache.size > 500) addrCache.clear();
  addrCache.set(key, { at: Date.now(), quote });
  return quote;
}

// An invoice from the seller's own wallet, for exactly the asked sats.
// LUD-06: the invoice must equal the millisats asked for, to the unit.
export async function addressInvoice(merchant, { sats, work }) {
  if (!merchant.lnaddr) throw err("This seller takes M-Pesa only.", 400);
  const workName = workTitle(merchant, work);
  const { domain } = normalizeLnaddr(merchant.lnaddr);
  const quote = await addressQuote(merchant.lnaddr, { fresh: true });
  const n = Number(sats);
  if (!Number.isInteger(n) || n < 1) throw err("Send a whole number of sats.", 400);
  const msats = n * 1000;
  if (msats < quote.minMsat || msats > quote.maxMsat) {
    throw err(`This address takes ${Math.ceil(quote.minMsat / 1000).toLocaleString("en-US")} to ${Math.floor(quote.maxMsat / 1000).toLocaleString("en-US")} sats.`, 400);
  }
  const cb = new URL(quote.callback);
  cb.searchParams.set("amount", String(msats));
  const { ok, body: inv } = await tandoJson(cb.href);
  if (!ok || inv.status === "ERROR") throw err("That Lightning address isn't answering.", 502);
  const pr = String(inv.pr || "").toLowerCase();
  if (!pr || bolt11Msats(pr) !== msats) {
    substitution(`asked ${msats} msat, got ${bolt11Msats(pr)}`, domain);
    throw err("The seller's invoice is for a different amount.", 502);
  }
  const hash = bolt11PaymentHash(pr) || urlHash(inv.successAction?.url);
  if (!hash) throw err("The seller's invoice can't be tracked.", 502);
  const seen = await getJSON(`kt:pay:${hash}`);
  const entry = (seen && (await getJSON(`kte:${seen}`))) || { id: newId(), merchantId: merchant.id, at: now(), status: "sent",
    hash, msats, sats: n, kesExpected: null, mode: "direct", mult: null, feeKes: 0,
    ...(workName ? { work: workName } : {}),
    address: merchant.lnaddr, kesReceived: null, mpesaCode: null, merchantName: null, confirmedAt: null };
  if (!seen) {
    await setJSON(`kte:${entry.id}`, entry);
    await setJSON(`kt:pay:${hash}`, entry.id);
    await pushId(`kt:tx:${merchant.id}`, entry.id);
  }
  const out = { pr: inv.pr, routes: Array.isArray(inv.routes) ? inv.routes : [], paymentHash: entry.hash };
  const sa = inv.successAction;
  if (sa && typeof sa === "object" && typeof sa.url === "string" && sa.url.startsWith("https://") && sa.url.length <= 500)
    out.successAction = { tag: String(sa.tag || "url").slice(0, 20), description: String(sa.description || "").slice(0, 200), url: sa.url };
  return { invoice: out, entry };
}

// ---- receipts: Tando's public payment status, polled by the pay page and the app.
export async function fetchReceipt(hash) {
  if (!HASH_RE.test(String(hash || ""))) throw err("That payment isn't known.", 404);
  const h = String(hash).toLowerCase();
  const r = await tandoFetch(`https://${TANDO}/api/payment/${h}`, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" }, maxBytes: 65536 })
    .catch(() => { throw err(UNREACHABLE, 502); });
  if (r.status === 404) return { found: false };
  if (r.status >= 300 && r.status < 400) throw err(UNREACHABLE, 502);
  const type = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw err(UNREACHABLE, 502);
  const d = await r.json().catch(() => null);
  const tx = d && typeof d === "object" && !Array.isArray(d) ? d.transaction : null;
  if (!r.ok || !tx || typeof tx !== "object") throw err(UNREACHABLE, 502);
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
  return {
    found: true,
    status: String(tx.status || "pending").slice(0, 20),
    isPaid: tx.isPaid === true,
    mpesaCode: typeof tx.paymentNetworkReceipt === "string" && tx.paymentNetworkReceipt ? tx.paymentNetworkReceipt.slice(0, 20) : null,
    merchantName: typeof tx.merchantName === "string" && tx.merchantName ? oneLine(tx.merchantName, 60) : null,
    kesReceived: num(tx.currencyAmountSent ?? tx.currencyAmount),
    payToAccount: typeof tx.payToAccount === "string" ? tx.payToAccount.slice(0, 20) : null,
    sats: num(tx.totalSatsAmount ?? tx.satsAmount),
  };
}

const sameName = (a, b) => String(a || "").toUpperCase().replace(/\s+/g, " ").trim()
  === String(b || "").toUpperCase().replace(/\s+/g, " ").trim();

// Confirms one payment, and only one of ours: hashes kTown never recorded are
// refused without asking Tando, so no stranger's payment can be looked up
// here. Flips our record when Tando says the shillings moved. The registered
// name is answered only when it matches the merchant, so a wrong guess learns
// nothing; a match also verifies the typed name and claims the number, and a
// rename unchecks the name but never the proven number.
export async function confirmPayment(hash) {
  const h = String(hash || "").toLowerCase();
  const entryId = await getJSON(`kt:pay:${h}`);
  const entry = entryId && (await getJSON(`kte:${entryId}`));
  if (!entryId || !entry) throw err("That payment isn't known.", 404);
  // Direct entries settle outside us: the receipt states what is known
  // (invoice handed to the payer, hash, address) and never claims more.
  // Terminal at once: nothing we poll can confirm it later.
  if (entry.mode === "direct") {
    return { status: "sent", paid: false, sent: true, kes: null, mpesaCode: null, merchantName: null,
      address: entry.address || null, work: entry.work || null,
      quoted: null, sats: entry.sats, feeKes: 0, mode: "direct" };
  }
  const merchant = await getJSON(`kt:${entry.merchantId}`);
  const rc = await fetchReceipt(h);
  const breakdown = { quoted: entry.kesExpected, sats: entry.sats, feeKes: entry.feeKes ?? null, mode: entry.mode ?? null };
  if (!rc.found) return { status: "unknown", paid: false, kes: null, mpesaCode: null, merchantName: null, ...breakdown };
  const settled = rc.status === "completed" && rc.isPaid && Boolean(rc.mpesaCode);
  const ours = Boolean(merchant && rc.payToAccount === merchant.phone);
  const nameMatch = Boolean(ours && rc.merchantName && sameName(rc.merchantName, merchant.mpesaName));
  if (ours) {
    let mChanged = false;
    if (nameMatch && !merchant.verified) { merchant.verified = true; mChanged = true; }
    if (nameMatch && !merchant.claimed) { merchant.claimed = true; mChanged = true; }
    if (settled && entry.status !== "completed") {
      entry.status = "completed";
      entry.kesReceived = rc.kesReceived;
      entry.mpesaCode = rc.mpesaCode;
      entry.merchantName = nameMatch ? rc.merchantName : null;
      entry.confirmedAt = now();
      await setJSON(`kte:${entry.id}`, entry);
      merchant.paidCount = (merchant.paidCount || 0) + 1; mChanged = true;
    } else if (rc.status === "failed" && entry.status === "pending") {
      entry.status = "failed";
      entry.confirmedAt = now();
      await setJSON(`kte:${entry.id}`, entry);
    }
    if (mChanged) await setJSON(`kt:${merchant.id}`, merchant);
  }
  const kept = settled && rc.kesReceived != null ? keptExtraKes(rc.kesReceived, entry.feeKes) : null;
  return { status: rc.status, paid: settled, kes: rc.kesReceived, mpesaCode: rc.mpesaCode,
    merchantName: nameMatch ? rc.merchantName : null, ...(entry.work ? { work: entry.work } : {}),
    keptKes: kept, ...breakdown };
}

// The shop's own app confirms its pending payments, so one paid by scanning
// the printed QR straight from a wallet (never through the pay page) still
// gets confirmed. Only this merchant's own entries are picked, by the server:
// the caller names no hash. Newest first, at most `limit`, and only recent
// ones (an invoice nobody paid stays pending and is not asked about forever).
const CHECK_MS = 3 * 864e5;
export async function confirmPending(merchantId, limit = 5) {
  const entries = await getMany("kte", await listIds(`kt:tx:${merchantId}`, 50));
  const due = entries.filter((e) => e && e.merchantId === merchantId && e.status === "pending" && e.mode !== "direct"
    && HASH_RE.test(String(e.hash || "")) && Date.now() - Date.parse(e.at || 0) < CHECK_MS).slice(0, limit);
  let checked = 0, failed = 0;
  for (const e of due) {
    try { await confirmPayment(e.hash); checked++; } catch { failed++; } // one bad answer never stops the rest
  }
  return { checked, failed, pending: due.length };
}

// Hourly (server): confirm every shop's recent pending payments, so one paid
// from a wallet while the shop's app stays closed still gets confirmed within
// the hour. A few per shop each hour; invoices nobody paid stop being asked
// about after CHECK_MS, as above.
export async function confirmAllPending({ perShop = 3 } = {}) {
  if (!ktownOn()) return { skipped: "off" };
  let shops = 0, checked = 0, failed = 0;
  for (const id of await listIds("ktowns", 1000)) {
    const r = await confirmPending(id, perShop).catch(() => ({ checked: 0, failed: 1, pending: 0 }));
    if (r.pending) shops++;
    checked += r.checked; failed += r.failed;
  }
  return { shops, checked, failed };
}

export async function history(merchantId, limit = 100) {
  const entries = await getMany("kte", await listIds(`kt:tx:${merchantId}`, Math.min(Math.max(Number(limit) || 100, 1), 500)));
  return entries.map((e) => ({ id: e.id, hash: e.hash, kesExpected: e.kesExpected, kesReceived: e.kesReceived, sats: e.sats,
    mode: e.mode ?? null, feeKes: e.feeKes ?? null, work: e.work ?? null, address: e.address ?? null,
    mpesaCode: e.mpesaCode, merchantName: e.merchantName, status: e.status, at: e.at, confirmedAt: e.confirmedAt }));
}

// ---- till subscription: shops pay a flat monthly fee in sats (Ledger B proof)
// The shop pays from its OWN wallet to a nodeOnly invoice on Stanley's node.
// Customer money never touches this: till payments still go straight to the
// merchant's Tando address. Activation counts only when the node invoice
// itself reports paid (poll, never a webhook body), once per payment hash,
// recorded under kt:sub:<hash> and counted in lib/pnl.js as earned `till`.
export const TILL_MONTH_MS = 30 * 864e5;
export const tillFeeKes = () => {
  const n = Math.floor(Number(process.env.YEBENTE_TILL_FEE_KES || 1500));
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : 1500;
};
let tillHooks = null;
export const setTillHooks = (h) => { tillHooks = h || null; }; // tests
const tillDeps = async () => {
  if (tillHooks) return tillHooks;
  const ln = await import("./lightning.js");
  return { create: (o) => ln.createInvoice(o), paid: (o) => ln.invoicePaid(o), rate: () => ln.btcKes() };
};
export const tillStatus = (m, atMs = Date.now()) => {
  const until = m?.tillUntil || null;
  return { active: Boolean(until && Date.parse(until) > atMs), until, feeKes: tillFeeKes(),
    months: Number(m?.tillMonths) || 0, paidSats: Number(m?.tillPaidSats) || 0 };
};
export async function startTillSubscription(merchant) {
  if (!merchant?.id) throw err("Sign in again on the shop phone.", 401);
  const kes = tillFeeKes();
  const deps = await tillDeps();
  let rate;
  try { rate = await deps.rate(); } catch { throw err("The current price couldn't be reached. Try again in a minute.", 503); }
  if (!(Number(rate) > 0)) throw err("The current price couldn't be reached. Try again in a minute.", 503);
  const sats = Math.ceil((kes / rate) * 1e8);
  let inv;
  try { inv = await deps.create({ sats, memo: `Altradits till subscription ${merchant.id}`, nodeOnly: true }); }
  catch { throw err("The node is offline. Try again later.", 503); }
  const hash = String(inv.paymentHash || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash) || !inv.bolt11) throw err("The node didn't answer properly. Try again later.", 503);
  await setJSON(`kt:sub:${hash}`, { merchantId: merchant.id, sats, kes, rate: Math.round(rate), at: now(), paidAt: null });
  return { bolt11: inv.bolt11, hash, sats, kes, expiresAt: inv.expiresAt || null };
}
export async function confirmTillSubscription(merchantId, hash) {
  const h = String(hash || "").toLowerCase();
  const rec0 = await getJSON(`kt:sub:${h}`);
  if (!rec0 || rec0.merchantId !== merchantId) throw err("That payment isn't known.", 404);
  if (rec0.paidAt) {
    const m = await getJSON(`kt:${merchantId}`);
    return { paid: true, already: true, till: tillStatus(m) };
  }
  const deps = await tillDeps();
  const paid = await deps.paid({ provider: "lnd", paymentHash: h }).catch(() => false);
  if (paid !== true) return { paid: false, already: false, till: tillStatus(await getJSON(`kt:${merchantId}`)) };
  let release = null;
  for (let i = 0; i < 40 && !release; i++) {
    release = await acquireLock(`kt:sub:${h}`, 60);
    if (!release) await new Promise((r) => setTimeout(r, 50));
  }
  if (!release) throw err("Busy right now. Try again in a minute.", 503);
  try {
    const rec = await getJSON(`kt:sub:${h}`);
    if (!rec || rec.merchantId !== merchantId) throw err("That payment isn't known.", 404);
    const m = await getJSON(`kt:${merchantId}`);
    if (!m) throw err("That payment isn't known.", 404);
    if (rec.paidAt) return { paid: true, already: true, till: tillStatus(m) };
    rec.paidAt = now();
    await setJSON(`kt:sub:${h}`, rec);
    const base = Math.max(Date.now(), Date.parse(m.tillUntil || "") || 0);
    m.tillUntil = new Date(base + TILL_MONTH_MS).toISOString();
    m.tillMonths = (Number(m.tillMonths) || 0) + 1;
    m.tillPaidSats = (Number(m.tillPaidSats) || 0) + (Number(rec.sats) || 0);
    await setJSON(`kt:${merchantId}`, m);
    return { paid: true, already: false, till: tillStatus(m) };
  } finally { await release(); }
}

// Kept-extra math for the receipt: what the seller kept versus the typical
// 50% middleman split, minus the actual rail fee paid. Whole shillings,
// never below zero. Completed M-Pesa sales only: direct sats sales settle
// outside us, so they never enter these totals.
export const keptExtraKes = (kesReceived, feeKes) =>
  Math.max(0, Math.round(Number(kesReceived) * 0.5 - (Number(feeKes) || 0)));

// ---- display rates: KES into the merchant and payer currencies. Display
// only; the KES figure on an invoice is always the exact one. One fixed
// provider (the same open rates feed lib/lightning.js uses), cached an hour,
// the last good answer served stale when a refresh fails.
const RATES_URL = "https://open.er-api.com/v6/latest/KES";
let ratesFetch = (u, o) => publicFetch(u, o);
export const setKtownRatesFetcher = (f) => { ratesFetch = f || ((u, o) => publicFetch(u, o)); }; // tests
let ratesCache = null; // { atMs, rates }
const RATES_TTL = 3600e3;
export function clearRatesCache() { ratesCache = null; } // tests
export async function fiatRates(now = Date.now()) {
  if (ratesCache && now - ratesCache.atMs < RATES_TTL)
    return { base: "KES", rates: ratesCache.rates, at: new Date(ratesCache.atMs).toISOString(), stale: false };
  try {
    const r = await ratesFetch(RATES_URL, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" }, maxBytes: 65536 });
    const type = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!r.ok || type !== "application/json") throw new Error("bad rates");
    const d = await r.json().catch(() => null);
    const got = d && d.result === "success" && d.rates && typeof d.rates === "object" ? d.rates : null;
    const rates = { KES: 1 };
    for (const code of ["USD", "EUR", "UGX", "TZS"]) {
      const v = Number(got?.[code]);
      if (!Number.isFinite(v) || v <= 0) throw new Error("bad rates");
      rates[code] = v;
    }
    ratesCache = { atMs: now, rates };
    return { base: "KES", rates, at: new Date(now).toISOString(), stale: false };
  } catch {
    if (ratesCache) return { base: "KES", rates: ratesCache.rates, at: new Date(ratesCache.atMs).toISOString(), stale: true };
    throw err("Exchange rates aren't reachable right now.", 502);
  }
}

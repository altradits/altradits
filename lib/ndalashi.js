// Ndalashi (issue #809): the phone-number till.
//
// A person enters an M-Pesa number and gets a reusable invoice screen:
// amount in, invoice out, M-Pesa lands on the number. No wallet, no
// account, no smartphone needed on the receiving side: the number is
// the till. KES only in v1.
//
// Ndalashi never holds money and is not a wallet: it is a thin front
// for the number's Tando address (2547XXXXXXXX@bitcoin.co.ke). The sats
// go straight to Tando, Tando pays KES to the M-Pesa number for a 1% fee.
//
// The till id is derived from the number, so the same number always
// reopens the same till. A quote stores nothing; the first invoice stores
// a bare till record (id and number only, never listed, never counted).
// Payment entries share kTown's shape and indexes:
//   kt:<tillId>    till { id, phone, face, createdAt }
//   kte:<entryId>  payment entry (merchantId is the till id)
//   kt:pay:<hash>  entry id (one record per payment hash)
//   kt:tx:<tillId> list of entry ids (newest first)
//
// Switched on with NDALASHI=on (off: quote, invoice and receipt refuse).
//
// Name: Ndalama (money, Malawi and Zambia) plus Qarshi (money, the
// Horn). Money in two tongues. Standalone-checked Dec 2026, recorded
// in the adopting PR: ndalashi.com free (registry RDAP, no live site),
// GitHub, X and YouTube free, Instagram and TikTok held by private
// surname accounts, no company anywhere, no LinkedIn presence.
import crypto from "node:crypto";
import { switchOn, mobileSats } from "./ywallet.js";
import { normalizePhone, tandoQuote, tandoInvoice, confirmPayment } from "./ktown.js";
import { getJSON, setJSON, pushId, listIds, getMany, deleteKeys, removeFromList } from "./store.js";

export const ndalashiOn = () => switchOn("NDALASHI");

// Shop-wallet checkout (phase 1): the till asks only what a KES amount
// is worth in sats right now. No custody, nothing stored: the shop's
// own on-device wallet mints the invoice and receives the payment.
export const ndWalletOn = () => switchOn("NDALASHI_WALLET");

export async function walletSatsQuote(kes) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const amount = Math.round(Number(kes) || 0);
  if (!(amount > 0)) throw err("Enter an amount.", 400);
  const { btcKes } = await import("./lightning.js");
  const rate = await btcKes().catch(() => { throw err("The current price couldn't be reached. Try again in a minute.", 503); });
  const sats = mobileSats(amount, rate, 0);
  if (!(sats > 0)) throw err("The current price couldn't be reached. Try again in a minute.", 503);
  return { kes: amount, sats, rate: Math.round(rate) };
}

// Delegated receive-only POS invoice for Staff mode: mints a Spark Lightning
// invoice directly to the owner's registered <name>@altradits.com pubkey so
// staff phones can take payments without holding the owner's 12 words.
const TILL_INV_KEY = (id) => `nd:ti:${id}`;

export async function createDelegatedTillInvoice(rawLnName, kes) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const clean = String(rawLnName || "").trim().toLowerCase().replace(/@altradits\.com$/i, "");
  const { validName, mintOrderInvoiceFor } = await import("./lightning-address.mjs");
  const name = validName(clean);
  if (!name) throw err("Choose a valid @altradits.com Lightning address first.", 400);
  const quote = await walletSatsQuote(kes);
  const inv = await mintOrderInvoiceFor(name, quote.sats, "POS sale");
  if (!inv || !inv.id || !inv.pr) throw err("Could not create an invoice right now.", 503);
  await setJSON(TILL_INV_KEY(inv.id), { lnName: name, kes: quote.kes, sats: quote.sats, at: Date.now() }, 7200);
  return { id: inv.id, invoice: inv.pr, kes: quote.kes, sats: quote.sats, rate: quote.rate };
}

export async function delegatedTillInvoiceStatus(rawId) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const id = String(rawId || "").trim();
  if (!/^[A-Za-z0-9_-]{4,120}$/.test(id)) throw err("Bad invoice id.", 400);
  const rec = await getJSON(TILL_INV_KEY(id));
  if (!rec) throw err("That invoice isn't known.", 404);
  const { invoiceStatusFor } = await import("./lightning-address.mjs");
  const status = await invoiceStatusFor(id);
  return { status };
}

const err = (message, status = 400) => Object.assign(new Error(message), { status });

// The till id, derived from the number: the same number always reopens
// the same till. It never leaves the server; only invoice hashes do.
export function tillIdFor(phone) {
  return `nd${crypto.createHash("sha256").update(`ndalashi:v1:${phone}`).digest("base64url").slice(0, 12)}`;
}

// Spark-wallet shop identity: derived deterministically from the shop's
// Spark address, authenticated by a separate on-device shopKey whose
// SHA-256 hash lives in ndauth:<tillId> (never published, constant-time
// compared). Same 12 recovery words regenerate the exact same tillId
// and shopKey on any phone.
export function tillIdForSpark(sparkAddress) {
  const addr = String(sparkAddress || "").trim().toLowerCase();
  return `nds${crypto.createHash("sha256").update(`ndalashi:spark:v1:${addr}`).digest("base64url").slice(0, 12)}`;
}

const AUTH_KEY = (till) => `ndauth:${till}`;
const VALID_LN_ADDR = /^[a-z0-9][a-z0-9._-]{2,29}@altradits\.com$/i;

function validShopKey(raw) {
  const k = String(raw || "").trim();
  return /^[A-Za-z0-9_-]{32,128}$/.test(k) ? k : null;
}

function hashShopKey(shopKey) {
  return crypto.createHash("sha256").update(`ndalashi:auth:v1:${shopKey}`).digest("hex");
}

function hashesEqual(aHex, bHex) {
  const a = Buffer.from(String(aHex || ""), "hex");
  const b = Buffer.from(String(bHex || ""), "hex");
  return a.length === 32 && b.length === 32 && crypto.timingSafeEqual(a, b);
}

async function resolveShopTill(auth) {
  if (typeof auth === "string") return tillIdFor(normalizePhone(auth));
  if (auth && typeof auth === "object") {
    const shopKey = validShopKey(auth.shopKey);
    if (shopKey) {
      let till = String(auth.tillId || "").trim().slice(0, 40);
      if (!till && /^spark1[0-9a-z]+$/i.test(String(auth.sparkAddress || "").trim())) {
        till = tillIdForSpark(auth.sparkAddress);
      }
      if (!till) throw err("Missing shop identity.", 403);
      const rec = await getJSON(AUTH_KEY(till));
      if (!rec || !hashesEqual(rec.hash, hashShopKey(shopKey))) throw err("That shop isn't yours.", 403);
      return till;
    }
    if (auth.phone) return tillIdFor(normalizePhone(auth.phone));
  }
  throw err("Sign in with your shop first.", 403);
}

// The till's terms: its Tando address must answer with KES terms, which
// proves the number can receive M-Pesa. Nothing is stored.
export async function tillTerms(phone) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const full = normalizePhone(phone);
  const quote = await tandoQuote(full);
  return { till: tillIdFor(full), kesMin: Math.floor(quote.kesMin), kesMax: Math.floor(quote.kesMax) };
}

// One invoice for exactly the asked shillings, from Tando's callback.
// Same honesty rules as kTown: no grossing up (Tando delivers exactly
// in KES mode), the invoice is checked against the live quote, and one
// record is kept per payment hash. KES only; the range errors name the
// live limits.
export async function tillInvoice(phone, amount) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const full = normalizePhone(phone);
  const till = tillIdFor(full);
  const { invoice, entry } = await tandoInvoice({ id: till, phone: full }, { amount, currency: "KES" });
  if (!(await getJSON(`kt:${till}`))) {
    await setJSON(`kt:${till}`, { id: till, phone: full, face: "ndalashi", createdAt: new Date().toISOString() });
  }
  const out = { pr: invoice.pr, routes: invoice.routes, hash: entry.hash, kes: entry.kesExpected, sats: entry.sats, feeKes: entry.feeKes };
  if (invoice.successAction) out.successAction = invoice.successAction;
  return out;
}

// One of our payments, confirmed: hashes Ndalashi never recorded (including
// kTown payments) are refused without asking Tando. No names are kept or
// answered in v1.
export async function tillReceipt(hash) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const h = String(hash || "").toLowerCase();
  const entryId = await getJSON(`kt:pay:${h}`);
  const entry = entryId && (await getJSON(`kte:${entryId}`));
  const till = entry && (await getJSON(`kt:${entry.merchantId}`));
  if (!entry || !till || till.face !== "ndalashi") throw err("That payment isn't known.", 404);
  const rc = await confirmPayment(h);
  return { ...rc, merchantName: null };
}

// Shop directory (D1): a shop publishes a snapshot of itself from its
// till phone. The till number is the credential (the same phone that
// opens the till), and the record holds ONLY what the shop chose to
// publish: name, town, Spark address and a catalog flag snapshot. The
// payout number is never stored here and never answered.
const PUB_LIST = "ndpub:list";
const pubKey = (till) => `ndpub:${till}`;
const PUB_STAT_KEY = (till) => `ndstat:${till}`;
const VALID_INDUSTRIES = new Set([
  "retail", "supermarket", "pharmacy", "hardware", "restaurant",
  "salon", "garage", "supplier", "wholesaler", "manufacturer", "solo_service", "ngo",
]);

function cleanCatalogTiers(raw) {
  if (!Array.isArray(raw)) return [];
  const byQty = new Map();
  for (const t of raw) {
    const minQty = Math.floor(Number(t?.minQty) || 0);
    const price = Math.round(Number(t?.price) || 0);
    if (Number.isFinite(minQty) && minQty >= 2 && Number.isFinite(price) && price >= 0) {
      byQty.set(minQty, price);
    }
  }
  return [...byQty.entries()].sort((a, b) => a[0] - b[0]).slice(0, 8).map(([minQty, price]) => ({ minQty, price }));
}

function cleanCatalog(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list.slice(0, 200)) {
    if (raw?.isRaw === true) continue;
    const name = String(raw?.name ?? "").trim().slice(0, 60);
    if (!name) continue;
    const price = Math.max(0, Math.round(Number(raw.price) || 0));
    const fromStock = Number(raw.stock) > 2 ? "in" : Number(raw.stock) > 0 ? "low" : "out";
    const avail = ["in", "low", "out"].includes(raw.avail) ? raw.avail : fromStock;
    const item = { name, price, avail };
    const moq = Math.floor(Number(raw?.moq) || 0);
    if (Number.isFinite(moq) && moq >= 2) item.moq = Math.min(100000, moq);
    const tiers = cleanCatalogTiers(raw?.tiers);
    if (tiers.length) item.tiers = tiers;
    if (typeof raw?.generic === "string" && raw.generic.trim()) item.generic = raw.generic.trim().slice(0, 60);
    if (raw?.controlled === true) item.controlled = true;
    const dur = Math.floor(Number(raw?.durationMin) || 0);
    if (Number.isFinite(dur) && dur >= 1) item.durationMin = Math.min(1440, dur);
    out.push(item);
  }
  return out;
}

function cleanPublished(rec, stat) {
  if (!rec || typeof rec !== "object") return null;
  const name = String(rec.name ?? "").trim().slice(0, 60);
  if (!name || !String(rec.tillId || "").trim()) return null;
  const sparkAddress = String(rec.sparkAddress ?? "").trim();
  const lnRaw = String(rec.lightningAddress ?? "").trim().toLowerCase();
  const indRaw = String(rec.industry ?? "").trim().toLowerCase();
  const industry = VALID_INDUSTRIES.has(indRaw) ? indRaw : "retail";
  const brandName = String(rec.brandName ?? "").trim().slice(0, 60);
  const ln = VALID_LN_ADDR.test(lnRaw) ? lnRaw : "";
  const settledIds = Array.isArray(stat?.settledIds) ? stat.settledIds : [];
  const completedOrders = Math.max(0, Number(stat?.completedOrders) || settledIds.length || 0);
  return {
    tillId: String(rec.tillId).trim().slice(0, 40),
    name,
    town: String(rec.town ?? "").trim().slice(0, 60),
    industry,
    brandName,
    riderFee: Math.max(0, Math.round(Number(rec.riderFee) || 0)),
    sparkAddress: /^spark1[0-9a-z]+$/i.test(sparkAddress) ? sparkAddress : "",
    lightningAddress: ln,
    instantPay: Boolean(ln && ndWalletOn()),
    completedOrders,
    catalog: cleanCatalog(rec.catalog),
    publishedAt: String(rec.publishedAt || ""),
  };
}

async function recordProofOfTrade(tillId, orderId) {
  if (!tillId || !orderId) return;
  try {
    const prev = (await getJSON(PUB_STAT_KEY(tillId))) || { settledIds: [], completedOrders: 0 };
    const ids = Array.isArray(prev.settledIds) ? prev.settledIds : [];
    if (ids.includes(orderId)) return;
    const nextIds = [orderId, ...ids].slice(0, 500);
    await setJSON(PUB_STAT_KEY(tillId), {
      tillId,
      settledIds: nextIds,
      completedOrders: Math.max(nextIds.length, (Number(prev.completedOrders) || 0) + 1),
      lastSettledAt: new Date().toISOString(),
    });
  } catch { /* non-blocking proof-of-trade counter */ }
}

export async function publishShop(input) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const name = String(input?.name ?? "").trim().slice(0, 60);
  if (!name) throw err("Give your shop a name to publish.", 400);
  const town = String(input?.town ?? "").trim().slice(0, 60);
  const sparkAddress = String(input?.sparkAddress ?? "").trim();
  if (sparkAddress && !/^spark1[0-9a-z]+$/i.test(sparkAddress)) throw err("That doesn't look like a Spark address.", 400);
  const lnRaw = String(input?.lightningAddress ?? "").trim().toLowerCase();
  const lightningAddress = lnRaw && VALID_LN_ADDR.test(lnRaw) ? lnRaw : "";

  let till;
  if (!input?.phone && sparkAddress && input?.shopKey) {
    const shopKey = validShopKey(input.shopKey);
    if (!shopKey) throw err("Invalid shop key.", 403);
    till = tillIdForSpark(sparkAddress);
    const hash = hashShopKey(shopKey);
    const existing = await getJSON(AUTH_KEY(till));
    if (existing) {
      if (!hashesEqual(existing.hash, hash)) throw err("That shop isn't yours.", 403);
    } else {
      await setJSON(AUTH_KEY(till), { hash, createdAt: new Date().toISOString() });
    }
  } else {
    const phone = normalizePhone(input?.phone);
    till = tillIdFor(phone);
  }

  const indRaw = String(input?.industry ?? "").trim().toLowerCase();
  const industry = VALID_INDUSTRIES.has(indRaw) ? indRaw : "retail";
  const brandName = String(input?.brandName ?? "").trim().slice(0, 60);
  const rec = {
    tillId: till, name, town, industry, brandName,
    riderFee: Math.max(0, Math.round(Number(input?.riderFee) || 0)),
    sparkAddress, lightningAddress,
    walletOn: Boolean(sparkAddress),
    catalog: cleanCatalog(input?.catalog),
    publishedAt: new Date().toISOString(),
  };
  await setJSON(pubKey(till), rec);
  const ids = await listIds(PUB_LIST, 500);
  if (!ids.includes(till)) await pushId(PUB_LIST, till);
  return rec;
}

// Wallet-scoped take-offline: a Spark shop that proves its shopKey may
// also take offline a listing published under its phone till when both
// records point at the same Spark wallet. Anything else keeps the
// original authorization error.
async function resolveWalletListingTill(auth) {
  if (!auth || typeof auth !== "object") return null;
  const shopKey = validShopKey(auth.shopKey);
  const sparkAddress = String(auth.sparkAddress || "").trim();
  const target = String(auth.tillId || "").trim().slice(0, 40);
  if (!shopKey || !/^spark1[0-9a-z]+$/i.test(sparkAddress) || !target) return null;
  const ownerTill = tillIdForSpark(sparkAddress);
  if (target === ownerTill) return null; // resolveShopTill owns this case
  const rec = await getJSON(AUTH_KEY(ownerTill));
  if (!rec || !hashesEqual(rec.hash, hashShopKey(shopKey))) return null;
  const listing = await getJSON(pubKey(target));
  if (!listing || String(listing.sparkAddress || "").trim().toLowerCase() !== sparkAddress.toLowerCase()) return null;
  return target;
}

export async function unpublishShop(auth) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  let till;
  try {
    till = await resolveShopTill(auth);
  } catch (e) {
    till = await resolveWalletListingTill(auth);
    if (!till) throw e;
  }
  await deleteKeys([pubKey(till)]);
  await removeFromList(PUB_LIST, [till]);
  return { unpublished: true };
}

export async function listShops() {
  const ids = [...new Set(await listIds(PUB_LIST, 500))];
  const [rawRecs, rawStats] = await Promise.all([getMany("ndpub", ids), getMany("ndstat", ids)]);
  const statById = new Map(rawStats.filter((s) => s && s.tillId).map((s) => [s.tillId, s]));
  const byId = new Map();
  for (const r of rawRecs) {
    if (!r || !r.tillId) continue;
    const cleaned = cleanPublished(r, statById.get(r.tillId));
    if (cleaned) byId.set(cleaned.tillId, cleaned);
  }
  // Merit ranking: verified settled orders first, then instant Lightning pay,
  // then freshest published catalog. Zero pay-to-play ads.
  return ids.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => {
    if (b.completedOrders !== a.completedOrders) return b.completedOrders - a.completedOrders;
    if (b.instantPay !== a.instantPay) return b.instantPay ? 1 : -1;
    return String(b.publishedAt || "").localeCompare(String(a.publishedAt || ""));
  });
}

export async function getShop(tillId) {
  const id = String(tillId || "").trim().slice(0, 40);
  if (!id) return null;
  const [rec, stat] = await Promise.all([getJSON(pubKey(id)), getJSON(PUB_STAT_KEY(id))]);
  return cleanPublished(rec, stat);
}

// Remote orders (D2/D3): accept-first, no escrow. A request costs the
// customer nothing until the shop accepts; acceptance locks the price
// snapshot and, when the shop published a Spark address, the sats
// amount at the live rate. Payment lands in the shop's own wallet (or
// is collected outside it); fulfilment follows payment and moves as a
// record the shop controls. The rider is paid separately, outside the
// order total. The customer phone lives only in the shop's inbox view.
const ORD_KEY = (id) => `ndo:${id}`;
const ordListKey = (till) => `ndord:${till}`;
const PICKUP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newPickupCode = () => Array.from({ length: 6 }, () => PICKUP_ALPHABET[crypto.randomInt(PICKUP_ALPHABET.length)]).join("");
const newOrderId = () => `no${crypto.randomBytes(9).toString("base64url")}`;
const newReceiptNo = (code, iso) => {
  const d = String(iso || new Date().toISOString()).slice(2, 10).replace(/-/g, "");
  return `ALT-${d}-${code}`;
};

function publicOrder(rec) {
  return {
    id: rec.id, tillId: rec.tillId, shopName: rec.shopName || "", shopTown: rec.shopTown || "",
    receiptNo: rec.receiptNo || (rec.pickupCode ? newReceiptNo(rec.pickupCode, rec.createdAt) : ""),
    items: rec.items, totalKes: rec.totalKes,
    fulfilment: rec.fulfilment, customerName: rec.customer?.name || "", note: rec.note || "",
    status: rec.status, pickupCode: rec.pickupCode || "", sats: rec.sats ?? null, rate: rec.rate ?? null,
    satsLockedAt: rec.satsLockedAt || "", satsOpen: ndWalletOn(), riderFee: rec.riderFee ?? null,
    invoicePr: rec.invoicePr || "", invoiceId: rec.invoiceId || "", instantPay: Boolean(rec.serverMinted),
    sparkAddress: rec.sparkAddress || "", lightningAddress: rec.lightningAddress || "",
    payerAddress: rec.payerAddress || "",
    riderName: rec.riderName || "", riderPhone: rec.riderPhone || "", confirmedBy: rec.confirmedBy || "",
    createdAt: rec.createdAt, updatedAt: rec.updatedAt, acceptedAt: rec.acceptedAt || "", paidAt: rec.paidAt || "",
    readyAt: rec.readyAt || "", dispatchedAt: rec.dispatchedAt || "", doneAt: rec.doneAt || "",
  };
}
const shopOrder = (rec) => ({
  ...publicOrder(rec),
  customerPhone: rec.customer?.phone || "",
  deliveryPin: rec.deliveryPin || "",
});

const SAFE_MAP_HOSTS = new Set([
  "maps.google.com", "maps.app.goo.gl", "maps.apple.com", "www.openstreetmap.org", "osm.org",
]);

export function cleanDeliveryPin(raw) {
  const s = String(raw ?? "").trim().slice(0, 300);
  if (!s) return "";
  const coord = s.match(/^(-?\d{1,2}(?:\.\d{1,7})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,7})?)$/);
  if (coord) {
    const lat = Number(coord[1]);
    const lng = Number(coord[2]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return `https://maps.google.com/?q=${lat},${lng}`;
    }
    throw err("Paste a Google Maps or WhatsApp location link, or valid coordinates.", 400);
  }
  let u;
  try { u = new URL(s); } catch { throw err("Paste a Google Maps or WhatsApp location link, or valid coordinates.", 400); }
  if (u.protocol !== "https:" || u.username || u.password) {
    throw err("Paste a Google Maps or WhatsApp location link, or valid coordinates.", 400);
  }
  const host = u.hostname.toLowerCase();
  const isGoogleMaps = (host === "www.google.com" || host === "google.com" || host === "goo.gl") && u.pathname.startsWith("/maps");
  if (!SAFE_MAP_HOSTS.has(host) && !isGoogleMaps) {
    throw err("Paste a Google Maps or WhatsApp location link, or valid coordinates.", 400);
  }
  return u.toString();
}

function unitPriceForCatalogItem(cat, qty) {
  let price = cat.price;
  if (Array.isArray(cat.tiers)) {
    for (const t of cat.tiers) {
      if (qty >= t.minQty) price = t.price;
    }
  }
  return price;
}

function priceOrderItems(rawItems, catalog) {
  if (!Array.isArray(rawItems) || !rawItems.length) return null;
  const byName = new Map((catalog || []).map((c) => [c.name, c]));
  const items = []; let total = 0;
  for (const raw of rawItems.slice(0, 50)) {
    const name = String(raw?.name ?? "").trim().slice(0, 60);
    const qty = Math.floor(Number(raw?.qty) || 0);
    const cat = byName.get(name);
    if (!cat || qty < 1 || qty > 10000) return null;
    if (cat.moq >= 2 && qty < cat.moq) {
      throw err(`Minimum order for ${cat.name} is ${cat.moq}.`, 400);
    }
    const unitPrice = unitPriceForCatalogItem(cat, qty);
    items.push({ name, price: unitPrice, qty });
    total += unitPrice * qty;
  }
  if (!items.length || !(total > 0)) return null;
  return { items, total };
}

function cleanPayerAddress(raw) {
  const s = String(raw ?? "").trim().slice(0, 120);
  if (!s) return "";
  if (/^[a-z0-9][a-z0-9._-]{1,29}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s)) return s.toLowerCase();
  if (/^spark1[0-9a-z]{20,114}$/i.test(s)) return s.toLowerCase();
  return "";
}

export async function createOrder(input) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const tillId = String(input?.tillId || "").trim().slice(0, 40);
  const shop = tillId ? cleanPublished(await getJSON(pubKey(tillId))) : null;
  if (!shop) throw err("That shop isn't published.", 404);
  const priced = priceOrderItems(input?.items, shop.catalog);
  if (!priced) throw err("Those items aren't on the shop's published list.", 400);
  const fulfilment = input?.fulfilment === "delivery" ? "delivery" : "pickup";
  const custName = String(input?.customerName ?? "").trim().slice(0, 60);
  const custPhone = String(input?.customerPhone ?? "").trim().slice(0, 20);
  const deliveryPin = fulfilment === "delivery" ? cleanDeliveryPin(input?.deliveryPin) : "";
  if (fulfilment === "delivery" && !custPhone) throw err("Enter a phone number so the shop can coordinate delivery.", 400);
  const now = new Date().toISOString();
  const pickupCode = newPickupCode();
  const receiptNo = newReceiptNo(pickupCode, now);
  const rec = {
    id: newOrderId(), tillId, shopName: shop.name, shopTown: shop.town || "",
    receiptNo, items: priced.items, totalKes: priced.total,
    fulfilment,
    customer: { name: custName || (fulfilment === "pickup" ? "Pickup" : "Delivery"), phone: custPhone },
    deliveryPin,
    note: String(input?.note ?? "").trim().slice(0, 200),
    status: "requested", pickupCode, sats: null, rate: null, satsLockedAt: "",
    riderFee: shop.riderFee || 0, invoiceId: "", invoicePr: "", serverMinted: false,
    sparkAddress: shop.sparkAddress || "", lightningAddress: shop.lightningAddress || "",
    payerAddress: cleanPayerAddress(input?.payerAddress),
    riderName: "", riderPhone: "",
    createdAt: now, updatedAt: now, acceptedAt: "", paidAt: "", readyAt: "", dispatchedAt: "", doneAt: "",
  };
  // Instant Pay-First: when the shop has a registered @altradits.com delegated
  // Lightning address and wallet checkout is on, mint the Lightning invoice right
  // away (non-custodial; credits the shop's own Spark wallet) so the buyer can
  // pay immediately without waiting for shop confirmation.
  if (ndWalletOn() && shop.lightningAddress && VALID_LN_ADDR.test(shop.lightningAddress)) {
    try {
      const lnHandle = shop.lightningAddress.split("@")[0].toLowerCase();
      const q = await walletSatsQuote(priced.total);
      const { mintOrderInvoiceFor } = await import("./lightning-address.mjs");
      const inv = await mintOrderInvoiceFor(lnHandle, q.sats, `${receiptNo} ${shop.name}`);
      if (inv && inv.pr) {
        rec.status = "accepted";
        rec.acceptedAt = now;
        rec.sats = q.sats;
        rec.rate = q.rate;
        rec.satsLockedAt = now;
        rec.invoiceId = inv.id || inv.paymentHash || "";
        rec.invoicePr = inv.pr;
        rec.serverMinted = true;
      }
    } catch { /* fall back cleanly to requested when minter/handle unavailable */ }
  }
  await setJSON(ORD_KEY(rec.id), rec);
  await pushId(ordListKey(tillId), rec.id);
  return publicOrder(rec);
}

// Unpaid promises expire: a request unanswered for a week, an accepted
// order unpaid for 48 hours (or with no locked sats amount after 24),
// is closed so the shelf hold never lives forever. The shop phone
// restocks its local reservation when it next syncs the inbox.
const ORDER_TTL = { requestedMs: 7 * 24 * 3600 * 1000, acceptedMs: 48 * 3600 * 1000, quoteMs: 24 * 3600 * 1000 };
function orderExpired(rec, now = Date.now()) {
  const t = (iso) => Date.parse(iso || "") || 0;
  if (rec.status === "requested") return now - t(rec.createdAt) > ORDER_TTL.requestedMs;
  if (rec.status === "accepted") {
    if (now - t(rec.acceptedAt || rec.updatedAt) > ORDER_TTL.acceptedMs) return true;
    if (!rec.satsLockedAt && now - t(rec.acceptedAt || rec.updatedAt) > ORDER_TTL.quoteMs) return true;
  }
  return false;
}

async function loadOrder(id) {
  let rec = await getJSON(ORD_KEY(String(id || "").trim().slice(0, 60)));
  if (!rec || !rec.id) return null;
  if (orderExpired(rec)) {
    rec = { ...rec, status: "expired", updatedAt: new Date().toISOString() };
    await setJSON(ORD_KEY(rec.id), rec);
  }
  return rec;
}

async function requireShop(rec, auth) {
  if ((await resolveShopTill(auth)) !== rec.tillId) throw err("That order isn't yours.", 403);
}

async function transitionOrder(id, auth, allowedFrom, apply) {
  const rec0 = await loadOrder(id);
  if (!rec0) throw err("That order isn't known.", 404);
  await requireShop(rec0, auth);
  if (!allowedFrom.includes(rec0.status)) throw err("That order can't move from there.", 409);
  const rec = { ...rec0, ...apply(rec0), updatedAt: new Date().toISOString() };
  await setJSON(ORD_KEY(rec.id), rec);
  return rec;
}

// The sats amount locks at acceptance, at the live rate. Recomputed
// lazily until it lands (wallet mode off or rate unreachable).
async function ensurePayInfo(rec) {
  if (rec.status !== "accepted" || rec.sats || !rec.sparkAddress) return rec;
  try {
    const q = await walletSatsQuote(rec.totalKes);
    const next = { ...rec, sats: q.sats, rate: q.rate, satsLockedAt: new Date().toISOString() };
    await setJSON(ORD_KEY(rec.id), next);
    return next;
  } catch {
    return rec;
  }
}

export async function acceptOrder(id, auth) {
  const rec = await transitionOrder(id, auth, ["requested", "released"], (r) => ({
    status: "accepted", acceptedAt: r.acceptedAt || new Date().toISOString(), sats: null, rate: null, satsLockedAt: "",
  }));
  return shopOrder(await ensurePayInfo(rec));
}
export async function declineOrder(id, auth) {
  return shopOrder(await transitionOrder(id, auth, ["requested", "released"], () => ({ status: "declined" })));
}
export async function releaseOrder(id, auth) {
  return shopOrder(await transitionOrder(id, auth, ["accepted"], () => ({ status: "released", sats: null, rate: null, satsLockedAt: "" })));
}
export async function markOrderPaid(id, auth, input) {
  const out = await transitionOrder(id, auth, ["accepted"], (r) => {
    // Spark-wallet shops (and any order with a minted invoice) can only
    // settle against the exact invoice minted by that shop for this order.
    if (r.tillId.startsWith("nds") || r.invoiceId) {
      if (!r.invoiceId) throw err("Create and send the order invoice before settling payment.", 409);
      const supplied = String(input?.invoiceId || "").trim();
      if (!supplied || supplied !== r.invoiceId) throw err("Order can only be settled by its paid invoice.", 409);
    }
    return { status: "paid", paidAt: new Date().toISOString() };
  });
  await recordProofOfTrade(out.tillId, out.id);
  return shopOrder(out);
}
async function checkServerPayment(rec) {
  if (!rec || rec.status !== "accepted" || !rec.serverMinted || !rec.invoiceId) return rec;
  try {
    const { invoiceStatusFor } = await import("./lightning-address.mjs");
    const st = await invoiceStatusFor(rec.invoiceId);
    if (st === "paid") {
      const now = new Date().toISOString();
      const next = { ...rec, status: "paid", paidAt: rec.paidAt || now, updatedAt: now };
      await setJSON(ORD_KEY(rec.id), next);
      await recordProofOfTrade(next.tillId, next.id);
      return next;
    }
  } catch { /* keep polling */ }
  return rec;
}

export async function advanceOrder(id, auth, riderName, riderPhone) {
  const rec0 = await loadOrder(id);
  if (!rec0) throw err("That order isn't known.", 404);
  await requireShop(rec0, auth);
  const now = new Date().toISOString();
  let apply = null;
  if (rec0.status === "paid") {
    apply = rec0.fulfilment === "delivery"
      ? { status: "out", riderName: String(riderName ?? "").trim().slice(0, 60), riderPhone: String(riderPhone ?? "").trim().slice(0, 20), dispatchedAt: now }
      : { status: "ready", readyAt: now };
  } else if (rec0.status === "ready" || rec0.status === "out") {
    apply = { status: "done", doneAt: now, confirmedBy: "shop" };
  }
  if (!apply) throw err("That order can't move from there.", 409);
  const rec = { ...rec0, ...apply, updatedAt: now };
  await setJSON(ORD_KEY(rec.id), rec);
  return shopOrder(rec);
}

function codesEqual(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  return ba.length > 0 && ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Buyer handover confirmation: the buyer holding the 6-character receipt code
// confirms receipt once the order is ready for pickup or out with the rider.
export async function confirmOrderDelivery(id, rawCode) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const rec0 = await loadOrder(id);
  if (!rec0) throw err("That order isn't known.", 404);
  if (rec0.status === "done") return publicOrder(rec0);
  if (rec0.status !== "ready" && rec0.status !== "out") {
    throw err("That order isn't out for delivery or ready for pickup yet.", 409);
  }
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code || !codesEqual(code, rec0.pickupCode)) {
    throw err("That handover code does not match this order.", 403);
  }
  const now = new Date().toISOString();
  const rec = { ...rec0, status: "done", doneAt: now, confirmedBy: "buyer", updatedAt: now };
  await setJSON(ORD_KEY(rec.id), rec);
  return publicOrder(rec);
}

export async function getOrderPublic(id) {
  const rec = await loadOrder(id);
  if (!rec) return null;
  return publicOrder(await checkServerPayment(await ensurePayInfo(rec)));
}

const PAID_ORDER_STATES = new Set(["paid", "ready", "out", "done"]);

export async function listShopOrders(auth, opts = {}) {
  const till = await resolveShopTill(auth);
  const ids = await listIds(ordListKey(till), 200);
  const recs = await getMany("ndo", ids);
  const byId = new Map(recs.filter((r) => r && r.id).map((r) => [r.id, r]));
  const ordered = ids.map((i) => byId.get(i)).filter(Boolean);
  const checked = await Promise.all(ordered.map((r) => checkServerPayment(r)));
  const visible = opts && opts.paidOnly
    ? checked.filter((r) => PAID_ORDER_STATES.has(r.status))
    : checked;
  return visible.map(shopOrder);
}

// The shop phone attaches the invoice it minted for this order (memo
// carries the pickup code). Payment detection then keys on the invoice
// itself, never on amount alone. One invoice per order, shop-only.
export async function attachOrderInvoice(id, auth, input) {
  const rec0 = await loadOrder(id);
  if (!rec0) throw err("That order isn't known.", 404);
  await requireShop(rec0, auth);
  if (rec0.status !== "accepted") throw err("That order can't take an invoice from there.", 409);
  const invoiceId = String(input?.invoiceId ?? "").trim().slice(0, 120);
  const invoicePr = String(input?.invoicePr ?? "").trim().slice(0, 1500);
  if (!invoiceId || !invoicePr) throw err("Send the invoice id and invoice string.", 400);
  if (rec0.invoiceId && rec0.invoiceId !== invoiceId) throw err("That order already has its invoice.", 409);
  const rec = { ...rec0, invoiceId, invoicePr, updatedAt: new Date().toISOString() };
  await setJSON(ORD_KEY(rec.id), rec);
  return shopOrder(rec);
}

// Phase 1: Remote Owner Operations, Employee Roster & Telemetry Sync.
// Staff phones hold zero spending keys and zero owner auth secrets: they
// report append-only operational events using a random branchId dropbox
// and fetch only the non-financial employee roster (salted PIN hashes,
// role rights, paused flags). Reading the Owner Dashboard or modifying
// team/branch config requires owner X-Ndalashi-Auth derived from the 12 words.
const OPS_CFG_KEY = (till) => `ndops:cfg:${till}`;
const OPS_EV_KEY = (till) => `ndops:ev:${till}`;
const OPS_BR_KEY = (branchId) => `ndops:br:${branchId}`;
const VALID_POS_RIGHTS = new Set([
  "sell", "stock_edit", "orders_fulfil", "restock_request", "sales_view", "shop_publish",
]);
const VALID_OPS_KINDS = new Set(["sale", "stock", "shift", "low_stock", "restock", "batch", "dispatch", "service"]);

function cleanBranchId(raw) {
  const s = String(raw || "").trim();
  return /^[A-Za-z0-9_-]{12,64}$/.test(s) ? s : "";
}

function cleanEmployee(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim().slice(0, 40);
  const name = String(raw.name || "").trim().slice(0, 60);
  const b = raw.badge && typeof raw.badge === "object" ? raw.badge : null;
  const s = String(b?.s || "").trim().toLowerCase();
  const i = String(b?.i || "").trim().toLowerCase();
  const c = String(b?.c || "").trim().toLowerCase();
  if (!id || !name || !/^[0-9a-f]{32}$/.test(s) || !/^[0-9a-f]{24}$/.test(i) || !/^[0-9a-f]{32,256}$/.test(c)) return null;
  const rights = Array.isArray(raw.rights)
    ? [...new Set(raw.rights.map((r) => String(r || "").trim()).filter((r) => VALID_POS_RIGHTS.has(r)))]
    : [];
  return {
    id,
    name,
    roleId: String(raw.roleId || "custom").trim().slice(0, 32),
    roleName: String(raw.roleName || "Staff").trim().slice(0, 48),
    rights,
    badge: { s, i, c },
    paused: raw.paused === true,
    createdAt: String(raw.createdAt || "").slice(0, 40),
  };
}

async function resolveOrInitOwnerTill(auth) {
  if (auth && typeof auth === "object") {
    const shopKey = validShopKey(auth.shopKey);
    const sparkAddr = String(auth.sparkAddress || "").trim();
    if (shopKey && /^spark1[0-9a-z]+$/i.test(sparkAddr)) {
      const till = tillIdForSpark(sparkAddr);
      const existing = await getJSON(AUTH_KEY(till));
      if (!existing) {
        await setJSON(AUTH_KEY(till), { hash: hashShopKey(shopKey), createdAt: new Date().toISOString() });
        return till;
      }
      if (!hashesEqual(existing.hash, hashShopKey(shopKey))) throw err("That shop isn't yours.", 403);
      return till;
    }
  }
  return resolveShopTill(auth);
}

export async function saveShopOpsConfig(auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const prev = (await getJSON(OPS_CFG_KEY(till))) || {};
  const industry = VALID_INDUSTRIES.has(String(input?.industry || "").trim().toLowerCase())
    ? String(input.industry).trim().toLowerCase()
    : (prev.industry || "retail");
  const branchId = cleanBranchId(input?.branchId) || prev.branchId || `loc_${crypto.randomBytes(12).toString("hex")}`;
  const rawRoster = Array.isArray(input?.roster) ? input.roster : input?.employees;
  const roster = Array.isArray(rawRoster)
    ? rawRoster.map(cleanEmployee).filter(Boolean).slice(0, 50)
    : (Array.isArray(prev.roster) ? prev.roster : []);
  const cfg = {
    tillId: till,
    brandId: String(input?.brandId || prev.brandId || `br_${till}`).trim().slice(0, 48),
    branchId,
    brandName: String(input?.brandName ?? prev.brandName ?? "").trim().slice(0, 60),
    branchName: String(input?.branchName ?? prev.branchName ?? "Main Branch").trim().slice(0, 60),
    industry,
    roster,
    updatedAt: new Date().toISOString(),
  };
  await setJSON(OPS_CFG_KEY(till), cfg);
  await setJSON(OPS_BR_KEY(branchId), { till });
  return cfg;
}

export async function recordBranchOpsEvent(input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const branchId = cleanBranchId(input?.branchId);
  if (!branchId) throw err("Missing branch id.", 400);
  const map = await getJSON(OPS_BR_KEY(branchId));
  if (!map || !map.till) throw err("Unknown branch.", 404);
  const raw = input?.event && typeof input.event === "object" ? input.event : input;
  const kind = String(raw?.kind || "").trim().toLowerCase();
  if (!VALID_OPS_KINDS.has(kind)) throw err("Invalid event kind.", 400);
  const ev = {
    id: String(raw?.id || `ev_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`).slice(0, 48),
    branchId,
    kind,
    staffId: String(raw?.staffId || "owner").trim().slice(0, 40),
    staffName: String(raw?.staffName || "Owner").trim().slice(0, 60),
    roleName: String(raw?.roleName || "Owner").trim().slice(0, 48),
    kes: Math.max(0, Math.round(Number(raw?.kes) || 0)),
    sats: Math.max(0, Math.floor(Number(raw?.sats) || 0)),
    itemName: String(raw?.itemName || "").trim().slice(0, 60),
    stock: raw?.stock === undefined || raw?.stock === null ? null : Math.max(0, Math.floor(Number(raw.stock) || 0)),
    reorderAt: raw?.reorderAt === undefined || raw?.reorderAt === null ? null : Math.max(0, Math.floor(Number(raw.reorderAt) || 0)),
    note: String(raw?.note || "").trim().slice(0, 120),
    at: String(raw?.at || new Date().toISOString()).slice(0, 40),
  };
  const existing = (await getJSON(OPS_EV_KEY(map.till))) || [];
  const list = Array.isArray(existing) ? existing : [];
  if (!list.some((x) => x && x.id === ev.id)) {
    list.unshift(ev);
    await setJSON(OPS_EV_KEY(map.till), list.slice(0, 300));
  }
  return { ok: true, id: ev.id };
}

export async function getBranchRosterPublic(rawBranchId) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const branchId = cleanBranchId(rawBranchId);
  if (!branchId) throw err("Missing branch id.", 400);
  const map = await getJSON(OPS_BR_KEY(branchId));
  if (!map || !map.till) throw err("Unknown branch.", 404);
  const cfg = await getJSON(OPS_CFG_KEY(map.till));
  if (!cfg) return { branchId, industry: "retail", brandName: "", branchName: "Main Branch", roster: [] };
  return {
    branchId: cfg.branchId,
    industry: cfg.industry || "retail",
    brandName: cfg.brandName || "",
    branchName: cfg.branchName || "Main Branch",
    roster: Array.isArray(cfg.roster) ? cfg.roster : [],
    updatedAt: cfg.updatedAt || "",
  };
}

export async function getOwnerOpsDashboard(auth) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const cfg = (await getJSON(OPS_CFG_KEY(till))) || {
    tillId: till,
    brandId: `br_${till}`,
    branchId: "",
    brandName: "",
    branchName: "Main Branch",
    industry: "retail",
    roster: [],
  };
  const rawEvents = (await getJSON(OPS_EV_KEY(till))) || [];
  const events = Array.isArray(rawEvents) ? rawEvents.slice(0, 200) : [];
  const todayPrefix = new Date().toISOString().slice(0, 10);
  let todayKes = 0;
  let todaySats = 0;
  let todayCount = 0;
  const empMap = new Map();
  const latestStockByItem = new Map();
  for (const ev of events) {
    if (!ev) continue;
    if (ev.kind === "sale" && String(ev.at || "").startsWith(todayPrefix)) {
      todayKes += Number(ev.kes) || 0;
      todaySats += Number(ev.sats) || 0;
      todayCount += 1;
      const k = ev.staffId || "owner";
      const cur = empMap.get(k) || { staffId: k, staffName: ev.staffName || "Owner", roleName: ev.roleName || "Owner", kes: 0, sats: 0, count: 0 };
      cur.kes += Number(ev.kes) || 0;
      cur.sats += Number(ev.sats) || 0;
      cur.count += 1;
      empMap.set(k, cur);
    }
    if ((ev.kind === "low_stock" || ev.kind === "stock") && ev.itemName && !latestStockByItem.has(ev.itemName.toLowerCase())) {
      latestStockByItem.set(ev.itemName.toLowerCase(), ev);
    }
  }
  const lowStockAlarms = [...latestStockByItem.values()].filter(
    (ev) => ev.kind === "low_stock" || (ev.stock !== null && ev.reorderAt !== null && ev.stock <= ev.reorderAt)
  );
  return {
    config: cfg,
    events,
    summary: {
      todayKes,
      todaySats,
      todayCount,
      byEmployee: [...empMap.values()].sort((a, b) => b.kes - a.kes),
      lowStockAlarms,
    },
  };
}

// Phase 2: Automated Low-Stock Restock & B2B Purchase Orders.
// Connects any Ndalashi shop/branch to its suppliers via email notification
// and/or direct Ndalashi @altradits.com Supplier Inbox. Settlement happens
// exclusively through Spark Lightning invoice confirmation (no manual paid).
const PO_KEY = (id) => `ndpo:${id}`;
const PO_OUT_LIST = (till) => `ndpo:out:${till}`;
const PO_IN_LIST = (lnName) => `ndpo:in:${lnName}`;

function cleanEmailAddr(raw) {
  const s = String(raw || "").trim().toLowerCase();
  return s.length <= 254 && /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : "";
}

function cleanLnHandle(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/@altradits\.com$/i, "");
  return /^[a-z0-9][a-z0-9._-]{2,29}$/.test(s) ? s : "";
}

function makePoReceiptNo() {
  const d = new Date();
  const ymd = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  const rnd = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `PO-${ymd}-${rnd}`;
}

async function resolveBuyerRestockTill(auth, branchId) {
  if (auth && typeof auth === "object" && validShopKey(auth.shopKey)) {
    return resolveOrInitOwnerTill(auth);
  }
  const cleanBr = cleanBranchId(branchId);
  if (cleanBr) {
    const map = await getJSON(OPS_BR_KEY(cleanBr));
    if (map && map.till) return map.till;
  }
  throw err("Sign in with your shop first.", 403);
}

async function checkRestockPayment(po) {
  if (!po || po.status !== "invoiced" || !po.invoiceId) return po;
  try {
    const { invoiceStatusFor } = await import("./lightning-address.mjs");
    const st = await invoiceStatusFor(po.invoiceId);
    if (st === "paid") {
      const now = new Date().toISOString();
      const next = { ...po, status: "paid", paidAt: po.paidAt || now, updatedAt: now };
      await setJSON(PO_KEY(po.id), next);
      return next;
    }
  } catch { /* keep polling */ }
  return po;
}

export async function createRestockRequest(auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const buyerTillId = await resolveBuyerRestockTill(auth, input?.branchId);
  const itemName = String(input?.itemName || "").trim().slice(0, 60);
  if (!itemName) throw err("Item name is required.", 400);
  const qty = Math.max(1, Math.min(100000, Math.floor(Number(input?.qty) || 0)));
  const supplierName = String(input?.supplierName || "").trim().slice(0, 60);
  const supplierEmail = cleanEmailAddr(input?.supplierEmail);
  const supplierLnName = cleanLnHandle(input?.supplierLnName);
  if (!supplierName || (!supplierEmail && !supplierLnName)) {
    throw err("Supplier name and either email or Ndalashi address are required.", 400);
  }
  const id = `po_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
  const now = new Date().toISOString();
  const buyerShopName = String(input?.buyerShopName || "Ndalashi Shop").trim().slice(0, 60);
  const buyerTown = String(input?.buyerTown || "").trim().slice(0, 60);
  const po = {
    id,
    receiptNo: makePoReceiptNo(),
    buyerTillId,
    buyerBranchId: cleanBranchId(input?.branchId),
    buyerShopName,
    buyerTown,
    itemId: String(input?.itemId || "").trim().slice(0, 48),
    itemName,
    currentStock: Math.max(0, Math.floor(Number(input?.currentStock) || 0)),
    reorderAt: Math.max(0, Math.floor(Number(input?.reorderAt) || 0)),
    qty,
    supplierName,
    supplierEmail,
    supplierLnName,
    supplierAddress: supplierLnName ? `${supplierLnName}@altradits.com` : "",
    note: String(input?.note || "").trim().slice(0, 140),
    routeZone: String(input?.routeZone || "").trim().slice(0, 40),
    batchNo: "",
    dispatchNote: "",
    status: "requested",
    totalKes: 0,
    sats: 0,
    invoiceId: "",
    invoicePr: "",
    emailed: false,
    createdAt: now,
    updatedAt: now,
    paidAt: "",
    dispatchedAt: "",
    deliveredAt: "",
  };

  if (supplierEmail) {
    try {
      const { sendEmail } = await import("./email.js");
      const lines = [
        `Restock request from ${buyerShopName}${buyerTown ? ` (${buyerTown})` : ""}.`,
        `Item: ${itemName}`,
        `Quantity required: ${qty}`,
        `Current stock: ${po.currentStock} (alarm at ${po.reorderAt})`,
        po.note ? `Note: ${po.note}` : "",
        `Reference: ${po.receiptNo}`,
        supplierLnName
          ? "Open Ndalashi POS -> Dashboard -> Restock to accept with a Lightning invoice."
          : "Reply to confirm delivery and price, or open Ndalashi POS to send a Lightning invoice.",
      ].filter(Boolean).join("\n");
      const mailRes = await sendEmail({
        to: supplierEmail,
        subject: `Restock request: ${qty} x ${itemName} (${buyerShopName})`,
        text: lines,
        cta: { label: "Open Ndalashi POS", url: "https://altradits.com/ndalashi" },
        kind: "ndalashi",
      });
      po.emailed = Boolean(mailRes && mailRes.ok);
    } catch { /* non-blocking if mail transport is offline */ }
  }

  await setJSON(PO_KEY(id), po);
  await pushId(PO_OUT_LIST(buyerTillId), id, 200);
  if (supplierLnName) await pushId(PO_IN_LIST(supplierLnName), id, 200);
  return po;
}

export async function listRestockOrders(auth, opts = {}) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const role = String(opts?.role || "buyer").toLowerCase();
  if (role === "supplier") {
    await resolveOrInitOwnerTill(auth);
    const lnName = cleanLnHandle(opts?.lnName);
    if (!lnName) return [];
    const ids = await listIds(PO_IN_LIST(lnName), 100);
    const recs = await getMany("ndpo", ids);
    const byId = new Map(recs.filter((r) => r && r.id).map((r) => [r.id, r]));
    const ordered = ids.map((i) => byId.get(i)).filter(Boolean);
    return Promise.all(ordered.map((r) => checkRestockPayment(r)));
  }
  const buyerTillId = await resolveBuyerRestockTill(auth, opts?.branchId);
  const ids = await listIds(PO_OUT_LIST(buyerTillId), 100);
  const recs = await getMany("ndpo", ids);
  const byId = new Map(recs.filter((r) => r && r.id).map((r) => [r.id, r]));
  const ordered = ids.map((i) => byId.get(i)).filter(Boolean);
  return Promise.all(ordered.map((r) => checkRestockPayment(r)));
}

export async function acceptRestockOrder(id, auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  await resolveOrInitOwnerTill(auth);
  const po = await getJSON(PO_KEY(id));
  if (!po) throw err("That restock order isn't known.", 404);
  if (po.status !== "requested") throw err("That restock order is already handled.", 409);
  const actorLn = cleanLnHandle(input?.supplierLnName);
  if (!po.supplierLnName || actorLn !== po.supplierLnName) throw err("Only the named Ndalashi supplier can invoice this order.", 403);
  const totalKes = Math.round(Number(input?.totalKes) || 0);
  if (!(totalKes > 0)) throw err("Enter the total invoice amount in KSh.", 400);
  const quote = await walletSatsQuote(totalKes);
  const { mintOrderInvoiceFor } = await import("./lightning-address.mjs");
  const inv = await mintOrderInvoiceFor(po.supplierLnName, quote.sats, `Restock ${po.qty}x ${po.itemName}`);
  if (!inv || !inv.id || !inv.pr) throw err("Could not mint a Lightning invoice right now.", 503);
  const now = new Date().toISOString();
  const next = {
    ...po,
    status: "invoiced",
    totalKes: quote.kes,
    sats: quote.sats,
    invoiceId: inv.id,
    invoicePr: inv.pr,
    deliveryNote: String(input?.deliveryNote || "").trim().slice(0, 140),
    updatedAt: now,
  };
  await setJSON(PO_KEY(po.id), next);
  return next;
}

export async function declineRestockOrder(id, auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  await resolveOrInitOwnerTill(auth);
  const po = await getJSON(PO_KEY(id));
  if (!po) throw err("That restock order isn't known.", 404);
  const actorLn = cleanLnHandle(input?.supplierLnName);
  if (!po.supplierLnName || actorLn !== po.supplierLnName) throw err("Only the named Ndalashi supplier can decline this order.", 403);
  if (po.status !== "requested" && po.status !== "invoiced") throw err("That restock order can't be declined now.", 409);
  const next = { ...po, status: "declined", updatedAt: new Date().toISOString() };
  await setJSON(PO_KEY(po.id), next);
  return next;
}

export async function dispatchRestockOrder(id, auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  await resolveOrInitOwnerTill(auth);
  const po0 = await getJSON(PO_KEY(id));
  if (!po0) throw err("That restock order isn't known.", 404);
  const actorLn = cleanLnHandle(input?.supplierLnName);
  if (!po0.supplierLnName || actorLn !== po0.supplierLnName) throw err("Only the named Ndalashi supplier can dispatch this order.", 403);
  const po = await checkRestockPayment(po0);
  if (po.status !== "paid") throw err("Wait for the buyer to pay the invoice before dispatching.", 409);
  const now = new Date().toISOString();
  const next = {
    ...po,
    status: "dispatched",
    routeZone: String(input?.routeZone ?? po.routeZone ?? "").trim().slice(0, 40),
    batchNo: String(input?.batchNo ?? po.batchNo ?? "").trim().slice(0, 32),
    dispatchNote: String(input?.dispatchNote || "").trim().slice(0, 140),
    dispatchedAt: now,
    updatedAt: now,
  };
  await setJSON(PO_KEY(po.id), next);
  return next;
}

export async function deliverRestockOrder(id, auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const buyerTillId = await resolveBuyerRestockTill(auth, input?.branchId);
  const po0 = await getJSON(PO_KEY(id));
  if (!po0) throw err("That restock order isn't known.", 404);
  if (po0.buyerTillId !== buyerTillId) throw err("That restock order isn't yours.", 403);
  const po = await checkRestockPayment(po0);
  if (po.status !== "paid" && po.status !== "dispatched") throw err("Pay the supplier invoice before confirming delivery.", 409);
  const now = new Date().toISOString();
  const next = { ...po, status: "delivered", deliveredAt: now, updatedAt: now };
  await setJSON(PO_KEY(po.id), next);
  return next;
}

// Phase 4: Manufacturer Production Batches & BOM Depletion Log.
const BATCH_KEY = (till) => `ndbat:${till}`;

function makeBatchNo() {
  const d = new Date();
  const ymd = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  return `LOT-${ymd}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

export async function recordProductionBatch(auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const itemName = String(input?.itemName || "").trim().slice(0, 60);
  if (!itemName) throw err("Enter the finished product name.", 400);
  const qty = Math.max(0, Math.min(1000000, Math.floor(Number(input?.qty) || 0)));
  if (!(qty >= 1)) throw err("Batch quantity must be at least 1.", 400);
  const batchNo = String(input?.batchNo || "").trim().slice(0, 32) || makeBatchNo();
  const rawDep = Array.isArray(input?.depleted) ? input.depleted : [];
  const depleted = rawDep
    .map((d) => ({
      itemId: String(d?.itemId || "").trim().slice(0, 48),
      name: String(d?.name || "").trim().slice(0, 60),
      used: Math.max(0, Math.floor(Number(d?.used) || 0)),
      remaining: Math.max(0, Math.floor(Number(d?.remaining) || 0)),
    }))
    .filter((d) => d.name && d.used > 0)
    .slice(0, 20);
  const rec = {
    id: `bat_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    branchId: cleanBranchId(input?.branchId),
    itemId: String(input?.itemId || "").trim().slice(0, 48),
    itemName,
    qty,
    batchNo,
    depleted,
    note: String(input?.note || "").trim().slice(0, 140),
    at: new Date().toISOString(),
  };
  const prev = (await getJSON(BATCH_KEY(till))) || [];
  const list = [rec, ...(Array.isArray(prev) ? prev : [])].slice(0, 200);
  await setJSON(BATCH_KEY(till), list);
  return { batch: rec, batches: list };
}

export async function listProductionBatches(auth) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const raw = await getJSON(BATCH_KEY(till));
  return Array.isArray(raw) ? raw : [];
}

// Phase 5: Service Industry Tickets (Garage Job Cards, Restaurant Kitchen
// Tickets, Salon Service Logs, Field Dispatch Jobs). Non-custodial operational
// records only; payments settle exclusively over Lightning via Spark.
const SVC_TKT_KEY = (till) => `ndsvc:${till}`;
const VALID_SVC_STATUS = new Set(["open", "quoted", "preparing", "repairing", "onsite", "ready", "completed", "paid", "cancelled"]);

export async function saveServiceTicket(auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveBuyerRestockTill(auth, input?.branchId);
  const industry = VALID_INDUSTRIES.has(String(input?.industry || "").trim().toLowerCase())
    ? String(input.industry).trim().toLowerCase()
    : "solo_service";
  const ref = String(input?.ref || "").trim().slice(0, 60);
  if (!ref) throw err("Enter a table, vehicle plate, or job reference.", 400);
  const status = VALID_SVC_STATUS.has(String(input?.status || "").trim().toLowerCase())
    ? String(input.status).trim().toLowerCase()
    : "open";
  const rawLines = Array.isArray(input?.lines) ? input.lines : [];
  const lines = rawLines
    .map((l) => ({
      id: String(l?.id || "").trim().slice(0, 48),
      name: String(l?.name || "").trim().slice(0, 60),
      price: Math.max(0, Math.round(Number(l?.price) || 0)),
      qty: Math.max(1, Math.min(10000, Math.floor(Number(l?.qty) || 0))),
    }))
    .filter((l) => l.name && l.qty >= 1)
    .slice(0, 40);
  const computedTotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const totalKes = Math.max(0, Math.round(Number(input?.totalKes) || computedTotal));
  const commissionPct = Math.max(0, Math.min(100, Number(input?.commissionPct) || 0));
  const commissionKes = Math.round((totalKes * commissionPct) / 100);
  const now = new Date().toISOString();
  const prevRaw = await getJSON(SVC_TKT_KEY(till));
  const prev = Array.isArray(prevRaw) ? prevRaw : [];
  const cleanId = String(input?.id || "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
  const existing = cleanId ? prev.find((t) => t && t.id === cleanId) : null;
  const ticket = {
    id: existing ? existing.id : (cleanId || `svc_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`),
    branchId: cleanBranchId(input?.branchId),
    industry,
    ref,
    note: String(input?.note ?? existing?.note ?? "").trim().slice(0, 180),
    pinUrl: String(input?.pinUrl ?? existing?.pinUrl ?? "").trim().slice(0, 240),
    proofNote: String(input?.proofNote ?? existing?.proofNote ?? "").trim().slice(0, 180),
    assignedTo: String(input?.assignedTo ?? existing?.assignedTo ?? "").trim().slice(0, 60),
    commissionPct,
    commissionKes,
    lines: lines.length ? lines : (existing?.lines || []),
    totalKes,
    status,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  const next = [ticket, ...prev.filter((t) => t && t.id !== ticket.id)].slice(0, 200);
  await setJSON(SVC_TKT_KEY(till), next);
  return { ticket, tickets: next };
}

export async function listServiceTickets(auth, opts = {}) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveBuyerRestockTill(auth, opts?.branchId);
  const raw = await getJSON(SVC_TKT_KEY(till));
  return Array.isArray(raw) ? raw : [];
}

// Phase 3: Brand HQ, Multi-Branch Provisioning, Franchise Royalty Invoices &
// Inter-Branch Stock Transfers. Every branch inherits the Brand's Industry
// Template and HQ Master Catalog while keeping local stock and local staff.
const BRAND_KEY = (till) => `ndbr:${till}`;
const TRANSFER_KEY = (till) => `ndtr:${till}`;
const ROYALTY_KEY = (till) => `ndroy:${till}`;

function cleanMasterItem(raw) {
  const name = String(raw?.name || "").trim().slice(0, 60);
  if (!name) return null;
  const out = {
    id: String(raw?.id || "").trim().slice(0, 48) || `mi_${crypto.randomBytes(4).toString("hex")}`,
    name,
    price: Math.max(0, Math.round(Number(raw?.price) || 0)),
    code: String(raw?.code || "").trim().slice(0, 64),
  };
  if (raw?.reorderAt !== undefined && raw?.reorderAt !== null && raw?.reorderAt !== "") {
    out.reorderAt = Math.max(0, Math.floor(Number(raw.reorderAt) || 0));
  }
  if (raw?.reorderQty !== undefined && raw?.reorderQty !== null && raw?.reorderQty !== "") {
    const rq = Math.floor(Number(raw.reorderQty) || 0);
    if (rq > 0) out.reorderQty = rq;
  }
  if (typeof raw?.unit === "string" && raw.unit.trim()) out.unit = raw.unit.trim().slice(0, 16);
  return out;
}

function defaultBrandRecord(till) {
  return {
    brandId: `br_${till}`,
    tillId: till,
    brandName: "",
    industry: "retail",
    hqLnName: "",
    royaltyBps: 0,
    allowPriceOverride: true,
    masterCatalog: [],
    branches: [],
    updatedAt: "",
  };
}

export async function saveBrandHq(auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const prev = (await getJSON(BRAND_KEY(till))) || defaultBrandRecord(till);
  const industry = VALID_INDUSTRIES.has(String(input?.industry || "").trim().toLowerCase())
    ? String(input.industry).trim().toLowerCase()
    : (prev.industry || "retail");
  const masterCatalog = Array.isArray(input?.masterCatalog)
    ? input.masterCatalog.map(cleanMasterItem).filter(Boolean).slice(0, 200)
    : (Array.isArray(prev.masterCatalog) ? prev.masterCatalog : []);
  const royaltyBps = input?.royaltyBps === undefined
    ? (prev.royaltyBps || 0)
    : Math.max(0, Math.min(5000, Math.floor(Number(input.royaltyBps) || 0)));
  const brand = {
    ...prev,
    brandId: prev.brandId || `br_${till}`,
    tillId: till,
    brandName: String(input?.brandName ?? prev.brandName ?? "").trim().slice(0, 60),
    industry,
    hqLnName: cleanLnHandle(input?.hqLnName ?? prev.hqLnName),
    royaltyBps,
    allowPriceOverride: input?.allowPriceOverride === undefined ? (prev.allowPriceOverride !== false) : Boolean(input.allowPriceOverride),
    masterCatalog,
    updatedAt: new Date().toISOString(),
  };
  await setJSON(BRAND_KEY(till), brand);
  return brand;
}

export async function createBrandBranch(auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const brand = (await getJSON(BRAND_KEY(till))) || defaultBrandRecord(till);
  const name = String(input?.name || "").trim().slice(0, 60);
  if (!name) throw err("Enter a branch name.", 400);
  const industry = VALID_INDUSTRIES.has(String(input?.industry || "").trim().toLowerCase())
    ? String(input.industry).trim().toLowerCase()
    : (brand.industry || "retail");
  const ownership = input?.ownership === "franchisee" ? "franchisee" : "company";
  const branchId = `loc_${crypto.randomBytes(10).toString("hex")}`;
  const royaltyBps = ownership === "franchisee"
    ? Math.max(0, Math.min(5000, Math.floor(Number(input?.royaltyBps ?? brand.royaltyBps) || 0)))
    : 0;
  const branch = {
    branchId,
    name,
    town: String(input?.town || "").trim().slice(0, 60),
    industry,
    ownership,
    royaltyBps,
    allowPriceOverride: input?.allowPriceOverride === undefined ? (brand.allowPriceOverride !== false) : Boolean(input.allowPriceOverride),
    franchiseeLnName: ownership === "franchisee" ? cleanLnHandle(input?.franchiseeLnName) : "",
    active: true,
    createdAt: new Date().toISOString(),
  };
  const branches = [...(Array.isArray(brand.branches) ? brand.branches : []), branch].slice(0, 100);
  const nextBrand = { ...brand, branches, updatedAt: new Date().toISOString() };
  await setJSON(BRAND_KEY(till), nextBrand);
  await setJSON(OPS_BR_KEY(branchId), { till, branchName: branch.name, industry: branch.industry, ownership: branch.ownership });
  return { branch, brand: nextBrand };
}

export async function recordBranchTransfer(auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const brand = (await getJSON(BRAND_KEY(till))) || defaultBrandRecord(till);
  const fromBranchId = cleanBranchId(input?.fromBranchId);
  const toBranchId = cleanBranchId(input?.toBranchId);
  const itemName = String(input?.itemName || "").trim().slice(0, 60);
  const qty = Math.max(1, Math.min(100000, Math.floor(Number(input?.qty) || 0)));
  if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) throw err("Pick two different branches for a transfer.", 400);
  if (!itemName) throw err("Enter the item to transfer.", 400);
  const findName = (id) => (brand.branches || []).find((b) => b.branchId === id)?.name || id;
  const transfer = {
    id: `tr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    fromBranchId,
    fromBranchName: findName(fromBranchId),
    toBranchId,
    toBranchName: findName(toBranchId),
    itemName,
    qty,
    note: String(input?.note || "").trim().slice(0, 120),
    at: new Date().toISOString(),
  };
  const prev = (await getJSON(TRANSFER_KEY(till))) || [];
  const list = [transfer, ...(Array.isArray(prev) ? prev : [])].slice(0, 200);
  await setJSON(TRANSFER_KEY(till), list);
  return { transfer, transfers: list };
}

export async function createRoyaltyInvoice(auth, input) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const brand = (await getJSON(BRAND_KEY(till))) || defaultBrandRecord(till);
  const branchId = cleanBranchId(input?.branchId);
  const branch = (brand.branches || []).find((b) => b.branchId === branchId);
  if (!branch) throw err("Branch not found.", 404);
  const hqLn = cleanLnHandle(input?.hqLnName || brand.hqLnName);
  if (!hqLn) throw err("Set your Brand HQ @altradits.com address first.", 400);
  const grossKes = Math.max(0, Math.round(Number(input?.grossKes) || 0));
  const bps = Math.max(0, Math.min(5000, Math.floor(Number(input?.royaltyBps ?? branch.royaltyBps ?? brand.royaltyBps) || 0)));
  const royaltyKes = Math.max(1, Math.round(Number(input?.royaltyKes) || Math.round((grossKes * bps) / 10000)));
  const quote = await walletSatsQuote(royaltyKes);
  const { mintOrderInvoiceFor } = await import("./lightning-address.mjs");
  const inv = await mintOrderInvoiceFor(hqLn, quote.sats, `Royalty ${branch.name}`);
  if (!inv || !inv.id || !inv.pr) throw err("Could not mint a royalty invoice right now.", 503);
  const rec = {
    id: `roy_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    branchId: branch.branchId,
    branchName: branch.name,
    grossKes,
    royaltyBps: bps,
    royaltyKes: quote.kes,
    sats: quote.sats,
    hqAddress: `${hqLn}@altradits.com`,
    invoiceId: inv.id,
    invoicePr: inv.pr,
    status: "invoiced",
    createdAt: new Date().toISOString(),
    paidAt: "",
  };
  const prev = (await getJSON(ROYALTY_KEY(till))) || [];
  const list = [rec, ...(Array.isArray(prev) ? prev : [])].slice(0, 100);
  await setJSON(ROYALTY_KEY(till), list);
  return { royalty: rec, royalties: list };
}

export async function getBrandSummary(auth) {
  if (!ndWalletOn()) throw err("Shop wallet checkout isn't open yet.", 501);
  const till = await resolveOrInitOwnerTill(auth);
  const brand = (await getJSON(BRAND_KEY(till))) || defaultBrandRecord(till);
  const rawEvents = (await getJSON(OPS_EV_KEY(till))) || [];
  const events = Array.isArray(rawEvents) ? rawEvents : [];
  const transfers = (await getJSON(TRANSFER_KEY(till))) || [];
  const rawRoyalties = (await getJSON(ROYALTY_KEY(till))) || [];
  let royaltyChanged = false;
  const royalties = [];
  for (const r of (Array.isArray(rawRoyalties) ? rawRoyalties : [])) {
    if (r && r.status === "invoiced" && r.invoiceId) {
      try {
        const { invoiceStatusFor } = await import("./lightning-address.mjs");
        if ((await invoiceStatusFor(r.invoiceId)) === "paid") {
          royalties.push({ ...r, status: "paid", paidAt: r.paidAt || new Date().toISOString() });
          royaltyChanged = true;
          continue;
        }
      } catch {}
    }
    royalties.push(r);
  }
  if (royaltyChanged) await setJSON(ROYALTY_KEY(till), royalties);

  const today = new Date().toISOString().slice(0, 10);
  const statMap = new Map();
  for (const b of (brand.branches || [])) {
    statMap.set(b.branchId, {
      branchId: b.branchId,
      name: b.name,
      town: b.town || "",
      industry: b.industry || brand.industry || "retail",
      ownership: b.ownership || "company",
      royaltyBps: b.royaltyBps || 0,
      todayKes: 0,
      todaySats: 0,
      todayCount: 0,
    });
  }
  for (const ev of events) {
    if (!ev || ev.kind !== "sale" || !String(ev.at || "").startsWith(today)) continue;
    const bid = ev.branchId || "main";
    const cur = statMap.get(bid) || {
      branchId: bid,
      name: bid === "main" ? "Main Branch" : bid,
      town: "",
      industry: brand.industry || "retail",
      ownership: "company",
      royaltyBps: 0,
      todayKes: 0,
      todaySats: 0,
      todayCount: 0,
    };
    cur.todayKes += Number(ev.kes) || 0;
    cur.todaySats += Number(ev.sats) || 0;
    cur.todayCount += 1;
    statMap.set(bid, cur);
  }
  const branchStats = [...statMap.values()].map((s) => ({
    ...s,
    royaltyDueKes: s.ownership === "franchisee" && s.royaltyBps > 0
      ? Math.round((s.todayKes * s.royaltyBps) / 10000)
      : 0,
  }));
  return { brand, branchStats, transfers: Array.isArray(transfers) ? transfers : [], royalties };
}

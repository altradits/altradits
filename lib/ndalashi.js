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

const err = (message, status = 400) => Object.assign(new Error(message), { status });

// The till id, derived from the number: the same number always reopens
// the same till. It never leaves the server; only invoice hashes do.
export function tillIdFor(phone) {
  return `nd${crypto.createHash("sha256").update(`ndalashi:v1:${phone}`).digest("base64url").slice(0, 12)}`;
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

function cleanCatalog(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list.slice(0, 200)) {
    const name = String(raw?.name ?? "").trim().slice(0, 60);
    if (!name) continue;
    const price = Math.max(0, Math.round(Number(raw.price) || 0));
    const fromStock = Number(raw.stock) > 2 ? "in" : Number(raw.stock) > 0 ? "low" : "out";
    const avail = ["in", "low", "out"].includes(raw.avail) ? raw.avail : fromStock;
    out.push({ name, price, avail });
  }
  return out;
}

function cleanPublished(rec) {
  if (!rec || typeof rec !== "object") return null;
  const name = String(rec.name ?? "").trim().slice(0, 60);
  if (!name || !String(rec.tillId || "").trim()) return null;
  const sparkAddress = String(rec.sparkAddress ?? "").trim();
  return {
    tillId: String(rec.tillId).trim().slice(0, 40),
    name,
    town: String(rec.town ?? "").trim().slice(0, 60),
    riderFee: Math.max(0, Math.round(Number(rec.riderFee) || 0)),
    sparkAddress: /^spark1[0-9a-z]+$/i.test(sparkAddress) ? sparkAddress : "",
    catalog: cleanCatalog(rec.catalog),
    publishedAt: String(rec.publishedAt || ""),
  };
}

export async function publishShop(input) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const phone = normalizePhone(input?.phone);
  const name = String(input?.name ?? "").trim().slice(0, 60);
  if (!name) throw err("Give your shop a name to publish.", 400);
  const town = String(input?.town ?? "").trim().slice(0, 60);
  const sparkAddress = String(input?.sparkAddress ?? "").trim();
  if (sparkAddress && !/^spark1[0-9a-z]+$/i.test(sparkAddress)) throw err("That doesn't look like a Spark address.", 400);
  const till = tillIdFor(phone);
  const rec = {
    tillId: till, name, town, riderFee: Math.max(0, Math.round(Number(input?.riderFee) || 0)), sparkAddress,
    walletOn: Boolean(sparkAddress),
    catalog: cleanCatalog(input?.catalog),
    publishedAt: new Date().toISOString(),
  };
  await setJSON(pubKey(till), rec);
  const ids = await listIds(PUB_LIST, 500);
  if (!ids.includes(till)) await pushId(PUB_LIST, till);
  return rec;
}

export async function unpublishShop(phoneInput) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const till = tillIdFor(normalizePhone(phoneInput));
  await deleteKeys([pubKey(till)]);
  await removeFromList(PUB_LIST, [till]);
  return { unpublished: true };
}

export async function listShops() {
  const ids = [...new Set(await listIds(PUB_LIST, 500))];
  const recs = (await getMany("ndpub", ids)).map(cleanPublished).filter(Boolean);
  const byId = new Map(recs.map((r) => [r.tillId, r]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

export async function getShop(tillId) {
  const id = String(tillId || "").trim().slice(0, 40);
  if (!id) return null;
  return cleanPublished(await getJSON(pubKey(id)));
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

function publicOrder(rec) {
  return {
    id: rec.id, tillId: rec.tillId, items: rec.items, totalKes: rec.totalKes,
    fulfilment: rec.fulfilment, customerName: rec.customer?.name || "", note: rec.note || "",
    status: rec.status, pickupCode: rec.pickupCode || "", sats: rec.sats ?? null, rate: rec.rate ?? null,
    satsLockedAt: rec.satsLockedAt || "", satsOpen: ndWalletOn(), riderFee: rec.riderFee ?? null,
    invoicePr: rec.invoicePr || "", invoiceId: rec.invoiceId || "",
    sparkAddress: rec.sparkAddress || "", riderName: rec.riderName || "",
    createdAt: rec.createdAt, updatedAt: rec.updatedAt, acceptedAt: rec.acceptedAt || "", paidAt: rec.paidAt || "",
  };
}
const shopOrder = (rec) => ({ ...publicOrder(rec), customerPhone: rec.customer?.phone || "" });

function priceOrderItems(rawItems, catalog) {
  if (!Array.isArray(rawItems) || !rawItems.length) return null;
  const byName = new Map((catalog || []).map((c) => [c.name, c]));
  const items = []; let total = 0;
  for (const raw of rawItems.slice(0, 50)) {
    const name = String(raw?.name ?? "").trim().slice(0, 60);
    const qty = Math.floor(Number(raw?.qty) || 0);
    const cat = byName.get(name);
    if (!cat || qty < 1 || qty > 99) return null;
    items.push({ name, price: cat.price, qty });
    total += cat.price * qty;
  }
  if (!items.length || !(total > 0)) return null;
  return { items, total };
}

export async function createOrder(input) {
  if (!ndalashiOn()) throw err("Ndalashi isn't open yet.", 501);
  const tillId = String(input?.tillId || "").trim().slice(0, 40);
  const shop = tillId ? cleanPublished(await getJSON(pubKey(tillId))) : null;
  if (!shop) throw err("That shop isn't published.", 404);
  const priced = priceOrderItems(input?.items, shop.catalog);
  if (!priced) throw err("Those items aren't on the shop's published list.", 400);
  const custName = String(input?.customerName ?? "").trim().slice(0, 60);
  const custPhone = String(input?.customerPhone ?? "").trim().slice(0, 20);
  if (!custName || !custPhone) throw err("Your name and phone let the shop reach you.", 400);
  const now = new Date().toISOString();
  const rec = {
    id: newOrderId(), tillId, items: priced.items, totalKes: priced.total,
    fulfilment: input?.fulfilment === "delivery" ? "delivery" : "pickup",
    customer: { name: custName, phone: custPhone },
    note: String(input?.note ?? "").trim().slice(0, 200),
    status: "requested", pickupCode: newPickupCode(), sats: null, rate: null, satsLockedAt: "",
    riderFee: shop.riderFee || 0, invoiceId: "", invoicePr: "",
    sparkAddress: shop.sparkAddress || "", riderName: "",
    createdAt: now, updatedAt: now, acceptedAt: "", paidAt: "",
  };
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

function requireShop(rec, phoneInput) {
  if (tillIdFor(normalizePhone(phoneInput)) !== rec.tillId) throw err("That order isn't yours.", 403);
}

async function transitionOrder(id, phone, allowedFrom, apply) {
  const rec0 = await loadOrder(id);
  if (!rec0) throw err("That order isn't known.", 404);
  requireShop(rec0, phone);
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

export async function acceptOrder(id, phone) {
  const rec = await transitionOrder(id, phone, ["requested", "released"], (r) => ({
    status: "accepted", acceptedAt: r.acceptedAt || new Date().toISOString(), sats: null, rate: null, satsLockedAt: "",
  }));
  return shopOrder(await ensurePayInfo(rec));
}
export async function declineOrder(id, phone) {
  return shopOrder(await transitionOrder(id, phone, ["requested", "released"], () => ({ status: "declined" })));
}
export async function releaseOrder(id, phone) {
  return shopOrder(await transitionOrder(id, phone, ["accepted"], () => ({ status: "released", sats: null, rate: null, satsLockedAt: "" })));
}
export async function markOrderPaid(id, phone) {
  return shopOrder(await transitionOrder(id, phone, ["accepted"], () => ({ status: "paid", paidAt: new Date().toISOString() })));
}
export async function advanceOrder(id, phone, riderName) {
  const rec0 = await loadOrder(id);
  if (!rec0) throw err("That order isn't known.", 404);
  requireShop(rec0, phone);
  let apply = null;
  if (rec0.status === "paid") {
    apply = rec0.fulfilment === "delivery"
      ? { status: "out", riderName: String(riderName ?? "").trim().slice(0, 60) }
      : { status: "ready" };
  } else if (rec0.status === "ready" || rec0.status === "out") {
    apply = { status: "done" };
  }
  if (!apply) throw err("That order can't move from there.", 409);
  const rec = { ...rec0, ...apply, updatedAt: new Date().toISOString() };
  await setJSON(ORD_KEY(rec.id), rec);
  return shopOrder(rec);
}

export async function getOrderPublic(id) {
  const rec = await loadOrder(id);
  if (!rec) return null;
  return publicOrder(await ensurePayInfo(rec));
}

export async function listShopOrders(phoneInput) {
  const till = tillIdFor(normalizePhone(phoneInput));
  const ids = await listIds(ordListKey(till), 200);
  const recs = await getMany("ndo", ids);
  const byId = new Map(recs.filter((r) => r && r.id).map((r) => [r.id, r]));
  return ids.map((i) => byId.get(i)).filter(Boolean).map(shopOrder);
}

// The shop phone attaches the invoice it minted for this order (memo
// carries the pickup code). Payment detection then keys on the invoice
// itself, never on amount alone. One invoice per order, shop-only.
export async function attachOrderInvoice(id, phone, input) {
  const rec0 = await loadOrder(id);
  if (!rec0) throw err("That order isn't known.", 404);
  requireShop(rec0, phone);
  if (rec0.status !== "accepted") throw err("That order can't take an invoice from there.", 409);
  const invoiceId = String(input?.invoiceId ?? "").trim().slice(0, 120);
  const invoicePr = String(input?.invoicePr ?? "").trim().slice(0, 1500);
  if (!invoiceId || !invoicePr) throw err("Send the invoice id and invoice string.", 400);
  if (rec0.invoiceId && rec0.invoiceId !== invoiceId) throw err("That order already has its invoice.", 409);
  const rec = { ...rec0, invoiceId, invoicePr, updatedAt: new Date().toISOString() };
  await setJSON(ORD_KEY(rec.id), rec);
  return shopOrder(rec);
}

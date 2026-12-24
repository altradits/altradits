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
    tillId: till, name, town, sparkAddress,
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

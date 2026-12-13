// Artist billing: the active-month fee. Studios pay nothing while quiet; any
// month with a completed sale raises one flat invoice, payable in sats on
// our node (automatic receipt) or to the fallback wallet with an admin
// check. Duplicates become credit, never refunds. Records are never lost.
//
// Money rules, enforced below, not just written here:
// - No deduction exists: Lightning is push-only, so collection is invoice,
//   reminders, and pause-on-nonpay. Nothing pulls from anyone.
// - 14 days grace past month end. An open wallet claim pauses enforcement.
// - First-confirmed payment wins; any second one credits the next month.
// - kTown shops are never billed: the free till promise stands.
import { getJSON, setJSON, listIds, getMany } from "./store.js";

export const ART_FEE_KES_DEFAULT = 200;
export const GRACE_DAYS = 14;
export const MAX_CLAIM_ATTEMPTS = 2;

export function artFeeKes() {
  const n = Number.parseInt(String(process.env.ART_FEE_KES || ""), 10);
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : ART_FEE_KES_DEFAULT;
}

// Invoice provider, injected in tests. Real one talks to our own node.
let invoices = null;
export const setBillingInvoices = (p) => { invoices = p; };
async function node() {
  if (invoices) return invoices;
  const ln = await import("./lightning.js");
  return { create: (o) => ln.createInvoice({ ...o, nodeOnly: true }), paid: (hash) => ln.invoicePaid({ provider: "lnd", paymentHash: hash }),
    rate: () => ln.btcKes() };
}

const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
const prevMonthKey = (d = new Date()) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return t.toISOString().slice(0, 7);
};
// Grace ends 14 days after the month's last day, 23:59 UTC.
const graceEnd = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0, 23, 59, 59) + GRACE_DAYS * 864e5).toISOString();
};

const dueKey = (id, ym) => `art:due:${id}:${ym}`;
const creditKey = (id) => `art:credit:${id}`;

async function studioMerchants() {
  const ids = await listIds("ktowns", 100000);
  const all = await getMany("kt", ids);
  return (all || []).filter((m) => m && m.face === "studio");
}

async function completedSales(id, ym) {
  const entries = await getMany("kte", await listIds(`kt:tx:${id}`, 5000));
  return (entries || []).filter((e) => e && e.status === "completed" && typeof e.confirmedAt === "string" && e.confirmedAt.slice(0, 7) === ym);
}

// One due per studio per month with sales. Idempotent: reruns change
// nothing. Existing credit covers the fee first (partial credit reduces it).
export async function issueDues(ym = prevMonthKey(), now = new Date()) {
  const { artOn } = await import("./ktown.js");
  if (!artOn()) return [];
  const issued = [];
  for (const m of await studioMerchants()) {
    const sales = await completedSales(m.id, ym);
    if (!sales.length) continue;
    if (await getJSON(dueKey(m.id, ym))) continue;
    const credit = Number((await getJSON(creditKey(m.id)))?.kes || 0);
    const fee = artFeeKes();
    const applied = Math.min(credit, fee);
    if (applied > 0) await setJSON(creditKey(m.id), { kes: credit - applied, at: now.toISOString(), note: `covered ${ym}` });
    const due = { merchantId: m.id, month: ym, sales: sales.length, kesFee: fee - applied, creditApplied: applied,
      status: applied >= fee ? "paid" : "unpaid", satsFee: null, rate: null, rateAt: null,
      invoiceHash: null, invoiceAt: null, claim: null, claimAttempts: 0,
      receiptNo: null, paidAt: null, method: null, createdAt: now.toISOString() };
    if (due.status === "paid") {
      due.paidAt = due.createdAt;
      due.method = "credit";
      due.receiptNo = await nextReceiptNo(ym);
    }
    await setJSON(dueKey(m.id, ym), due);
    issued.push(due);
  }
  return issued;
}

export async function nextReceiptNo(ym) {
  const k = `art:receipt:${ym}`;
  const n = Number((await getJSON(k))?.n || 0) + 1;
  await setJSON(k, { n });
  return `ART-${ym}-${String(n).padStart(4, "0")}`;
}

// The pay view: a node invoice for the due, priced now in sats. One live
// invoice per due; asking again returns the same one until it lapses.
export async function payDue(merchantId, ym) {
  const due = await getJSON(dueKey(merchantId, ym));
  if (!due) throw Object.assign(new Error("No fee due."), { status: 404 });
  if (due.status === "paid") return due;
  if (due.invoiceHash && due.bolt11 && due.expiresAt && new Date(due.expiresAt) > new Date()) {
    return { ...due, bolt11: due.bolt11 }; // one live invoice per due
  }
  const inv = await node();
  const rate = await inv.rate().catch(() => null);
  if (!Number.isFinite(rate) || rate <= 0) throw Object.assign(new Error("The node is offline. Pay to the wallet address instead."), { status: 503, walletFallback: true });
  const sats = Math.max(1, Math.round((due.kesFee / rate) * 1e8));
  const created = await inv.create({ sats, memo: `Art till fee ${ym}`, expiry: 3600 });
  due.satsFee = sats;
  due.rate = Math.round(rate);
  due.rateAt = new Date().toISOString();
  due.invoiceHash = created.paymentHash;
  due.bolt11 = created.bolt11;
  due.invoiceAt = due.rateAt;
  due.expiresAt = created.expiresAt || null;
  await setJSON(dueKey(merchantId, ym), due);
  return { ...due, bolt11: created.bolt11 };
}

// Poll the node invoice. First confirmation wins: a paid invoice closes the
// due and retires any open wallet claim as superseded.
export async function checkDue(merchantId, ym) {
  const due = await getJSON(dueKey(merchantId, ym));
  if (!due) throw Object.assign(new Error("No fee due."), { status: 404 });
  if (due.status === "paid") return due;
  if (!due.invoiceHash) return due;
  const inv = await node();
  const paid = await inv.paid(due.invoiceHash).catch(() => false);
  if (paid !== true) return due;
  due.status = "paid";
  due.paidAt = new Date().toISOString();
  due.method = "node";
  due.receiptNo = await nextReceiptNo(ym);
  if (due.claim && due.claim.status === "open") due.claim = { ...due.claim, status: "superseded", note: "Node payment confirmed first." };
  await setJSON(dueKey(merchantId, ym), due);
  return due;
}

// Wallet fallback: the artist sent the sats to the fallback address (or any
// wallet) and pastes the payment hash their wallet shows. The hash is the
// robust match; without it Stanley matches amount plus time in admin.
export async function openClaim(merchantId, ym, { hash } = {}) {
  const due = await getJSON(dueKey(merchantId, ym));
  if (!due) throw Object.assign(new Error("No fee due."), { status: 404 });
  if (due.status === "paid") throw Object.assign(new Error("Already paid."), 400);
  if (due.claim && due.claim.status === "open") throw Object.assign(new Error("A claim is already open."), 400);
  if ((due.claimAttempts || 0) >= MAX_CLAIM_ATTEMPTS) throw Object.assign(new Error("Too many claims. Message the help contact."), 400);
  const h = String(hash || "").trim().toLowerCase();
  if (h !== "" && !/^[0-9a-f]{64}$/.test(h)) throw Object.assign(new Error("That is not a payment hash."), 400);
  due.claim = { hash: h || null, at: new Date().toISOString(), status: "open", note: null, by: null };
  due.claimAttempts = (due.claimAttempts || 0) + 1;
  await setJSON(dueKey(merchantId, ym), due);
  return due;
}

export async function listClaims() {
  const out = [];
  for (const m of await studioMerchants()) {
    for (let i = 0; i < 12; i++) {
      const d = new Date();
      const ym = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
      const due = await getJSON(dueKey(m.id, ym));
      if (due && due.claim && due.claim.status === "open") out.push({ ...due, shop: m.shop });
    }
  }
  return out.sort((a, b) => String(a.claim.at).localeCompare(String(b.claim.at)));
}

// Admin dues overview: every due across studios for the same recent window
// the claim queue scans, newest first, with the shop name. Small set:
// studios are few, and only months with sales ever raise a due.
export async function listDuesOverview(months = 12) {
  const out = [];
  const studios = await studioMerchants();
  const d = new Date();
  for (const m of studios) {
    for (let i = 0; i < months; i++) {
      const ym = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
      const due = await getJSON(dueKey(m.id, ym));
      if (due) out.push({ merchantId: due.merchantId, shop: m.shop, month: due.month, sales: due.sales || 0,
        kesFee: due.kesFee, status: due.status, method: due.method || null, paidAt: due.paidAt || null,
        receiptNo: due.receiptNo || null, claimStatus: due.claim ? due.claim.status : null });
    }
  }
  return out.sort((a, b) => String(b.month).localeCompare(String(a.month)) || String(a.shop || "").localeCompare(String(b.shop || "")));
}

export async function listDues(merchantId) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < 24; i++) {
    const ym = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
    const due = await getJSON(dueKey(merchantId, ym));
    if (due) out.push(due);
  }
  return out.sort((a, b) => String(b.month).localeCompare(String(a.month)));
}

export async function confirmClaim(merchantId, ym, { by } = {}) {
  const due = await getJSON(dueKey(merchantId, ym));
  if (!due || !due.claim || due.claim.status !== "open") throw Object.assign(new Error("No open claim."), 404);
  due.claim = { ...due.claim, status: "confirmed", by: by || "admin" };
  due.status = "paid";
  due.paidAt = new Date().toISOString();
  due.method = "wallet";
  due.receiptNo = await nextReceiptNo(ym);
  await setJSON(dueKey(merchantId, ym), due);
  return due;
}

export async function rejectClaim(merchantId, ym, { reason, by } = {}) {
  const due = await getJSON(dueKey(merchantId, ym));
  if (!due || !due.claim || due.claim.status !== "open") throw Object.assign(new Error("No open claim."), 404);
  const r = String(reason || "").trim().slice(0, 200);
  if (!r) throw Object.assign(new Error("A reason is needed."), 400);
  due.claim = { ...due.claim, status: "rejected", note: r, by: by || "admin" };
  await setJSON(dueKey(merchantId, ym), due);
  return due;
}

// Credit, never cash refunds: duplicates and overpays fund next month.
export async function addCredit(merchantId, kes, note) {
  const cur = Number((await getJSON(creditKey(merchantId)))?.kes || 0);
  const next = cur + Number(kes);
  await setJSON(creditKey(merchantId), { kes: next, at: new Date().toISOString(), note: String(note || "").slice(0, 200) });
  return { kes: next };
}

// Suspension check for the pay paths: unpaid past grace with no open claim
// pauses new invoices. Pending admin review never suspends.
export async function billingStatus(merchantId, now = new Date()) {
  const d = new Date(now);
  for (let i = 0; i < 24; i++) {
    const ym = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
    const due = await getJSON(dueKey(merchantId, ym));
    if (!due || due.status === "paid") continue;
    if (due.claim && due.claim.status === "open") continue;
    if (now.toISOString() > graceEnd(ym)) {
      return { ok: false, month: ym, kesFee: due.kesFee, reason: `Studio paused: the ${ym} till fee of KSh ${due.kesFee.toLocaleString("en-US")} is due.` };
    }
  }
  return { ok: true };
}


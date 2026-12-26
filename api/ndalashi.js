// Ndalashi (issue #809), served at /ndalashi. Its API lives here at
// /api/ndalashi/<path> (server.mjs passes the path on). Ndalashi never
// holds money and is not a wallet: it fronts the number's Tando address,
// and the sats go straight to Tando and on to M-Pesa for Tando's 1% fee.
//
// Switched on with NDALASHI=on. Off: every route below refuses.
//
//   GET  health                  always: {ok, on}
//   GET  quote?phone=            the till's KES limits (nothing stored)
//   POST invoice {phone, amount} one invoice for exactly those shillings
//   GET  receipt/<hash>          Tando's status for a Ndalashi-recorded payment only
import { json, readBody, clientIp } from "../lib/http.js";
import { hit } from "../lib/store.js";
import crypto from "node:crypto";

const sub = (request) => {
  try { return decodeURIComponent(new URL(request.url).pathname.replace(/^\/api\/ndalashi\/?/, "")); }
  catch { return null; }
};
const ipKey = (request) => crypto.createHash("sha256").update(clientIp(request) || "").digest("hex").slice(0, 16);

async function phoneKeyOf(phone) {
  try {
    return (await import("../lib/ktown.js")).normalizePhone(phone);
  } catch {
    return "bad"; // counted, refused below
  }
}

async function shopRateKey(body) {
  if (body?.phone) return phoneKeyOf(body.phone);
  const seed = String(body?.tillId || body?.sparkAddress || "").trim();
  if (!seed) return "bad";
  return crypto.createHash("sha256").update(seed).digest("hex").slice(0, 16);
}

function shopAuthFrom(request, body) {
  const headerKey = String(request.headers.get("x-ndalashi-auth") || "").trim();
  const shopKey = headerKey || String(body?.shopKey || "").trim();
  if (shopKey) {
    const qTill = new URL(request.url).searchParams.get("tillId") || "";
    const qSpark = new URL(request.url).searchParams.get("sparkAddress") || "";
    return { shopKey, tillId: String(body?.tillId || qTill).trim(), sparkAddress: String(body?.sparkAddress || qSpark).trim() };
  }
  const qPhone = new URL(request.url).searchParams.get("phone") || "";
  const phone = String(body?.phone || qPhone).trim();
  return phone || null;
}

export async function GET(request) {
  const path = sub(request);
  if (path === "" || path === "health") {
    const { ndalashiOn } = await import("../lib/ndalashi.js");
    return json({ ok: true, on: ndalashiOn() });
  }
  try {
    const nd = await import("../lib/ndalashi.js");
    if (path === "quote") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const phone = new URL(request.url).searchParams.get("phone");
      if ((await hit(`rl:nd:q:${ipKey(request)}`, 600)) > 120 || (await hit(`rl:nd:qp:${await phoneKeyOf(phone)}`, 600)) > 30)
        return json({ success: false, error: "Too many requests. Try again later." }, 429);
      const { kesMin, kesMax } = await nd.tillTerms(phone);
      return json({ success: true, kesMin, kesMax });
    }
    if (path === "shops") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      if ((await hit(`rl:nd:list:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      return json({ success: true, shops: await nd.listShops() });
    }
    const orderOne = path && path.match(/^order\/([A-Za-z0-9_-]{1,60})$/);
    if (orderOne) {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      if ((await hit(`rl:nd:ordget:${ipKey(request)}`, 600)) > 180)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      const order = await nd.getOrderPublic(orderOne[1]);
      if (!order) return json({ success: false, error: "That order isn't known." }, 404);
      return json({ success: true, order });
    }
    if (path === "orders") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      if ((await hit(`rl:nd:ords:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      const paidOnly = new URL(request.url).searchParams.get("paidOnly") === "1";
      return json({ success: true, orders: await nd.listShopOrders(shopAuthFrom(request, null), { paidOnly }) });
    }
    const shopOne = path && path.match(/^shop\/([A-Za-z0-9_-]{1,40})$/);
    if (shopOne) {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      if ((await hit(`rl:nd:shop:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      const shop = await nd.getShop(shopOne[1]);
      if (!shop) return json({ success: false, error: "That shop isn't published." }, 404);
      return json({ success: true, shop });
    }
    if (path === "ops/dashboard") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      if ((await hit(`rl:nd:opsd:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      return json({ success: true, ...(await nd.getOwnerOpsDashboard(shopAuthFrom(request, null))) });
    }
    if (path === "brand/summary") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      if ((await hit(`rl:nd:brg:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      return json({ success: true, ...(await nd.getBrandSummary(shopAuthFrom(request, null))) });
    }
    if (path === "supply/batches") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      if ((await hit(`rl:nd:batg:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      return json({ success: true, batches: await nd.listProductionBatches(shopAuthFrom(request, null)) });
    }
    if (path === "service/tickets") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      if ((await hit(`rl:nd:svcg:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      const branchId = new URL(request.url).searchParams.get("branchId") || "";
      return json({ success: true, tickets: await nd.listServiceTickets(shopAuthFrom(request, null), { branchId }) });
    }
    if (path === "restock/list") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      if ((await hit(`rl:nd:pol:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      const sp = new URL(request.url).searchParams;
      const orders = await nd.listRestockOrders(shopAuthFrom(request, null), {
        role: sp.get("role") || "buyer",
        branchId: sp.get("branchId") || "",
        lnName: sp.get("lnName") || "",
      });
      return json({ success: true, orders });
    }
    if (path === "ops/roster") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      if ((await hit(`rl:nd:opsr:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      const branchId = new URL(request.url).searchParams.get("branchId") || "";
      return json({ success: true, ...(await nd.getBranchRosterPublic(branchId)) });
    }
    const ti = path && path.match(/^till-invoice\/([A-Za-z0-9_-]{4,120})$/);
    if (ti) {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      if ((await hit(`rl:nd:tis:${ipKey(request)}`, 600)) > 300)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      return json({ success: true, ...(await nd.delegatedTillInvoiceStatus(ti[1])) });
    }
    const rc = path && path.match(/^receipt\/([0-9a-fA-F]{1,80})$/);
    if (rc) {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      // The till polls every few seconds while it waits; a shared mobile
      // address holds many payers, so the per-network cap is generous.
      if ((await hit(`rl:nd:rc:${ipKey(request)}`, 600)) > 300
        || (await hit(`rl:nd:rch:${String(rc[1]).toLowerCase()}`, 600)) > 100)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      return json({ success: true, ...(await nd.tillReceipt(rc[1])) });
    }
  } catch (e) {
    if (e.status) return json({ success: false, error: e.message }, e.status);
    console.error("ndalashi", path, e.message);
    return json({ success: false, error: "Internal server error." }, 500);
  }
  return json({ success: false, error: "Not found" }, 404);
}

export async function POST(request) {
  const path = sub(request);
  try {
    const nd = await import("../lib/ndalashi.js");
    if (path === "invoice") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:inv:${ipKey(request)}`, 600)) > 30 || (await hit(`rl:nd:invp:${await phoneKeyOf(body.phone)}`, 600)) > 20)
        return json({ success: false, error: "Too many invoices. Try again later." }, 429);
      return json({ success: true, ...(await nd.tillInvoice(body.phone, body.amount)) });
    }
    if (path === "wallet-quote") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:wq:${ipKey(request)}`, 600)) > 60)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      return json({ success: true, ...(await nd.walletSatsQuote(body.amount)) });
    }
    if (path === "till-invoice") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:ti:${ipKey(request)}`, 600)) > 60)
        return json({ success: false, error: "Too many invoices. Try again later." }, 429);
      return json({ success: true, ...(await nd.createDelegatedTillInvoice(body.lnName, body.amount)) });
    }
    if (path === "ops/config") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:opsc:${ipKey(request)}`, 600)) > 60)
        return json({ success: false, error: "Too many updates. Try again later." }, 429);
      return json({ success: true, config: await nd.saveShopOpsConfig(shopAuthFrom(request, body), body) });
    }
    if (path === "brand/save") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:brs:${ipKey(request)}`, 600)) > 60)
        return json({ success: false, error: "Too many updates. Try again later." }, 429);
      return json({ success: true, brand: await nd.saveBrandHq(shopAuthFrom(request, body), body) });
    }
    if (path === "brand/branch") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:brb:${ipKey(request)}`, 600)) > 60)
        return json({ success: false, error: "Too many branches created. Try again later." }, 429);
      return json({ success: true, ...(await nd.createBrandBranch(shopAuthFrom(request, body), body)) });
    }
    if (path === "brand/transfer") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:brt:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many transfers. Try again later." }, 429);
      return json({ success: true, ...(await nd.recordBranchTransfer(shopAuthFrom(request, body), body)) });
    }
    if (path === "brand/royalty-invoice") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:brr:${ipKey(request)}`, 600)) > 60)
        return json({ success: false, error: "Too many royalty invoices. Try again later." }, 429);
      return json({ success: true, ...(await nd.createRoyaltyInvoice(shopAuthFrom(request, body), body)) });
    }
    if (path === "supply/batch") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:bat:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many batches recorded. Try again later." }, 429);
      return json({ success: true, ...(await nd.recordProductionBatch(shopAuthFrom(request, body), body)) });
    }
    if (path === "service/ticket") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:svcs:${ipKey(request)}`, 600)) > 180)
        return json({ success: false, error: "Too many ticket updates. Try again later." }, 429);
      return json({ success: true, ...(await nd.saveServiceTicket(shopAuthFrom(request, body), body)) });
    }
    if (path === "restock/request") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:po:${ipKey(request)}`, 600)) > 60)
        return json({ success: false, error: "Too many restock requests. Try again later." }, 429);
      return json({ success: true, order: await nd.createRestockRequest(shopAuthFrom(request, body), body) });
    }
    const poAct = path && path.match(/^restock\/([A-Za-z0-9_-]{4,60})\/(accept|decline|dispatch|deliver)$/);
    if (poAct) {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:poa:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many updates. Try again later." }, 429);
      const auth = shopAuthFrom(request, body);
      const fn = {
        accept: () => nd.acceptRestockOrder(poAct[1], auth, body),
        decline: () => nd.declineRestockOrder(poAct[1], auth, body),
        dispatch: () => nd.dispatchRestockOrder(poAct[1], auth, body),
        deliver: () => nd.deliverRestockOrder(poAct[1], auth, body),
      }[poAct[2]];
      return json({ success: true, order: await fn() });
    }
    if (path === "ops/event") {
      if (!nd.ndWalletOn()) return json({ success: false, error: "Shop wallet checkout isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:opse:${ipKey(request)}`, 600)) > 240)
        return json({ success: false, error: "Too many updates. Try again later." }, 429);
      return json({ success: true, ...(await nd.recordBranchOpsEvent(body)) });
    }
    if (path === "publish") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      const headerKey = String(request.headers.get("x-ndalashi-auth") || "").trim();
      const input = headerKey && !body.shopKey ? { ...body, shopKey: headerKey } : body;
      if ((await hit(`rl:nd:pub:${ipKey(request)}`, 600)) > 60 || (await hit(`rl:nd:pubp:${await shopRateKey(input)}`, 600)) > 20)
        return json({ success: false, error: "Too many publishes. Try again later." }, 429);
      return json({ success: true, shop: await nd.publishShop(input) });
    }
    if (path === "order") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:ord:${ipKey(request)}`, 600)) > 30)
        return json({ success: false, error: "Too many orders. Try again later." }, 429);
      return json({ success: true, order: await nd.createOrder(body) });
    }
    const ordConfirm = path && path.match(/^order\/([A-Za-z0-9_-]{1,60})\/confirm-delivery$/);
    if (ordConfirm) {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      if ((await hit(`rl:nd:ordc:${ipKey(request)}`, 600)) > 60
        || (await hit(`rl:nd:ordco:${ordConfirm[1]}`, 600)) > 15)
        return json({ success: false, error: "Too many attempts. Try again later." }, 429);
      const body = await readBody(request);
      return json({ success: true, order: await nd.confirmOrderDelivery(ordConfirm[1], body.pickupCode) });
    }
    const ordAct = path && path.match(/^order\/([A-Za-z0-9_-]{1,60})\/(accept|decline|release|paid|advance|invoice)$/);
    if (ordAct) {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:orda:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many changes. Try again later." }, 429);
      const auth = shopAuthFrom(request, body);
      const fn = { accept: () => nd.acceptOrder(ordAct[1], auth),
        decline: () => nd.declineOrder(ordAct[1], auth),
        release: () => nd.releaseOrder(ordAct[1], auth),
        paid: () => nd.markOrderPaid(ordAct[1], auth, body),
        advance: () => nd.advanceOrder(ordAct[1], auth, body.riderName, body.riderPhone),
        invoice: () => nd.attachOrderInvoice(ordAct[1], auth, body) }[ordAct[2]];
      return json({ success: true, order: await fn() });
    }
    if (path === "unpublish") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:unpub:${ipKey(request)}`, 600)) > 60 || (await hit(`rl:nd:unpubp:${await shopRateKey(body)}`, 600)) > 20)
        return json({ success: false, error: "Too many changes. Try again later." }, 429);
      return json({ success: true, ...(await nd.unpublishShop(shopAuthFrom(request, body))) });
    }
    return json({ success: false, error: "Not found" }, 404);
  } catch (e) {
    if (e.status) return json({ success: false, error: e.message }, e.status);
    console.error("ndalashi", path, e.message);
    return json({ success: false, error: "Internal server error." }, 500);
  }
}

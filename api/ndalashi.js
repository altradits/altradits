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
      const phone = new URL(request.url).searchParams.get("phone");
      return json({ success: true, orders: await nd.listShopOrders(phone) });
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
    if (path === "publish") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:pub:${ipKey(request)}`, 600)) > 60 || (await hit(`rl:nd:pubp:${await phoneKeyOf(body.phone)}`, 600)) > 20)
        return json({ success: false, error: "Too many publishes. Try again later." }, 429);
      return json({ success: true, shop: await nd.publishShop(body) });
    }
    if (path === "order") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:ord:${ipKey(request)}`, 600)) > 30)
        return json({ success: false, error: "Too many orders. Try again later." }, 429);
      return json({ success: true, order: await nd.createOrder(body) });
    }
    const ordAct = path && path.match(/^order\/([A-Za-z0-9_-]{1,60})\/(accept|decline|release|paid|advance|invoice)$/);
    if (ordAct) {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:orda:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many changes. Try again later." }, 429);
      const fn = { accept: () => nd.acceptOrder(ordAct[1], body.phone),
        decline: () => nd.declineOrder(ordAct[1], body.phone),
        release: () => nd.releaseOrder(ordAct[1], body.phone),
        paid: () => nd.markOrderPaid(ordAct[1], body.phone),
        advance: () => nd.advanceOrder(ordAct[1], body.phone, body.riderName),
        invoice: () => nd.attachOrderInvoice(ordAct[1], body.phone, body) }[ordAct[2]];
      return json({ success: true, order: await fn() });
    }
    if (path === "unpublish") {
      if (!nd.ndalashiOn()) return json({ success: false, error: "Ndalashi isn't open yet." }, 501);
      const body = await readBody(request);
      if ((await hit(`rl:nd:unpub:${ipKey(request)}`, 600)) > 60 || (await hit(`rl:nd:unpubp:${await phoneKeyOf(body.phone)}`, 600)) > 20)
        return json({ success: false, error: "Too many changes. Try again later." }, 429);
      return json({ success: true, ...(await nd.unpublishShop(body.phone)) });
    }
    return json({ success: false, error: "Not found" }, 404);
  } catch (e) {
    if (e.status) return json({ success: false, error: e.message }, e.status);
    console.error("ndalashi", path, e.message);
    return json({ success: false, error: "Internal server error." }, 500);
  }
}

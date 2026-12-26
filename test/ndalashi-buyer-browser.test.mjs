// Headless browser verification for Ndalashi Buyer App (/ndalashi/shops and /ndalashi/orders):
// verifies Shops directory -> Shop catalogue tap-to-add -> live orange Cart count badge ->
// Cart with Pickup/Delivery toggle + rider fee note outside total -> Send order ->
// My Orders live status -> Accepted Lightning QR (KES + sats) -> Paid pickup code,
// plus never-scroll phone layouts at 390x844 and 390x560. Skips cleanly if Chrome is unavailable.
// Run: node --test test/ndalashi-buyer-browser.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

function startBuyerTestServer() {
  const bigCatalog = Array.from({ length: 25 }, (_, i) => ({
    name: i === 0 ? "Unga 2kg" : i === 1 ? "Milk 500ml" : `Shelf Item ${i + 1}`,
    price: i === 0 ? 120 : i === 1 ? 65 : 50 + i * 10,
    avail: i === 24 ? "out" : i === 2 ? "low" : "in",
  }));
  const shops = [
    {
      tillId: "ndshop1",
      name: "Mama Njeri Duka",
      town: "Kasarani",
      riderFee: 150,
      catalog: bigCatalog,
    },
    {
      tillId: "ndshop2",
      name: "Kilimani Fresh",
      town: "Nairobi",
      riderFee: 0,
      catalog: [{ name: "Avocado", price: 40, avail: "in" }],
    },
  ];
  const orders = new Map();
  let orderPolls = 0;

  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/api/ndalashi/shops") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, shops }));
      return;
    }
    const shopM = req.method === "GET" && url.pathname.match(/^\/api\/ndalashi\/shop\/([^/]+)$/);
    if (shopM) {
      const s = shops.find((x) => x.tillId === decodeURIComponent(shopM[1]));
      if (!s) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, shop: s }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/ndalashi/order") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const shop = shops.find((s) => s.tillId === body.tillId);
        if (!shop) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Shop not found" }));
          return;
        }
        const items = (body.items || []).map((it) => {
          const cat = shop.catalog.find((c) => c.name === it.name);
          return { name: it.name, qty: Number(it.qty) || 1, price: cat ? cat.price : 0 };
        });
        const totalKes = items.reduce((s, it) => s + it.price * it.qty, 0);
        const id = "ord_test_1";
        const now = new Date().toISOString();
        const sats = Math.round(totalKes * 15.4);
        const order = {
          id,
          tillId: shop.tillId,
          shopName: shop.name,
          shopTown: shop.town,
          lightningAddress: "mamanjeri@altradits.com",
          payerAddress: body.payerAddress || "",
          receiptNo: "ALT-261225-K7M2P9",
          items,
          totalKes,
          fulfilment: body.fulfilment === "delivery" ? "delivery" : "pickup",
          riderFee: body.fulfilment === "delivery" ? shop.riderFee : 0,
          status: "accepted",
          sats,
          invoicePr: "lnbc37000n1pstubbuyerorderinvoice0000000000000000000000000000",
          instantPay: true,
          pickupCode: "K7M2P9",
          createdAt: now,
          acceptedAt: now,
        };
        orders.set(id, order);
        orderPolls = 0;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, order }));
      });
      return;
    }
    const ordConfirmM = req.method === "POST" && url.pathname.match(/^\/api\/ndalashi\/order\/([^/]+)\/confirm-delivery$/);
    if (ordConfirmM) {
      const id = decodeURIComponent(ordConfirmM[1]);
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const base = orders.get(id);
        if (!base) { res.writeHead(404, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "Not found" })); return; }
        if (String(body.pickupCode || "").toUpperCase() !== base.pickupCode) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Wrong handover code" }));
          return;
        }
        const now = new Date().toISOString();
        const done = { ...base, status: "done", riderName: "Otis Rider", riderPhone: "0722000111", paidAt: now, dispatchedAt: now, doneAt: now, confirmedBy: "buyer" };
        orders.set(id, done);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, order: done }));
      });
      return;
    }
    const ordM = req.method === "GET" && url.pathname.match(/^\/api\/ndalashi\/order\/([^/]+)$/);
    if (ordM) {
      const id = decodeURIComponent(ordM[1]);
      const base = orders.get(id);
      if (!base) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }
      if (base.status === "done") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, order: base }));
        return;
      }
      orderPolls++;
      // 1st poll: still accepted (QR), 2nd poll: paid (Altradits receipt + tracker), 3rd+ poll: out for delivery with rider
      let view = { ...base };
      if (orderPolls === 2) {
        view = {
          ...base,
          status: "paid",
          paidAt: new Date().toISOString(),
        };
      } else if (orderPolls >= 3) {
        view = {
          ...base,
          status: "out",
          riderName: "Otis Rider",
          riderPhone: "0722000111",
          paidAt: new Date().toISOString(),
          dispatchedAt: new Date().toISOString(),
        };
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, order: view }));
      return;
    }

    if (url.pathname === "/self-custody/spark" || url.pathname === "/self-custody/spark/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!DOCTYPE html><html><head><link rel="icon" href="/ndalashi/icons/icon-192.png"></head><body>
        <section id="screen-home"></section>
        <button id="sendBtn" type="button">Send</button>
        <section id="screen-send" hidden><div id="sendPanel" hidden>
          <input id="sendModeOnchain" type="checkbox">
          <button id="sendSegLn" type="button">Lightning</button>
          <textarea id="sendInv"></textarea>
          <button id="sendPay" type="button">Review</button>
          <p id="sendResult" hidden></p>
        </div></section>
        <script>
          window.__sendOpened = false;
          window.__reviewTriggered = false;
          document.getElementById("sendBtn").addEventListener("click", function () {
            window.__sendOpened = true;
            document.getElementById("screen-send").hidden = false;
            document.getElementById("sendPanel").hidden = false;
          });
          document.getElementById("sendPay").addEventListener("click", function () {
            window.__reviewTriggered = true;
          });
        </script>
        <script defer src="/self-custody/assets/checkout-pay.js"></script>
      </body></html>`);
      return;
    }

    let rel = url.pathname;
    if (rel === "/ndalashi/shops" || rel === "/ndalashi/shops/") rel = "/ndalashi/shops.html";
    if (rel === "/ndalashi/orders" || rel === "/ndalashi/orders/") rel = "/ndalashi/orders.html";
    if (rel.startsWith("/self-custody/")) rel = `/selfcustody/${rel.slice("/self-custody/".length)}`;
    const full = path.join(ROOT, rel);
    if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(full)] || "application/octet-stream" });
    fs.createReadStream(full).pipe(res);
  });

  return new Promise((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port }));
  });
}

async function connectCdp(chromePath) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "ndalashi-buyer-chrome-"));
  const proc = spawn(chromePath, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDir}`,
    "about:blank",
  ], { stdio: ["ignore", "pipe", "pipe"] });

  const cleanupProc = () => {
    try { proc.kill("SIGKILL"); } catch {}
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  };
  let ws;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Chrome DevTools did not start")), 10000);
      let buf = "";
      const onData = (chunk) => {
        buf += String(chunk);
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(timer); resolve(m[1]); }
      };
      proc.stderr.on("data", onData);
      proc.stdout.on("data", onData);
      proc.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Chrome exited (${code})`)); });
    });
    const infoUrl = wsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*$/, "/json/list");
    const pages = await (await fetch(infoUrl)).json();
    const pageTarget = pages.find((p) => p.type === "page") || pages[0];
    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  } catch (e) {
    try { ws?.close(); } catch {}
    cleanupProc();
    throw e;
  }

  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === "Runtime.exceptionThrown") {
      errors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
    } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
      errors.push(msg.params.entry.text || "Console error");
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const close = async () => {
    try { ws.close(); } catch {}
    cleanupProc();
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  return { send, evalJs, errors, close };
}

test("Ndalashi Buyer App flow (Shops -> Cart -> My Orders QR -> Paid) and phone layouts (390x844 & 390x560)", async (t) => {
  const chrome = findChrome();
  if (!chrome || typeof WebSocket !== "function") {
    t.skip("Chrome or WebSocket unavailable in this environment");
    return;
  }
  let server, cdp;
  try {
    server = await startBuyerTestServer();
    cdp = await connectCdp(chrome);
  } catch (e) {
    if (server) { server.srv.closeAllConnections?.(); server.srv.close(); }
    t.skip(`Browser harness skipped: ${e.message}`);
    return;
  }
  const shotsDir = process.env.NDALASHI_BUYER_SHOTS_DIR || "";
  const snap = async (name) => {
    if (!shotsDir) return;
    fs.mkdirSync(shotsDir, { recursive: true });
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(shotsDir, `${name}.png`), Buffer.from(data, "base64"));
  };
  const waitFor = async (expr, ms = 12000) => {
    const end = Date.now() + ms;
    let lastErr = null;
    while (Date.now() < end) {
      try {
        if (await cdp.evalJs(expr)) return;
        lastErr = null;
      } catch (e) {
        lastErr = e;
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error(`Timed out waiting for: ${expr}${lastErr ? ` (${lastErr.message})` : ""}`);
  };

  try {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/ndalashi/shops` });
    await waitFor(`document.querySelectorAll("#shops-list [data-open-shop]").length === 2`);

    const headerBg = await cdp.evalJs(`getComputedStyle(document.querySelector("header.top")).backgroundColor`);
    assert.equal(headerBg, "rgb(255, 255, 255)", "white header bar so logo stands out");
    assert.equal(await cdp.evalJs(`document.getElementById("cart-badge").hidden`), true, "cart badge hidden at 0");
    await snap("01-shops-directory-390x844");

    // 1. Tap first shop -> 25-item catalogue loads -> tap items to add to Cart
    await cdp.evalJs(`document.querySelector('[data-open-shop="ndshop1"]').click()`);
    await waitFor(`document.querySelectorAll("#shops-list [data-pick-item]").length === 25`);

    // Verify 25-item catalogue layout and footer nav visibility at 390x844, narrow 360x640, and short 390x560
    for (const [w, h] of [[390, 844], [360, 640], [390, 560]]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true });
      await new Promise((r) => setTimeout(r, 120));
      const m = await cdp.evalJs(`(() => {
        const list = document.getElementById("shops-list").getBoundingClientRect();
        const firstRow = document.querySelector("#shops-list [data-pick-item]").getBoundingClientRect();
        const nav = document.getElementById("pos-nav").getBoundingClientRect();
        const btns = [...document.querySelectorAll("#pos-nav .nav-btn")].map((b) => {
          const r = b.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
        });
        return {
          bodyMinH: getComputedStyle(document.body).minHeight,
          docScrollH: document.documentElement.scrollHeight,
          docScrollW: document.documentElement.scrollWidth,
          innerH: window.innerHeight,
          innerW: window.innerWidth,
          listH: list.height,
          listScrollH: document.getElementById("shops-list").scrollHeight,
          firstRowH: firstRow.height,
          navBottom: nav.bottom,
          btns,
        };
      })()`);
      assert.equal(m.bodyMinH, "0px", `${w}x${h}: buyer body min-height overrides ktown 100vh`);
      assert.ok(m.docScrollH <= m.innerH + 1, `${w}x${h}: shell must not scroll (${m.docScrollH} <= ${m.innerH})`);
      assert.ok(m.docScrollW <= m.innerW + 1, `${w}x${h}: no horizontal overflow`);
      assert.ok(m.firstRowH >= 54, `${w}x${h}: item rows never squish (${m.firstRowH}px)`);
      assert.ok(m.listScrollH > m.listH, `${w}x${h}: 25-item shelf scrolls internally`);
      assert.ok(m.navBottom <= m.innerH + 1, `${w}x${h}: bottom nav stays inside viewport`);
      assert.equal(m.btns.length, 3, `${w}x${h}: all 3 buyer footer buttons rendered`);
      for (const b of m.btns) {
        assert.ok(b.top >= 0 && b.bottom <= m.innerH + 1 && b.left >= 0 && b.right <= m.innerW + 1, `${w}x${h}: buyer footer button fully visible`);
        assert.ok(b.height >= 44 && b.width >= 60, `${w}x${h}: buyer footer button keeps touch target`);
      }
    }
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await new Promise((r) => setTimeout(r, 100));

    // Tap Unga 2kg twice -> Cart badge increments 1 -> 2
    await cdp.evalJs(`document.querySelector('[data-pick-item="Unga 2kg"]').click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("cart-badge").textContent`), "1");
    assert.equal(await cdp.evalJs(`document.getElementById("cart-badge").hidden`), false);
    await cdp.evalJs(`document.querySelector('[data-pick-item="Unga 2kg"]').click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("cart-badge").textContent`), "2");
    await snap("02-shop-catalogue-picked-390x844");

    // 2. Open Cart tab -> Pickup shows zero-KYC hint (no name/phone fields); toggle Delivery -> reveals phone + pin + rider note
    await cdp.evalJs(`document.getElementById("nav-cart").click()`);
    await waitFor(`document.getElementById("pane-cart")?.hidden === false && document.querySelectorAll("#cart-lines .cart-card").length === 1`);
    assert.equal(await cdp.evalJs(`document.getElementById("delivery-fields").hidden`), true, "Pickup hides personal contact fields (zero KYC)");
    assert.equal(await cdp.evalJs(`document.getElementById("pickup-hint").hidden`), false, "Pickup shows zero-KYC hint");
    assert.equal(await cdp.evalJs(`document.getElementById("send-order-text").textContent`), "Pay now · KSh 240");
    await cdp.evalJs(`document.getElementById("btn-fulfil-delivery").click()`);
    await waitFor(`document.getElementById("cart-rider-note")?.hidden === false && document.getElementById("delivery-fields")?.hidden === false`);
    assert.match(await cdp.evalJs(`document.getElementById("cart-rider-note").textContent`), /KSh 150/);
    assert.equal(await cdp.evalJs(`document.getElementById("send-order-text").textContent`), "Pay now · KSh 240", "rider fee stays outside order total");
    await cdp.evalJs(`
      document.getElementById("c-name").value = "Wanjiku";
      document.getElementById("c-phone").value = "0711000001";
      document.getElementById("c-pin").value = "https://maps.google.com/?q=-1.286389,36.817223";
    `);
    await snap("03-cart-delivery-390x844");

    // 3. Instant Pay-First: tapping Pay now opens Lightning QR immediately with zero confirmation wait
    await cdp.evalJs(`document.getElementById("btn-send-order").click()`);
    await waitFor(`document.getElementById("od-qr")?.hidden === false && document.querySelector("#od-qr svg") !== null`);
    assert.equal(await cdp.evalJs(`document.getElementById("cart-badge").hidden`), true, "cart badge clears after order created");
    const payState = await cdp.evalJs(`({
      pill: document.getElementById("od-pill").textContent,
      kes: document.getElementById("od-kes").textContent,
      sats: document.getElementById("od-sats").textContent,
      href: document.getElementById("od-open-wallet").getAttribute("href"),
    })`);
    assert.equal(payState.pill, "Ready to pay");
    assert.equal(payState.kes, "KSh 240");
    assert.match(payState.sats, /sats/);
    assert.match(payState.href, /^lightning:lnbc/);
    await snap("05-order-instant-qr-390x844");

    // 4. Paid -> unique Altradits Confirmation Receipt + Real-Time Tracking Stepper appear automatically
    await cdp.evalJs(`document.getElementById("od-refresh").click()`);
    await waitFor(`document.getElementById("od-receipt-wrap")?.hidden === false && document.getElementById("od-tracker")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("od-pill").textContent`), "Paid");
    assert.equal(await cdp.evalJs(`document.getElementById("od-pickup-code").textContent`), "K7M2P9");
    assert.equal(await cdp.evalJs(`document.querySelector("#od-receipt .alt-receipt").dataset.receiptNo`), "ALT-261225-K7M2P9");
    assert.ok(await cdp.evalJs(`!!document.querySelector('#od-receipt img[src="/assets/logo.png"]')`), "Buyer receipt carries Altradits logo letterhead");
    assert.match(await cdp.evalJs(`document.querySelector("#od-receipt .alt-receipt").textContent`), /mamanjeri@altradits\.com/, "Buyer receipt displays shop payment address");

    // 5. Out for delivery -> Real-Time Tracker displays assigned rider name, clickable call + WhatsApp rider links, and Confirm received
    await cdp.evalJs(`document.getElementById("od-refresh").click()`);
    await waitFor(`document.getElementById("od-pill")?.textContent === "Out for delivery"`);
    assert.match(await cdp.evalJs(`document.getElementById("od-tracker").textContent`), /Otis Rider/);
    assert.equal(await cdp.evalJs(`document.querySelector('#od-tracker a[href^="tel:"]').getAttribute("href")`), "tel:0722000111");
    assert.match(await cdp.evalJs(`document.querySelector('#od-tracker a[href^="https://wa.me/"]')?.getAttribute("href") || ""`), /^https:\/\/wa\.me\/254722000111\?text=/, "Buyer live tracker includes WhatsApp rider link");
    assert.equal(await cdp.evalJs(`document.getElementById("od-confirm-done").hidden`), false, "Buyer sees Confirm received button when out for delivery");
    await snap("06-order-tracking-receipt-390x844");

    // Buyer taps Confirm received -> verifies 6-char handover code -> order completes on tracker!
    await cdp.evalJs(`document.getElementById("od-confirm-done").click()`);
    await waitFor(`document.getElementById("od-pill")?.textContent === "Completed" && document.getElementById("od-confirm-done")?.hidden === true`);
    await snap("06b-order-delivered-confirmed-390x844");

    // 5. Direct /ndalashi/orders landing opens straight on My Orders with saved order listed
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/ndalashi/orders` });
    await waitFor(`document.getElementById("pane-orders")?.hidden === false && document.querySelectorAll("#orders-list [data-open-order]").length === 1`);
    await snap("07-my-orders-list-390x844");

    // 6. Shared individual item link (/ndalashi/shops?id=ndshop1&item=Unga%202kg) opens shop with Spotlight card + 1-tap Add to Cart
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/ndalashi/shops?id=ndshop1&item=Unga%202kg` });
    await waitFor(`document.getElementById("spotlight-card")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("spot-name").textContent`), "Unga 2kg");
    assert.equal(await cdp.evalJs(`document.getElementById("spot-price").textContent`), "KSh 120");
    await cdp.evalJs(`document.getElementById("btn-spot-add").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("cart-badge").textContent`), "1");
    await snap("08-shared-item-spotlight-390x844");

    // Verify Zero-KYC Pickup order submits cleanly with zero name/phone
    await cdp.evalJs(`document.getElementById("nav-cart").click()`);
    await waitFor(`document.getElementById("pane-cart")?.hidden === false && document.getElementById("delivery-fields")?.hidden === true`);
    await cdp.evalJs(`document.getElementById("btn-send-order").click()`);
    await waitFor(`document.getElementById("pane-orders")?.hidden === false && document.getElementById("order-detail")?.hidden === false`);

    // 7. Return link /ndalashi/orders?order=ord_test_1 opens that exact order & Altradits receipt directly
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/ndalashi/orders?order=ord_test_1` });
    await waitFor(`document.getElementById("order-detail")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("od-refresh").click()`);
    await waitFor(`document.getElementById("od-receipt-wrap")?.hidden === false && document.querySelector("#od-receipt .alt-receipt")?.dataset.receiptNo === "ALT-261225-K7M2P9"`);

    // 8. Same-device Ye₿ente Spark wallet buyer:
    //    - tapping Pay now opens the QR screen immediately (allowing scan or choosing wallet) with Pay in wallet linked to /self-custody/spark/#pay=...
    //    - tapping Pay in wallet jumps to /self-custody/spark/, where checkout-pay.js scrubs the hash, opens Send, fills the invoice,
    //      skips the redundant Review tap (triggers read-only preview -> Confirm & Pay), and after Paid returns to /ndalashi/orders?order=...
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/ndalashi/shops?id=ndshop1&item=Unga%202kg` });
    await waitFor(`document.getElementById("spotlight-card")?.hidden === false`);
    await cdp.evalJs(`
      localStorage.setItem("ye-spark-wallet", JSON.stringify({ v: 1 }));
      document.getElementById("btn-spot-add").click();
      document.getElementById("nav-cart").click();
    `);
    await waitFor(`document.getElementById("pane-cart")?.hidden === false`);
    await cdp.evalJs(`document.getElementById("btn-send-order").click()`);
    await waitFor(`document.getElementById("od-qr")?.hidden === false && document.querySelector("#od-qr svg") !== null`);
    const localHref = await cdp.evalJs(`document.getElementById("od-open-wallet").getAttribute("href")`);
    assert.match(localHref, /^\/self-custody\/spark\/#pay=lnbc/, "Pay in wallet points to same-device Spark wallet");
    assert.equal(await cdp.evalJs(`document.getElementById("od-open-wallet").textContent`), "Pay in wallet");
    await cdp.evalJs(`document.getElementById("od-open-wallet").click()`);
    await waitFor(`location.pathname === "/self-custody/spark/" && window.__sendOpened === true && window.__reviewTriggered === true && document.getElementById("sendInv")?.value.startsWith("lnbc")`);
    assert.equal(await cdp.evalJs(`location.hash`), "", "checkout-pay.js scrubs #pay fragment immediately");
    // Simulate user confirming payment in wallet -> redirects back to /ndalashi/orders?order=ord_test_1
    await cdp.evalJs(`
      const r = document.getElementById("sendResult");
      r.textContent = "Paid 3,696 sats · COMPLETE";
      r.hidden = false;
    `);
    await waitFor(`location.pathname === "/ndalashi/orders" && location.search.includes("order=ord_test_1") && document.getElementById("order-detail")?.hidden === false`, 6000);
    await waitFor(`document.getElementById("od-receipt-wrap")?.hidden === false`, 7000);

    assert.deepEqual(cdp.errors, [], `zero runtime/console errors: ${cdp.errors.join("; ")}`);
  } finally {
    await cdp.close();
    server.srv.closeAllConnections?.();
    server.srv.close();
  }
});

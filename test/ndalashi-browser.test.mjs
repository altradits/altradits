// Headless browser verification for Ndalashi Bitcoin POS:
// verifies Pick -> Buy -> Pay -> Paid, silent Spark wallet flow, stock
// decrement, recovery backup reminder, and never-scroll phone layouts
// at 390x844 and 390x560. Skips cleanly if Chrome is unavailable.
// Run: node --test test/ndalashi-browser.test.mjs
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

const STUB_SPARK = `
let stored = false;
let invoiceCounter = 0;
let pollCount = 0;
const WORDS = "abandon ability able about above absent absorb abstract absurd abuse access accident";
export function hasStoredWallet() { return stored || localStorage.getItem("ye-spark-wallet") === "stub"; }
export function hasPinWallet() { return false; }
export async function createWallet() { stored = true; localStorage.setItem("ye-spark-wallet", "stub"); return { mnemonic: WORDS }; }
export async function openStoredWallet() { if (!hasStoredWallet()) throw new Error("none"); return {}; }
export async function unlockWithPin() { return {}; }
export async function recoveryWords() { return WORDS; }
export async function createInvoice(sats) {
  invoiceCounter++;
  pollCount = 0;
  return { id: "inv_" + invoiceCounter, invoice: "lnbc" + Number(sats) + "0n1pstubtestinvoice0000000000000000000000000000000" };
}
export async function invoiceStatus() {
  pollCount++;
  return pollCount >= 2 ? "paid" : "pending";
}
`;

function startTestServer() {
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "POST" && url.pathname === "/api/ndalashi/wallet-quote") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        const kes = Math.round(Number(body.amount) || 0);
        const sats = Math.max(1, Math.round(kes * 15.4));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, kes, sats, rate: 6493500 }));
      });
      return;
    }
    if (url.pathname === "/selfcustody/assets/spark-wallet.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      res.end(STUB_SPARK);
      return;
    }
    let rel = url.pathname === "/ndalashi" || url.pathname === "/ndalashi/" ? "/ndalashi/index.html" : url.pathname;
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
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "ndalashi-chrome-"));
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

test("Ndalashi POS browser flow and phone layouts (390x844 and 390x560)", async (t) => {
  const chrome = findChrome();
  if (!chrome || typeof WebSocket !== "function") {
    t.skip("Chrome or WebSocket unavailable in this environment");
    return;
  }
  let server, cdp;
  try {
    server = await startTestServer();
    cdp = await connectCdp(chrome);
  } catch (e) {
    if (server) { server.srv.closeAllConnections?.(); server.srv.close(); }
    t.skip(`Browser harness skipped: ${e.message}`);
    return;
  }
  const shotsDir = process.env.NDALASHI_SHOTS_DIR || "";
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
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/ndalashi/` });
    await waitFor(`document.getElementById("cat-empty")?.hidden === false`);
    await snap("01-empty-catalogue-390x844");

    // 1. Add item on Items -> per-item edit collapses on Save -> Pick on Catalogue (no edit button) -> Sell checkout -> Pay -> Paid
    await cdp.evalJs(`document.getElementById("btn-empty-add").click()`);
    await waitFor(`document.getElementById("pane-items")?.hidden === false && document.getElementById("add-item-box")?.hidden === false`);
    await cdp.evalJs(`
      document.getElementById("item-name").value = "Unga 2kg";
      document.getElementById("item-price").value = "120";
      document.getElementById("item-stock").value = "5";
      document.getElementById("btn-add-item").click();
    `);
    await waitFor(`document.querySelectorAll("#pos-list .pos-row").length === 1`);
    assert.equal(await cdp.evalJs(`document.getElementById("add-item-box").hidden`), true, "add form collapses after saving item");
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").hidden`), true, "badge starts hidden at 0");

    // Inline per-item edit icon on Items adjusts Price and Stock Qty, Save collapses back to clickable row
    await cdp.evalJs(`document.querySelector("#pos-list .pos-edit-btn").click()`);
    await waitFor(`document.querySelector("#pos-list .edit-card") !== null`);
    await snap("01b-item-inline-edit-390x844");
    await cdp.evalJs(`
      document.querySelector("[data-edit-price]").value = "125";
      document.querySelector("[data-edit-stock]").value = "6";
      document.querySelector("[data-edit-save]").click();
    `);
    await waitFor(`document.querySelector("#pos-list .edit-card") === null && document.querySelectorAll("#pos-list .pos-row").length === 1`);
    assert.equal(await cdp.evalJs(`document.querySelector("#pos-list .pos-price").textContent`), "KSh 125");
    assert.match(await cdp.evalJs(`document.querySelector("#pos-list .pos-row-meta").textContent`), /Stock 6/);

    // Reset back to 120 / 5 for checkout math check
    await cdp.evalJs(`document.querySelector("#pos-list .pos-edit-btn").click()`);
    await waitFor(`document.querySelector("#pos-list .edit-card") !== null`);
    await cdp.evalJs(`
      document.querySelector("[data-edit-price]").value = "120";
      document.querySelector("[data-edit-stock]").value = "5";
      document.querySelector("[data-edit-save]").click();
    `);
    await waitFor(`document.querySelector("#pos-list .edit-card") === null`);

    // Switch to Catalogue (home): clickable rows with NO edit button
    await cdp.evalJs(`document.getElementById("nav-catalogue").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false && document.querySelectorAll("#cat-list .pos-row").length === 1`);
    assert.equal(await cdp.evalJs(`document.querySelectorAll("#cat-list .pos-edit-btn").length`), 0, "Catalogue lists clickable items without edit buttons");

    await cdp.evalJs(`document.querySelector("#cat-list .pos-row").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").textContent`), "1", "badge increments to 1 on first tap");
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").hidden`), false);

    await cdp.evalJs(`document.querySelector("#cat-list .pos-row").click()`);
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").textContent`), "2", "badge increments to 2 on second tap");
    await snap("02-catalogue-picked-badge-390x844");

    // Click Sell -> displays ONLY the basket/checkout window
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false && document.querySelectorAll("#pos-basket-lines .basket-card").length === 1`);
    assert.equal(await cdp.evalJs(`document.getElementById("pane-catalogue").hidden`), true, "catalogue hides when Sell basket opens");
    assert.equal(await cdp.evalJs(`document.getElementById("pay-bar-text").textContent`), "Pay · KSh 240");
    await snap("03-sell-basket-checkout-390x844");

    // Tap Pay -> QR renders -> settles to Paid
    await cdp.evalJs(`document.getElementById("btn-pay-now").click()`);
    await waitFor(`document.getElementById("pay-qr")?.hidden === false && document.querySelector("#pay-qr svg") !== null`);
    const payState = await cdp.evalJs(`({
      kes: document.getElementById("pay-kes").textContent,
      sats: document.getElementById("pay-sats").textContent,
      hasSvg: !!document.querySelector("#pay-qr svg"),
      navHidden: document.getElementById("pos-nav").hidden
    })`);
    assert.equal(payState.kes, "KSh 240");
    assert.match(payState.sats, /sats/);
    assert.equal(payState.hasSvg, true);
    assert.equal(payState.navHidden, true);
    await snap("04-pay-qr-390x844");

    // Stub settles on 2nd poll (~3s)
    await waitFor(`document.getElementById("view-paid")?.hidden === false`, 8000);
    await snap("05-paid-390x844");
    const paidNudge = await cdp.evalJs(`!document.getElementById("paid-backup-hint").hidden`);
    assert.equal(paidNudge, true, "gentle backup nudge shows after first payment");

    // Return to Catalogue: stock decremented from 5 to 3, Sell badge hidden again
    await cdp.evalJs(`document.getElementById("btn-new-sale").click()`);
    await waitFor(`document.getElementById("pane-catalogue")?.hidden === false`);
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").hidden`), true, "badge clears after payment");
    const metaAfter = await cdp.evalJs(`document.querySelector("#cat-list .pos-row-meta").textContent`);
    assert.match(metaAfter, /Stock 3/);

    // Sales tab + Recovery backup dismisses nudge
    await cdp.evalJs(`document.getElementById("nav-sales").click()`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false && document.querySelectorAll("#sales-list .sale-row").length === 1`);
    await cdp.evalJs(`document.getElementById("btn-reminder-backup").click()`);
    await waitFor(`document.getElementById("view-backup")?.hidden === false && document.querySelectorAll("#backup-words .word-chip").length === 12`);
    await cdp.evalJs(`document.getElementById("btn-words-saved").click(); document.getElementById("btn-backup-back").click();`);
    await waitFor(`document.getElementById("pane-sales")?.hidden === false`);
    const reminderGone = await cdp.evalJs(`document.getElementById("backup-reminder").hidden`);
    assert.equal(reminderGone, true, "backup reminder hides once owner confirms words saved");

    // 2. Layout stress check with 30 items on Catalogue at 390x844 and short 390x560
    await cdp.evalJs(`
      const seeded = Array.from({ length: 30 }, (_, i) => ({ id: "p" + i, name: "Product " + (i + 1), price: 50 + i * 10, stock: 12, reserved: 0, code: "" }));
      localStorage.setItem("nd.items", JSON.stringify(seeded));
      location.reload();
    `);
    await waitFor(`document.querySelectorAll("#cat-list .pos-row").length === 30`);
    assert.equal(await cdp.evalJs(`document.querySelectorAll("#cat-list .pos-edit-btn").length`), 0, "no edit buttons in 30-item Catalogue");
    await cdp.evalJs(`
      document.querySelectorAll("#cat-list .pos-row")[0].click();
      document.querySelectorAll("#cat-list .pos-row")[1].click();
      document.querySelectorAll("#cat-list .pos-row")[2].click();
    `);
    assert.equal(await cdp.evalJs(`document.getElementById("sell-badge").textContent`), "3");

    for (const [w, h] of [[390, 844], [390, 560]]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true });
      await new Promise((r) => setTimeout(r, 150));
      const m = await cdp.evalJs(`(() => {
        const list = document.getElementById("cat-list").getBoundingClientRect();
        const firstRow = document.querySelector("#cat-list .pos-row-wrap").getBoundingClientRect();
        const nav = document.getElementById("pos-nav").getBoundingClientRect();
        return {
          docScrollH: document.documentElement.scrollHeight,
          docScrollW: document.documentElement.scrollWidth,
          innerH: window.innerHeight,
          innerW: window.innerWidth,
          listH: list.height,
          listScrollH: document.getElementById("cat-list").scrollHeight,
          firstRowH: firstRow.height,
          navBottom: nav.bottom,
        };
      })()`);
      assert.ok(m.docScrollH <= m.innerH + 1, `${w}x${h}: shell must not scroll (${m.docScrollH} <= ${m.innerH})`);
      assert.ok(m.docScrollW <= m.innerW + 1, `${w}x${h}: no horizontal overflow (${m.docScrollW} <= ${m.innerW})`);
      assert.ok(m.listH >= 150, `${w}x${h}: full-height catalogue list keeps ample scroll room (${m.listH}px)`);
      assert.ok(m.firstRowH >= 54, `${w}x${h}: item rows never squish below touch height (${m.firstRowH}px)`);
      assert.ok(m.listScrollH > m.listH, `${w}x${h}: 30-item list scrolls internally`);
      assert.ok(m.navBottom <= m.innerH + 1, `${w}x${h}: nav stays inside viewport`);
      await snap(`06-catalogue-30-${w}x${h}`);
    }

    // Check Sell checkout window layout on short 390x560 too
    await cdp.evalJs(`document.getElementById("nav-sell").click()`);
    await waitFor(`document.getElementById("pane-sell")?.hidden === false`);
    const cm = await cdp.evalJs(`(() => {
      const pay = document.getElementById("btn-pay-now").getBoundingClientRect();
      const nav = document.getElementById("pos-nav").getBoundingClientRect();
      return {
        docScrollH: document.documentElement.scrollHeight,
        innerH: window.innerHeight,
        payBottom: pay.bottom,
        navBottom: nav.bottom,
      };
    })()`);
    assert.ok(cm.docScrollH <= cm.innerH + 1, `390x560 checkout: shell must not scroll`);
    assert.ok(cm.payBottom <= cm.innerH + 1 && cm.navBottom <= cm.innerH + 1, `390x560 checkout: Pay bar and nav stay inside viewport`);
    await snap("07-sell-checkout-390x560");

    assert.deepEqual(cdp.errors, [], `zero runtime/console errors: ${cdp.errors.join("; ")}`);
  } finally {
    await cdp.close();
    server.srv.closeAllConnections?.();
    server.srv.close();
  }
});

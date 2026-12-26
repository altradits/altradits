// Donate dead ends (Closes #616): paid and expired invoices quiet dead
// actions and offer a way back that clears the stale invoice, copy failures
// speak plainly, and each new invoice resets the copy label and actions.
// Run: node --test test/donate-deadends.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const html = fs.readFileSync(path.join(ROOT, "donate.html"), "utf8");
const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
const inlineScript = scripts[scripts.length - 1];

function makeEl(id, extra = {}) {
  const attrs = new Map(Object.entries(extra.attrs || {}));
  const listeners = new Map();
  let focused = false;
  return {
    id,
    hidden: Boolean(extra.hidden),
    disabled: Boolean(extra.disabled),
    value: extra.value ?? "",
    innerHTML: "",
    textContent: extra.textContent ?? "",
    get href() { return attrs.get("href") ?? ""; },
    set href(v) { attrs.set("href", String(v)); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    addEventListener(type, fn) { listeners.set(type, fn); },
    dispatch(type, event = {}) { return listeners.get(type)?.(event); },
    focus() { focused = true; },
    get focused() { return focused; },
    resetFocus() { focused = false; },
  };
}

function boot({ fetchImpl, clipboard }) {
  const els = {
    "#amts": makeEl("amts"),
    "#sats": makeEl("sats", { value: "12500" }),
    "#tipForm": makeEl("tipForm"),
    "#err": makeEl("err"),
    "#invoice": makeEl("invoice", { hidden: true }),
    "#qr": makeEl("qr"),
    "#bolt": makeEl("bolt"),
    "#copy": makeEl("copy", { textContent: "Copy invoice" }),
    "#open": makeEl("open", { attrs: { href: "#" } }),
    "#state": makeEl("state", { textContent: "Waiting for payment…" }),
    "#again": makeEl("again", { hidden: true }),
    "#fallback": makeEl("fallback", { hidden: true }),
    "#fbqr": makeEl("fbqr"),
    "#fbaddr": makeEl("fbaddr"),
    "#copybtc": makeEl("copybtc", { textContent: "Copy address" }),
    "#tipName": makeEl("tipName", { value: "" }),
    "#tipMsg": makeEl("tipMsg", { value: "" }),
    "#tipMonthly": makeEl("tipMonthly"),
    "#verify": makeEl("verify", { hidden: true, attrs: { href: "#" } }),
    "#receiptLine": makeEl("receiptLine", { hidden: true }),
    "#receiptLink": makeEl("receiptLink", { attrs: { href: "#" } }),
    "#monthlyLine": makeEl("monthlyLine", { hidden: true }),
    "#nextMonth": makeEl("nextMonth", { hidden: true }),
    "#btcopen": makeEl("btcopen", { attrs: { href: "bitcoin:bc1qqlhxnwea0p4uvja4kqup8xtn87th5cemrk6496" } }),
    "#curTabs": makeEl("curTabs"),
    "#fbsats": makeEl("fbsats"),
    "#btcaddr": makeEl("btcaddr", { textContent: "bc1qqlhxnwea0p4uvja4kqup8xtn87th5cemrk6496" }),
  };
  let intervalFn = null;
  let cleared = 0;
  const ctx = {
    document: { querySelector: (s) => els[s], querySelectorAll: () => [] },
    navigator: clipboard === undefined ? {} : { clipboard },
    fetch: fetchImpl,
    setInterval(fn) { intervalFn = fn; return 1; },
    clearInterval() { cleared += 1; intervalFn = null; },
    Date,
    Number,
  };
  vm.runInNewContext(inlineScript, ctx);
  return { els, tick: () => intervalFn?.(), getCleared: () => cleared };
}

test("donate: dead actions have disabled styling", () => {
  assert.match(html, /#copy:disabled,#open\[aria-disabled\]\{opacity:\.55\}/, "dead invoice actions look disabled");
});

test("donate: expired invoice disables Copy and Open in wallet, reveals and focuses Make another invoice", async () => {
  const { els, tick } = boot({
    fetchImpl: async () => ({
      json: async () => ({
        qr: "<svg/>",
        bolt11: "lnbc12500n1expired",
        hash: "h-exp",
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    }),
  });
  await els["#tipForm"].dispatch("submit", { preventDefault() {} });
  assert.equal(els["#invoice"].hidden, false);
  assert.equal(els["#copy"].disabled, false);
  assert.equal(els["#open"].href, "lightning:lnbc12500n1expired");
  assert.equal(els["#open"].hasAttribute("aria-disabled"), false);

  await tick();
  assert.equal(els["#state"].textContent, "This invoice expired. Make a new one.");
  assert.equal(els["#copy"].disabled, true, "Copy is disabled on expiry");
  assert.equal(els["#open"].hasAttribute("href"), false, "Open in wallet href removed on expiry");
  assert.equal(els["#open"].getAttribute("aria-disabled"), "true", "Open in wallet marked aria-disabled");
  assert.equal(els["#again"].hidden, false, "Make another invoice revealed");
  assert.equal(els["#again"].focused, true, "focus moves to Make another invoice");
});

test("donate: paid invoice quiets actions and Make another invoice clears stale invoice while keeping amount", async () => {
  const { els, tick } = boot({
    fetchImpl: async (url) => ({
      json: async () => url.includes("?hash=")
        ? { paid: true }
        : { qr: "<svg>ok</svg>", bolt11: "lnbc12500n1paid", hash: "h-paid", expiresAt: new Date(Date.now() + 60_000).toISOString() },
    }),
  });
  await els["#tipForm"].dispatch("submit", { preventDefault() {} });
  await tick();
  assert.equal(els["#state"].textContent, "Received. Thank you ⚡");
  assert.equal(els["#copy"].disabled, true, "Copy is disabled after payment");
  assert.equal(els["#open"].hasAttribute("href"), false, "Open in wallet href removed after payment");
  assert.equal(els["#open"].getAttribute("aria-disabled"), "true");
  assert.equal(els["#again"].hidden, false);
  assert.equal(els["#again"].focused, true);

  els["#again"].dispatch("click");
  assert.equal(els["#invoice"].hidden, true, "invoice panel hides");
  assert.equal(els["#again"].hidden, true, "again button hides");
  assert.equal(els["#qr"].innerHTML, "", "stale QR cleared");
  assert.equal(els["#bolt"].value, "", "stale bolt11 cleared");
  assert.equal(els["#sats"].value, "12500", "typed amount kept");
  assert.equal(els["#sats"].focused, true, "amount input takes focus");
  assert.equal(els["#copy"].disabled, false, "Copy ready for next invoice");
  assert.equal(els["#copy"].textContent, "Copy invoice", "Copy label reset");
});

test("donate: clipboard success, denial, and missing API speak plainly; new invoice resets label and actions", async () => {
  let mode = "deny";
  const { els, tick } = boot({
    clipboard: {
      writeText: () => mode === "ok" ? Promise.resolve() : Promise.reject(new Error("denied")),
    },
    fetchImpl: async () => ({
      json: async () => ({
        qr: "<svg/>",
        bolt11: "lnbc12500n1copy",
        hash: "h-copy",
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    }),
  });
  await els["#tipForm"].dispatch("submit", { preventDefault() {} });
  els["#copy"].dispatch("click");
  await new Promise((r) => setImmediate(r));
  assert.equal(els["#copy"].textContent, "Copy failed", "denied clipboard says Copy failed");

  mode = "ok";
  els["#copy"].dispatch("click");
  await new Promise((r) => setImmediate(r));
  assert.equal(els["#copy"].textContent, "Copied", "successful copy says Copied");

  await tick();
  assert.equal(els["#copy"].disabled, true);

  await els["#tipForm"].dispatch("submit", { preventDefault() {} });
  assert.equal(els["#copy"].textContent, "Copy invoice", "new invoice resets Copy label");
  assert.equal(els["#copy"].disabled, false, "new invoice re-enables Copy");
  assert.equal(els["#open"].hasAttribute("aria-disabled"), false, "new invoice re-enables Open in wallet");
  assert.equal(els["#open"].href, "lightning:lnbc12500n1copy");

  const noClip = boot({ fetchImpl: async () => ({ json: async () => ({}) }) });
  noClip.els["#copy"].dispatch("click");
  assert.equal(noClip.els["#copy"].textContent, "Copy failed", "missing clipboard API says Copy failed");
});

test("donate: on-chain backup address is static, warned, and copies plainly", async () => {
  assert.ok(html.includes('<code id="btcaddr">bc1qqlhxnwea0p4uvja4kqup8xtn87th5cemrk6496</code>'), "backup address is in the static page, no server needed");
  assert.ok(html.includes('href="bitcoin:bc1qqlhxnwea0p4uvja4kqup8xtn87th5cemrk6496"'), "wallet link uses the same address");
  assert.ok(html.includes("Bitcoin only. Do not send other coins or tokens here."), "wrong-coin warning");
  assert.ok(html.includes('<div class="qr" id="btcqr"><img src="/assets/btc-backup-qr.svg" alt="QR code for the on-chain backup address"'), "backup QR is an external labelled image");
  assert.ok(fs.existsSync(new URL("../assets/btc-backup-qr.svg", import.meta.url)), "backup QR asset ships with the page");
  let mode = "ok";
  const { els } = boot({
    clipboard: { writeText: (v) => { assert.equal(v, "bc1qqlhxnwea0p4uvja4kqup8xtn87th5cemrk6496", "copies the backup address"); return mode === "ok" ? Promise.resolve() : Promise.reject(new Error("denied")); } },
    fetchImpl: async () => ({ json: async () => ({}) }),
  });
  els["#copybtc"].dispatch("click");
  await new Promise((r) => setImmediate(r));
  assert.equal(els["#copybtc"].textContent, "Copied", "backup copy confirms");
  mode = "deny";
  els["#copybtc"].dispatch("click");
  await new Promise((r) => setImmediate(r));
  assert.equal(els["#copybtc"].textContent, "Copy failed", "backup copy denial speaks plainly");
});

test("donate: KES entry posts amount+currency and shows converted sats; verify link appears when offered", async () => {
  let posted = null;
  const future = new Date(Date.now() + 3600e3).toISOString();
  const { els } = boot({
    clipboard: { writeText: async () => {} },
    fetchImpl: async (url, opts) => {
      if (String(url).includes("api/tip") && opts?.method === "POST") {
        posted = JSON.parse(opts.body);
        return { json: async () => ({ bolt11: "lnbc1x", qr: "<svg></svg>", hash: "h-kes", sats: 20770, expiresAt: future, verifyUrl: "https://verify.example/invoice/h-kes" }) };
      }
      return { json: async () => ({ paid: false }) };
    },
  });
  els["#curTabs"].dispatch("click", { target: { closest: () => ({ dataset: { cur: "KES" } }) } });
  els["#sats"].value = "2700";
  els["#tipName"].value = "Ada";
  els["#tipForm"].dispatch("submit", { preventDefault() {} });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual({ amount: posted.amount, currency: posted.currency, name: posted.name }, { amount: 2700, currency: "KES", name: "Ada" });
  assert.equal(els["#state"].textContent.includes("20,770 sats"), true, "the panel shows the server-converted sats");
  assert.equal(els["#verify"].hidden, false, "verify link shows when the API offers one");
  assert.match(els["#verify"].href, /verify\.example/);
});

test("donate: paid poll shows receipt link and monthly next step", async () => {
  const future = new Date(Date.now() + 3600e3).toISOString();
  let mode = "invoice";
  const { els, tick } = boot({
    clipboard: { writeText: async () => {} },
    fetchImpl: async (url) => {
      if (String(url).includes("api/tip?hash=")) return { json: async () => ({ paid: true, receipt: "ALT-2026-0007", monthly: true, sats: 12500 }) };
      return { json: async () => ({ bolt11: "lnbc1y", qr: "<svg></svg>", hash: "h-month", sats: 12500, expiresAt: future }) };
    },
  });
  els["#tipMonthly"].checked = true;
  els["#tipForm"].dispatch("submit", { preventDefault() {} });
  await new Promise((r) => setImmediate(r));
  tick();
  await new Promise((r) => setImmediate(r));
  assert.equal(els["#receiptLine"].hidden, false, "receipt line shows after payment");
  assert.match(els["#receiptLink"].href, /\/receipt\?no=ALT-2026-0007&h=h-month/);
  assert.equal(els["#monthlyLine"].hidden, false, "monthly next line shows");
  assert.match(els["#monthlyLine"].textContent, /Next month:/);
  assert.equal(els["#nextMonth"].hidden, false, "next month invoice button shows");
});

test("donate: on-chain open link carries the typed sats amount in sats mode only", async () => {
  const { els } = boot({ fetchImpl: async () => ({ json: async () => ({}) }) });
  els["#sats"].value = "21000";
  els["#sats"].dispatch("input");
  assert.equal(els["#btcopen"].href, "bitcoin:bc1qqlhxnwea0p4uvja4kqup8xtn87th5cemrk6496?amount=0.00021000");
  els["#curTabs"].dispatch("click", { target: { closest: () => ({ dataset: { cur: "KES" } }) } });
  assert.equal(els["#btcopen"].href, "bitcoin:bc1qqlhxnwea0p4uvja4kqup8xtn87th5cemrk6496", "no invented client-side rate on the on-chain link");
});

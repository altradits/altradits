// Ndalashi till (lib/ndalashi.js, api/ndalashi.js): a quote, exact-amount
// invoices and receipts for any M-Pesa number. No accounts, no history.
// Tando is mocked here, never called for real: the mock mirrors the live
// API (payRequest with LUD-21 KES terms, KES invoices, /api/payment receipts).
// Run: npm test
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-ndalashi-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "JOBS_ALLOW_LOCAL", "PASSENGER_APP_ENV", "NODE_ENV", "KTOWN", "KTOWN_MAX_MERCHANTS", "KTOWN_HELP", "NDALASHI", "ADMIN_TOKEN"]) delete process.env[k];
Object.assign(process.env, { NDALASHI: "on", SITE_URL: "https://altradits.test", ADMIN_TOKEN: "ndalashi-test-admin-token" });

const nd = await import("../lib/ndalashi.js");
const api = await import("../api/ndalashi.js");
const ktownApi = await import("../api/ktown.js");
const store = await import("../lib/store.js");
const kt = await import("../lib/ktown.js");

// --- a BOLT11-shaped invoice with an exact amount and payment hash (signature unchecked)
const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const w5 = (hex) => [...Buffer.from(hex, "hex")].map((b) => b.toString(2).padStart(8, "0")).join("").padEnd(260, "0").match(/.{5}/g).map((b) => parseInt(b, 2));
const invoice = (msats, hashHex = crypto.randomBytes(32).toString("hex")) => {
  const words = [...Array(7).fill(0), 1, 1, 20, ...w5(hashHex), ...Array(104).fill(0)];
  return { pr: `lnbc${msats / 100}n1` + words.map((w) => BECH[w]).join("") + "qqqqqq", hash: hashHex };
};

// --- mocked Tando -----------------------------------------------------------
const MULT = 10000; // msat per KES
const tando = {
  mode: "ok", // ok | invoice_error | wrong_msats | no_kes | off_host | html
  receipts: new Map(), // hash -> transaction (or "missing")
  quoteCalls: 0, // GETs to /.well-known/lnurlp/ without an amount
  receiptCalls: 0, // GETs to /api/payment/ (unknown hashes must never cause one)
};
const TANDO_META = (phone) => JSON.stringify([["text/plain", `Payment to Kenyan phone ${phone}@bitcoin.co.ke`], ["text/identifier", `${phone}@bitcoin.co.ke`]]);
const tandoPay = (phone) => ({ tag: "payRequest", callback: `https://bitcoin.co.ke/.well-known/lnurlp/${phone}`,
  minSendable: 150000, maxSendable: 500000000, metadata: TANDO_META(phone),
  currency: { code: "KES", name: "Kenyan Shillings", symbol: "KSh", decimals: 0, minSendable: 15, maxSendable: 50000, multiplier: MULT } });
const J = (obj, status = 200, type = "application/json") =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": type } });
const mockTando = async (raw) => {
  const u = new URL(String(raw));
  assert.equal(u.hostname, "bitcoin.co.ke", "Ndalashi only ever calls Tando");
  assert.equal(u.protocol, "https:", "Ndalashi only ever calls over https");
  const pay = u.pathname.match(/^\/\.well-known\/lnurlp\/(\d+)$/);
  if (pay) {
    if (tando.mode === "html") return new Response("<h1>no</h1>", { status: 200, headers: { "Content-Type": "text/html" } });
    if (!/^254(7\d{8}|11\d{7}|14\d{7})$/.test(pay[1])) return J({ status: "ERROR", reason: "Not a phone number." }, 404);
    if (tando.mode === "no_kes") { const p = tandoPay(pay[1]); delete p.currency; return J(p); }
    if (tando.mode === "off_host") { const p = tandoPay(pay[1]); p.callback = "https://evil.test/cb"; return J(p); }
    const amount = u.searchParams.get("amount"), currency = u.searchParams.get("currency");
    if (amount === null) { tando.quoteCalls++; return J(tandoPay(pay[1])); }
    if (tando.mode === "invoice_error") return J({ status: "ERROR", reason: "Till closed." });
    const hash = crypto.randomBytes(32).toString("hex");
    const kes = Number(amount);
    const msats = Math.ceil((kes * MULT * 1.01) / 1000) * 1000; // KES value plus the 1%, whole sats
    const { pr } = invoice(tando.mode === "wrong_msats" ? msats + 50000 : msats, hash);
    return J({ pr, routes: [], converted: kes,
      successAction: { tag: "url", description: "View your M-Pesa receipt", url: `https://bitcoin.co.ke/receipt/${hash}` } });
  }
  const rc = u.pathname.match(/^\/api\/payment\/([0-9a-f]{64})$/i);
  if (rc) {
    tando.receiptCalls++;
    const tx = tando.receipts.get(rc[1].toLowerCase());
    if (tx === undefined || tx === "missing") return J({ success: false, error: { errorCode: "transaction-not-found", message: "Transaction not found" } }, 404);
    return J({ success: true, transaction: tx });
  }
  return J({ status: "ERROR", reason: "Unknown." }, 404);
};
kt.setKtownFetcher(mockTando);
const receiptTx = (over = {}) => ({ status: "completed", isPaid: true, paymentNetworkReceipt: "TIA7QK4M2P",
  payToAccount: "254707172370", merchantName: "JANE W MWANGI", currencyAmount: 100, currencyAmountSent: 100,
  baseCurrency: "KES", satsAmount: 990, tandoFees: 9.9, totalSatsAmount: 999.9, paymentHash: "x".repeat(64),
  dateTime: new Date().toISOString(), completedAt: new Date().toISOString(), ...over });

// --- API calls (a fresh network address each time, unless a limit is the test)
let n = 0;
const call = (method, p, body, { ip = null } = {}) => api[method](new Request(`https://altradits.test/api/ndalashi/${p}`, {
  method, headers: { "Content-Type": "application/json", "x-forwarded-for": ip || `9.9.${Math.floor(n / 250)}.${(n++ % 250) + 1}` },
  body: body ? JSON.stringify(body) : undefined,
}));
const get = async (p, opts) => { const r = await call("GET", p, null, opts); return { status: r.status, body: await r.json() }; };
const post = async (p, body, opts) => { const r = await call("POST", p, body, opts); return { status: r.status, body: await r.json() }; };
const entryFor = async (hash) => store.getJSON(`kte:${await store.getJSON(`kt:pay:${hash}`)}`);

test("health names the switch; everything refuses while NDALASHI is off", async () => {
  assert.deepEqual((await get("health")).body, { ok: true, on: true });
  delete process.env.NDALASHI;
  try {
    assert.deepEqual((await get("health")).body, { ok: true, on: false });
    assert.equal((await get("quote?phone=0707172370")).status, 501);
    assert.equal((await post("invoice", { phone: "0707172370", amount: 100 })).status, 501);
    assert.equal((await get("receipt/" + "ab".repeat(32))).status, 501);
  } finally {
    process.env.NDALASHI = "on";
  }
});

test("the till id is derived from the number: same number, same till", () => {
  const a = nd.tillIdFor("254707172370");
  assert.equal(a, nd.tillIdFor("254707172370"));
  assert.match(a, /^[A-Za-z0-9_-]{6,64}$/);
  assert.notEqual(a, nd.tillIdFor("254707172371"));
});

test("quote answers the till's KES limits, stores nothing, and never leaks the internal till id", async () => {
  const r = await get("quote?phone=0707172370");
  assert.equal(r.status, 200);
  assert.equal(r.body.kesMin, 15);
  assert.equal(r.body.kesMax, 50000);
  assert.equal(r.body.till, undefined, "internal till id never leaves the server");
  const till = nd.tillIdFor("254707172370");
  assert.match(till, /^nd[A-Za-z0-9_-]{12}$/);
  assert.equal(await store.getJSON(`kt:${till}`), null, "no till record is stored");
  assert.deepEqual(await store.listIds(`kt:tx:${till}`, 10), [], "no entries either");
});

test("quote accepts local, plus and full number forms", async () => {
  for (const p of ["0707172370", "+254707172370", "254707172370"]) {
    const r = await get(`quote?phone=${encodeURIComponent(p)}`);
    assert.equal(r.status, 200, p);
    assert.equal(r.body.kesMin, 15, p);
    assert.equal(r.body.kesMax, 50000, p);
  }
});

test("quote refuses bad numbers without asking Tando", async () => {
  const before = tando.quoteCalls;
  for (const p of ["123", "071234567890", "0512345678", "", "0712abc370"]) {
    const r = await get(`quote?phone=${encodeURIComponent(p)}`);
    assert.equal(r.status, 400, p);
    assert.match(r.body.error, /M-Pesa number/, p);
  }
  assert.equal(tando.quoteCalls, before, "no Tando call for bad numbers");
});

test("quote refuses numbers without M-Pesa delivery, and outages stay generic-safe", async () => {
  tando.mode = "no_kes";
  try {
    const r = await get("quote?phone=0707172371");
    assert.equal(r.status, 502);
    assert.match(r.body.error, /isn't set up for M-Pesa/);
  } finally {
    tando.mode = "ok";
  }
  tando.mode = "html";
  try {
    const r = await get("quote?phone=0707172372");
    assert.equal(r.status, 502);
    assert.match(r.body.error, /isn't reachable/);
  } finally {
    tando.mode = "ok";
  }
});

test("invoice hands one invoice for exactly the asked shillings", async () => {
  const r = await post("invoice", { phone: "0707172370", amount: 100 });
  assert.equal(r.status, 200);
  assert.match(r.body.pr, /^lnbc/i);
  assert.match(r.body.hash, /^[0-9a-f]{64}$/);
  assert.equal(r.body.kes, 100);
  assert.ok(r.body.sats > 0);
  assert.match(String(r.body.successAction?.url || ""), new RegExp(`${r.body.hash}$`), "the receipt link carries the hash");
  const entry = await entryFor(r.body.hash);
  assert.equal(entry.merchantId, nd.tillIdFor("254707172370"), "the entry belongs to the number's till");
  assert.deepEqual((await store.getJSON(`kt:${entry.merchantId}`))?.phone, "254707172370", "the first invoice stores a bare till record");
  assert.ok(entry.msats >= Math.floor(100 * MULT * 0.97) && entry.msats <= Math.ceil(100 * MULT * 1.05) + 1000, "the invoice matches the quote band");
});

test("the same number reopens the same till: entries group under one id", async () => {
  const a = await post("invoice", { phone: "+254707172380", amount: 50 });
  const b = await post("invoice", { phone: "254707172380", amount: 60 });
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const ea = await entryFor(a.body.hash), eb = await entryFor(b.body.hash);
  assert.equal(ea.merchantId, eb.merchantId);
  assert.equal(ea.merchantId, nd.tillIdFor("254707172380"));
});

test("invoice refuses out-of-range amounts with the range in words", async () => {
  for (const amount of [14, 50001]) {
    const r = await post("invoice", { phone: "0707172370", amount });
    assert.equal(r.status, 400, String(amount));
    assert.match(r.body.error, /between 15 and 50,000 KES/, String(amount));
  }
});

test("invoice refuses fractions, zero, negatives and junk", async () => {
  for (const amount of [10.5, 0, -5, "ten", null, undefined]) {
    const r = await post("invoice", { phone: "0707172370", amount });
    assert.equal(r.status, 400, String(amount));
  }
});

test("invoice refuses a tampered amount and a closed till", async () => {
  tando.mode = "wrong_msats";
  try {
    const r = await post("invoice", { phone: "0707172370", amount: 100 });
    assert.equal(r.status, 502);
    assert.match(r.body.error, /different amount/);
  } finally {
    tando.mode = "ok";
  }
  tando.mode = "invoice_error";
  try {
    const r = await post("invoice", { phone: "0707172370", amount: 100 });
    assert.equal(r.status, 502);
    assert.match(r.body.error, /Till closed/);
  } finally {
    tando.mode = "ok";
  }
});

test("receipt is unknown for hashes never recorded, and Tando is never asked", async () => {
  const before = tando.receiptCalls;
  const r = await get(`receipt/${"cd".repeat(32)}`);
  assert.equal(r.status, 404);
  assert.equal(tando.receiptCalls, before, "no Tando call for unknown hashes");
});

test("receipt waits while unpaid, confirms the paid invoice, marks failures", async () => {
  const inv = await post("invoice", { phone: "0707172390", amount: 100 });
  tando.receipts.set(inv.body.hash, receiptTx({ payToAccount: "254707172390", status: "pending", isPaid: false, paymentNetworkReceipt: null }));
  const wait = await get(`receipt/${inv.body.hash}`);
  assert.equal(wait.status, 200);
  assert.equal(wait.body.paid, false);
  assert.equal(wait.body.status, "pending");
  tando.receipts.set(inv.body.hash, receiptTx({ payToAccount: "254707172390" }));
  const paid = await get(`receipt/${inv.body.hash}`);
  assert.equal(paid.body.paid, true);
  assert.equal(paid.body.kes, 100);
  assert.equal(paid.body.mpesaCode, "TIA7QK4M2P");
  assert.equal(paid.body.merchantName, null, "v1 keeps and answers no names");
  assert.equal((await entryFor(inv.body.hash)).status, "completed");
  const again = await get(`receipt/${inv.body.hash}`);
  assert.equal(again.body.paid, true, "a second look stays paid");
  const inv2 = await post("invoice", { phone: "0707172391", amount: 100 });
  tando.receipts.set(inv2.body.hash, receiptTx({ payToAccount: "254707172391", status: "failed", isPaid: false, paymentNetworkReceipt: null }));
  const failed = await get(`receipt/${inv2.body.hash}`);
  assert.equal(failed.body.paid, false);
  assert.equal(failed.body.status, "failed");
});

test("invoice and quote rate limits trip per number", async () => {
  let limited = 0;
  for (let i = 0; i < 21; i++) {
    const r = await post("invoice", { phone: "0707172400", amount: 20 });
    if (r.status === 429) limited++;
    else assert.equal(r.status, 200, `invoice ${i}`);
  }
  assert.equal(limited, 1, "the 21st invoice for one number waits");
  limited = 0;
  for (let i = 0; i < 31; i++) {
    const r = await get("quote?phone=0707172401");
    if (r.status === 429) limited++;
    else assert.equal(r.status, 200, `quote ${i}`);
  }
  assert.equal(limited, 1, "the 31st quote for one number waits");
});

test("unknown and malformed paths answer 404", async () => {
  assert.equal((await get("nope")).status, 404);
  assert.equal((await post("nope", {})).status, 404);
  assert.equal((await post("receipt", {})).status, 404);
  assert.equal((await get("%E0%A4%A")).status, 404, "malformed percent-encoding stays a clean 404");
  assert.equal((await post("%E0%A4%A", {})).status, 404, "malformed POST path stays a clean 404");
});

test("a refused invoice stores no till record", async () => {
  const freshPhone = "0707172499";
  const till = nd.tillIdFor("254707172499");
  assert.equal(await store.getJSON(`kt:${till}`), null);
  const bad = await post("invoice", { phone: freshPhone, amount: 0 });
  assert.equal(bad.status, 400);
  assert.equal(await store.getJSON(`kt:${till}`), null, "bad amount never creates a till record");
  tando.mode = "invoice_error";
  try {
    const errRes = await post("invoice", { phone: freshPhone, amount: 100 });
    assert.equal(errRes.status, 502);
    assert.equal(await store.getJSON(`kt:${till}`), null, "upstream error never creates a till record");
  } finally {
    tando.mode = "ok";
  }
});

test("cross-face isolation: Ndalashi refuses kTown receipts, kTown refuses Ndalashi tills and receipts", async () => {
  process.env.KTOWN = "on";
  try {
    // A kTown merchant and payment must never be readable through Ndalashi.
    const reg = await kt.registerMerchant({ phone: "0707172488", shop: "Corner Shop", mpesaName: "JANE W MWANGI", pin: "248135", agree: true });
    const ktInv = await kt.tandoInvoice(reg.merchant, { amount: 100, currency: "KES" });
    tando.receipts.set(ktInv.entry.hash, receiptTx({ payToAccount: "254707172488", merchantName: "JANE W MWANGI" }));
    const before1 = tando.receiptCalls;
    const ndLeak = await get(`receipt/${ktInv.entry.hash}`);
    assert.equal(ndLeak.status, 404, "Ndalashi refuses a kTown payment hash");
    assert.equal(tando.receiptCalls, before1, "Tando is not asked for a kTown hash via Ndalashi");

    // A Ndalashi till and payment must never be reachable through kTown's LNURL or receipt routes.
    const ndInv = await post("invoice", { phone: "0707172489", amount: 100 });
    assert.equal(ndInv.status, 200);
    const ndTill = nd.tillIdFor("254707172489");
    const ktReq = (p) => ktownApi.GET(new Request(`https://altradits.test/api/ktown/${p}`, {
      headers: { "x-forwarded-for": `9.8.0.${(n++ % 250) + 1}` },
    }));
    const lp = await ktReq(`lnurlp/${ndTill}`);
    assert.equal(lp.status, 404, "kTown LNURL refuses a Ndalashi till id");
    const cb = await ktReq(`lnurlp/${ndTill}/cb?amount=100&currency=KES`);
    assert.equal(cb.status, 404, "kTown callback refuses a Ndalashi till id");
    const before2 = tando.receiptCalls;
    const rc = await ktReq(`receipt/${ndInv.body.hash}`);
    assert.equal(rc.status, 404, "kTown receipt refuses a Ndalashi payment hash");
    assert.equal(tando.receiptCalls, before2, "Tando is not asked for a Ndalashi hash via kTown");
  } finally {
    delete process.env.KTOWN;
  }
});

describe("gap 2 stock policy wiring in the till app", () => {
  test("deni deducts at record, lay-by reserves and collects, basket guards available stock", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /StockBook\.deduct\(items, it\.id, qty\)/);
    assert.match(app, /StockBook\.reserve\(items, it\.id, 1\)/);
    assert.match(app, /StockBook\.unreserve\(items, r\.itemId, r\.reservedQty\)/);
    assert.match(app, /StockBook\.release\(items, r\.itemId, r\.reservedQty\)/);
    assert.match(app, /function addToBasket\(id\)/);
    assert.match(app, /posQty\(id\) \+ 1 > it\.stock/);
  });
});

describe("shop-wallet checkout phase 1", () => {
  test("sats quote waits on NDALASHI_WALLET and refuses while off", async () => {
    const lib = await import("../lib/ndalashi.js");
    delete process.env.NDALASHI_WALLET;
    assert.equal(lib.ndWalletOn(), false);
    await assert.rejects(() => lib.walletSatsQuote(100), (e) => e.status === 501);
    process.env.NDALASHI_WALLET = "on";
    assert.equal(lib.ndWalletOn(), true);
    await assert.rejects(() => lib.walletSatsQuote(0), (e) => e.status === 400);
    delete process.env.NDALASHI_WALLET;
  });
  test("till mints on-device with partner fallback; quote route rate-limited", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /async function tryWalletInvoice\(kes\)/);
    assert.match(app, /post\("wallet-quote", \{ amount: kes \}\)/);
    assert.match(app, /sp\.createInvoice\(q\.sats\)/);
    assert.match(app, /sp\.invoiceStatus\(inv\.id\)/);
    assert.match(app, /nd\.walletReady/);
    const api = fs.readFileSync(new URL("../api/ndalashi.js", import.meta.url), "utf8");
    assert.match(api, /wallet-quote/);
    assert.ok(api.includes("rl:nd:wq:"), "wallet-quote rate limit in place");
    const srv = fs.readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
    assert.match(srv, /NDALASHI_CSP/, "server carries the till CSP const");
    assert.match(srv, /rel === "\/ndalashi\/index\.html"/, "server applies it to the till page");
  });
});

describe("shop directory D1: publish, list, unpublish", () => {
  test("publish stores only the public snapshot; phone and payout never stored or answered", async () => {
    const lib = await import("../lib/ndalashi.js");
    const st = await import("../lib/store.js");
    const rec = await lib.publishShop({
      phone: "0712345678", name: "  Mama Njoroge Shop ", town: "Kisumu",
      sparkAddress: "spark1pgssxhlrcwvapfhk2kwzvugx6030qhpj2n9htxt52l0lx74f96yvzzqrje43p9",
      payoutNumber: "0712345678",
      catalog: [
        { name: "Eggs", price: 30.6, stock: 9 },
        { name: "Soda", price: 50, stock: 1 },
        { name: "Unga", price: 120, stock: 0 },
        { name: "   ", price: 10, stock: 5 },
        { name: "Mkate", price: -2, avail: "in" },
      ],
    });
    assert.equal(rec.name, "Mama Njoroge Shop");
    assert.equal(rec.walletOn, true);
    assert.deepEqual(rec.catalog, [
      { name: "Eggs", price: 31, avail: "in" },
      { name: "Soda", price: 50, avail: "low" },
      { name: "Unga", price: 120, avail: "out" },
      { name: "Mkate", price: 0, avail: "in" },
    ]);
    const raw = await st.getJSON(`ndpub:${rec.tillId}`);
    assert.ok(!("phone" in raw) && !("payoutNumber" in raw), "no phone or payout in the stored record");
    const listed = await lib.listShops();
    assert.ok(listed.some((s) => s.tillId === rec.tillId && s.name === "Mama Njoroge Shop"));
    const got = await lib.getShop(rec.tillId);
    assert.equal(got.town, "Kisumu");
    assert.ok(!("phone" in got) && !("payoutNumber" in got));
    await lib.unpublishShop("0712345678");
    assert.equal(await lib.getShop(rec.tillId), null);
    assert.ok(!(await lib.listShops()).some((s) => s.tillId === rec.tillId));
  });
  test("publish refuses a nameless shop and a malformed Spark address", async () => {
    const lib = await import("../lib/ndalashi.js");
    await assert.rejects(() => lib.publishShop({ phone: "0712345678", name: "  " }), (e) => e.status === 400);
    await assert.rejects(() => lib.publishShop({ phone: "0712345678", name: "Shop", sparkAddress: "lnbc1xxx" }), (e) => e.status === 400);
  });
  test("a corrupted stored record is stripped to the public shape", async () => {
    const lib = await import("../lib/ndalashi.js");
    const st = await import("../lib/store.js");
    await st.setJSON("ndpub:ndcorrupt", { tillId: "ndcorrupt", name: "Bad Shop", phone: "0712345678", payoutNumber: "0712345678", sparkAddress: "not-an-address", catalog: "junk" });
    const got = await lib.getShop("ndcorrupt");
    assert.equal(got.name, "Bad Shop");
    assert.equal(got.sparkAddress, "");
    assert.deepEqual(got.catalog, []);
    assert.ok(!("phone" in got) && !("payoutNumber" in got));
    await st.deleteKeys(["ndpub:ndcorrupt"]);
  });
  test("directory wiring: routes, rate limits, shops page, wallet link", () => {
    const api = fs.readFileSync(new URL("../api/ndalashi.js", import.meta.url), "utf8");
    for (const k of ["rl:nd:list:", "rl:nd:shop:", "rl:nd:pub:", "rl:nd:pubp:", "rl:nd:unpub:", "rl:nd:unpubp:"])
      assert.ok(api.includes(k), `api rate limit ${k}`);
    const srv = fs.readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
    assert.ok(srv.includes("shops\\.html"), "server serves the shops page");
    const choose = fs.readFileSync(new URL("../yebente/choose.html", import.meta.url), "utf8");
    assert.ok(choose.includes('href="/ndalashi/shops"'), "wallet choice links to Shops");
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /post\("publish", \{ phone, name, town:/);
    assert.ok(!/post\("publish"[^)]*payout/.test(app), "publish payload carries no payout number");
  });
});

describe("remote orders D2/D3: accept-first lifecycle", () => {
  test("request reprices from the published catalog, accept locks, fulfilment follows payment", async () => {
    delete process.env.NDALASHI_WALLET;
    const lib = await import("../lib/ndalashi.js");
    const shop = await lib.publishShop({
      phone: "0733333333", name: "Order Shop", town: "Eldoret",
      sparkAddress: "spark1pgssxhlrcwvapfhk2kwzvugx6030qhpj2n9htxt52l0lx74f96yvzzqrje43p9",
      catalog: [{ name: "Eggs", price: 30, avail: "in" }, { name: "Soda", price: 50, avail: "low" }],
    });
    const order = await lib.createOrder({
      tillId: shop.tillId, items: [{ name: "Eggs", price: 1, qty: 2 }],
      fulfilment: "pickup", customerName: "Wanjiku", customerPhone: "0744444444",
    });
    assert.equal(order.totalKes, 60, "server reprices; client prices are ignored");
    assert.equal(order.items[0].price, 30);
    assert.equal(order.status, "requested");
    assert.ok(order.pickupCode.length >= 6);
    assert.ok(!("customerPhone" in order) && !JSON.stringify(order).includes("0744444444"), "public order never carries the customer phone");
    const pub = await lib.getOrderPublic(order.id);
    assert.equal(pub.status, "requested");
    assert.ok(!("customerPhone" in pub));
    await assert.rejects(() => lib.acceptOrder(order.id, "0700000000"), (e) => e.status === 403);
    const accepted = await lib.acceptOrder(order.id, "0733333333");
    assert.equal(accepted.status, "accepted");
    assert.equal(accepted.sats, null, "wallet mode off: no sats amount yet");
    assert.equal(accepted.customerPhone, "0744444444", "shop inbox view carries the contact");
    await assert.rejects(() => lib.declineOrder(order.id, "0733333333"), (e) => e.status === 409);
    const released = await lib.releaseOrder(order.id, "0733333333");
    assert.equal(released.status, "released");
    await lib.acceptOrder(order.id, "0733333333");
    const paid = await lib.markOrderPaid(order.id, "0733333333");
    assert.equal(paid.status, "paid");
    const ready = await lib.advanceOrder(order.id, "0733333333");
    assert.equal(ready.status, "ready");
    const done = await lib.advanceOrder(order.id, "0733333333");
    assert.equal(done.status, "done");
    await assert.rejects(() => lib.advanceOrder(order.id, "0733333333"), (e) => e.status === 409);
  });
  test("delivery order goes out with the rider named, then done", async () => {
    const lib = await import("../lib/ndalashi.js");
    const shop = await lib.listShops().then((l) => l.find((s) => s.name === "Order Shop"));
    const order = await lib.createOrder({
      tillId: shop.tillId, items: [{ name: "Soda", qty: 1 }],
      fulfilment: "delivery", customerName: "Otieno", customerPhone: "0755555555",
    });
    await lib.acceptOrder(order.id, "0733333333");
    await lib.markOrderPaid(order.id, "0733333333");
    const out = await lib.advanceOrder(order.id, "0733333333", "Otis the rider");
    assert.equal(out.status, "out");
    assert.equal(out.riderName, "Otis the rider");
    assert.equal((await lib.advanceOrder(order.id, "0733333333")).status, "done");
    const inbox = await lib.listShopOrders("0733333333");
    assert.ok(inbox.some((o) => o.id === order.id && o.customerPhone === "0755555555"));
    assert.deepEqual(await lib.listShopOrders("0700000000"), [], "another till sees no orders");
  });
  test("order creation refuses unpublished shops, unknown items and missing contact", async () => {
    const lib = await import("../lib/ndalashi.js");
    await assert.rejects(() => lib.createOrder({ tillId: "ndnope", items: [{ name: "Eggs", qty: 1 }], customerName: "A", customerPhone: "0700000000" }), (e) => e.status === 404);
    const shop = await lib.listShops().then((l) => l.find((s) => s.name === "Order Shop"));
    await assert.rejects(() => lib.createOrder({ tillId: shop.tillId, items: [{ name: "Lobster", qty: 1 }], customerName: "A", customerPhone: "0700000000" }), (e) => e.status === 400);
    await assert.rejects(() => lib.createOrder({ tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], customerName: "", customerPhone: "" }), (e) => e.status === 400);
  });
  test("orders wiring: routes, rate limits, inbox reserve and settle", () => {
    const api = fs.readFileSync(new URL("../api/ndalashi.js", import.meta.url), "utf8");
    for (const k of ["rl:nd:ord:", "rl:nd:ords:", "rl:nd:orda:", "rl:nd:ordget:"])
      assert.ok(api.includes(k), `api rate limit ${k}`);
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /async function acceptOrderRow\(order\)/);
    assert.match(app, /StockBook\.reserve\(items, l\.item\.id, l\.qty\)/);
    assert.match(app, /StockBook\.unreserve\(items, l\.item\.id, l\.qty\)/);
    assert.match(app, /sp\.activityItems\(\)/);
    assert.ok(fs.existsSync(new URL("../ndalashi/orders.html", import.meta.url)), "orders page ships");
    const srv = fs.readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
    assert.ok(srv.includes("orders\\.html"), "server serves the orders page");
  });
});

describe("pre-merge clarifications: lock, expiry, invoice, rider estimate, void", () => {
  test("accepted order without a locked quote expires after the quote window; requested after a week", async () => {
    delete process.env.NDALASHI_WALLET;
    const lib = await import("../lib/ndalashi.js");
    const st = await import("../lib/store.js");
    const shop = await lib.publishShop({
      phone: "0788888888", name: "Expiry Shop", town: "Thika",
      sparkAddress: "spark1pgssxhlrcwvapfhk2kwzvugx6030qhpj2n9htxt52l0lx74f96yvzzqrje43p9",
      riderFee: 150,
      catalog: [{ name: "Eggs", price: 30, avail: "in" }],
    });
    assert.equal(shop.riderFee, 150);
    const order = await lib.createOrder({
      tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }],
      fulfilment: "delivery", customerName: "Expiry Buyer", customerPhone: "0799999999",
    });
    assert.equal(order.riderFee, 150, "estimate rides on the order, outside the total");
    assert.equal(order.totalKes, 30, "rider estimate never enters the total");
    assert.equal(order.satsOpen, false, "public order says wallet checkout state honestly");
    await lib.acceptOrder(order.id, "0788888888");
    // Backdate the stored record past every window, as time passing would.
    const raw = await st.getJSON(`ndo:${order.id}`);
    await st.setJSON(`ndo:${order.id}`, { ...raw, acceptedAt: new Date(Date.now() - 49 * 3600 * 1000).toISOString(), satsLockedAt: new Date(Date.now() - 49 * 3600 * 1000).toISOString() });
    const expired = await lib.getOrderPublic(order.id);
    assert.equal(expired.status, "expired", "accepted and unpaid past 48h expires");
    await assert.rejects(() => lib.markOrderPaid(order.id, "0788888888"), (e) => e.status === 409);
    // A fresh accepted order with a lock keeps its lock timestamp untouched.
    const o2 = await lib.createOrder({ tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], customerName: "B", customerPhone: "0700000001" });
    await lib.acceptOrder(o2.id, "0788888888");
    const raw2 = await st.getJSON(`ndo:${o2.id}`);
    const lockedAt = new Date(Date.now() - 3600 * 1000).toISOString();
    await st.setJSON(`ndo:${o2.id}`, { ...raw2, sats: 461, rate: 6500000, satsLockedAt: lockedAt });
    const still = await lib.getOrderPublic(o2.id);
    assert.equal(still.status, "accepted");
    assert.equal(still.satsLockedAt, lockedAt, "the lock timestamp persists; the amount never re-quotes");
    assert.equal(still.sats, 461);
    // Requested past a week expires too.
    const o3 = await lib.createOrder({ tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], customerName: "C", customerPhone: "0700000002" });
    const raw3 = await st.getJSON(`ndo:${o3.id}`);
    await st.setJSON(`ndo:${o3.id}`, { ...raw3, createdAt: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString() });
    assert.equal((await lib.getOrderPublic(o3.id)).status, "expired");
  });
  test("shop invoice attaches once, shop-only, and is public for the customer to pay", async () => {
    const lib = await import("../lib/ndalashi.js");
    const shop = await lib.listShops().then((l) => l.find((s) => s.name === "Expiry Shop"));
    const order = await lib.createOrder({ tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], customerName: "D", customerPhone: "0700000003" });
    await assert.rejects(() => lib.attachOrderInvoice(order.id, "0788888888", { invoiceId: "inv1", invoicePr: "lnbc1x" }), (e) => e.status === 409, "not accepted yet");
    await lib.acceptOrder(order.id, "0788888888");
    await assert.rejects(() => lib.attachOrderInvoice(order.id, "0700000000", { invoiceId: "inv1", invoicePr: "lnbc1x" }), (e) => e.status === 403);
    const attached = await lib.attachOrderInvoice(order.id, "0788888888", { invoiceId: "inv1", invoicePr: "lnbc1orderinvoice" });
    assert.equal(attached.invoicePr, "lnbc1orderinvoice");
    await assert.rejects(() => lib.attachOrderInvoice(order.id, "0788888888", { invoiceId: "inv2", invoicePr: "lnbc1other" }), (e) => e.status === 409);
    const pub = await lib.getOrderPublic(order.id);
    assert.equal(pub.invoicePr, "lnbc1orderinvoice", "customer can pay the order invoice");
  });
  test("till wiring: void writes a compensating entry, CSV carries status, detection keys on invoice", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /kind: "void", source: "deni"/);
    assert.match(app, /total: -\(r\.qty \* r\.unitPrice\)/);
    assert.match(app, /date,time,items,quantity,total_kes,mpesa_code,status/);
    assert.match(app, /sp\.invoiceStatus\(order\.invoiceId\)/, "detection keys on the order invoice first");
    assert.match(app, /a\.note\.includes\(order\.pickupCode\)/, "memo match second");
    assert.match(app, /nd\.orderLocks/, "sats lock mirrored on device");
    assert.match(app, /nd\.orderReserved/, "local reservations tracked for restock on expiry");
    assert.match(app, /createInvoice\(accepted\.sats, accepted\.pickupCode\)/, "shop mints the order invoice with the pickup code memo");
  });
});

describe("simple POS loop: POS-first landing, chips, compact stacks", () => {
  test("opening the till lands on the selling screen when the shelf exists", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /function landAfterOpen\(\) \{\s*if \(items\.length\) toItems\(\);\s*else toAmount\(\);/);
    assert.match(app, /\$\("amount-chips"\)\.addEventListener\("click"/, "chips wired");
    assert.match(app, /e\.target\.closest\("\[data-kes\]"\)/, "chip tap sets the amount");
    assert.match(app, /chips\.hidden = !!pendingBasket/, "chips never override a basket checkout total");
    const page = fs.readFileSync(new URL("../ndalashi/index.html", import.meta.url), "utf8");
    assert.match(page, /id="amount-chips"/);
    assert.match(page, /\.face-fixed #btn-new-item,.face-fixed #btn-scan\{flex:1 1 0/, "Sell actions share one row");
    assert.match(page, /class="shop-duo"/, "wallet box fields pair up instead of stacking full width");
    assert.match(page, /data-pos-pane="deni"[^]*?<div class="face-form">[^]*?id="d-name"/, "deni form pinned above its records");
    assert.match(page, /data-pos-pane="layby"[^]*?<div class="face-form">[^]*?id="lb-item"/, "lay-by picker pinned above its records");
  });
});

describe("simple POS loop 2: wallet disclosure, lean sell stack", () => {
  test("wallet box collapses to its heading until tapped, state remembered", () => {
    const page = fs.readFileSync(new URL("../ndalashi/index.html", import.meta.url), "utf8");
    assert.match(page, /id="wallet-toggle"[^>]*aria-expanded="false"/);
    assert.match(page, /id="wallet-body" hidden/);
    assert.match(page, /#wallet-body\[hidden\]\{display:none\}/);
    assert.match(page, /\.face-fixed\{flex:0 0 auto/, "actions keep their height; only the list shrinks");
    assert.match(page, /\.face-form\{flex:0 1 auto/, "an opened wallet box scrolls inside the form instead of crushing the list");
    assert.match(page, /\.face-body\{flex:1 1 0px;min-height:64px/, "the list always keeps a visible scroll area");
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /nd\.walletOpen/);
  });
  test("basket text line hides when stepper rows already show the basket", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /bl\.hidden = lines\.length > 0/);
    const page = fs.readFileSync(new URL("../ndalashi/index.html", import.meta.url), "utf8");
    assert.match(page, /max-height:10dvh/, "basket lines cap trimmed");
  });
});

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

describe("phase 1 stock guard wiring in the POS app", () => {
  test("basket guards available stock and settles only on payment", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /function addToBasket\(id\)/);
    assert.match(app, /nextQty > it\.stock/);
    assert.match(app, /StockBook\.applySale\(items, order\.basketSnapshot\)/);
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
  test("POS mints on-device silently via Spark with no M-Pesa fallback; quote route rate-limited", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    assert.match(app, /async function ensureWalletReady\(/);
    assert.match(app, /sp\.createWallet\(\)/);
    assert.match(app, /postApi\("wallet-quote", \{ amount: order\.kes \}\)/);
    assert.match(app, /sp\.createInvoice\(sats\)/);
    assert.match(app, /sp\.invoiceStatus\(inv\.id\)/);
    assert.doesNotMatch(app, /M-Pesa|mpesa|tando/i, "no M-Pesa or partner fallback in the POS");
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
  test("a Spark shop can take its phone-till listing offline by wallet", async () => {
    const lib = await import("../lib/ndalashi.js");
    const sparkAddress = "spark1pgsszwalletdelete000000000000000000000000000000000000000002";
    const shopKey = "f".repeat(64);
    const byPhone = await lib.publishShop({
      phone: "0700000011", name: "Phone Front", town: "Kisumu", sparkAddress,
      catalog: [{ name: "Egg", price: 20, stock: 5 }],
    });
    const bySpark = await lib.publishShop({
      shopKey, sparkAddress, name: "Spark Main", town: "Kisumu",
      catalog: [{ name: "Egg", price: 22, stock: 5 }],
    });
    await assert.rejects(
      () => lib.unpublishShop({ shopKey: "0".repeat(64), sparkAddress, tillId: byPhone.tillId }),
      (e) => e.status === 403,
      "wrong shop key cannot delete by wallet"
    );
    await assert.rejects(
      () => lib.unpublishShop({ shopKey, sparkAddress: "spark1pgsszotherwallet000000000000000000000000000000000000000009", tillId: byPhone.tillId }),
      (e) => e.status === 403,
      "a different wallet cannot claim the listing"
    );
    await lib.unpublishShop({ shopKey, sparkAddress, tillId: byPhone.tillId });
    assert.equal(await lib.getShop(byPhone.tillId), null, "phone listing taken offline by its wallet owner");
    assert.ok(await lib.getShop(bySpark.tillId), "Spark listing untouched");
    await lib.unpublishShop({ shopKey, sparkAddress, tillId: bySpark.tillId });
  });
  test("seller panel lists wallet listings and takes them offline", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    const page = fs.readFileSync(new URL("../ndalashi/index.html", import.meta.url), "utf8");
    assert.match(page, /id="btn-wallet-listings"/);
    assert.match(page, /id="wallet-listings-rows"/);
    assert.match(app, /async function loadWalletListings\(/);
    assert.match(app, /postApi\("unpublish", \{ tillId, sparkAddress: walletListingsSpark \}/);
    assert.match(app, /\$\("btn-wallet-listings"\)\.addEventListener\("click", loadWalletListings\)/);
  });
  test("every published listing is returned, even on a shared wallet", async () => {
    const lib = await import("../lib/ndalashi.js");
    const sparkAddress = "spark1pgsszdedupewallet000000000000000000000000000000000000000001";
    const byPhone = await lib.publishShop({
      phone: "0700000001", name: "Front Counter", town: "Kisumu", sparkAddress,
      catalog: [{ name: "Egg", price: 20, stock: 5 }],
    });
    const bySpark = await lib.publishShop({
      shopKey: "d".repeat(64), sparkAddress, name: "Main Shop", town: "Kisumu",
      catalog: [{ name: "Egg", price: 22, stock: 5 }],
    });
    const listed = (await lib.listShops()).filter((s) => s.sparkAddress === sparkAddress);
    assert.equal(listed.length, 2, "both listings on the wallet are returned");
    assert.ok(listed.some((s) => s.tillId === byPhone.tillId));
    assert.ok(listed.some((s) => s.tillId === bySpark.tillId));
    await lib.unpublishShop("0700000001");
    await lib.unpublishShop({ tillId: bySpark.tillId, shopKey: "d".repeat(64) });
  });
  test("buyer directory groups same-wallet listings expandably", () => {
    const buyer = fs.readFileSync(new URL("../ndalashi/buyer.js", import.meta.url), "utf8");
    const page = fs.readFileSync(new URL("../ndalashi/shops.html", import.meta.url), "utf8");
    assert.match(buyer, /function groupHitsByWallet\(/);
    assert.match(buyer, /function makeShopRow\(/);
    assert.match(buyer, /aria-expanded/);
    assert.match(page, /\.shop-sub-row/);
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
  test("order creation refuses unpublished shops, unknown items, missing delivery phone, and unsafe pins; pickup needs zero PII", async () => {
    const lib = await import("../lib/ndalashi.js");
    await assert.rejects(() => lib.createOrder({ tillId: "ndnope", items: [{ name: "Eggs", qty: 1 }], customerName: "A", customerPhone: "0700000000" }), (e) => e.status === 404);
    const shop = await lib.listShops().then((l) => l.find((s) => s.name === "Order Shop"));
    await assert.rejects(() => lib.createOrder({ tillId: shop.tillId, items: [{ name: "Lobster", qty: 1 }], customerName: "A", customerPhone: "0700000000" }), (e) => e.status === 400);
    // Delivery requires phone and rejects unsafe pins
    await assert.rejects(() => lib.createOrder({ tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], fulfilment: "delivery", customerName: "", customerPhone: "" }), (e) => e.status === 400);
    await assert.rejects(() => lib.createOrder({ tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], fulfilment: "delivery", customerPhone: "0711000001", deliveryPin: "javascript:alert(1)" }), (e) => e.status === 400);
    await assert.rejects(() => lib.createOrder({ tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], fulfilment: "delivery", customerPhone: "0711000001", deliveryPin: "https://evil.example/pin" }), (e) => e.status === 400);
    // Zero-KYC pickup succeeds with no name or phone
    const pickup = await lib.createOrder({ tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], fulfilment: "pickup" });
    assert.equal(pickup.status, "requested");
    assert.equal(pickup.customerName, "Pickup");
    assert.ok(pickup.pickupCode.length >= 6);
    // Delivery pin stays private to shop inbox, never on public order
    const deliv = await lib.createOrder({
      tillId: shop.tillId, items: [{ name: "Eggs", qty: 1 }], fulfilment: "delivery",
      customerPhone: "0711000009", deliveryPin: "-1.286389, 36.817223",
    });
    assert.ok(!("deliveryPin" in deliv), "public order never exposes deliveryPin");
    const inbox = await lib.listShopOrders("0733333333");
    const hit = inbox.find((o) => o.id === deliv.id);
    assert.equal(hit.deliveryPin, "https://maps.google.com/?q=-1.286389,36.817223");
  });
  test("orders wiring: routes, rate limits, orders page", () => {
    const api = fs.readFileSync(new URL("../api/ndalashi.js", import.meta.url), "utf8");
    for (const k of ["rl:nd:ord:", "rl:nd:ords:", "rl:nd:orda:", "rl:nd:ordget:"])
      assert.ok(api.includes(k), `api rate limit ${k}`);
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
  test("POS wiring: Bitcoin sales CSV, quiet recovery backup, and no em-dashes", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    const page = fs.readFileSync(new URL("../ndalashi/index.html", import.meta.url), "utf8");
    assert.match(app, /date,time,items,quantity,total_kes,sats/);
    assert.match(app, /nd\.wordsSaved/, "recovery backup confirmation persisted");
    assert.match(app, /recoveryWords\(\)/, "quiet recovery words view wired");
    assert.doesNotMatch(page, /\u2014/, "no em-dashes in public POS page");
    assert.doesNotMatch(app, /\u2014/, "no em-dashes in POS strings");
  });
});

describe("simple Bitcoin POS: 4-tab mobile shell, pick-buy-pay flow", () => {
  test("opens on Catalogue for picking, Sell badge counts additions, Sell opens basket checkout", () => {
    const app = fs.readFileSync(new URL("../ndalashi/app.js", import.meta.url), "utf8");
    const page = fs.readFileSync(new URL("../ndalashi/index.html", import.meta.url), "utf8");
    assert.match(app, /showView\("catalogue"\)/, "boots straight onto Catalogue for picking with no phone gate");
    assert.match(app, /function updateSellBadge\(/, "live notification count badge on Sell button");
    assert.match(app, /\$\("quick-chips"\)\.addEventListener\("click"/, "quick amount chips wired");
    assert.match(app, /e\.target\.closest\("\[data-kes\]"\)/, "chip tap sets the amount");
    assert.match(page, /id="sell-badge"/, "Sell nav button carries notification count badge");
    assert.match(page, /id="cat-list"/, "Catalogue carries dedicated tap-to-add list");
    assert.match(page, /id="quick-chips"/);
    assert.equal((page.match(/data-nav="/g) || []).length, 4, "4 bottom tabs: Catalogue, Orders, Stock, Sales");
    assert.match(page, /data-i18n="ordersTab">Orders</, "Orders tab label in place on seller side");
    assert.match(page, /data-i18n="addStockTitle">Add Stock</, "Add Stock heading in place");
    assert.match(page, /data-i18n="totalSalesTitle">Total Sales</, "Total Sales heading in place");
    assert.match(page, /data-i18n="stockTab">Stock</, "Stock tab label in place");
    assert.match(page, /id="view-pay"/, "direct Pay QR view");
    assert.match(page, /id="view-paid"/, "Paid confirmation view");
    assert.match(page, /id="view-backup"/, "quiet recovery backup view");
    assert.match(page, /id="backup-reminder"/, "gentle post-sale backup reminder");
  });
});

describe("Spark-wallet shop auth: publish, orders, unpublish without M-Pesa phone", () => {
  test("shop authenticates via constant-time hashed shopKey and rejects mismatched keys", async () => {
    const lib = await import("../lib/ndalashi.js");
    const sparkAddr = "spark1pgssxhlrcwvapfhk2kwzvugx6030qhpj2n9htxt52l0lx74f96yvzzqrje43p9";
    const keyA = "a".repeat(64);
    const keyB = "b".repeat(64);

    const shop = await lib.publishShop({
      sparkAddress: sparkAddr,
      shopKey: keyA,
      lightningAddress: "mamanjeri@altradits.com",
      name: "Spark Duka",
      town: "Kasarani",
      riderFee: 120,
      catalog: [{ name: "Unga 2kg", price: 120, avail: "in" }],
    });
    assert.match(shop.tillId, /^nds[A-Za-z0-9_-]{12}$/);
    assert.equal(shop.lightningAddress, "mamanjeri@altradits.com");

    // Public listing never leaks shopKey or auth hash
    const listed = await lib.getShop(shop.tillId);
    assert.equal(listed.name, "Spark Duka");
    assert.equal(listed.lightningAddress, "mamanjeri@altradits.com");
    assert.ok(!("shopKey" in listed) && !JSON.stringify(listed).includes(keyA));

    // Wrong key cannot overwrite shop
    await assert.rejects(() => lib.publishShop({
      sparkAddress: sparkAddr, shopKey: keyB, name: "Hijacked", catalog: [],
    }), (e) => e.status === 403);

    // Buyer creates order; only valid shopKey reads inbox and moves order
    const order = await lib.createOrder({
      tillId: shop.tillId, items: [{ name: "Unga 2kg", qty: 2 }],
      fulfilment: "pickup", customerName: "Amina", customerPhone: "0711223344",
    });
    assert.equal(order.totalKes, 240);
    await assert.rejects(() => lib.listShopOrders({ tillId: shop.tillId, shopKey: keyB }), (e) => e.status === 403);
    const inbox = await lib.listShopOrders({ tillId: shop.tillId, shopKey: keyA });
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].customerPhone, "0711223344");

    await assert.rejects(() => lib.acceptOrder(order.id, { tillId: shop.tillId, shopKey: keyB }), (e) => e.status === 403);
    const acc = await lib.acceptOrder(order.id, { tillId: shop.tillId, shopKey: keyA });
    assert.equal(acc.status, "accepted");
    // Cannot manually mark a Spark shop order paid before its invoice is attached
    await assert.rejects(() => lib.markOrderPaid(order.id, { tillId: shop.tillId, shopKey: keyA }), (e) => e.status === 409);
    const att = await lib.attachOrderInvoice(order.id, { tillId: shop.tillId, shopKey: keyA }, { invoiceId: "inv_spark_1", invoicePr: "lnbc2400n1test" });
    assert.equal(att.invoicePr, "lnbc2400n1test");
    // Cannot settle without matching invoiceId
    await assert.rejects(() => lib.markOrderPaid(order.id, { tillId: shop.tillId, shopKey: keyA }), (e) => e.status === 409);
    await assert.rejects(() => lib.markOrderPaid(order.id, { tillId: shop.tillId, shopKey: keyA }, { invoiceId: "wrong_inv" }), (e) => e.status === 409);
    const paid = await lib.markOrderPaid(order.id, { tillId: shop.tillId, shopKey: keyA }, { invoiceId: "inv_spark_1" });
    assert.equal(paid.status, "paid");
    const ready = await lib.advanceOrder(order.id, { tillId: shop.tillId, shopKey: keyA });
    assert.equal(ready.status, "ready");
    const done = await lib.advanceOrder(order.id, { tillId: shop.tillId, shopKey: keyA });
    assert.equal(done.status, "done");

    // Wrong key cannot unpublish; right key succeeds
    await assert.rejects(() => lib.unpublishShop({ tillId: shop.tillId, shopKey: keyB }), (e) => e.status === 403);
    const off = await lib.unpublishShop({ tillId: shop.tillId, shopKey: keyA });
    assert.equal(off.unpublished, true);
    assert.equal(await lib.getShop(shop.tillId), null);
  });

  test("HTTP API authenticates Spark shops via X-Ndalashi-Auth header", async () => {
    const sparkAddr = "spark1pgssxhlrcwvapfhk2kwzvugx6030qhpj2n9htxt52l0lx74f96yvzzqrje9999";
    const key = "c".repeat(64);
    const pubReq = new Request("https://altradits.test/api/ndalashi/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Ndalashi-Auth": key, "x-forwarded-for": "8.8.1.1" },
      body: JSON.stringify({ sparkAddress: sparkAddr, lightningAddress: "duka@altradits.com", name: "Header Duka", catalog: [{ name: "Tea", price: 50, avail: "in" }] }),
    });
    const pubRes = await api.POST(pubReq);
    assert.equal(pubRes.status, 200);
    const pubJson = await pubRes.json();
    const tillId = pubJson.shop.tillId;

    // Missing header -> 403
    const badOrders = await api.GET(new Request(`https://altradits.test/api/ndalashi/orders?tillId=${encodeURIComponent(tillId)}`, {
      headers: { "x-forwarded-for": "8.8.1.2" },
    }));
    assert.equal(badOrders.status, 403);

    // Valid header -> 200
    const okOrders = await api.GET(new Request(`https://altradits.test/api/ndalashi/orders?tillId=${encodeURIComponent(tillId)}`, {
      headers: { "X-Ndalashi-Auth": key, "x-forwarded-for": "8.8.1.3" },
    }));
    assert.equal(okOrders.status, 200);
    assert.deepEqual((await okOrders.json()).orders, []);

    const unpubRes = await api.POST(new Request("https://altradits.test/api/ndalashi/unpublish", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Ndalashi-Auth": key, "x-forwarded-for": "8.8.1.4" },
      body: JSON.stringify({ tillId }),
    }));
    assert.equal(unpubRes.status, 200);
  });

  test("order carries unique Altradits receipt number, shop name, and live delivery rider tracking timestamps", async () => {
    const lib = await import("../lib/ndalashi.js");
    const ln = await import("../lib/lightning-address.mjs");
    const sparkAddr = "spark1pgssxhlrcwvapfhk2kwzvugx6030qhpj2n9htxt52l0lx74f96yvzzqrje7777";
    const key = "d".repeat(64);
    const shop = await lib.publishShop({
      sparkAddress: sparkAddr, shopKey: key, lightningAddress: "receiptduka@altradits.com",
      name: "Receipt Duka", town: "Westlands", riderFee: 100,
      catalog: [{ name: "Tilapia", price: 450, avail: "in" }],
    });
    const order = await lib.createOrder({
      tillId: shop.tillId, items: [{ name: "Tilapia", qty: 1 }],
      fulfilment: "delivery", customerPhone: "0711000777",
      deliveryPin: "https://maps.google.com/?q=-1.26,36.80",
      payerAddress: "Wanjiku@Altradits.com",
    });
    assert.equal(order.shopName, "Receipt Duka");
    assert.equal(order.shopTown, "Westlands");
    assert.equal(order.lightningAddress, "receiptduka@altradits.com");
    assert.equal(order.payerAddress, "wanjiku@altradits.com");
    assert.match(order.receiptNo, /^ALT-\d{6}-[A-Z0-9]{6}$/);

    // Invalid payerAddress is safely ignored (never stored)
    const badPayer = await lib.createOrder({
      tillId: shop.tillId, items: [{ name: "Tilapia", qty: 1 }],
      fulfilment: "pickup", payerAddress: "not an address <script>",
    });
    assert.equal(badPayer.payerAddress, "");

    // Verify delegated invoice status helper settles when minter reports COMPLETE
    let statusCalls = 0;
    ln._test.setMinterWallet({
      async getLightningReceiveRequest(id) {
        statusCalls++;
        return { id, status: statusCalls >= 2 ? "TRANSFER_COMPLETED" : "INVOICE_CREATED" };
      },
    });
    assert.equal(await ln.invoiceStatusFor("inv_rx_1"), "pending");
    assert.equal(await ln.invoiceStatusFor("inv_rx_1"), "paid");
    ln._test.setMinterWallet(null);

    // Unpaid orders (requested or accepted) are hidden when seller requests paidOnly=true (eliminates fake clients)
    assert.deepEqual(await lib.listShopOrders({ tillId: shop.tillId, shopKey: key }, { paidOnly: true }), []);

    await lib.acceptOrder(order.id, { tillId: shop.tillId, shopKey: key });
    await lib.attachOrderInvoice(order.id, { tillId: shop.tillId, shopKey: key }, { invoiceId: "inv_rc_1", invoicePr: "lnbc4500n1test" });
    assert.deepEqual(await lib.listShopOrders({ tillId: shop.tillId, shopKey: key }, { paidOnly: true }), []);

    const paid = await lib.markOrderPaid(order.id, { tillId: shop.tillId, shopKey: key }, { invoiceId: "inv_rc_1" });
    assert.ok(paid.paidAt);
    const paidList = await lib.listShopOrders({ tillId: shop.tillId, shopKey: key }, { paidOnly: true });
    assert.equal(paidList.length, 1);
    assert.equal(paidList[0].id, order.id);
    const out = await lib.advanceOrder(order.id, { tillId: shop.tillId, shopKey: key }, "Kamau Rider", "0722000888");
    assert.equal(out.status, "out");
    assert.equal(out.riderName, "Kamau Rider");
    assert.equal(out.riderPhone, "0722000888");
    assert.ok(out.dispatchedAt);
    const done = await lib.advanceOrder(order.id, { tillId: shop.tillId, shopKey: key });
    assert.equal(done.status, "done");
    assert.ok(done.doneAt);
  });

  test("Phase 4: manufacturer production batch log and B2B restock dispatch gate on payment", async () => {
    const lib = await import("../lib/ndalashi.js");
    process.env.NDALASHI_WALLET = "on";
    try {
      const auth = {
        shopKey: "b".repeat(64),
        sparkAddress: "spark1pgssxphase4mfg0000000000000000000000000000000000000000000000",
      };
      const saved = await lib.recordProductionBatch(auth, {
        itemId: "p1",
        itemName: "Flour Carton",
        qty: 20,
        batchNo: "LOT-2026-12Z",
        depleted: [{ itemId: "r1", name: "Maize Grain kg", used: 400, remaining: 100 }],
      });
      assert.equal(saved.batch.batchNo, "LOT-2026-12Z");
      assert.equal(saved.batch.qty, 20);
      assert.equal(saved.batch.depleted.length, 1);
      const list = await lib.listProductionBatches(auth);
      assert.equal(list.length, 1);
      assert.equal(list[0].itemName, "Flour Carton");

      const po = await lib.createRestockRequest(auth, {
        itemName: "Flour Carton",
        qty: 10,
        supplierName: "Pembe Mills",
        supplierLnName: "pembemills",
      });
      await assert.rejects(
        () => lib.dispatchRestockOrder(po.id, auth, { supplierLnName: "other" }),
        (e) => e.status === 403,
        "other suppliers cannot dispatch a PO",
      );
      await assert.rejects(
        () => lib.dispatchRestockOrder(po.id, auth, { supplierLnName: "pembemills" }),
        (e) => e.status === 409,
        "cannot dispatch before buyer pays Lightning invoice",
      );
    } finally {
      delete process.env.NDALASHI_WALLET;
    }
  });

  test("Phase 5: service tickets persist job cards, kitchen orders, and salon commissions", async () => {
    const lib = await import("../lib/ndalashi.js");
    process.env.NDALASHI_WALLET = "on";
    try {
      const auth = {
        shopKey: "c".repeat(64),
        sparkAddress: "spark1pgssxphase5svc0000000000000000000000000000000000000000000000",
      };
      await assert.rejects(() => lib.saveServiceTicket(auth, { industry: "garage", ref: "" }), (e) => e.status === 400);
      const created = await lib.saveServiceTicket(auth, {
        industry: "garage",
        ref: "KDA 456B",
        assignedTo: "Kamau",
        lines: [{ id: "p1", name: "Oil Filter", price: 1200, qty: 1 }],
        status: "quoted",
      });
      assert.equal(created.ticket.ref, "KDA 456B");
      assert.equal(created.ticket.totalKes, 1200);
      assert.equal(created.ticket.status, "quoted");

      const updated = await lib.saveServiceTicket(auth, {
        id: created.ticket.id,
        industry: "garage",
        ref: "KDA 456B",
        status: "ready",
      });
      assert.equal(updated.ticket.id, created.ticket.id);
      assert.equal(updated.ticket.status, "ready");
      const all = await lib.listServiceTickets(auth);
      assert.equal(all.length, 1, "updating a ticket does not duplicate it");

      const ngoTkt = await lib.saveServiceTicket(auth, {
        industry: "ngo",
        ref: "GRANT-2026-KSM",
        note: "School feeding · Kisumu",
        assignedTo: "Field Officer",
        lines: [{ id: "k1", name: "Feeding Kit", price: 500, qty: 2 }],
        status: "open",
      });
      assert.equal(ngoTkt.ticket.industry, "ngo");
      assert.equal(ngoTkt.ticket.ref, "GRANT-2026-KSM");
      assert.equal(ngoTkt.ticket.totalKes, 1000);
    } finally {
      delete process.env.NDALASHI_WALLET;
    }
  });

  test("Buyer POS sync: publish filters raw materials, enforces MOQ/bulk tiers up to 10,000, and tracks server Proof-of-Trade", async () => {
    const lib = await import("../lib/ndalashi.js");
    const key = "d".repeat(64);
    const spark = "spark1pgssxwholesalebuyer000000000000000000000000000000000000000000";
    const shop = await lib.publishShop({
      shopKey: key,
      sparkAddress: spark,
      lightningAddress: "pembe@altradits.com",
      name: "Pembe Wholesale",
      town: "Nakuru",
      industry: "wholesaler",
      brandName: "Pembe Group",
      completedOrders: 9999, // client-supplied count MUST be ignored
      catalog: [
        { name: "Maize Raw", price: 50, stock: 500, isRaw: true },
        { name: "Flour Bale", price: 2000, stock: 200, moq: 5, tiers: [{ minQty: 10, price: 1800 }, { minQty: 100, price: 1650 }] },
        { name: "Panadol", price: 150, stock: 20, generic: "Paracetamol 500mg", controlled: true },
      ],
    });
    assert.equal(shop.industry, "wholesaler");
    assert.equal(shop.brandName, "Pembe Group");
    assert.equal(shop.catalog.some((c) => c.name === "Maize Raw"), false, "raw materials never publish to public buyer catalog");
    const bale = shop.catalog.find((c) => c.name === "Flour Bale");
    assert.equal(bale.moq, 5);
    assert.equal(bale.tiers.length, 2);
    const live = await lib.getShop(shop.tillId);
    assert.equal(live.completedOrders, 0, "Proof-of-Trade completedOrders cannot be forged by client publish");

    // Below MOQ refused
    await assert.rejects(
      () => lib.createOrder({ tillId: shop.tillId, items: [{ name: "Flour Bale", qty: 3 }], fulfilment: "pickup" }),
      (e) => e.status === 400 && /Minimum order/.test(e.message),
      "orders below MOQ are refused server-side",
    );

    // Bulk B2B order qty 120 (> old 99 cap) prices at 100+ tier (1650)
    const ord = await lib.createOrder({
      tillId: shop.tillId,
      items: [{ name: "Flour Bale", qty: 120 }],
      fulfilment: "pickup",
    });
    assert.equal(ord.totalKes, 120 * 1650, "server applies matching 100+ bulk tier price");
    assert.equal(ord.items[0].price, 1650);

    // Settling order increments Proof-of-Trade counter
    const auth = { tillId: shop.tillId, shopKey: key };
    await lib.acceptOrder(ord.id, auth);
    await lib.attachOrderInvoice(ord.id, auth, { invoiceId: "inv_pot_1", invoicePr: "lnbc10n1ppot" });
    await lib.markOrderPaid(ord.id, auth, { invoiceId: "inv_pot_1" });
    const after = await lib.getShop(shop.tillId);
    assert.equal(after.completedOrders, 1, "settled Lightning order increments server Proof-of-Trade count");
    const newerUnverified = await lib.publishShop({
      shopKey: "e".repeat(64),
      sparkAddress: "spark1pgssxunverifiedshop000000000000000000000000000000000000000000",
      name: "Newer Unverified Shop",
      town: "Nakuru",
      catalog: [{ name: "Water", price: 50, stock: 10 }],
    });
    const dir = await lib.listShops();
    assert.ok(
      dir.findIndex((s) => s.tillId === shop.tillId) < dir.findIndex((s) => s.tillId === newerUnverified.tillId),
      "merit ranking surfaces verified shops with settled orders ahead of newer unverified shops",
    );
    await lib.unpublishShop(auth);
    await lib.unpublishShop({ tillId: newerUnverified.tillId, shopKey: "e".repeat(64) });
  });

  test("buyer delivery handover confirmation verifies exact 6-char pickupCode in constant time", async () => {
    const lib = await import("../lib/ndalashi.js");
    const key = "f".repeat(64);
    const shop = await lib.publishShop({
      shopKey: key,
      sparkAddress: "spark1pgssxdeliveryconfirm0000000000000000000000000000000000000000",
      lightningAddress: "deliveryshop@altradits.com",
      name: "Lake Fish Grill",
      town: "Kisumu",
      riderFee: 120,
      catalog: [{ name: "Tilapia 1kg", price: 350, stock: 8 }],
    });
    const auth = { tillId: shop.tillId, shopKey: key };
    const ord = await lib.createOrder({
      tillId: shop.tillId,
      items: [{ name: "Tilapia 1kg", qty: 2 }],
      fulfilment: "delivery",
      customerName: "Achieng",
      customerPhone: "0711222333",
      deliveryPin: "https://maps.google.com/?q=-0.091702,34.767956",
    });
    await lib.acceptOrder(ord.id, auth);
    await lib.attachOrderInvoice(ord.id, auth, { invoiceId: "inv_deliv_1", invoicePr: "lnbc10n1pdeliv" });
    await lib.markOrderPaid(ord.id, auth, { invoiceId: "inv_deliv_1" });

    // Refuses before seller marks out for delivery or ready for pickup
    const tooEarly = await post(`order/${ord.id}/confirm-delivery`, { pickupCode: ord.pickupCode });
    assert.equal(tooEarly.status, 409);

    // Seller assigns rider -> out for delivery
    const dispatched = await lib.advanceOrder(ord.id, auth, "Kamau Rider", "0722111222");
    assert.equal(dispatched.status, "out");
    assert.equal(dispatched.riderName, "Kamau Rider");

    // Wrong code refused (403)
    const badCode = await post(`order/${ord.id}/confirm-delivery`, { pickupCode: "WRONG1" });
    assert.equal(badCode.status, 403);

    // Exact code (case-insensitive) completes delivery and records confirmedBy: "buyer"
    const done = await post(`order/${ord.id}/confirm-delivery`, { pickupCode: ord.pickupCode.toLowerCase() });
    assert.equal(done.status, 200);
    assert.equal(done.body.order.status, "done");
    assert.equal(done.body.order.confirmedBy, "buyer");
    assert.ok(done.body.order.doneAt);

    // Repeat call stays idempotent
    const again = await post(`order/${ord.id}/confirm-delivery`, { pickupCode: ord.pickupCode });
    assert.equal(again.status, 200);
    assert.equal(again.body.order.status, "done");
    await lib.unpublishShop(auth);
  });
});

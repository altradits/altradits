// Artist storefront API (api/art.js) on the till engine: studio-only
// registration, works, settle choice, savings, and the buyer routes.
// Both LNURL hosts mocked; nothing here calls the network for real.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-art-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "JOBS_ALLOW_LOCAL", "PASSENGER_APP_ENV", "NODE_ENV", "KTOWN", "KTOWN_MAX_MERCHANTS", "KTOWN_HELP", "ART", "ART_MAX_MERCHANTS", "ART_HELP", "ADMIN_TOKEN"]) delete process.env[k];
Object.assign(process.env, { ART: "on", SITE_URL: "https://altradits.test", ART_MAX_MERCHANTS: "1000", ADMIN_TOKEN: "art-test-admin-token" });

const api = await import("../api/art.js");
const kt = await import("../lib/ktown.js");

const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const w5 = (hex) => [...Buffer.from(hex, "hex")].map((b) => b.toString(2).padStart(8, "0")).join("").padEnd(260, "0").match(/.{5}/g).map((b) => parseInt(b, 2));
const invoice = (msats, hashHex = crypto.randomBytes(32).toString("hex")) => {
  const words = [...Array(7).fill(0), 1, 1, 20, ...w5(hashHex), ...Array(104).fill(0)];
  return { pr: `lnbc${msats / 100}n1` + words.map((w) => BECH[w]).join("") + "qqqqqq", hash: hashHex };
};
const J = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
kt.setKtownFetcher(async (raw) => {
  const u = new URL(String(raw));
  if (u.hostname === "bitcoin.co.ke") {
    const pay = u.pathname.match(/^\/\.well-known\/lnurlp\/(\d+)$/);
    if (pay && u.searchParams.get("amount") === null) {
      return J({ tag: "payRequest", callback: `https://bitcoin.co.ke/.well-known/lnurlp/${pay[1]}`,
        minSendable: 150000, maxSendable: 500000000, metadata: `[["text/plain","x"]]`,
        currency: { code: "KES", minSendable: 15, maxSendable: 50000, multiplier: 10000 } });
    }
    if (pay) {
      const n = Number(u.searchParams.get("amount"));
      const msats = u.searchParams.get("currency") === "KES" ? n * 10000 : n;
      const { pr } = invoice(msats);
      return J({ pr, routes: [] });
    }
  }
  if (u.hostname === "wallet.example") {
    const pay = u.pathname.match(/^\/\.well-known\/lnurlp\/([^/]+)$/);
    if (!pay) return J({ status: "ERROR", reason: "Nope." }, 404);
    const amount = u.searchParams.get("amount");
    if (amount === null) return J({ tag: "payRequest", callback: `https://wallet.example/.well-known/lnurlp/${pay[1]}`, minSendable: 1000, maxSendable: 100000000, metadata: "[]" });
    const { pr } = invoice(Number(amount));
    return J({ pr, routes: [] });
  }
  throw new Error(`unexpected host ${u.hostname}`);
});
kt.setKtownRatesFetcher(async () => J({ result: "success", rates: { KES: 1, USD: 0.0077, EUR: 0.0066, UGX: 28.5, TZS: 19.3 } }));

let n = 0;
const call = (method, p, body, { ip = null, token = null } = {}) => api[method](new Request(`https://altradits.test/api/art/${p}`, {
  method, headers: { "Content-Type": "application/json", "x-forwarded-for": ip || `8.8.${Math.floor(n / 250)}.${(n++ % 250) + 1}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}));
const get = async (p, opts) => { const r = await call("GET", p, null, opts); return { status: r.status, body: await r.json() }; };
const post = async (p, body, opts) => { const r = await call("POST", p, body, opts); return { status: r.status, body: await r.json() }; };
let m = 0;
const phone = () => `2547${String(30000000 + (m++)).padStart(8, "0")}`;
const reg = (over = {}) => post("register", { phone: phone(), shop: "Ayo", mpesaName: "AYO O", pin: "294710",
  agree: true, lang: "en", bio: "Paint and light.",
  works: [{ title: "Dawn", kes: 5000, kind: "art", fulfil: "Pickup Saturday." }], ...over });

test("health names the switch; everything refuses while ART is off", async () => {
  assert.deepEqual((await get("health")).body, { ok: true, on: true, full: false });
  delete process.env.ART;
  try {
    assert.deepEqual((await get("health")).body, { ok: true, on: false, full: false });
    assert.equal((await post("register", { agree: true })).status, 501);
    assert.equal((await post("login", { phone: "0700000000", pin: "000000" })).status, 501);
    assert.equal((await get("me", { token: "x".repeat(32) })).status, 501);
    assert.equal((await get("rates")).status, 501);
    assert.equal((await get("help")).body.success, true, "help answers even while off");
    const ln = await get("lnurlp/aaaaaaaaaaaa");
    assert.equal(ln.body.status, "ERROR");
    assert.match(ln.body.reason, /aren't open yet/);
  } finally {
    process.env.ART = "on";
  }
});

test("registration pins the studio face and stores works", async () => {
  const r = await reg({ face: "shop" });
  assert.equal(r.status, 200);
  assert.equal(r.body.merchant.face, "studio");
  assert.equal(r.body.merchant.bio, "Paint and light.");
  assert.equal(r.body.merchant.works.length, 1);
  assert.equal(r.body.merchant.payUrl, `https://altradits.test/a/ayo`, "proper slug link, not the id");
  assert.ok(r.body.session);
  const bad = await reg({ works: [{ title: "D", kes: 5, kind: "dance", fulfil: "x" }] });
  assert.equal(bad.status, 400);
});

test("login, me, settings and savings", async () => {
  const r = await reg({});
  const token = r.body.session;
  const l = await post("login", { phone: r.body.merchant && (await import("../lib/store.js").then((s) => s.getJSON(`kt:${r.body.merchant.id}`))).phone, pin: "294710" });
  assert.equal(l.status, 200);
  const me = await get("me", { token });
  assert.equal(me.body.merchant.face, "studio");
  const s = await post("settings", { bio: "New line.", settle: "sats", lnaddr: "ayo@wallet.example" }, { token });
  assert.equal(s.status, 200);
  assert.equal(s.body.merchant.settle, "sats");
  assert.equal(s.body.merchant.lnaddr, "ayo@wallet.example");
  const sv = await get("savings", { token });
  assert.deepEqual(sv.body, { success: true, sales: 0, keptKes: 0 });
});

test("buyer routes: works list, quotes, invoices with work, receipts", async () => {
  const r = await reg({});
  const id = r.body.merchant.id;
  const w = await get(`works/${id}`);
  assert.equal(w.status, 200);
  assert.equal(w.body.works[0].title, "Dawn");
  assert.equal((await get("works/doesnotexist00")).status, 404);
  const q = await get(`lnurlp/${id}`);
  assert.equal(q.body.tag, "payRequest");
  assert.ok(q.body.callback.includes("/api/art/"), "studio callbacks stay on the art API");
  assert.ok(q.body.currency && q.body.currency.code === "KES", "mpesa settle promises shillings");
  const cb = await get(`lnurlp/${id}/cb?amount=500&currency=KES&work=${encodeURIComponent("Dawn")}`);
  assert.ok(cb.body.pr, "invoice issued");
  const rc = await get(`receipt/${"00".repeat(32)}`);
  assert.equal(rc.status, 404, "unknown hashes stay unknown");
});

test("sats-settle sellers answer without KES promises", async () => {
  const r = await reg({ settle: "sats", lnaddr: "ayo@wallet.example" });
  const id = r.body.merchant.id;
  const q = await get(`lnurlp/${id}`);
  assert.equal(q.body.tag, "payRequest");
  assert.equal(q.body.currency, undefined, "no shilling promises on sats settle");
  const cb = await get(`lnurlp/${id}/cb?amount=2000000`);
  assert.ok(cb.body.pr && cb.body.pr.startsWith("lnbc20000n1"), "exact sats invoiced");
  const kes = await get(`lnurlp/${id}/cb?amount=2000000&currency=KES`);
  assert.equal(kes.body.status, "ERROR");
  assert.match(kes.body.reason, /takes sats/);
});

test("rates display plus help contact", async () => {
  const r = await get("rates");
  assert.equal(r.body.rates.USD, 0.0077);
  process.env.ART_HELP = "0700000000";
  try {
    assert.equal((await get("help")).body.help, "0700000000");
  } finally {
    delete process.env.ART_HELP;
  }
});

test("billing: dues list, node invoice, poll, claim, suspension", async () => {
  const ab = await import("../lib/artbilling.js");
  const store = await import("../lib/store.js");
  const paid = new Set();
  ab.setBillingInvoices({
    create: async ({ sats }) => ({ paymentHash: "b".repeat(63) + String(sats % 10), bolt11: `lnbc${sats}fee`, expiresAt: new Date(Date.now() + 3600e3).toISOString() }),
    paid: async (h) => paid.has(h),
    rate: async () => 15000000,
  });
  const r = await reg({});
  const id = r.body.merchant.id;
  const token = r.body.session;
  assert.deepEqual((await get("bill", { token })).body.dues, [], "no sales, no dues");
  await store.setJSON(`art:due:${id}:2026-10`, { merchantId: id, month: "2026-10", sales: 3, kesFee: 200, creditApplied: 0,
    status: "unpaid", satsFee: null, rate: null, rateAt: null, invoiceHash: null, claim: null, claimAttempts: 0,
    receiptNo: null, paidAt: null, method: null, createdAt: "2026-11-01T10:00:00Z" });
  const p = await post("bill/pay", { month: "2026-10" }, { token });
  assert.equal(p.status, 200);
  assert.ok(p.body.due.bolt11.startsWith("lnbc"), "node invoice issued");
  assert.equal(p.body.due.satsFee, 1333, "200 KES at 15M per BTC");
  assert.equal((await get("bill/check?month=2026-10", { token })).body.due.status, "unpaid");
  paid.add(p.body.due.invoiceHash);
  const done = await get("bill/check?month=2026-10", { token });
  assert.equal(done.body.due.status, "paid");
  assert.match(done.body.due.receiptNo, /^ART-2026-10-\d{4}$/);
  const addr = await get("bill/address", { token });
  assert.match(addr.body.address, /.+@.+\..+/);
});

test("billing: overdue suspends the buyer paths until paid or claimed", async () => {
  const store = await import("../lib/store.js");
  const r = await reg({});
  const id = r.body.merchant.id;
  const token = r.body.session;
  await store.setJSON(`art:due:${id}:2026-09`, { merchantId: id, month: "2026-09", sales: 1, kesFee: 200, creditApplied: 0,
    status: "unpaid", claim: null, claimAttempts: 0, createdAt: "2026-10-01T10:00:00Z" });
  const w = await get(`works/${id}`);
  assert.equal(w.status, 402, "buyers see the pause, plainly");
  assert.match(w.body.error, /paused/);
  assert.equal(w.body.suspended, true);
  const ln = await get(`lnurlp/${id}`);
  assert.equal(ln.body.status, "ERROR");
  await post("bill/claim", { month: "2026-09", hash: "d".repeat(64) }, { token });
  assert.equal((await get(`works/${id}`)).status, 200, "open claim lifts the pause");
});

test("admin confirms and rejects wallet claims", async () => {
  const store = await import("../lib/store.js");
  const admin = await import("../api/admin.js");
  const TOK = process.env.ADMIN_TOKEN;
  const acall = (method, p, body) => admin[method](new Request(`https://altradits.test/api/admin${p}`, {
    method, headers: { "Content-Type": "application/json", ...(TOK ? { Authorization: `Bearer ${TOK}` } : {}), "x-forwarded-for": "9.9.9.9" },
    body: body ? JSON.stringify(body) : undefined,
  }));
  const r = await reg({});
  const id = r.body.merchant.id;
  await store.setJSON(`art:due:${id}:2026-08`, { merchantId: id, month: "2026-08", sales: 2, kesFee: 200, creditApplied: 0,
    status: "unpaid", claim: { hash: "e".repeat(64), at: "2026-09-01T10:00:00Z", status: "open", note: null, by: null },
    claimAttempts: 1, createdAt: "2026-09-01T10:00:00Z" });
  const q = await acall("GET", "?view=artbilling");
  assert.ok((await q.json()).claims.some((c) => c.merchantId === id), "open claim queued");
  const no = await acall("POST", "", { action: "art_claim_reject", id, month: "2026-08" });
  assert.match((await no.json()).error, /reason is needed/, "reject needs a reason");
  const rej = await acall("POST", "", { action: "art_claim_reject", id, month: "2026-08", reason: "No such payment." });
  assert.equal((await rej.json()).ok, true);
  // close the loop straight through the lib (the app re-claims, admin confirms)
  const ab = await import("../lib/artbilling.js");
  await ab.openClaim(id, "2026-08", {});
  const yes = await acall("POST", "", { action: "art_claim_confirm", id, month: "2026-08" });
  const jb = await yes.json();
  assert.equal(jb.ok, true);
  assert.equal(jb.due.status, "paid");
  assert.match(jb.due.receiptNo, /^ART-2026-08-\d{4}$/);
});

test("pilot cap: past ART_MAX_MERCHANTS studio registration is refused, health names full", async () => {
  const store = await import("../lib/store.js");
  const base = await kt.artCount();
  assert.deepEqual(Object.keys((await get("health")).body).sort(), ["full", "ok", "on"], "health names only on/off and full");
  process.env.ART_MAX_MERCHANTS = String(base + 1);
  try {
    const a = await reg({});
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal((await get("health")).body.full, true);
    const b = await reg({});
    assert.equal(b.status, 503);
    assert.equal(b.body.error, "Studios are full for now.");
    // Faces count separately: a full studio pilot still takes shops.
    process.env.KTOWN = "on";
    process.env.KTOWN_MAX_MERCHANTS = "1000";
    try {
      const shop = await kt.registerMerchant({ phone: phone(), shop: "Duka Cap", mpesaName: "DUKA CAP", pin: "482916", agree: true, lang: "en" });
      assert.equal(shop.merchant.face, "shop");
    } finally {
      delete process.env.KTOWN;
      delete process.env.KTOWN_MAX_MERCHANTS;
    }
    assert.equal(await kt.artCount(), base + 1, "the shop took none of the studio places");
    // A takeover replaces its record, so a full pilot still lets it through.
    const rec = await store.getJSON(`kt:${a.body.merchant.id}`);
    rec.createdAt = new Date(Date.now() - 3 * 864e5).toISOString();
    await store.setJSON(`kt:${a.body.merchant.id}`, rec);
    const own = await post("register", { phone: rec.phone, shop: "Ayo Again", mpesaName: "AYO O", pin: "604391", agree: true });
    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.equal(await kt.artCount(), base + 1, "the takeover replaced, not added");
  } finally {
    process.env.ART_MAX_MERCHANTS = "1000";
  }
  assert.equal((await get("health")).body.full, false);
  for (const bad of ["", "abc", "0", "-5"]) {
    process.env.ART_MAX_MERCHANTS = bad;
    assert.equal(kt.artMax(), 10, `ART_MAX_MERCHANTS=${bad || "(unset)"} falls back to 10`);
  }
  process.env.ART_MAX_MERCHANTS = "1000";
});

test("pilot readout: trailing 28-day studio sales from the records, kill line computed", async () => {
  const store = await import("../lib/store.js");
  const admin = await import("../api/admin.js");
  const day = 864e5, at = (agoMs) => new Date(Date.now() - agoMs).toISOString();
  const seed = async (shop, entries) => {
    const r = await reg({ shop });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const id = r.body.merchant.id;
    let i = 0;
    for (const e of entries) {
      const eid = `pilot${id}${i++}`;
      await store.setJSON(`kte:${eid}`, { id: eid, merchantId: id, ...e });
      await store.pushId(`kt:tx:${id}`, eid);
    }
    return id;
  };
  const recentA = at(2 * day), oldA = at(40 * day), recentB = at(day);
  const a = await seed("Pilot A", [
    { status: "completed", kesReceived: 10000, feeKes: 100, at: recentA, confirmedAt: recentA },
    { status: "completed", kesReceived: 500, feeKes: 3, at: oldA, confirmedAt: oldA },
    { status: "pending", kesReceived: null, feeKes: 0, at: recentB },
  ]);
  const b = await seed("Pilot B", [
    { status: "completed", kesReceived: 2000, feeKes: 20, at: recentB, confirmedAt: recentB },
    { mode: "direct", status: "sent", sats: 1500, at: recentB },
  ]);
  const ro = await kt.artPilotReadout();
  assert.equal(ro.windowDays, 28);
  assert.ok(Date.parse(ro.windowStart) <= Date.now() - 27 * day, "the window starts 28 days back");
  const ra = ro.artists.find((x) => x.id === a);
  assert.deepEqual([ra.sales28, ra.kes28, ra.totalSales], [1, 10000, 2], "recent sale counts, old sale counts lifetime only, pending never");
  assert.equal(ra.keptKes28, kt.keptExtraKes(10000, 100));
  assert.equal(ra.lastSaleAt, recentA, "the last sale stamp is the newest completed one");
  const rb = ro.artists.find((x) => x.id === b);
  assert.equal(rb.sales28, 1);
  assert.equal(rb.direct28, 1, "direct sats sales count apart, never in the totals");
  assert.ok(ro.totals.sales28 >= 2 && ro.totals.kes28 >= 12000);
  assert.equal(ro.killLine.minSales, 3);
  assert.equal(ro.killLine.tripped, ro.totals.sales28 < 3, "the kill line follows the records");
  const r = await admin.GET(new Request("https://altradits.test/api/admin?view=artpilot", {
    headers: { Authorization: `Bearer ${process.env.ADMIN_TOKEN}`, "x-forwarded-for": "9.9.9.10" },
  }));
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).totals, ro.totals, "admin reads the same readout");
});

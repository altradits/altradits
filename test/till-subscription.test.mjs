// Till subscription (lib/ktown.js kt:sub, api/ktown.js subscribe): a shop
// pays a flat monthly fee from its own wallet to a nodeOnly invoice, and the
// month activates only when the node invoice itself reports paid (poll).
// The fake hooks stand in for the node: create, paid and the KES/BTC rate.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-tillsub-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "KTOWN", "YEBENTE_TILL_FEE_KES"]) delete process.env[k];
Object.assign(process.env, { KTOWN: "on", SITE_URL: "https://altradits.test" });

const kt = await import("../lib/ktown.js");
const api = await import("../api/ktown.js");
const store = await import("../lib/store.js");

const paidMap = new Map();
kt.setTillHooks({
  rate: async () => 6_000_000, // KSh 6,000,000 per BTC: KSh 1,500 is 25,000 sats
  create: async ({ sats, nodeOnly }) => {
    assert.equal(nodeOnly, true, "subscription invoices never fall back to a public address");
    assert.equal(sats, 25000);
    const paymentHash = crypto.randomBytes(32).toString("hex");
    return { bolt11: "lnbc1fakeinvoice", paymentHash, expiresAt: new Date(Date.now() + 3600e3).toISOString() };
  },
  paid: async ({ paymentHash }) => paidMap.get(paymentHash) === true,
});

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

async function seedShop(id, token) {
  const m = { id, phone: "254700000001", shop: `Shop ${id}`, mpesaName: `Shop ${id}`,
    verified: true, claimed: false, currency: "KES", lang: "en", createdAt: new Date().toISOString() };
  await store.setJSON(`kt:${id}`, m);
  await store.setJSON(`kts:${sha256(token)}`, { merchantId: id, exp: Date.now() + 3600e3, at: Date.now() });
  return m;
}
const tokenA = "a".repeat(40), tokenB = "b".repeat(40);
await seedShop("shopa1", tokenA);
await seedShop("shopb1", tokenB);

const req = (p, { method = "POST", token = "", body = null } = {}) => new Request(`https://altradits.test/api/ktown/${p}`, {
  method,
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const post = async (p, token, body) => {
  const r = await api.POST(req(p, { token, body }));
  return { status: r.status, body: await r.json() };
};

let hash = null;

test("subscribe makes a nodeOnly invoice record for exactly the monthly fee", async () => {
  const r = await post("subscribe", tokenA);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.sats, 25000);
  assert.equal(r.body.kes, 1500);
  assert.match(r.body.hash, /^[0-9a-f]{64}$/);
  hash = r.body.hash;
  const rec = await store.getJSON(`kt:sub:${hash}`);
  assert.equal(rec.merchantId, "shopa1");
  assert.equal(rec.sats, 25000);
  assert.equal(rec.paidAt, null);
});

test("an unpaid invoice never activates the month", async () => {
  const r = await post("subscribe/check", tokenA, { hash });
  assert.equal(r.status, 200);
  assert.equal(r.body.paid, false);
  assert.equal(r.body.till.active, false);
  const m = await store.getJSON("kt:shopa1");
  assert.equal(m.tillUntil, undefined);
  assert.equal((await store.getJSON(`kt:sub:${hash}`)).paidAt, null);
});

test("a paid invoice activates once, and confirming again changes nothing", async () => {
  paidMap.set(hash, true);
  const one = await post("subscribe/check", tokenA, { hash });
  assert.equal(one.body.paid, true);
  assert.equal(one.body.already, false);
  assert.equal(one.body.till.active, true);
  assert.equal(one.body.till.months, 1);
  assert.equal(one.body.till.paidSats, 25000);
  const until = Date.parse(one.body.till.until);
  assert.ok(until > Date.now() + 29 * 864e5 && until < Date.now() + 31 * 864e5, "one month from now");
  const two = await post("subscribe/check", tokenA, { hash });
  assert.equal(two.body.paid, true);
  assert.equal(two.body.already, true);
  assert.equal(two.body.till.months, 1, "a second confirm must not buy a second month");
  assert.equal(two.body.till.paidSats, 25000);
  const m = await store.getJSON("kt:shopa1");
  assert.equal(m.tillMonths, 1);
  assert.equal(m.tillPaidSats, 25000);
});

test("another shop cannot confirm this shop's payment, and unknown hashes refuse", async () => {
  const other = await post("subscribe/check", tokenB, { hash });
  assert.equal(other.status, 404);
  assert.equal(other.body.success, false);
  const unknown = await post("subscribe/check", tokenA, { hash: "0".repeat(64) });
  assert.equal(unknown.status, 404);
});

test("subscribe needs a signed-in shop", async () => {
  const r = await post("subscribe", "");
  assert.equal(r.status, 401);
});

test("the fee follows the setting, converted at the live rate", async () => {
  process.env.YEBENTE_TILL_FEE_KES = "3000";
  try {
    const m = await store.getJSON("kt:shopa1");
    const hooks = { rate: async () => 6_000_000 };
    // Reuse the fake creator through a fresh direct call with a 2x fee.
    const orig = paidMap;
    kt.setTillHooks({
      rate: hooks.rate,
      create: async ({ sats }) => ({ bolt11: "lnbc1fakeinvoice", paymentHash: crypto.randomBytes(32).toString("hex"), expiresAt: null, sats }),
      paid: async () => false,
    });
    const r = await kt.startTillSubscription(m);
    assert.equal(r.kes, 3000);
    assert.equal(r.sats, 50000);
    paidMap.clear();
    for (const [k, v] of orig) paidMap.set(k, v);
  } finally {
    delete process.env.YEBENTE_TILL_FEE_KES;
  }
});

test("P&L counts the subscription as earned till, once", async () => {
  const { profitLoss } = await import("../lib/pnl.js");
  const pnl = await profitLoss({ days: 30 });
  assert.equal(pnl.earned.till, 25000);
  assert.equal(pnl.earned.tillCount, 1);
});

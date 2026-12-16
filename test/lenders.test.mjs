// GET /api/lenders/sandbox/sales (#744): fixture proven sales for lender
// sandbox users. Fixture sellers only: live merchant ids answer 404 here.
// Run: node --test test/lenders.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-lenders-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "LENDER_SANDBOX", "LENDER_SANDBOX_KEY"]) delete process.env[k];
Object.assign(process.env, { LENDER_SANDBOX: "on", LENDER_SANDBOX_KEY: "test-key-0123456789" });

const { GET } = await import("../api/lenders.js");
const { setJSON } = await import("../lib/store.js");

let n = 0;
const get = (q, key = "test-key-0123456789", ip = null) => GET(new Request(`https://altradits.test/api/lenders/sandbox/sales${q}`, {
  headers: { Authorization: `Bearer ${key}`, "x-forwarded-for": ip || `9.8.${Math.floor(n / 250)}.${(n++ % 250) + 1}` },
}));

test("the sandbox answers only when switched on with a key", async () => {
  delete process.env.LENDER_SANDBOX;
  assert.equal(await get("?seller=demo-shop-1&consent=consent-demo-1").then((r) => r.status), 501);
  process.env.LENDER_SANDBOX = "on";
  process.env.LENDER_SANDBOX_KEY = "short";
  assert.equal(await get("?seller=demo-shop-1&consent=consent-demo-1").then((r) => r.status), 501, "short key counts as unconfigured");
  process.env.LENDER_SANDBOX_KEY = "test-key-0123456789";
});

test("key, seller, and consent are each checked", async () => {
  assert.equal(await get("?seller=demo-shop-1&consent=consent-demo-1", "wrong-key-0123456789").then((r) => r.status), 401);
  assert.equal(await get("?seller=nobody&consent=consent-demo-1").then((r) => r.status), 404);
  assert.equal(await get("?seller=demo-shop-1&consent=wrong").then((r) => r.status), 403);
  assert.equal(await get("?seller=demo-shop-1").then((r) => r.status), 403, "missing consent refuses");
});

test("live merchant ids answer 404: the sandbox never reads live records", async () => {
  await setJSON("kt:shoplive", { id: "shoplive", shop: "Live Shop", phone: "254700000001" });
  assert.equal(await get("?seller=shoplive&consent=anything").then((r) => r.status), 404);
});

test("proven sales: windowed entries plus count and total, no phones", async () => {
  const d = await get("?seller=demo-shop-1&consent=consent-demo-1").then((r) => r.json());
  assert.equal(d.success, true);
  assert.deepEqual([d.currency, d.windowDays], ["KES", 30]);
  assert.deepEqual(d.sales, { count: 2, totalKes: 1650 }, "the 40-day entry falls outside the 30-day window");
  assert.equal(d.entries.length, 2);
  assert.ok(!JSON.stringify(d).match(/254\d|phone/i), "no phones leak");
  const wide = await get("?seller=demo-shop-1&consent=consent-demo-1&days=90").then((r) => r.json());
  assert.deepEqual(wide.sales, { count: 3, totalKes: 2450 });
  const narrow = await get("?seller=demo-shop-1&consent=consent-demo-1&days=7").then((r) => r.json());
  assert.deepEqual(narrow.sales, { count: 1, totalKes: 450 });
});

test("one connection gets 100 requests an hour; the rest wait", async () => {
  let ok = 0, capped = 0;
  for (let i = 0; i < 105; i++) {
    const s = await get("?seller=demo-shop-2&consent=consent-demo-2", "test-key-0123456789", "9.7.7.7").then((r) => r.status);
    if (s === 200) ok++; else if (s === 429) capped++;
    else assert.fail(`unexpected status ${s}`);
  }
  assert.equal(ok, 100, "first 100 pass");
  assert.equal(capped, 5, "the rest wait");
});

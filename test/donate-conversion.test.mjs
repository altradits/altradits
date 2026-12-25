// Donate (api/tip.js): KES/USD entry converts server-side at the live
// price helpers' rates, never a client-invented figure; donor receipts
// unlock by number + payment hash; invoice minting is rate capped.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-tip-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "LND_REST_URL", "LND_INVOICE_MACAROON"]) delete process.env[k];

const realFetch = globalThis.fetch;
const tip = await import("../api/tip.js");
const receiptApi = await import("../api/receipt.js");
const store = await import("../lib/store.js");

test("conversion with no price answer fails plainly and mints nothing", async () => {
  globalThis.fetch = async () => { throw new Error("down"); };
  try {
    await assert.rejects(() => tip.tipSatsFor({ amount: 2700, currency: "KES" }));
    await assert.rejects(() => tip.tipSatsFor({ amount: 20, currency: "USD" }));
  } finally { globalThis.fetch = realFetch; }
});

test("KES and USD convert at the server's own price figures, sats pass through", async () => {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("coinbase")) return { json: async () => ({ data: { amount: "100000" } }) };
    if (u.includes("er-api")) return { json: async () => ({ rates: { KES: 130 } }) };
    throw new Error("unexpected " + u);
  };
  try {
    assert.equal(await tip.tipSatsFor({ sats: 5000 }), 5000);
    assert.equal(await tip.tipSatsFor({ amount: 2700, currency: "KES" }), 20770, "ceil(2700 KES at 13,000,000 KES/BTC)");
    assert.equal(await tip.tipSatsFor({ amount: 20, currency: "USD" }), 20000, "20 USD at 100,000 USD/BTC");
    await assert.rejects(() => tip.tipSatsFor({ amount: 0, currency: "KES" }), /amount/);
    await assert.rejects(() => tip.tipSatsFor({ amount: -5, currency: "USD" }), /amount/);
  } finally { globalThis.fetch = realFetch; }
});

test("donor receipt unlocks by number and payment hash, wrong hash stays locked", async () => {
  const hash = "ab".repeat(32);
  await store.setJSON(`tip:${hash}`, { sats: 21000, at: "2026-12-20T00:00:00Z", paidAt: "2026-12-20T01:00:00Z", receipt: "ALT-2026-0007", name: "Ada" });
  const ok = await receiptApi.GET(new Request(`https://altradits.test/api/receipt?no=ALT-2026-0007&h=${hash}`));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.sats, 21000);
  assert.equal(body.for, "Support for open-source work");
  assert.equal(body.payer, "Ada");
  const bad = await receiptApi.GET(new Request(`https://altradits.test/api/receipt?no=ALT-2026-0007&h=${"cd".repeat(32)}`));
  assert.equal(bad.status, 404);
});

test("invoice minting is rate capped: the 21st in an hour answers 429", async () => {
  const mk = () => tip.POST(new Request("https://altradits.test/api/tip", {
    method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.9" },
    body: JSON.stringify({ sats: 1000 }),
  }));
  let last = null;
  for (let i = 0; i < 21; i++) last = await mk();
  assert.equal(last.status, 429);
  assert.match((await last.json()).error, /Too many invoices/);
});

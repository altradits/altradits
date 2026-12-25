// Vuka sandbox API (api/vuka.js) behind the working demo wallet at
// /vuka: quote math mirrors the Go service (KES 12,000,000/BTC peg,
// 0.50 percent spread, 1 percent fee), orders settle on poll against
// the fake rails, and POSTs enforce key auth plus idempotency.
// Run: node --test test/vuka-sandbox.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-vuka-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "NODE_ENV"]) delete process.env[k];

const vuka = await import("../api/vuka.js");
const DEMO_KEY = vuka.DEMO_KEY;

const call = async (method, subPath, { body, key = DEMO_KEY, idem } = {}) => {
  const headers = { "Content-Type": "application/json" };
  if (key) headers["X-API-Key"] = key;
  if (idem === undefined && method === "POST") headers["Idempotency-Key"] = crypto.randomUUID();
  else if (idem) headers["Idempotency-Key"] = idem;
  const res = await vuka[method](new Request(`https://altradits.test/api/vuka/${subPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json().catch(() => null) };
};

async function settle(orderId) {
  const deadline = Date.now() + 8000;
  let last = null;
  while (Date.now() < deadline) {
    const r = await call("GET", `orders/${orderId}`);
    last = r.body;
    if (last && last.state === "settled") return last;
    await new Promise((done) => setTimeout(done, 350));
  }
  throw new Error(`order ${orderId} did not settle: ${JSON.stringify(last)}`);
}

test("health publishes the sandbox demo key (matches yebente-ramp README)", async () => {
  const r = await call("GET", "health", { key: null });
  assert.equal(r.status, 200);
  assert.equal(r.body.sandbox, true);
  assert.equal(r.body.demo_api_key, DEMO_KEY);
  const readme = fs.readFileSync(new URL("../yebente-ramp/README.md", import.meta.url), "utf8");
  const m = readme.match(/sk_test_vuka_demo_[0-9a-f]+/);
  assert.ok(m, "README carries the demo key");
  assert.equal(DEMO_KEY, m[0]);
});

test("quotes require the demo key and an Idempotency-Key", async () => {
  const noKey = await call("POST", "quotes", { key: null, body: { direction: "onramp", kes_amount_cents: 100000 } });
  assert.equal(noKey.status, 401);
  assert.equal(noKey.body.error.code, "invalid_api_key");
  const noIdem = await call("POST", "quotes", { idem: null, body: { direction: "onramp", kes_amount_cents: 100000 } });
  assert.equal(noIdem.status, 400);
  assert.equal(noIdem.body.error.code, "idempotency_key_required");
});

test("on-ramp quote math matches the Go sandbox (KES 1,000 to 8,208 sats)", async () => {
  const r = await call("POST", "quotes", { body: { direction: "onramp", kes_amount_cents: 100000 } });
  assert.equal(r.status, 201);
  assert.equal(r.body.kes_amount_cents, 100000);
  assert.equal(r.body.sats_amount, 8208);
  assert.equal(r.body.fee_sats, 83);
  assert.ok(r.body.id.startsWith("vq_"));
  const fractional = await call("POST", "quotes", { body: { direction: "onramp", kes_amount_cents: 100050 } });
  assert.equal(fractional.status, 400);
  assert.equal(fractional.body.error.code, "invalid_amount");
  const tooSmall = await call("POST", "quotes", { body: { direction: "onramp", kes_amount_cents: 1000 } });
  assert.equal(tooSmall.status, 400);
});

test("on-ramp order settles end to end and consumes its quote", async () => {
  const q = await call("POST", "quotes", { body: { direction: "onramp", kes_amount_cents: 100000 } });
  const o = await call("POST", "orders", {
    body: { quote_id: q.body.id, phone_number: "0712345678", lightning_address: "wanjiku@wallet.example" },
  });
  assert.equal(o.status, 201);
  assert.equal(o.body.state, "pending_payment");
  const done = await settle(o.body.id);
  assert.equal(done.sats_amount, 8208);
  assert.equal(done.kes_amount_cents, 100000);
  assert.equal(done.phone_number, "254712345678");
  const reuse = await call("POST", "orders", {
    body: { quote_id: q.body.id, phone_number: "0712345678", lightning_address: "wanjiku@wallet.example" },
  });
  assert.equal(reuse.status, 409);
  assert.equal(reuse.body.error.code, "quote_consumed");
});

test("off-ramp quote and hold-invoice order settle to KES 1,182", async () => {
  const q = await call("POST", "quotes", { body: { direction: "offramp_phone", sats_amount: 10000 } });
  assert.equal(q.status, 201);
  assert.equal(q.body.kes_amount_cents, 118200);
  assert.equal(q.body.fee_kes_cents, 1200);
  const o = await call("POST", "orders", { body: { quote_id: q.body.id, phone_number: "254712345678" } });
  assert.equal(o.status, 201);
  assert.match(o.body.payment_request || "", /^lnbcrt10000n1sandbox/);
  const done = await settle(o.body.id);
  assert.equal(done.kes_amount_cents, 118200);
  assert.equal(done.sats_amount, 10000);
});

test("idempotency replays the same order and refuses key reuse with a different body", async () => {
  const q = await call("POST", "quotes", { body: { direction: "onramp", kes_amount_cents: 100000 } });
  const body = { quote_id: q.body.id, phone_number: "0712345678", lightning_address: "wanjiku@wallet.example" };
  const first = await call("POST", "orders", { body, idem: "idem-fixed-1" });
  assert.equal(first.status, 201);
  const replay = await call("POST", "orders", { body, idem: "idem-fixed-1" });
  assert.equal(replay.status, 201);
  assert.equal(replay.body.id, first.body.id);
  const clash = await call("POST", "orders", { body: { ...body, phone_number: "0700000000" }, idem: "idem-fixed-1" });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.error.code, "idempotency_key_reuse");
});

test("unknown quote and order ids answer the documented 404 codes", async () => {
  const badQuote = await call("POST", "orders", {
    body: { quote_id: "vq_missing000", phone_number: "0712345678", lightning_address: "a@b.example" },
  });
  assert.equal(badQuote.status, 404);
  assert.equal(badQuote.body.error.code, "quote_not_found");
  const badOrder = await call("GET", "orders/vo_missing000");
  assert.equal(badOrder.status, 404);
  assert.equal(badOrder.body.error.code, "order_not_found");
});

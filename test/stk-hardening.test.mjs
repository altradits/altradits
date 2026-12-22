// STK buy hardening: the amount must match the quote, kept sats are exact,
// stale buys expire, and profit and loss counts kept sats once.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-stk-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"]) delete process.env[k];

const store = await import("../lib/store.js");
const yw = await import("../lib/ywallet.js");

const balance = async (id) => (await store.getJSON(`yw:${id}`)).balance;
const entries = async (id) => store.getMany("ywe", await store.listIds(`ywtx:${id}`, 50));

test("finishBuy: matching amount credits once with exact kept sats", async () => {
  await store.setJSON("yw:w1", { id: "w1", handle: "hard", balance: 0, createdAt: new Date().toISOString() });
  await store.pushId("ywallets", "w1");
  // 1 BTC = 13,000,000 KES: 1,000 KES gross is 7,692 sats; 7,000 credited, 692 kept.
  await yw.startBuy({ id: "w1" }, { kes: 1000, sats: 7000, rate: 13000000, spreadPct: 9 }, "ws_CO_match");
  assert.equal(await yw.finishBuy("ws_CO_match", { resultCode: 0, receipt: "Qh1", amountKes: 1000 }), "paid");
  assert.equal(await balance("w1"), 7000);
  const [e] = await entries("w1");
  assert.equal(e.kind, "buy");
  assert.equal(e.keptSats, 692);
  assert.equal(e.providerFeeKes, 0);
  assert.equal(e.kes, 1000);
  // A repeated confirmation never pays twice.
  assert.equal(await yw.finishBuy("ws_CO_match", { resultCode: 0, receipt: "Qh1", amountKes: 1000 }), "paid");
  assert.equal(await balance("w1"), 7000);
});

test("finishBuy: wrong amount credits nothing and stays pending; no amount keeps legacy", async () => {
  await yw.startBuy({ id: "w1" }, { kes: 500, sats: 3846, rate: 13000000, spreadPct: 0 }, "ws_CO_wrong");
  assert.equal(await yw.finishBuy("ws_CO_wrong", { resultCode: 0, receipt: "Qh2", amountKes: 499 }), "pending");
  assert.equal(await balance("w1"), 7000);
  assert.equal((await store.getJSON("ywbuy:ws_CO_wrong")).state, "pending");
  // Older callers that carry no amount keep the quoted figure.
  assert.equal(await yw.finishBuy("ws_CO_wrong", { resultCode: 0, receipt: "Qh2" }), "paid");
  assert.equal(await balance("w1"), 7000 + 3846);
});

test("expireBuy closes a day-old pending buy and leaves fresh ones", async () => {
  await store.setJSON("ywbuy:ws_CO_old", { walletId: "w1", kes: 100, sats: 769, rate: 13000000, state: "pending", at: new Date(Date.now() - 2 * 864e5).toISOString() });
  await store.pushId("ywbuyopen", "ws_CO_old");
  assert.equal(await yw.expireBuy("ws_CO_old"), "expired");
  assert.equal((await store.getJSON("ywbuy:ws_CO_old")).state, "expired");
  await yw.startBuy({ id: "w1" }, { kes: 100, sats: 769, rate: 13000000, spreadPct: 0 }, "ws_CO_new");
  assert.equal(await yw.expireBuy("ws_CO_new"), "pending");
});

test("profit and loss counts kept sats from buy entries as earned spread", async () => {
  const { profitLoss } = await import("../lib/pnl.js");
  const r = await profitLoss({ days: 30, now: Date.now() });
  assert.equal(r.earned.buySpread, 692);
  assert.equal(r.earned.spread, 692);
  assert.ok(r.earned.total >= 692);
});

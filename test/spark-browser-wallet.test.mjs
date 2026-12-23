import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const adapter = await import("../selfcustody/assets/spark-wallet.js");
const { _test } = adapter;
const WORDS = "collect trial chief canoe midnight car decorate play zebra border token grape";

test("words encrypt and decrypt roundtrip, ciphertext hides plaintext", async () => {
  adapter.forgetWallet();
  const enc = await _test.encryptWords(WORDS);
  assert.ok(!enc.cipher.includes("collect"));
  assert.equal(await _test.decryptWords(enc), WORDS);
});

test("tampered ciphertext fails to decrypt", async () => {
  adapter.forgetWallet();
  const enc = await _test.encryptWords(WORDS);
  const bad = enc.cipher.slice(0, -2) + (enc.cipher.endsWith("AA") ? "BB" : "AA");
  await assert.rejects(() => _test.decryptWords({ cipher: bad, iv: enc.iv }));
});

test("forgetting the wallet removes the device key", async () => {
  adapter.forgetWallet();
  const enc = await _test.encryptWords(WORDS);
  adapter.forgetWallet();
  assert.equal(adapter.hasStoredWallet(), false);
  await assert.rejects(() => _test.decryptWords(enc));
});

test("words input validation", () => {
  assert.equal(_test.validWordsInput("  " + WORDS.toUpperCase() + "  "), WORDS);
  assert.equal(_test.validWordsInput(WORDS + " extra"), null);
  assert.equal(_test.validWordsInput("one two three"), null);
  assert.equal(_test.validWordsInput("ab " + WORDS.split(" ").slice(1).join(" ")), null);
});

test("lightning fee cap and spark address shape", () => {
  assert.equal(_test.lightningFeeCap(0), 2);
  assert.equal(_test.lightningFeeCap(100), 2);
  assert.equal(_test.lightningFeeCap(1000), 10);
  assert.equal(_test.lightningFeeCap(50000), 500);
  assert.ok(_test.isSparkAddress("spark1pgss8sqh256p7example"));
  assert.ok(!_test.isSparkAddress("bc1qexampleaddress"));
  assert.ok(!_test.isSparkAddress("spark1"));
});

test("spark transfer preview needs a remembered amount, then sends it", async () => {
  _test.clearPending();
  const calls = [];
  _test.setWallet({
    transfer: async (p) => { calls.push(p); return {}; },
  });
  await assert.rejects(() => adapter.previewSparkTransfer("spark1abc"), /Enter the amount/);
  adapter.rememberSparkAmount("spark1abc", 250);
  assert.deepEqual(await adapter.previewSparkTransfer("spark1abc"), { amount_sat: 250, fee_sat: 0 });
  assert.deepEqual(await adapter.sendSparkTransfer("spark1abc"), { amount_sat: 250, fee_sat: 0, status: "COMPLETE", settlement: "settled" });
  assert.deepEqual(calls, [{ receiverSparkAddress: "spark1abc", amountSats: 250 }]);
  await assert.rejects(() => adapter.sendSparkTransfer("spark1abc"), /Enter the amount/);
});

test("withdraw preview quotes FAST fee and withdraw spends the stored quote", async () => {
  _test.clearPending();
  const calls = [];
  _test.setWallet({
    getWithdrawalFeeQuote: async () => ({ id: "q1", userFeeFast: { amount: 5n }, l1BroadcastFeeFast: { amount: 7n } }),
    withdraw: async (p) => { calls.push(p); return {}; },
  });
  assert.deepEqual(await adapter.previewWithdraw("bc1pdest", 1000), { amount_sat: 1000, fee_sat: 12 });
  assert.deepEqual(await adapter.withdraw("bc1pdest", 1000), { amount_sat: 1000, fee_sat: 12, status: "COMPLETE", settlement: "exit queued" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].feeQuoteId, "q1");
  assert.equal(calls[0].feeAmountSats, 12);
  assert.equal(calls[0].exitSpeed, "FAST");
  assert.equal(calls[0].deductFeeFromWithdrawalAmount, false);
});

test("lightning preview caps fee and payment reuses the preview", async () => {
  _test.clearPending();
  const calls = [];
  _test.setWallet({
    payLightningInvoice: async (p) => { calls.push(p); return { id: "r1" }; },
    getLightningSendRequest: async () => ({ feeSats: 3 }),
  });
  assert.deepEqual(await adapter.previewLightning("lnbc10u1test", 1000), { amount_sat: 1000, fee_sat: 10 });
  await assert.rejects(() => adapter.previewLightning("lnbc1zero", 0), /no amount/);
  assert.deepEqual(await adapter.payLightning("lnbc10u1test"), { amount_sat: 1000, fee_sat: 3, status: "COMPLETE", settlement: "settled" });
  assert.equal(calls[0].maxFeeSats, 10);
  assert.equal(calls[0].amountSatsToSend, 1000);
  await assert.rejects(() => adapter.payLightning("lnbc10u1test"), /Review this payment again/);
});

test("vendored bundles exist with pin banners", () => {
  const sdk = readFileSync(new URL("../selfcustody/assets/spark-sdk.js", import.meta.url), "utf8");
  assert.ok(sdk.startsWith("/* @buildonspark/spark-sdk 0.17.0"));
  assert.ok(statSync(new URL("../selfcustody/assets/spark-sdk.js", import.meta.url)).size > 1_000_000);
  const qr = readFileSync(new URL("../selfcustody/assets/qr-encoder.js", import.meta.url), "utf8");
  assert.ok(qr.includes("createQrSvg") || qr.includes("errorCorrectionLevel"));
  const ad = readFileSync(new URL("../selfcustody/assets/spark-wallet.js", import.meta.url), "utf8");
  assert.ok(!ad.includes('fetch("/bridge'), "adapter never posts wallet data to a bridge");
  assert.ok(ad.includes("AES-GCM") && ad.includes("ye-spark-wallet"));
});

test("PIN payload roundtrips and wrong PIN fails", async () => {
  adapter.forgetWallet();
  assert.ok(_test.pinValid("246810"));
  assert.ok(!_test.pinValid("123"));
  assert.ok(!_test.pinValid("123456789"));
  assert.ok(!_test.pinValid("12a4"));
  const enc = await _test.encryptWordsPin(WORDS, "246810");
  assert.equal(enc.v, 2);
  assert.ok(!enc.cipher.includes("collect"));
  assert.equal(await _test.decryptWordsPin(enc, "246810"), WORDS);
  await assert.rejects(() => _test.decryptWordsPin(enc, "111111"));
  assert.ok(!_test.backupPasswordValid("short"));
  assert.ok(!_test.backupPasswordValid("123456789"));
  assert.ok(_test.backupPasswordValid("1234567890"));
});

test("forgetting clears the Wavelength relay pairing so boot cannot reconnect it", async () => {
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  const at = html.indexOf("sparkForgetBtn.addEventListener");
  const handler = html.slice(at, at + 1500);
  assert.match(handler, /removeItem\("ye-relay-pair"\)/, "page forget handler clears the saved relay pairing before reload");
  assert.match(handler, /sessionStorage\.removeItem\("ye-spark-locked"\)/, "page forget handler clears the session lock");
  const wal = readFileSync(new URL("../selfcustody/assets/spark-wallet.js", import.meta.url), "utf8");
  assert.match(wal, /removeItem\("ye-relay-pair"\)/, "adapter forgetWallet also clears the relay pairing");
});

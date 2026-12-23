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

test("each wallet forgets only itself; badges, pages and one switch separate them", async () => {
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  const sparkAt = html.indexOf("sparkForgetBtn.addEventListener");
  const sparkHandler = html.slice(sparkAt, sparkAt + 1500);
  assert.doesNotMatch(sparkHandler, /ye-relay-pair/, "Spark forget never touches the Wavelength pairing");
  assert.match(sparkHandler, /removeItem\("ye-spark-wallet"\)/, "Spark forget clears the Spark wallet");
  const waveAt = html.indexOf("waveForgetBtn.addEventListener");
  assert.ok(waveAt > 0, "Wavelength forget handler exists on its own page settings");
  const waveHandler = html.slice(waveAt, waveAt + 1200);
  assert.match(waveHandler, /removeItem\("ye-relay-pair"\)/, "Wavelength forget clears only its pairing");
  assert.doesNotMatch(waveHandler, /ye-spark-wallet/, "Wavelength forget never touches the Spark wallet");
  const wal = readFileSync(new URL("../selfcustody/assets/spark-wallet.js", import.meta.url), "utf8");
  const forgetFn = wal.slice(wal.indexOf("export function forgetWallet"), wal.indexOf("export function forgetWallet") + 700);
  assert.doesNotMatch(forgetFn, /ye-relay-pair/, "adapter forgetWallet stays Spark-only");
  assert.ok(html.includes('id="walletBadge"'), "logo carries a wallet badge at its end");
  assert.ok(html.includes('id="walletSwitchLink"'), "one header switch is the single interchange point");
  assert.ok(html.includes('href="/self-custody/spark/"'), "switch links to the Spark page");
  assert.match(html, /SPARK_PAGE \|\| !relayState/, "main page holds Wavelength first when both are set up");
  assert.match(html, /if \(SPARK_PAGE\) \{ var cp0[^}]*cp0\.hidden = false/, "Spark page shows its login panel instead of falling through to the bridge");
  assert.match(html, /getElementById\("bridgeTools"\)[^\n]*SPARK_PAGE/, "bridge tools stay hidden on the Spark page");
  assert.match(html, /if \(SPARK_PAGE\) return false;/, "bridge connect refuses to run on the Spark page, so Wavelength can never take over after Spark opens");
});

test("restore form shows live backup state, resend and password visibility", async () => {
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.ok(html.includes('id="sparkRecoverState"'), "live backup state line present");
  assert.ok(html.includes('id="sparkRecoverResend"'), "resend confirmation button present");
  assert.ok(html.includes('id="sparkRecoverShow"'), "password visibility toggle present");
  assert.ok(html.includes("sparkRecoverExpired"), "expired confirmation has its own guidance");
  assert.ok(html.includes("unconfirmed_expired"), "coded fetch errors drive the resend path");
  const wal = readFileSync(new URL("../selfcustody/assets/spark-wallet.js", import.meta.url), "utf8");
  assert.ok(wal.includes("email-backup/status") && wal.includes("email-backup/resend"), "adapter calls status and resend endpoints");
});

test("recover form locks password and Recover until the backup is confirmed", async () => {
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.ok(html.includes('id="sparkRecoverRecheck"'), "check again action sits with the state actions");
  assert.match(html, /function setRecoverLocked\(locked\)/, "one helper locks the password and Recover together");
  assert.match(html, /setRecoverLocked\(true\)/, "pending and missing backups lock the form");
  assert.match(html, /dataset\.state/, "state line carries its state for styling");
  assert.match(html, /sparkRecoverState\[data-state="pending"\]/, "pending state is visually distinct");
  const stateAt = html.indexOf('id="sparkRecoverState"');
  const resendAt = html.indexOf('id="sparkRecoverResend"');
  const passAt = html.indexOf('id="sparkRecoverPass"');
  assert.ok(stateAt > 0 && resendAt > stateAt && passAt > resendAt, "resend actions sit with the state line, above the password field");
});

test("email recovery has its own screen, equal entry and cross-link", async () => {
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  const restoreAt = html.indexOf('id="screen-spark-restore"');
  const crossAt = html.indexOf('id="sparkRestoreToEmail"');
  const recoverAt = html.indexOf('id="screen-spark-recover"');
  const emailAt = html.indexOf('id="sparkRecoverEmail"');
  assert.ok(restoreAt > 0 && crossAt > restoreAt && recoverAt > crossAt && emailAt > recoverAt, "words screen cross-links to the separate recover screen holding the email form");
  assert.ok(html.includes('id="sparkRecoverBtn"'), "welcome panel has an equal recover entry beside Create and 12 words");
  assert.ok(html.includes('id="questionsSparkRecover"'), "questions entry mirrors the welcome entries");
  assert.match(html, /showScreen\("spark-recover"\)/, "entries open the recover screen");
  assert.match(html, /YE_SCREENS = \[[^\]]*"spark-recover"/, "screen switcher knows the recover screen");
});

test("balance caches, times out to cache, and throws coded timeout with no cache", async () => {
  _test.setBalanceTimeoutMs(60);
  try {
    _test.setWallet({ getBalance: async () => ({ satsBalance: { available: 8969n } }) });
    assert.equal(await adapter.balanceSats(), 8969);
    assert.equal(adapter.cachedBalanceSats(), 8969);
    _test.setWallet({ getBalance: () => new Promise(() => {}) });
    assert.equal(await adapter.balanceSats(), 8969, "slow SDK falls back to the cached balance instead of spinning");
    _test.clearBalanceCache();
    assert.equal(adapter.cachedBalanceSats(), null);
    await assert.rejects(() => adapter.balanceSats(), (e) => e.code === "BALANCE_TIMEOUT");
  } finally {
    _test.setBalanceTimeoutMs(12000);
    _test.clearBalanceCache();
  }
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(html, /cachedBalanceSats/, "page renders and falls back to the cached balance");
});

test("activity amounts parse every SDK shape instead of reading zero", async () => {
  _test.setWallet({
    getTransfers: async () => ({
      transfers: [
        { id: "a", direction: "INCOMING", type: "TRANSFER", totalAmount: { amount_sat: 17 }, createdAt: "2026-12-20T00:00:00Z" },
        { id: "b", direction: "INCOMING", type: "TRANSFER", amount: 1n, createdAt: "2026-12-20T01:00:00Z" },
        { id: "c", direction: "OUTGOING", type: "TRANSFER", value: { amount: "250" }, createdAt: "2026-12-20T02:00:00Z" },
      ],
    }),
  });
  const items = await adapter.activityItems();
  assert.deepEqual(items.map((i) => i.amount_sat), [17, 1, -250]);
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(html, /SPARK_PAGE \? refreshWallet\(\) : initBridge\(\)/, "boot refreshes directly on the Spark page");
  assert.match(html, /if \(SPARK_PAGE\) \{ buildCurrencySelects\(\); await refreshWallet\(\); \}/, "post-PIN entry refreshes directly on the Spark page");
});

test("currency picker builds on the Spark page too, not only inside the bridge startup", () => {
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(html, /function buildCurrencySelects\(\) \{/, "select builder is a top-level function");
  assert.doesNotMatch(html, /\(function buildCurrencySelects\(\)/, "builder is not trapped inside initBridge");
  assert.match(html, /function boot\(\) \{\s*applyPageMode\(\);\s*buildCurrencySelects\(\);/, "boot builds the picker before any page branch");
  assert.match(html, /if \(SPARK_PAGE\) \{ buildCurrencySelects\(\); await refreshWallet\(\); \}/, "post-PIN Spark entry rebuilds the picker");
});

test("activity direction and sign come from the linked request type, details carry sats and currency", async () => {
  _test.setWallet({
    getTransfers: async () => ({
      transfers: [
        { id: "r", totalAmount: 2000n, userRequest: { __typename: "LightningReceiveRequest", createdAt: "2026-12-20T00:00:00Z" } },
        { id: "s", totalAmount: 500n, userRequest: { __typename: "LightningSendRequest", createdAt: "2026-12-20T01:00:00Z" } },
        { id: "x", totalAmount: 300n, userRequest: { __typename: "CoopExitRequest", createdAt: "2026-12-20T02:00:00Z" } },
      ],
    }),
  });
  const items = await adapter.activityItems();
  assert.deepEqual(items.map((i) => i.kind), ["RECV", "SEND", "EXIT"]);
  assert.deepEqual(items.map((i) => i.amount_sat), [2000, -500, -300]);
  assert.ok(items.every((i) => i.created_at_unix > 0), "request timestamps land on the entries");
  const html = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(html, /addRow\(t\("amount"\)/, "expanded details carry the amount in sats");
  assert.match(html, /signedAmt > 0 \? "\+ "/, "collapsed row shows the signed balance impact");
  assert.match(html, /data-equiv-sat/, "expanded details keep the local currency equivalent");
});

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
  assert.equal(_test.lightningFeeCap(0), 10);
  assert.equal(_test.lightningFeeCap(100), 10);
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
  await assert.rejects(() => adapter.previewLightning("lnbc1", 0), /no amount/);
  assert.deepEqual(await adapter.payLightning("lnbc10u1test"), { amount_sat: 1000, fee_sat: 3, status: "COMPLETE", settlement: "settled" });
  assert.equal(calls[0].maxFeeSats, 10);
  assert.equal(calls[0].amountSatsToSend, undefined, "fixed-amount invoices must not carry an amount");
  assert.equal(adapter.invoiceAmountSats("lnbc10u1test"), 1000);
  assert.equal(adapter.invoiceAmountSats("lnbc1"), 0);
  assert.deepEqual(await adapter.previewLightning("lnbc1", 500), { amount_sat: 500, fee_sat: 10 });
  await adapter.payLightning("lnbc1");
  assert.equal(calls[1].amountSatsToSend, 500, "zero-amount invoices carry the sender amount");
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
  assert.doesNotMatch(html, /if \(SPARK_PAGE\) return false;/, "the Spark page runs the same bindings with api() routed to the browser wallet, so its buttons work and Wavelength never takes over");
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
  assert.doesNotMatch(html, /SPARK_PAGE \? refreshWallet\(\) : initBridge\(\)/, "boot binds through initBridge on the Spark page");
  assert.doesNotMatch(html, /if \(SPARK_PAGE\) await refreshWallet\(\)/, "post-PIN entry binds through initBridge on the Spark page");
});

test("activity items carry the transfer's real status and memo", async () => {
  adapter._test.setWallet({
    getTransfers: async () => ({ transfers: [
      { id: "1", type: "OUTGOING", status: "PENDING", totalAmount: 500, createdAt: "2026-12-20T00:00:00Z", memo: "shop" },
      { id: "2", direction: "INCOMING", status: "COMPLETED", amount: 1000, createdAt: "2026-12-20T01:00:00Z" },
      { id: "3", type: "OUTGOING_SWAP", state: "FAILED", totalAmount: 250 },
      { id: "4", type: "DEPOSIT", createdAt: "2026-12-19T00:00:00Z", totalAmount: 700 },
    ] }),
  });
  try {
    const items = await adapter.activityItems();
    assert.deepEqual(items.map((i) => [i.id, i.kind, i.status]), [
      ["1", "SEND", "PENDING"], ["2", "RECV", "COMPLETE"], ["3", "SEND", "FAILED"], ["4", "DEPOSIT", "COMPLETE"],
    ]);
    assert.equal(items[0].note, "shop");
    assert.equal(items[1].amount_sat, 1000);
  } finally {
    adapter._test.setWallet(null);
  }
});

// --- LNURL resolve in the browser wallet (guarded fetch, stubbed) ----------
const realFetch = globalThis.fetch;
const J = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...headers } });
const PR = "lnbc1pvjluezx" + "q".repeat(48);
const META = { tag: "payRequest", callback: "https://wallet.example/cb", minSendable: 2000, maxSendable: 100000000 };
function queueFetch(responses, seen = []) {
  globalThis.fetch = async (url) => { seen.push(String(url)); return responses.shift() || J({}, 404); };
  return seen;
}
const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const bech32Encode = (hrp, bytes) => {
  const expand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
  const words = []; let acc = 0, bits = 0;
  for (const b of bytes) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { bits -= 5; words.push((acc >> bits) & 31); } }
  if (bits) words.push((acc << (5 - bits)) & 31);
  let chk = 1;
  for (const v of expand.concat(words).concat([0, 0, 0, 0, 0, 0])) {
    const top = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3][i];
  }
  const check = [...Array(6)].map((_, i) => ((chk ^ 1) >> (5 * (5 - i))) & 31);
  return hrp + "1" + words.concat(check).map((w) => BECH[w]).join("");
};

test("resolveLnurl reads an https LNURL endpoint and asks the exact amount", async () => {
  const seen = queueFetch([J(META), J({ pr: PR })]);
  try {
    assert.equal(await adapter.resolveLnurl("https://wallet.example/meta", 5), PR);
    assert.match(seen[1], /amount=5000/, "the callback carries the msat amount");
  } finally { globalThis.fetch = realFetch; }
});

test("resolveLnurl decodes lnurl1 codes and generic Lightning addresses", async () => {
  const code = bech32Encode("lnurl", new TextEncoder().encode("https://wallet.example/meta"));
  let seen = queueFetch([J(META), J({ pr: PR })]);
  try { assert.equal(await adapter.resolveLnurl(code, 9), PR); } finally { globalThis.fetch = realFetch; }
  seen = queueFetch([J(META), J({ pr: PR })]);
  try {
    assert.equal(await adapter.resolveLnurl("shop@wallet.example", 9), PR);
    assert.equal(seen[0], "https://wallet.example/.well-known/lnurlp/shop");
  } finally { globalThis.fetch = realFetch; }
});

test("resolveLnurl refuses unsafe endpoints before any fetch", async () => {
  queueFetch([]);
  try {
    await assert.rejects(() => adapter.resolveLnurl("http://wallet.example/meta", 5), /LNURL|could not be reached/);
    await assert.rejects(() => adapter.resolveLnurl("https://user:pass@wallet.example/meta", 5));
    await assert.rejects(() => adapter.resolveLnurl("https://192.168.1.9/meta", 5));
  } finally { globalThis.fetch = realFetch; }
});

test("resolveLnurl refuses unsafe callbacks, low amounts and unsafe redirects", async () => {
  let seen = queueFetch([J({ ...META, callback: "https://192.168.1.9/cb" })]);
  try { await assert.rejects(() => adapter.resolveLnurl("https://wallet.example/meta", 5), /unsafe callback/); }
  finally { globalThis.fetch = realFetch; }
  seen = queueFetch([J(META)]);
  try { await assert.rejects(() => adapter.resolveLnurl("https://wallet.example/meta", 1), /below this endpoint's minimum/); }
  finally { globalThis.fetch = realFetch; }
  seen = queueFetch([J({}, 302, { Location: "https://192.168.0.9/meta" })]);
  try { await assert.rejects(() => adapter.resolveLnurl("https://wallet.example/meta", 5), /redirected somewhere unsafe/); }
  finally { globalThis.fetch = realFetch; }
});

test("Spark page entry binds the panels, settings stay reachable, refresh covers both, LNURL resolves", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(page, /if \(SPARK_PAGE\) return false;/, "the Spark page no longer skips the panel bindings");
  assert.match(page, /ss\.hidden = false;/, "Spark settings show in Spark mode on the main page too");
  assert.doesNotMatch(page, /SPARK_PAGE \? refreshWallet\(\) : initBridge\(\)/, "boot enters through the binding bridge on both pages");
  assert.match(page, /a\.resolveLnurl\(input, body\.amt\)/, "Spark resolve handles LNURL destinations");
  const at = page.indexOf('getElementById("activityRefresh")');
  const refreshSection = page.slice(at, at + 700);
  assert.match(refreshSection, /refreshWallet\(\)/, "the activity refresh reloads balance and activity together");
});

test("received amounts read from the linked request when the transfer carries none", async () => {
  adapter._test.setWallet({
    getTransfers: async () => ({ transfers: [
      { id: "r1", userRequest: { __typename: "LightningReceiveRequest", amountSat: 17 }, createdAt: "2026-12-22T15:24:46Z" },
      { id: "r2", userRequest: { __typename: "LightningReceiveRequest", amount: "25" }, createdAt: "2026-12-22T11:27:16Z" },
      { id: "r3", type: "TRANSFER", paymentAmount: 40, createdAt: "2026-12-22T10:00:00Z" },
      { id: "s1", type: "OUTGOING", totalAmount: 100, createdAt: "2026-12-22T09:00:00Z" },
    ] }),
  });
  try {
    const items = await adapter.activityItems();
    assert.deepEqual(items.map((i) => [i.id, i.kind, i.amount_sat]), [
      ["r1", "RECV", 17], ["r2", "RECV", 25], ["r3", "RECV", 40], ["s1", "SEND", -100],
    ]);
  } finally {
    adapter._test.setWallet(null);
  }
});

test("activity renders in sats with a local equivalent, never BTC decimals", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  const at = page.indexOf("function renderActivity()");
  const seg = page.slice(at, page.indexOf("function renderRecent()", at));
  assert.match(seg, /fmtActAmt\(Math\.abs\(signedAmt\)\)/, "collapsed and detail amounts in sats");
  assert.match(seg, /fmtActAmt\(fee\)/, "fee row in sats");
  assert.doesNotMatch(seg, /fmtAmt\(Math\.abs\(signedAmt\)\)|fmtAmt\(fee\)/, "activity amounts ignore the BTC unit toggle");
  const topBlock = seg.slice(seg.indexOf('var amt = document.createElement("span")'), seg.indexOf("top.appendChild(kind)"));
  assert.doesNotMatch(topBlock, /data-equiv-sat/, "collapsed row stays sats and date/time only; the equivalent lives in the details");
});

test("collapsed activity sign comes from the kind, so unsigned sends never read as received", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  const at = page.indexOf("function renderActivity()");
  const seg = page.slice(at, page.indexOf("function renderRecent()", at));
  assert.match(seg, /\/SEND\|SENT\|EXIT\|WITHDRAW\|OUTGOING\/\.test\(kindRaw\) \? -Math\.abs\(amtVal\) : Math\.abs\(amtVal\)/, "sends and exits carry -, receives and deposits carry +");
  assert.doesNotMatch(seg, /signedAmt = amtVal !== 0/, "the stored sign no longer decides alone");
});

test("settings controls share one shape and PIN expands in place", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(page, /#screen-settings \.field input, #screen-settings \.field select \{ width: 100%; min-height: 52px;/, "settings inputs take the same 52px shape as the buttons");
  assert.match(page, /#screen-settings \.set-action \{ min-height: 52px;/, "settings buttons are 52px");
  assert.match(page, /#screen-settings \.row-btns \.mini-btn \{ flex: 1; min-height: 52px;/, "settings action buttons fill the row at 52px");
  assert.match(page, /id="sparkPinInline"/, "PIN form lives inside settings");
  assert.match(page, /openSparkPinInline\(a\.hasPinWallet\(\) \? "change" : "set"\)/, "Set PIN expands inline in settings");
  assert.doesNotMatch(page, /sparkPinNext = "settings"/, "settings PIN no longer jumps to the spark-pin screen");
  const wordsAt = page.indexOf('id="sparkWordsBtn"');
  const listAt = page.indexOf('id="sparkWordsAgainList"');
  const lockAt = page.indexOf('id="sparkLockBtn"');
  assert.ok(wordsAt > 0 && listAt > wordsAt && lockAt > listAt, "recovery words expand right under their button");
  const statusAt = page.indexOf('id="sparkSettingsStatus"');
  assert.ok(statusAt > page.indexOf('id="sheetItemName"') && statusAt < page.indexOf('id="si-currency"'), "shared settings status sits above the rail items, under the item name");
});

test("hamburger opens the settings sheet in one click; Activity leaves the menu", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(page, /id="menuBtn" data-go="settings"/, "hamburger goes straight to settings");
  assert.match(page, /if \(name === "settings"\) \{ yeOpenMenu\(\); return; \}/, "navigating to settings opens the sheet over the current screen");
  assert.doesNotMatch(page, /id="menuDrawer"/, "no separate drawer houses the settings");
  assert.doesNotMatch(page, /<button[^>]*data-open-activity/, "no Activity button sits in the menu");
  const start = page.indexOf('id="screen-settings"');
  const sheet = page.slice(start, page.indexOf("</main>", start));
  assert.ok(sheet.indexOf('id="currencySelect"') > -1 && sheet.indexOf('id="currencySelect"') < sheet.indexOf('id="sparkPinBtn"'), "display controls come first in the one column");
  assert.ok(sheet.indexOf('data-go="questions"') > sheet.indexOf('id="sparkEmailSave"'), "Questions sits below the settings in the same column");
  assert.ok(sheet.includes('id="installBtn"') && sheet.includes('href="https://altradits.com/contact"'), "Install and Support stay at the foot of the sheet");
  assert.match(page, /#screen-settings\.open \{ transform: translate\(-50%, 0\)/, "sheet opens over the dashboard");
});

test("settings rail starts icon-only and reveals one named control at a time", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(page, /id="sheetRail"/, "icon rail sits left of the settings column");
  assert.match(page, /id="sheetItemName"[^>]*hidden/, "no setting name shows before an icon is tapped");
  assert.match(page, /id="si-currency" hidden/, "controls start collapsed behind their icons");
  assert.match(page, /function buildSheetRail\(\)/, "rail builds from the item table");
  assert.match(page, /function selectSheetItem\(key, force\)/, "tapping an icon selects its one control");
  assert.match(page, /selectSheetItem\("words", true\)/, "setup words step opens the sheet on its item");
  assert.match(page, /selectSheetItem\("ln", true\)/, "setup name step opens the sheet on its item");
  assert.match(page, /language: "Language"/, "language item carries a name for the reveal");
  for (const id of ["si-wallet", "si-language", "si-units", "si-text", "si-theme", "si-eye", "si-pin", "si-words", "si-lock", "si-forget", "si-ln", "si-email", "si-collect", "si-forgetwave", "si-questions", "si-install", "si-support"])
    assert.match(page, new RegExp(`id="${id}" hidden`), `rail item #${id} starts collapsed`);
});

test("both sheets share one glass recipe in each theme; controls stay solid on it", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(page, /--glass: rgba\(27, 20, 36, 0\.72\)/, "dark glass token");
  assert.match(page, /--glass: rgba\(255, 250, 242, 0\.78\)/, "light glass token");
  assert.match(page, /#screen-settings \{[^}]*background: var\(--glass\); -webkit-backdrop-filter: blur\(16px\) saturate\(1\.5\); backdrop-filter: blur\(16px\) saturate\(1\.5\); border: 1px solid var\(--glass-line\)/, "settings sheet is glass with the activity blur");
  assert.match(page, /\.home-activity \{[^}]*background: var\(--glass\)/, "activity sheet uses the same glass token");
  assert.match(page, /\.menu-scrim \{[^}]*background: rgba\(0, 0, 0, 0\.42\)/, "scrim softened so the dashboard reads through the glass");
  assert.match(page, /\.spark-words li \{[^}]*background: var\(--field\)/, "word chips stay solid on glass in both themes");
});

test("settings sheet drags closed, traps focus, and glass falls back solid", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(page, /id="settingsHandle"/, "grab pill is the drag handle");
  assert.match(page, /yeSheet\.style\.transform = "translate\(-50%, "/, "drag moves the sheet with its centering kept");
  assert.match(page, /if \(dy > 90\) window\.yeCloseMenu\(\);/, "past the activity threshold the sheet closes, under it snaps back");
  assert.match(page, /--glass-solid: rgba\(27, 20, 36, 0\.94\)/, "solid dark glass fallback token");
  assert.match(page, /@supports not \(\(backdrop-filter: blur\(1px\)\)/, "no backdrop-filter means solid glass");
  assert.match(page, /@media \(prefers-reduced-transparency: reduce\)/, "reduced transparency means solid glass");
  assert.match(page, /e\.key !== "Tab" \|\| !yeSheet/, "Tab is trapped while the sheet is open");
  assert.match(page, /yeReturnFocus\.focus\(\{ preventScroll: true \}\)/, "closing returns focus to the opener");
  assert.match(page, /ArrowDown/, "arrow keys move between rail icons");
});

test("real normalized Spark transfers show their sats, direction and time", async () => {
  adapter._test.setWallet({
    getTransfers: async () => ({ transfers: [
      { id: "01a29db6-f283-756f-bff0-6e893a7ef9ec", totalValue: 17, valueReceivedByWallet: 17, valueSentByWallet: 0, transferDirection: "INCOMING", type: "PREIMAGE_SWAP", status: "COMPLETED", createdTime: new Date("2026-12-22T15:24:46.000Z"), userRequest: { __typename: "LightningReceiveRequest", createdAt: "2026-12-22T15:24:46.000Z", invoice: { amountSats: 17 } } },
      { id: "01a29cdd-55c7-7266-be3b-f5029bbb2ef6", totalValue: 1, valueReceivedByWallet: 1, valueSentByWallet: 0, transferDirection: "INCOMING", type: "TRANSFER", status: "COMPLETED", createdTime: new Date("2026-12-22T11:27:16.000Z") },
      { id: "out1", totalValue: 100, valueReceivedByWallet: 0, valueSentByWallet: 100, transferDirection: "OUTGOING", type: "TRANSFER", status: "COMPLETED", createdTime: new Date("2026-12-22T12:00:00.000Z") },
      { id: "inv1", transferDirection: "INCOMING", userRequest: { __typename: "LightningReceiveRequest", createdAt: "2026-12-22T10:00:00Z", invoice: { amountSats: 40 } } },
    ] }),
  });
  try {
    const items = await adapter.activityItems();
    assert.deepEqual(items.map((i) => [i.id, i.kind, i.amount_sat]), [
      ["01a29db6-f283-756f-bff0-6e893a7ef9ec", "RECV", 17],
      ["01a29cdd-55c7-7266-be3b-f5029bbb2ef6", "RECV", 1],
      ["out1", "SEND", -100],
      ["inv1", "RECV", 40],
    ]);
    assert.equal(items[0].created_at_unix, Math.floor(Date.parse("2026-12-22T15:24:46Z") / 1000), "createdTime Date parses to the real second");
    assert.equal(items[1].created_at_unix, Math.floor(Date.parse("2026-12-22T11:27:16Z") / 1000));
  } finally {
    adapter._test.setWallet(null);
  }
});

test("sheet X sits on the pill row, pill centered, sheet lowered below the address", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  const grabAt = page.indexOf('id="settingsHandle"');
  const closeAt = page.indexOf('id="menuClose"');
  const nameAt = page.indexOf('id="sheetItemName"');
  assert.ok(grabAt > 0 && closeAt > grabAt && nameAt > closeAt, "settings X shares the grab row at the sheet top");
  const pillAt = page.indexOf('class="grab-pill"');
  assert.ok(pillAt > grabAt && pillAt < closeAt, "settings pill renders beside its X on the grab row");
  assert.match(page, /#screen-settings \.sheet-grab \{ position: relative; display: flex; align-items: center; justify-content: center;/, "grab pill centered with X pinned right");
  assert.match(page, /max-height: 55dvh;/, "settings sheet sits lower so balance and address stay visible above it");
  const actRefAt = page.indexOf('id="activityRefresh"');
  const actExpAt = page.indexOf('id="activityExport"');
  const actCloseAt = page.indexOf('id="activityClose"');
  const actHeadAt = page.indexOf('class="activity-head"');
  assert.ok(actHeadAt > 0 && actRefAt > actHeadAt && actExpAt > actRefAt && actCloseAt > actExpAt, "activity X sits on the header row after Refresh and Export, no drag handle");
  assert.match(page, /\.activity-head \{ display: flex; align-items: center; justify-content: space-between;/, "activity header controls share one row");
  assert.match(page, /e\.target\.closest\("button"\)/, "drag never starts from the X button, so its click always lands");
});

test("home footer groups pop the sheets; Enter drops the keyboard and acts", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  for (const id of ["footHome", "footActivity", "footDisplay", "footSecurity", "footAddress"])
    assert.match(page, new RegExp(`class="foot-btn" id="${id}"`), `footer group #${id} is an icon button`);
  assert.ok(page.indexOf('id="footActivity"') < page.indexOf('class="foot-dot" id="activityCount"') && page.indexOf('id="activityCount"') < page.indexOf('id="footDisplay"'), "activity count badge rides the footer icon");
  assert.match(page, /class="activity-toggle-wrap" hidden/, "in-flow Activity toggle retired into the footer");
  assert.match(page, /#menuBtn \{ display: none; \}/, "hamburger retired; footer groups replace its job");
  assert.match(page, /footOpenSettings\("display", "currency", null\)/, "Display group reveals Currency");
  assert.match(page, /footOpenSettings\("security", "pin", "forgetwave"\)/, "Security group reveals PIN, falling back to Wavelength forget");
  assert.match(page, /footOpenSettings\("address", "ln", null\)/, "Address group reveals Lightning address");
  assert.match(page, /sparkLnName: "sparkLnClaim"/, "Enter in the name field claims");
  assert.match(page, /sparkEmailPass2: "sparkEmailSave"/, "Enter in the repeat password saves the backup");
  assert.match(page, /e\.target\.blur\(\)/, "Enter dismisses the keyboard immediately");
});

test("footer sticks active, groups partition settings, activity badge clears on open", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.match(page, /function setFootActive\(key\)/, "one helper owns the sticky footer state");
  assert.match(page, /\.home-footer \{[^}]*z-index: 85;/, "footer stays visible and tappable above open sheets");
  assert.match(page, /\.foot-btn\.active \{/, "active footer group keeps its highlight");
  assert.match(page, /currency: "display", language: "display", units: "display", text: "display", theme: "display", eye: "display"/, "Display owns only display settings");
  assert.match(page, /wallet: "security", pin: "security", words: "security", email: "security", lock: "security", forget: "security", collect: "security", forgetwave: "security"/, "Security owns only wallet-access settings");
  assert.match(page, /ln: "address"/, "Address owns only the Lightning address setting");
  assert.match(page, /item\.group !== sheetGroup/, "rail hides settings outside the tapped group");
  assert.match(page, /activitySeenIds/, "seen activity entries are remembered this session");
  assert.match(page, /actOpen0/, "rendering while Activity is open marks entries seen");
  assert.match(page, /unseen0 \? /, "badge counts only unseen entries");
});

test("footer groups show only their own controls with no repeated or unnecessary items", () => {
  const page = readFileSync(new URL("../selfcustody/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(page, /class="menu-foot"|Built for a small private circle/, "private-circle footer note and links removed from settings sheets");
  assert.match(page, /!!\(sheetGroup && item\.group !== sheetGroup\)/, "ungrouped items never repeat inside grouped footer sheets");
  assert.doesNotMatch(page, /sheetGroup && item\.group && item\.group !== sheetGroup/, "no null-group leak repeats questions/install/support across every group");
  assert.match(page, /rail\.hidden = !!\(sheetGroup && vis <= 1\)/, "single-item groups hide the redundant 1-icon rail");
  assert.match(page, /#screen-settings\[data-group\] \.sheet-head \{ display: none; \}/, "redundant Settings heading hides when a footer group is open");
  assert.match(page, /#screen-settings \.sheet-item \.settings-h, #screen-settings \.sheet-item \.settings-h-row, #screen-settings \.sheet-item \.settings-row > \.row-icon, #screen-settings \.sheet-item \.settings-row > \.icon-glyph \{ display: none; \}/, "redundant in-item headings and duplicate row icons stay hidden");
  assert.match(page, /function syncFooterGroups\(\)/, "empty footer groups hide in modes that have no items for them");
  assert.doesNotMatch(page, /if \(!anyGroup\) \{ sheetGroup = null;/, "tapping an empty group never dumps other groups into the rail");
  assert.match(page, /sheetGroup === group\) \{ window\.yeCloseMenu\(\); return; \}/, "tapping an already-open footer group toggles its sheet closed");
  const emailAt = page.indexOf('{ key: "email"');
  const forgetAt = page.indexOf('{ key: "forget"');
  assert.ok(emailAt > 0 && forgetAt > emailAt, "Email backup sits above danger Forget wallet in the Security rail");
  const groupsMatch = page.match(/var SHEET_ITEM_GROUPS = \{([^}]+)\};/);
  assert.ok(groupsMatch, "SHEET_ITEM_GROUPS table exists");
  const pairs = [...groupsMatch[1].matchAll(/(\w+):\s*"(\w+)"/g)];
  const seen = new Set();
  for (const [, k] of pairs) {
    assert.ok(!seen.has(k), `setting ${k} belongs to at most one footer group`);
    seen.add(k);
  }
});

test("receive status mapper reads SDK receive-request shapes", () => {
  assert.equal(_test.receiveStatusFrom({ status: "COMPLETED" }), "paid");
  assert.equal(_test.receiveStatusFrom({ status: "LIGHTNING_RECEIVE_REQUEST_STATUS_COMPLETED" }), "paid");
  assert.equal(_test.receiveStatusFrom({ receiveRequest: { status: "FAILED" } }), "failed");
  assert.equal(_test.receiveStatusFrom({ status: "EXPIRED" }), "failed");
  assert.equal(_test.receiveStatusFrom({ status: "CREATED" }), "pending");
  assert.equal(_test.receiveStatusFrom(null), "unknown");
  assert.equal(_test.receiveStatusFrom({}), "unknown");
});

// The recovery loop: every way back into a locked Ye₿ente wallet, end to end,
// plus the whitepaper invariants (no plaintext secrets stored; every recovery
// leaves a hold, a sign-out, and an audit event).
// Run: node --test test/yebente-recovery-loop.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-recloop-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "SMTP_HOST", "RESEND_API_KEY", "EMAIL_TRANSPORT"]) delete process.env[k];
Object.assign(process.env, { YEBENTE_WALLETS: "on", SITE_URL: "https://loop.test", ADMIN_TOKEN: "loop-admin-token-long-and-random-32bytes-ok" });

const store = await import("../lib/store.js");
const email = await import("../lib/email.js");
const yw = await import("../lib/ywallet.js");
const api = await import("../api/yebente.js");
const admin = await import("../api/admin.js");
const mailed = [];
email.setMailer({ sendMail: async (m) => { mailed.push(m); } });
let n = 0;
const call = (method, p, body) => api[method](new Request(`https://loop.test/api/yebente/${p}`, {
  method, headers: { "Content-Type": "application/json", "x-forwarded-for": `9.9.${(n >> 8) % 200}.${(n += 7) % 200}` },
  body: body ? JSON.stringify(body) : undefined,
}));
const fixedCall = (method, p, body) => api[method](new Request(`https://loop.test/api/yebente/${p}`, {
  method, headers: { "Content-Type": "application/json", "x-forwarded-for": "9.8.8.8" },
  body: body ? JSON.stringify(body) : undefined,
}));
const act = async (body) => {
  const r = await admin.POST(new Request("https://loop.test/api/admin", { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer loop-admin-token-long-and-random-32bytes-ok" },
    body: JSON.stringify(body) }));
  return { status: r.status, ...(await r.json()) };
};
const device = () => crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ type: "spki", format: "der" }).toString("base64url");
const waitFor = async (fn, ms = 3000) => {
  const t = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
};
const PINS = ["731842", "590317", "846205", "203958", "618470", "947362", "385916", "472059", "160384", "829541", "274916", "503827"];
let p = 0;
const freshPin = () => PINS[p++ % PINS.length];
async function confirmedWallet(handle, pin, addr) {
  const r = await (await call("POST", "wallet/create", { pin, handle, email: addr, device: device() })).json();
  assert.equal(r.success, true, `create ${handle}`);
  const m = await waitFor(() => mailed.find((x) => x.to === addr && x.subject === "Confirm your Ye₿ente email"));
  assert.ok(m, `confirm mail to ${addr}`);
  const t = m.text.match(/https?:\/\/\S+/)[0].match(/[?&]t=([\w-]+)/)[1];
  const ok = await api.POST(new Request("https://loop.test/api/yebente/wallet/email-confirm",
    { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `t=${t}` }));
  assert.equal(ok.status, 200, `confirm ${handle}`);
  return r.wallet;
}

test("words path: opens, rotates the PIN, signs out, holds 24 hours", async () => {
  const r = await (await call("POST", "wallet/create", { pin: "482910", handle: "loopwords", device: device() })).json();
  assert.equal(r.success, true);
  const before = (await store.getJSON(`yw:${r.wallet.id}`)).pin;
  const done = await (await call("POST", "wallet/restore", { recovery: r.recovery, pin: freshPin(), device: device() })).json();
  assert.equal(done.success, true);
  const w = await store.getJSON(`yw:${r.wallet.id}`);
  assert.notEqual(w.pin, before, "PIN rotated");
  assert.ok((w.pinHistory || []).some((x) => JSON.stringify(x) === JSON.stringify(before)), "old PIN remembered");
  assert.equal(w.devices.length, 1, "one phone signed in");
  assert.ok(Date.parse(w.holdUntil) > Date.now(), "24 h hold set");
  assert.ok((w.log || []).some((e) => e.kind === "recovered"), "audit event kept");
});

test("email path: the link works once, then dies", async () => {
  const addr = "loop-a@shop.co";
  const w = await confirmedWallet("loopmail", "604391", addr);
  await (await call("POST", "wallet/recover-email", { email: addr })).json();
  const m = await waitFor(() => mailed.find((x) => x.to === addr && x.subject === "Recover your Ye₿ente wallet"));
  assert.ok(m, "recovery mail sent");
  const token = m.text.match(/#recover=([\w-]+)/)[1];
  const done = await (await call("POST", "wallet/recover-email/finish", { token, pin: freshPin(), device: device() })).json();
  assert.equal(done.success, true);
  const again = await call("POST", "wallet/recover-email/finish", { token, pin: freshPin(), device: device() });
  assert.equal(again.status, 410, "one use only");
  const after = await store.getJSON(`yw:${w.id}`);
  assert.ok(Date.parse(after.holdUntil) > Date.now(), "hold set");
});

test("login code path: a new phone, no reset, no hold", async () => {
  const addr = "loop-b@shop.co";
  const w = await confirmedWallet("looplogin", "284731", addr);
  await (await call("POST", "wallet/login/start", { email: addr })).json();
  const m = await waitFor(() => mailed.find((x) => x.to === addr && x.subject === "Your Ye₿ente login code"));
  assert.ok(m, "login code sent");
  const code = m.text.match(/(\d{8})/)[1];
  const done = await (await call("POST", "wallet/login/finish", { email: addr, code, pin: "284731", device: device() })).json();
  assert.equal(done.success, true);
  const after = await store.getJSON(`yw:${w.id}`);
  assert.ok(!after.holdUntil, "login is not a recovery: no hold");
  assert.equal(after.devices.length, 2, "both phones stay signed in");
});

test("assisted path: file, approve, finish, details purged", async () => {
  const r = await (await call("POST", "wallet/create", { pin: "112305", handle: "loopcase", device: device() })).json();
  assert.equal(r.success, true);
  const filed = await (await call("POST", "wallet/recovery-case",
    { handle: "loopcase", contactKind: "phone", contact: "+254700111222", phones: "0712345678", lastTx: "sent 5000 last week", balanceGuess: "0" })).json();
  assert.deepEqual(filed, { success: true, message: "Received. Support will reach out on the contact you gave." });
  const listed = await act({ action: "yw_case_list" });
  assert.equal(listed.status, 200);
  const kase = listed.cases.find((c) => c.handle === "loopcase" && c.status === "open");
  assert.ok(kase, "case visible to support");
  const side = await act({ action: "yw_case_wallet", caseId: kase.id });
  assert.equal(side.status, 200);
  assert.equal(side.wallet.handle, "loopcase", "case matched to its wallet");
  assert.ok(Array.isArray(side.wallet.phones) && Array.isArray(side.wallet.recent), "ledger summary attached");
  const approved = await act({ action: "yw_case_approve", caseId: kase.id, walletId: r.wallet.id });
  assert.equal(approved.status, 200);
  assert.match(approved.code, /^\d{8}$/, "one-time code returned once");
  const stored = await store.getJSON(`ywacode:${yw._internal.sha(approved.code)}`);
  assert.ok(stored && !JSON.stringify(stored).includes(approved.code), "code stored as hash only");
  const before = (await store.getJSON(`yw:${r.wallet.id}`)).pin;
  const done = await (await call("POST", "wallet/recovery-case/finish", { code: approved.code, pin: freshPin(), device: device() })).json();
  assert.equal(done.success, true);
  const again = await call("POST", "wallet/recovery-case/finish", { code: approved.code, pin: freshPin(), device: device() });
  assert.equal(again.status, 400, "code works once");
  const w = await store.getJSON(`yw:${r.wallet.id}`);
  assert.notEqual(w.pin, before, "PIN rotated");
  assert.equal(w.devices.length, 1, "other phones signed out");
  assert.ok(Date.parse(w.holdUntil) > Date.now(), "hold set");
  assert.ok((w.log || []).some((e) => e.kind === "recovered"), "audit event kept");
  const closed = await store.getJSON(`ywac:${kase.id}`);
  assert.equal(closed.status, "completed");
  assert.equal(closed.contact, "", "contact purged");
  assert.deepEqual(closed.phones, [], "phones purged");
  assert.equal(closed.lastTx, "", "remembered payments purged");
});

test("deny path: a denied case finishes nothing and forgets the details", async () => {
  const r = await (await call("POST", "wallet/create", { pin: "445106", handle: "loopdeny", device: device() })).json();
  assert.equal(r.success, true);
  await (await call("POST", "wallet/recovery-case",
    { handle: "loopdeny", contactKind: "email", contact: "stranger@x.co", phones: "", lastTx: "not mine", balanceGuess: "5" })).json();
  const listed = await act({ action: "yw_case_list" });
  const kase = listed.cases.find((c) => c.handle === "loopdeny" && c.status === "open");
  assert.ok(kase, "case filed");
  const denied = await act({ action: "yw_case_deny", caseId: kase.id, note: "details do not match" });
  assert.equal(denied.status, 200);
  const fin = await call("POST", "wallet/recovery-case/finish", { code: "12345678", pin: freshPin(), device: device() });
  assert.equal(fin.status, 400, "no code, no finish");
  const closed = await store.getJSON(`ywac:${kase.id}`);
  assert.equal(closed.status, "denied");
  assert.equal(closed.contact, "", "contact purged on deny");
});

test("unknown handles file the same reply, and filing is capped", async () => {
  const ghost = await (await call("POST", "wallet/recovery-case",
    { handle: "nobodyhere", contactKind: "email", contact: "ghost@x.co", phones: "", lastTx: "nothing", balanceGuess: "1" })).json();
  assert.equal(ghost.success, true, "no handle enumeration");
  for (let i = 0; i < 3; i += 1) {
    const r = await fixedCall("POST", "wallet/recovery-case",
      { handle: "loopcap", contactKind: "email", contact: `c${i}@x.co`, phones: "", lastTx: "x", balanceGuess: "1" });
    assert.equal(r.status, 200, `filing ${i + 1} accepted`);
  }
  const capped = await fixedCall("POST", "wallet/recovery-case",
    { handle: "loopcap", contactKind: "email", contact: "c9@x.co", phones: "", lastTx: "x", balanceGuess: "1" });
  assert.equal(capped.status, 429, "fourth filing for one handle refused");
});

test("whitepaper invariants: no plaintext secrets stored, every recovery audited", async () => {
  const wallets = await store.listIds("ywallets", 100);
  assert.ok(wallets.length >= 4, "wallets from the loop above exist");
  for (const id of wallets) {
    const w = await store.getJSON(`yw:${id}`);
    const raw = JSON.stringify(w);
    for (const pin of PINS) assert.ok(!raw.includes(`"${pin}"`), `PIN ${pin} never stored plain for ${id}`);
    assert.match(w.recovery, /^[0-9a-f]{64}$/, `recovery kept as hash only for ${id}`);
    assert.equal(typeof w.pin, "object", `PIN kept as salted hash for ${id}`);
  }
  const cases = await store.getMany("ywac", await store.listIds("ywacases", 100));
  for (const c of cases.filter((x) => x.status !== "open")) {
    assert.equal(c.contact, "", `decided case ${c.id} keeps no contact`);
    assert.deepEqual(c.phones, [], `decided case ${c.id} keeps no phones`);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-embackup-"));
process.chdir(dir); // lib/store.js (the mail log) writes under the cwd
process.env.EMAIL_BACKUP_FILE = path.join(dir, "backups.json");
process.env.SITE_URL = "https://altradits.test";
for (const k of ["SMTP_HOST", "RESEND_API_KEY", "EMAIL_TRANSPORT"]) delete process.env[k];

const emb = await import("../lib/email-backup.mjs");
const email = await import("../lib/email.js");
const mailed = [];
email.setMailer({ sendMail: async (m) => { mailed.push(m); } });

const blob = (cipher) => ({ salt: "c2FsdA==", iv: "aXY=", cipher });
const VER = "0123456789abcdef".repeat(4);

function mockReq(method, bodyText) {
  const req = Readable.from(bodyText ? [Buffer.from(bodyText)] : []);
  req.method = method;
  req.socket = { remoteAddress: "127.0.0.1" };
  return req;
}
function mockRes() {
  return {
    status: 0, body: "", headers: {},
    writeHead(status, headers) { this.status = status; this.headers = headers || {}; },
    end(chunk) { this.body = chunk ? String(chunk) : ""; },
  };
}
const call = async (method, pathname, body) => {
  const res = mockRes();
  await emb.handleEmailBackup(mockReq(method, body ? JSON.stringify(body) : ""), res, new URL(`https://altradits.test${pathname}`));
  return res;
};

test("email and blob validation", () => {
  assert.equal(emb.validEmail("  A@Example.COM "), "a@example.com");
  assert.equal(emb.validEmail("not-an-email"), null);
  assert.equal(emb.validEmail("a@b"), null);
  assert.throws(() => emb.storeBackup("nope", blob("Y2lwaGVy"), VER), (e) => e.status === 400);
  assert.throws(() => emb.storeBackup("a@example.com", { salt: "", iv: "aXY=", cipher: "Y2lwaGVy" }, VER), (e) => e.status === 400);
  assert.throws(() => emb.fetchBackup("missing@example.com"), (e) => e.status === 404);
});

test("a new backup stays pending until its email is confirmed", () => {
  const r = emb.storeBackup("pending@example.com", blob("Y2lwaGVy"), VER);
  assert.equal(r.pending, true);
  assert.ok(r.token);
  assert.throws(() => emb.fetchBackup("pending@example.com"), (e) => e.status === 403);
  assert.equal(emb.confirmBackupToken("wrong-token-that-is-long-enough"), false);
  assert.equal(emb.confirmBackupToken(r.token), true);
  assert.equal(emb.confirmBackupToken(r.token), false);
  assert.equal(emb.fetchBackup("pending@example.com").cipher, "Y2lwaGVy");
});

test("overwrites need the same verifier; confirmed saves stay confirmed", () => {
  const other = "fedcba9876543210".repeat(4);
  assert.throws(() => emb.storeBackup("pending@example.com", blob("b3RoZXI="), other), (e) => e.status === 409);
  const r = emb.storeBackup("pending@example.com", blob("bmV3Y2lwaGVy"), VER);
  assert.equal(r.pending, false);
  assert.equal(emb.fetchBackup("pending@example.com").cipher, "bmV3Y2lwaGVy");
});

test("re-saving a pending backup rotates the confirmation token", () => {
  const a = emb.storeBackup("rotate@example.com", blob("Y2lwaGVyMQ=="), VER);
  const b = emb.storeBackup("rotate@example.com", blob("Y2lwaGVyMg=="), VER);
  assert.equal(b.pending, true);
  assert.notEqual(a.token, b.token);
  assert.equal(emb.confirmBackupToken(a.token), false);
  assert.equal(emb.confirmBackupToken(b.token), true);
});

test("an expired confirmation token does not confirm", () => {
  const r = emb.storeBackup("expired@example.com", blob("Y2lwaGVy"), VER);
  const file = path.join(dir, "backups.json");
  const store = JSON.parse(fs.readFileSync(file, "utf8"));
  store.backups["expired@example.com"].pendingExpiresAt = new Date(Date.now() - 1000).toISOString();
  fs.writeFileSync(file, JSON.stringify(store));
  assert.equal(emb.confirmBackupToken(r.token), false);
  assert.throws(() => emb.fetchBackup("expired@example.com"), (e) => e.status === 403);
});

test("store file is owner-only", () => {
  const mode = fs.statSync(path.join(dir, "backups.json")).mode & 0o777;
  assert.equal(mode, 0o600);
});

test("store route emails the confirmation link; GET shows a button, POST confirms", async () => {
  mailed.length = 0;
  const res = await call("POST", "/api/email-backup/store", { email: "route@example.com", ...blob("Y2lwaGVy"), verifier: VER });
  assert.equal(res.status, 200);
  const data = JSON.parse(res.body);
  assert.equal(data.pending, true);
  assert.equal(data.emailed, true);
  assert.equal(data.token, undefined);
  const m = mailed.find((x) => x.to === "route@example.com");
  assert.ok(m);
  const t = m.text.match(/[?&]t=([\w-]+)/)[1];
  const getRes = await call("GET", `/api/email-backup/confirm?t=${t}`);
  assert.equal(getRes.status, 200);
  assert.throws(() => emb.fetchBackup("route@example.com"), (e) => e.status === 403);
  const postRes = mockRes();
  await emb.handleEmailBackup(mockReq("POST", `t=${t}`), postRes, new URL("https://altradits.test/api/email-backup/confirm"));
  assert.equal(postRes.status, 200);
  assert.equal(emb.fetchBackup("route@example.com").cipher, "Y2lwaGVy");
});

test("status and resend revive an expired confirmation (locked-out recovery)", () => {
  assert.deepEqual(emb.backupStatus("ghost@example.com"), { state: "none" });
  const r = emb.storeBackup("stale@example.com", blob("Y2lwaGVy"), VER);
  assert.equal(r.pending, true);
  assert.throws(() => emb.fetchBackup("stale@example.com"), (e) => e.code === "unconfirmed");
  // Expire the pending link on disk, as the 48 hours passing would.
  const file = JSON.parse(fs.readFileSync(process.env.EMAIL_BACKUP_FILE, "utf8"));
  file.backups["stale@example.com"].pendingExpiresAt = new Date(Date.now() - 1000).toISOString();
  fs.writeFileSync(process.env.EMAIL_BACKUP_FILE, JSON.stringify(file));
  const st = emb.backupStatus("stale@example.com");
  assert.equal(st.state, "pending");
  assert.equal(st.expired, true);
  assert.throws(() => emb.fetchBackup("stale@example.com"), (e) => e.code === "unconfirmed_expired");
  const again = emb.resendConfirmation("stale@example.com");
  assert.equal(again.state, "pending");
  assert.ok(again.token);
  assert.equal(emb.confirmBackupToken(r.token), false); // rotated out
  assert.equal(emb.confirmBackupToken(again.token), true);
  assert.equal(emb.backupStatus("stale@example.com").state, "confirmed");
  assert.deepEqual(emb.resendConfirmation("stale@example.com"), { state: "confirmed" });
  assert.deepEqual(emb.resendConfirmation("ghost@example.com"), { state: "none" });
});

test("status and resend routes answer and mail a fresh link", async () => {
  let res = await call("POST", "/api/email-backup/status", { email: "stale@example.com" });
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).state, "confirmed");
  const stored = emb.storeBackup("resend-route@example.com", blob("Y2lwaGVy"), VER);
  assert.equal(stored.pending, true);
  const sentAfterStore = mailed.length;
  res = await call("POST", "/api/email-backup/resend", { email: "resend-route@example.com" });
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.body), { state: "pending", emailed: true });
  assert.equal(mailed.length, sentAfterStore + 1);
});

// POST /api/report: the page's script lock blocked something that wasn't ours.
// Browsers report it; extensions are ignored; floods are answered but not stored.
// Run: node --test test/report.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-report-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR"]) delete process.env[k];

const { POST } = await import("../api/report.js");
const { listIds, peek } = await import("../lib/store.js");

const post = (body, ip) => POST(new Request("https://altradits.test/api/report", {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
  body: JSON.stringify(body),
}));
const events = () => listIds("secw:events", 10000);

test("a genuine report is stored and answered 202", async () => {
  const before = (await events()).length;
  const r = await post({ page: "/ktown", directive: "script-src", blocked: "https://evil.example/x.js" }, "9.9.9.11");
  assert.equal(r.status, 202);
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal((await events()).length, before + 1, "one security event stored");
});

test("browser extensions and off-site pages are answered but never stored", async () => {
  const before = (await events()).length;
  for (const body of [
    { page: "/ktown", directive: "script-src", blocked: "chrome-extension://abc/x.js" },
    { page: "/wallet-guide", directive: "script-src", blocked: "moz-extension://abc/x.js" },
    { page: "/yebente", directive: "script-src", blocked: "safari-web-extension://abc/x.js" },
    { page: "https://evil.example/phish", directive: "script-src", blocked: "https://evil.example/x.js" },
    { page: "", directive: "script-src", blocked: "https://evil.example/x.js" },
  ]) {
    const r = await post(body, "9.9.9.12");
    assert.equal(r.status, 202, "same answer either way, so it can't be probed");
    assert.deepEqual(await r.json(), { ok: true });
  }
  assert.equal((await events()).length, before, "nothing stored");
});

test("one connection can store 20 reports an hour; the rest are answered, not stored", async () => {
  const before = (await events()).length;
  for (let i = 0; i < 25; i++) {
    const r = await post({ page: `/flood-ip-${i}`, directive: "script-src", blocked: "https://evil.example/x.js" }, "9.9.9.13");
    assert.equal(r.status, 202);
  }
  assert.equal((await events()).length, before + 20, "first 20 stored, last 5 dropped");
});

test("the whole site can store 300 reports an hour; the rest are answered, not stored", async () => {
  // Every POST that passes the per-connection cap spends hourly budget, even
  // the filtered ones above, so read what this hour already spent first.
  const used = await peek(`rl:report:all:${new Date().toISOString().slice(0, 13)}`);
  const before = (await events()).length;
  for (let i = 0; i < 310; i++) {
    const r = await post({ page: `/flood-all-${i}`, directive: "script-src", blocked: "https://evil.example/x.js" }, `8.8.${(i >> 8) & 255}.${i & 255}`);
    assert.equal(r.status, 202);
  }
  assert.equal((await events()).length, before + (300 - used), "cap holds across connections");
});

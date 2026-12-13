// Admin wallet-claim queue (#746): the separate billing module's API contract.
// The view lists open claims plus a dues overview; confirm and reject need the
// admin token, and reject needs a reason. Only the admin token sees any of it.
// Run: node --test test/admin-claims.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-admin-claims-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "KTOWN", "ART", "ART_FEE_KES", "ART_MAX_MERCHANTS", "ADMIN_TOKEN"]) delete process.env[k];
Object.assign(process.env, { ART: "on", ART_FEE_KES: "200", SITE_URL: "https://altradits.test", ART_MAX_MERCHANTS: "1000", ADMIN_TOKEN: "claims-test-admin-token" });

const ab = await import("../lib/artbilling.js");
const store = await import("../lib/store.js");
const admin = await import("../api/admin.js");

const monthAgo = (n) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)).toISOString().slice(0, 7);
};
async function seedStudio(id, shop = "Ayo") {
  await store.setJSON(`kt:${id}`, { id, phone: `2547${id.slice(-8)}`, shop, face: "studio" });
  await store.pushId("ktowns", id);
}
async function seedSale(id, i, ym) {
  await store.setJSON(`kte:c${id}${i}`, { id: `c${id}${i}`, merchantId: id, status: "completed", kesReceived: 10000, feeKes: 100, confirmedAt: `${ym}-15T10:00:00Z`, at: `${ym}-15T10:00:00Z` });
  await store.pushId(`kt:tx:${id}`, `c${id}${i}`);
}

const TOK = process.env.ADMIN_TOKEN;
const acall = (method, p, body, token = TOK) => admin[method](new Request(`https://altradits.test/api/admin${p}`, {
  method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), "x-forwarded-for": "8.8.8.8" },
  body: body ? JSON.stringify(body) : undefined,
}));
const view = async () => (await acall("GET", "?view=artbilling")).json();
const act = async (body) => { const r = await acall("POST", "", body); return { status: r.status, ...(await r.json()) }; };

test("the queue view carries open claims plus a dues overview, newest first", async () => {
  const ym1 = monthAgo(1), ym2 = monthAgo(2);
  await seedStudio("stQ00001", "Ayo");
  await seedSale("stQ00001", 1, ym1);
  await seedSale("stQ00001", 2, ym2);
  await ab.issueDues(ym1, new Date());
  await ab.issueDues(ym2, new Date());
  await ab.openClaim("stQ00001", ym2, { hash: "f".repeat(64) });
  const v = await view();
  assert.equal(v.feeKes, 200);
  assert.ok(v.claims.some((c) => c.merchantId === "stQ00001" && c.month === ym2), "open claim queued");
  const dues = v.dues.filter((d) => d.merchantId === "stQ00001");
  assert.equal(dues.length, 2);
  assert.ok(dues[0].month > dues[1].month, "newest due first");
  assert.ok(dues.every((d) => d.shop === "Ayo"), "shop names travel with dues");
  assert.equal(dues.find((d) => d.month === ym2).claimStatus, "open");
  assert.equal(dues.find((d) => d.month === ym1).claimStatus, null);
});

test("confirm pays the due; reject needs a reason and keeps it unpaid", async () => {
  const ym = monthAgo(1);
  await seedStudio("stQ00002", "Babu");
  await seedSale("stQ00002", 1, ym);
  await ab.issueDues(ym, new Date());
  await ab.openClaim("stQ00002", ym, {});
  assert.match((await act({ action: "art_claim_reject", id: "stQ00002", month: ym })).error, /reason is needed/);
  assert.equal((await act({ action: "art_claim_reject", id: "stQ00002", month: ym, reason: "No such payment." })).ok, true);
  assert.equal((await view()).dues.find((d) => d.merchantId === "stQ00002").status, "unpaid");
  await ab.openClaim("stQ00002", ym, {});
  const yes = await act({ action: "art_claim_confirm", id: "stQ00002", month: ym });
  assert.equal(yes.ok, true);
  assert.equal(yes.due.status, "paid");
  assert.match(yes.due.receiptNo, /^ART-/);
  assert.equal((await view()).claims.some((c) => c.merchantId === "stQ00002"), false, "settled claims leave the queue");
});

test("only the admin token sees or settles the queue", async () => {
  assert.equal((await acall("GET", "?view=artbilling", null, null)).status, 401);
  assert.equal((await acall("GET", "?view=artbilling", null, "wrong")).status, 401);
  assert.equal((await acall("POST", "", { action: "art_claim_confirm", id: "x", month: "2026-01" }, "wrong")).status, 401);
});

test("the billing module stays separate and renders dues into existing targets", async () => {
  const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
  const js = fs.readFileSync(path.join(root, "assets/admin-billing.js"), "utf8");
  const html = fs.readFileSync(path.join(root, "admin.html"), "utf8");
  assert.match(js, /Recent dues/, "dues overview heading");
  assert.match(js, /DUES/, "dues state separate from claims");
  assert.match(js, /\.dues\b/, "the view's dues feed the module");
  assert.match(js, /from "\.\/admin\.js"/, "helpers come from admin.js by import");
  assert.doesNotMatch(js, /from "(?!.\/admin\.js)[^"]*"/, "nothing else is imported");
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|WebSocket/, "the shared api() is the only transport");
  assert.ok(![...js].some((ch) => ch.charCodeAt(0) === 0x2014), "no em-dashes in the module");
  const ids = new Set([...js.matchAll(/\$\("([A-Za-z]+)"\)/g)].map((m) => m[1])
    .concat([...js.matchAll(/querySelector\("#([A-Za-z]+)"\)/g)].map((m) => m[1])));
  assert.ok(ids.size > 0, "the module names its render targets");
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `admin.html already has #${id}: no monolith edit needed`);
});

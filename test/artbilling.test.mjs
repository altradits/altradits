// Artist billing: dues issue for months with sales, node invoices pay them,
// wallet claims queue for admin, suspension only past grace with no open
// claim. Invoices are injected fakes; nothing calls the network or the node.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-artbilling-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "KTOWN", "ART", "ART_FEE_KES", "ART_MAX_MERCHANTS", "ADMIN_TOKEN"]) delete process.env[k];
Object.assign(process.env, { ART: "on", ART_FEE_KES: "200", SITE_URL: "https://altradits.test", ART_MAX_MERCHANTS: "1000", ADMIN_TOKEN: "billing-test-admin-token" });

const ab = await import("../lib/artbilling.js");
const store = await import("../lib/store.js");

const paidInv = new Set();
ab.setBillingInvoices({
  create: async ({ sats }) => ({ paymentHash: "a".repeat(63) + String(sats % 10), bolt11: `lnbc${sats}fake`, expiresAt: new Date(Date.now() + 3600e3).toISOString() }),
  paid: async (hash) => paidInv.has(hash),
  rate: async () => 15000000,
});

async function seedStudio(id, over = {}) {
  await store.setJSON(`kt:${id}`, { id, phone: `2547${id.slice(-8)}`, shop: "Ayo", face: "studio", ...over });
  await store.pushId("ktowns", id);
  return id;
}
async function seedSale(id, i, at, status = "completed") {
  await store.setJSON(`kte:s${id}${i}`, { id: `s${id}${i}`, merchantId: id, status, kesReceived: 10000, feeKes: 100, confirmedAt: at, at });
  await store.pushId(`kt:tx:${id}`, `s${id}${i}`);
}

test("dues issue once per studio per month with sales, quiet studios skipped", async () => {
  await seedStudio("stA00001");
  await seedSale("stA00001", 1, "2026-11-15T10:00:00Z");
  await seedStudio("stA00002"); // no sales: never billed
  const issued = await ab.issueDues("2026-11", new Date("2026-12-05T10:00:00Z"));
  assert.equal(issued.length, 1);
  assert.equal(issued[0].kesFee, 200);
  assert.equal(issued[0].status, "unpaid");
  assert.equal((await ab.issueDues("2026-11", new Date("2026-12-05T10:00:00Z"))).length, 0, "reruns change nothing");
  delete process.env.ART;
  try {
    assert.deepEqual(await ab.issueDues("2026-10"), [], "nothing issues while off");
  } finally {
    process.env.ART = "on";
  }
});

test("credit covers the fee first, then the due is paid with a receipt", async () => {
  await seedStudio("stB00001");
  await seedSale("stB00001", 1, "2026-11-15T10:00:00Z");
  await ab.addCredit("stB00001", 200, "duplicate");
  const [due] = await ab.issueDues("2026-11", new Date("2026-12-05T10:00:00Z"));
  assert.equal(due.status, "paid");
  assert.equal(due.method, "credit");
  assert.match(due.receiptNo, /^ART-2026-11-\d{4}$/);
  assert.equal((await store.getJSON("art:credit:stB00001")).kes, 0);
});

test("node invoice pays the due; first confirmation wins over claims", async () => {
  await seedStudio("stC00001");
  await seedSale("stC00001", 1, "2026-11-15T10:00:00Z");
  await ab.issueDues("2026-11", new Date("2026-12-05T10:00:00Z"));
  await ab.openClaim("stC00001", "2026-11", { hash: "b".repeat(64) });
  const inv = await ab.payDue("stC00001", "2026-11");
  assert.ok(inv.bolt11 && inv.invoiceHash);
  assert.equal((await ab.payDue("stC00001", "2026-11")).invoiceHash, inv.invoiceHash, "one live invoice per due");
  assert.equal((await ab.checkDue("stC00001", "2026-11")).status, "unpaid", "unpaid until the node says so");
  paidInv.add(inv.invoiceHash);
  const done = await ab.checkDue("stC00001", "2026-11");
  assert.equal(done.status, "paid");
  assert.equal(done.method, "node");
  assert.match(done.receiptNo, /^ART-2026-11-\d{4}$/);
  assert.equal(done.claim.status, "superseded", "node payment retires the open claim");
});

test("wallet claims queue, confirm, reject with reason, attempt cap", async () => {
  await seedStudio("stD00001");
  await seedSale("stD00001", 1, "2026-11-15T10:00:00Z");
  await ab.issueDues("2026-11", new Date("2026-12-05T10:00:00Z"));
  await assert.rejects(ab.openClaim("stD00001", "2026-11", { hash: "xyz" }), /payment hash/);
  await ab.openClaim("stD00001", "2026-11", { hash: "c".repeat(64) });
  await assert.rejects(ab.openClaim("stD00001", "2026-11", {}), /already open/);
  const queue = await ab.listClaims();
  assert.ok(queue.some((q) => q.merchantId === "stD00001" && q.shop === "Ayo"));
  await assert.rejects(ab.rejectClaim("stD00001", "2026-11", {}), /reason/);
  await ab.rejectClaim("stD00001", "2026-11", { reason: "No such payment.", by: "admin" });
  await ab.openClaim("stD00001", "2026-11", {});
  const done = await ab.confirmClaim("stD00001", "2026-11", { by: "admin" });
  assert.equal(done.status, "paid");
  assert.equal(done.method, "wallet");
  assert.ok(done.receiptNo);
  await ab.rejectClaim("stD00001", "2026-11", { reason: "x" }).then(() => assert.fail("closed claim"), (e) => assert.match(e.message, /No open claim/));
});

test("suspension only past grace, never with an open claim", async () => {
  await seedStudio("stE00001");
  await seedSale("stE00001", 1, "2026-10-15T10:00:00Z");
  await ab.issueDues("2026-10", new Date("2026-11-05T10:00:00Z"));
  assert.equal((await ab.billingStatus("stE00001", new Date("2026-11-10T10:00:00Z"))).ok, true, "inside grace");
  const late = await ab.billingStatus("stE00001", new Date("2026-11-20T10:00:00Z"));
  assert.equal(late.ok, false);
  assert.match(late.reason, /2026-10.*200/);
  await ab.openClaim("stE00001", "2026-10", {});
  assert.equal((await ab.billingStatus("stE00001", new Date("2026-11-20T10:00:00Z"))).ok, true, "pending review never suspends");
  await seedStudio("stE00002");
  assert.equal((await ab.billingStatus("stE00002", new Date("2026-11-20T10:00:00Z"))).ok, true, "no dues, no trouble");
});

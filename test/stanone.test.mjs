// Stan 1-on-1 weekly package: priced in sats only, invoice by QR,
// confirmed against the invoice itself. Node and rate are stubbed.
// Run: node --test test/stanone.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-stan1-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "NODE_ENV"]) delete process.env[k];
Object.assign(process.env, { SITE_URL: "https://altradits.test" });

const api = await import("../api/stanone.js");
const email = await import("../lib/email.js");
const store = await import("../lib/store.js");

const outbox = [];
email.setMailer({ sendMail: async (m) => { outbox.push(m); return { accepted: [m.to] }; } });

let paid = false;
api.setStanRate(async () => 100000); // 100 units at 100k = 100,000 sats exactly
api.setStanInvoicer({
  create: async ({ sats }) => ({ provider: "stub", bolt11: `lnbc${sats}n1stub`, paymentHash: "hash-stan-1", qr: "<svg>qr</svg>", expiresAt: new Date(Date.now() + 3600e3).toISOString() }),
  paid: async () => paid,
});

const post = async (body) => {
  const r = await api.POST(new Request("https://altradits.test/api/stanone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  return { status: r.status, json: await r.json() };
};

test("package price is sats only, converted at invoice time", async () => {
  const r = await api.GET(new Request("https://altradits.test/api/stanone?price=1"));
  const j = await r.json();
  assert.equal(j.sats, 100000);
  assert.equal(j.per, "week");
  assert.equal(j.currency, "sats");
  assert.doesNotMatch(JSON.stringify(j), /\$/, "no fiat symbol anywhere in the price");
  api.setStanRate(async () => 50000);
  assert.equal(await api.weekSats(), 200000, "the sats amount follows the rate, rounded up");
  api.setStanRate(async () => 100000);
});

test("booking mints a sats invoice with QR and mails it", async () => {
  assert.equal((await post({ name: "x", email: "bad" })).status, 400);
  const r = await post({ name: "A Student", email: "a@example.com", note: "Review my PRs" });
  assert.equal(r.status, 200);
  assert.equal(r.json.sats, 100000);
  assert.equal(r.json.qr, "<svg>qr</svg>");
  assert.equal(r.json.paymentHash, "hash-stan-1");
  assert.doesNotMatch(JSON.stringify(r.json), /\$/, "no fiat symbol in the invoice reply");
  const rec = await store.getJSON("stan1:hash-stan-1");
  assert.equal(rec.status, "pending");
  assert.equal(outbox.at(-1).to, "a@example.com");
  assert.match(outbox.at(-1).text, /100,000 sats/);
});

test("only a settled invoice books the week; both sides are mailed", async () => {
  const before = await post({ paymentHash: "hash-stan-1", email: "a@example.com" });
  assert.equal(before.json.status, "pending");
  paid = true;
  const after = await post({ paymentHash: "hash-stan-1", email: "a@example.com" });
  assert.equal(after.json.status, "booked");
  assert.equal((await store.getJSON("stan1:hash-stan-1")).status, "booked");
  const mine = outbox.find((m) => m.to === "a@example.com" && /booked/.test(m.subject));
  assert.ok(mine, "buyer gets the booked mail");
  assert.match(mine.text, /100,000 sats/);
  const owner = outbox.find((m) => /Booking/.test(m.subject));
  assert.ok(owner, "Stan is alerted with the booking");
  assert.match(owner.text, /Review my PRs/);
  const again = await post({ paymentHash: "hash-stan-1", email: "a@example.com" });
  assert.equal(again.json.status, "booked", "re-confirming stays booked, no double mail");
  assert.equal(outbox.filter((m) => /Booking/.test(m.subject)).length, 1);
});

test("unknown invoice matches nothing", async () => {
  assert.equal((await post({ paymentHash: "nope", email: "a@example.com" })).status, 403);
});

test("stan page carries the package with sats-only pricing and the QR flow", () => {
  const html = fs.readFileSync(new URL("../stan.html", import.meta.url), "utf8");
  assert.ok(html.includes('id="stanForm"'));
  assert.ok(html.includes('id="stanQr"'));
  assert.ok(html.includes("/api/stanone"));
  assert.doesNotMatch(html, /\$[0-9]/, "no fiat price on the page");
  assert.match(html, /<nav class="topnav" aria-label="Main"><a href="\/ktown">Shop<\/a><a href="\/wallet-guide">Wallet<\/a><a href="\/ndalashi">Till<\/a><a class="launch" href="\/donate">Donate<\/a><\/nav>/, "canonical nav");
});

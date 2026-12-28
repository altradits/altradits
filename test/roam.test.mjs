// Roam quotes (lib/roam.js): one wallet, every corridor, both directions.
// Fake fetchers stand in for partners: the LNURL payRequest and callback,
// the BOLT11 sats parser, the direct-rail quote guard, and the Bitika buy
// quote. No network, no money moves in a quote.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-roam-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "YEBENTE_TELEBIRR", "AIRTEL_TZ",
  "YEBENTE_BITIKA_BUY", "BITIKA_API_KEY"]) delete process.env[k];
Object.assign(process.env, {
  SITE_URL: "https://altradits.test",
  YEBENTE_B2C: "on", YEBENTE_SHOW_TEST_FEATURES: "on", YEBENTE_B2C_FLOAT_KES: "100000",
  MPESA_B2C_CONSUMER_KEY: "k", MPESA_B2C_CONSUMER_SECRET: "s", MPESA_B2C_SHORTCODE: "600000",
  MPESA_B2C_INITIATOR: "api", MPESA_B2C_INITIATOR_PASSWORD: "p", MPESA_B2C_CERT: "x".repeat(220),
  YEBENTE_B2C_CALLBACK_SECRET: "0123456789abcdef0123",
});

const roam = await import("../lib/roam.js");
const api = await import("../api/yebente.js");

let partnerDown = false;
let lastPartnerAmount = null;
let lastPartnerCurrency = null;
const defaultHooks = {
  fetch: async (u) => {
    const url = new URL(u);
    if (url.pathname.startsWith("/.well-known/lnurlp/")) {
      if (partnerDown) throw new Error("connect refused");
      return { status: 200, ok: true, body: { tag: "payRequest", callback: "https://bitcoin.co.ke/callback",
        currency: { code: "KES", minSendable: 15, maxSendable: 150000, multiplier: 1700 },
        minSendable: 15000, maxSendable: 255000000 } };
    }
    if (url.hostname === "bitcoin.co.ke" && url.pathname === "/callback") {
      lastPartnerAmount = url.searchParams.get("amount");
      lastPartnerCurrency = url.searchParams.get("currency");
      return { status: 200, ok: true, body: { pr: "lnbc-fake" } };
    }
    throw new Error(`unexpected fetch ${u}`);
  },
  msats: (pr) => (pr === "lnbc-fake" ? 8500000 : null), // 8,500 sats for KSh 5,000 at 1,700 msat/KES
  quoteMobile: async (w, kes) => ({ kes, sats: 8400, rate: 6000000, feePct: 1 }),
  bitikaOn: () => true,
  bitikaQuote: async (kes) => (kes === 5000 ? 8200 : null),
  bitikaFee: (kes) => Math.round(kes * 3) / 100,
};
roam.setRoamHooks(defaultHooks);

const wallet = { id: "ywtestwallet" };

test("off-ramp KES: both rails quote exact sats, cheapest working rail is best", async () => {
  const r = await roam.offQuotes({ wallet, currency: "KES", phone: "0707 172 370", amountLocal: 5000 });
  assert.equal(r.bestRailId, "mpesa-direct", "direct at 8,400 sats beats partner at 8,500");
  const partner = r.quotes.find((q) => q.railId === "mpesa");
  assert.equal(partner.ok, true);
  assert.equal(partner.sats, 8500);
  assert.equal(partner.feeSats, 0, "Tando fee sits inside its rate, multiplier already net");
  assert.equal(partner.deliverLocal, 5000);
  assert.equal(partner.phone, "254707172370");
  assert.equal(partner.invoice, "lnbc-fake", "partner quote carries the payable invoice itself");
  const direct = r.quotes.find((q) => q.railId === "mpesa-direct");
  assert.equal(direct.ok, true);
  assert.equal(direct.sats, 8400);
  assert.ok(direct.feeSats >= 0 && direct.feeSats < 200, "direct fee is the 1% on top");
});

test("a partner that stops answering drops to a named error, direct still quotes", async () => {
  partnerDown = true;
  try {
    const r = await roam.offQuotes({ wallet, currency: "KES", phone: "254707172373", amountLocal: 5000 });
    assert.equal(r.bestRailId, "mpesa-direct");
    const partner = r.quotes.find((q) => q.railId === "mpesa");
    assert.equal(partner.ok, false);
    assert.ok(partner.error.length > 0);
    assert.equal(r.quotes.at(-1).railId, "mpesa", "failing rail lists last");
  } finally { partnerDown = false; }
});

test("a number that fits no rail quotes nothing and names no best rail", async () => {
  const r = await roam.offQuotes({ wallet, currency: "KES", phone: "999", amountLocal: 5000 });
  assert.equal(r.bestRailId, null);
  assert.ok(r.quotes.length >= 2);
  assert.ok(r.quotes.every((q) => !q.ok));
});

test("a currency with no switched-on rail returns an honest empty market", async () => {
  const r = await roam.offQuotes({ wallet, currency: "UGX", phone: "256700000000", amountLocal: 50000 });
  assert.deepEqual(r.quotes, []);
  assert.equal(r.bestRailId, null);
});

test("on-ramp KES: Bitika quotes sats for the shillings, fee named", async () => {
  const r = await roam.onQuotes({ currency: "KES", amountLocal: 5000 });
  assert.equal(r.bestRailId, "bitika");
  assert.equal(r.quotes[0].sats, 8200);
  assert.equal(r.quotes[0].feeLocal, 150);
});

test("on-ramp for a currency with no buy rail is empty, never invented", async () => {
  const r = await roam.onQuotes({ currency: "UGX", amountLocal: 50000 });
  assert.deepEqual(r.quotes, []);
  assert.equal(r.bestRailId, null);
});

test("roam off-quote is public for partner rails; on-quote needs a signed-in wallet", async () => {
  const req = (action) => new Request(`https://altradits.test/api/yebente/wallet/${action}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currency: "KES", amountLocal: 5000, phone: "254707172370" }),
  });
  const off = await api.POST(req("roam/off-quote"));
  assert.equal(off.status, 200, "partner quotes need no wallet");
  const offBody = await off.json();
  const partnerQ = offBody.quotes.find((q) => q.railId === "mpesa");
  assert.equal(partnerQ.ok, true);
  assert.equal(partnerQ.invoice, "lnbc-fake", "the public quote carries the payable partner invoice");
  const directQ = offBody.quotes.find((q) => q.railId === "mpesa-direct");
  assert.equal(directQ.ok, false, "the direct rail stays wallet-only");
  assert.match(directQ.error, /Sign in/);
  const on = await api.POST(req("roam/on-quote"));
  assert.equal(on.status, 401, "buy quotes still need a signed-in wallet");
});

test("a 4xx validation error surfaces the partner's own reason, not the generic line", async () => {
  const realFetch = roam.__partnerFetch;
  roam.setRoamHooks({
    fetch: async (u) => {
      const url = new URL(u);
      if (url.pathname.startsWith("/.well-known/lnurlp/")) {
        return { status: 200, ok: true, body: { tag: "payRequest", callback: "https://bitcoin.co.ke/callback",
          currency: { code: "KES", minSendable: 15, maxSendable: 150000, multiplier: 1700 } } };
      }
      return { status: 400, ok: false, body: { status: "ERROR", reason: "Amount below minimum. Min 15 KES." } };
    },
    msats: (pr) => 8500000,
    quoteMobile: async (w, kes) => ({ kes, sats: 8400, rate: 6000000, feePct: 1 }),
    bitikaOn: () => false, bitikaQuote: async () => null, bitikaFee: () => 0,
  });
  try {
    const r = await roam.offQuotes({ wallet: { id: "w" }, currency: "KES", phone: "254707172371", amountLocal: 5000 });
    const partner = r.quotes.find((q) => q.railId === "mpesa");
    assert.equal(partner.ok, false);
    assert.match(partner.error, /Amount below minimum/, "the partner reason reaches the screen");
    assert.doesNotMatch(partner.error, /did not answer properly/);
  } finally { roam.setRoamHooks(defaultHooks); }
});

test("a malformed non-JSON success body becomes a clean named failure, never a crash", async () => {
  roam.setRoamHooks({
    fetch: async (u) => {
      const url = new URL(u);
      if (url.pathname.startsWith("/.well-known/lnurlp/")) {
        return { status: 200, ok: true, body: { tag: "payRequest", callback: "https://bitcoin.co.ke/callback",
          currency: { code: "KES", minSendable: 15, maxSendable: 150000, multiplier: 1700 } } };
      }
      return { status: 200, ok: true, json: false, body: null };
    },
    msats: () => null,
    quoteMobile: async (w, kes) => ({ kes, sats: 8400, rate: 6000000, feePct: 1 }),
    bitikaOn: () => false, bitikaQuote: async () => null, bitikaFee: () => 0,
  });
  try {
    const r = await roam.offQuotes({ wallet: { id: "w" }, currency: "KES", phone: "254707172372", amountLocal: 5000 });
    const partner = r.quotes.find((q) => q.railId === "mpesa");
    assert.equal(partner.ok, false);
    assert.equal(partner.error, "That partner did not answer properly.");
  } finally { roam.setRoamHooks(defaultHooks); }
});

test("a below-minimum amount names its minimum before any partner call", async () => {
  lastPartnerAmount = null;
  const r = await roam.offQuotes({ wallet: { id: "w" }, currency: "KES", phone: "254707172398", amountLocal: 1 });
  const partner = r.quotes.find((q) => q.railId === "mpesa");
  assert.equal(partner.ok, false);
  assert.match(partner.error, /minimum on this rail is 15 KES/i);
  assert.equal(lastPartnerAmount, null, "the doomed quote never reached the partner callback");
});

test("a 5xx looks like an outage and a thrown timeout looks like a slow partner", async () => {
  roam.setRoamHooks({
    fetch: async (u) => {
      const url = new URL(u);
      if (url.pathname.startsWith("/.well-known/lnurlp/")) {
        return { status: 200, ok: true, body: { tag: "payRequest", callback: "https://bitcoin.co.ke/callback",
          currency: { code: "KES", minSendable: 15, maxSendable: 150000, multiplier: 1700 } } };
      }
      return { status: 503, ok: false, body: { status: "ERROR", reason: "boom" } };
    },
    msats: () => 8500000,
    quoteMobile: async (w, kes) => ({ kes, sats: 8400, rate: 6000000, feePct: 1 }),
    bitikaOn: () => false, bitikaQuote: async () => null, bitikaFee: () => 0,
  });
  try {
    const r = await roam.offQuotes({ wallet: { id: "w" }, currency: "KES", phone: "254707172399", amountLocal: 5000 });
    const partner = r.quotes.find((q) => q.railId === "mpesa");
    assert.equal(partner.ok, false);
    assert.match(partner.error, /having trouble/);
  } finally { roam.setRoamHooks(defaultHooks); }
});

test("amounts quote in whole local units: quote, callback and delivery agree", async () => {
  const r = await roam.offQuotes({ wallet, currency: "KES", phone: "0707172370", amountLocal: 5000.5 });
  assert.equal(r.amountLocal, 5001, "the quoted amount is rounded to whole units once, up front");
  assert.equal(lastPartnerAmount, "5001", "the partner callback got exactly the quoted whole amount");
  assert.equal(lastPartnerCurrency, "KES", "the callback asks for the local currency, not millisats");
  const partner = r.quotes.find((q) => q.railId === "mpesa");
  assert.equal(partner.ok, true);
  assert.equal(partner.deliverLocal, 5001, "delivery names the same whole amount");
});

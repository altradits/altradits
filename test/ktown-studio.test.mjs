// Studio sellers plus sats-direct settlement (lib/ktown.js extensions).
// Same till engine, new face: bio, priced works, settle choice, and invoices
// from the seller's own Lightning address that Altradits never touches.
// Both LNURL hosts are mocked here, never called for real.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-studio-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "JOBS_ALLOW_LOCAL", "PASSENGER_APP_ENV", "NODE_ENV", "KTOWN", "KTOWN_MAX_MERCHANTS", "KTOWN_HELP", "ART", "ART_MAX_MERCHANTS", "ART_HELP", "ADMIN_TOKEN"]) delete process.env[k];
Object.assign(process.env, { KTOWN: "on", ART: "on", SITE_URL: "https://altradits.test", KTOWN_MAX_MERCHANTS: "1000", ADMIN_TOKEN: "studio-test-admin-token" });

const kt = await import("../lib/ktown.js");
const store = await import("../lib/store.js");

// --- BOLT11-shaped invoice (signature unchecked), as in ktown.test.mjs
const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const w5 = (hex) => [...Buffer.from(hex, "hex")].map((b) => b.toString(2).padStart(8, "0")).join("").padEnd(260, "0").match(/.{5}/g).map((b) => parseInt(b, 2));
const invoice = (msats, hashHex = crypto.randomBytes(32).toString("hex")) => {
  const words = [...Array(7).fill(0), 1, 1, 20, ...w5(hashHex), ...Array(104).fill(0)];
  return { pr: `lnbc${msats / 100}n1` + words.map((w) => BECH[w]).join("") + "qqqqqq", hash: hashHex };
};

// --- mocked LNURL hosts: Tando (KES terms, activation) and wallet.example
const mock = { addrMode: "ok" }; // ok | error | off_host | bad_cb | plain_cb | literal_cb | wrong_msats
const J = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
kt.setKtownFetcher(async (raw) => {
  const u = new URL(String(raw));
  assert.equal(u.protocol, "https:", "https only, everywhere");
  if (u.hostname === "bitcoin.co.ke") {
    const pay = u.pathname.match(/^\/\.well-known\/lnurlp\/(\d+)$/);
    if (pay && u.searchParams.get("amount") === null) {
      return J({ tag: "payRequest", callback: `https://bitcoin.co.ke/.well-known/lnurlp/${pay[1]}`,
        minSendable: 150000, maxSendable: 500000000, metadata: `[["text/plain","x"]]`,
        currency: { code: "KES", minSendable: 15, maxSendable: 50000, multiplier: 10000 } });
    }
    throw new Error(`unexpected Tando call ${u.pathname}`);
  }
  if (u.hostname === "wallet.example") {
    const pay = u.pathname.match(/^\/\.well-known\/lnurlp\/([^/]+)$/);
    if (!pay) return J({ status: "ERROR", reason: "Nope." }, 404);
    if (mock.addrMode === "error") return J({ status: "ERROR", reason: "Down." });
    // WoS-shaped: the callback lives on another host, like the real wallets.
    if (mock.addrMode === "off_host") return J({ tag: "payRequest", callback: "https://livingroom.test/cb/artist", minSendable: 1000, maxSendable: 100000000, metadata: "[]" });
    if (mock.addrMode === "bad_cb") return J({ tag: "payRequest", callback: "https://user:pass@wallet.example/cb", minSendable: 1000, maxSendable: 100000000, metadata: "[]" });
    if (mock.addrMode === "plain_cb") return J({ tag: "payRequest", callback: "http://wallet.example/cb", minSendable: 1000, maxSendable: 100000000, metadata: "[]" });
    if (mock.addrMode === "literal_cb") return J({ tag: "payRequest", callback: "https://93.184.216.34/cb", minSendable: 1000, maxSendable: 100000000, metadata: "[]" });
    const amount = u.searchParams.get("amount");
    if (amount === null) return J({ tag: "payRequest", callback: `https://wallet.example/.well-known/lnurlp/${pay[1]}`, minSendable: 1000, maxSendable: 100000000, metadata: "[]" });
    const { pr } = invoice(mock.addrMode === "wrong_msats" ? Number(amount) + 5000 : Number(amount));
    return J({ pr, routes: [] });
  }
  throw new Error(`unexpected host ${u.hostname}`);
});

let n = 0;
const phone = () => `2547${String(20000000 + (n++)).padStart(8, "0")}`;
const signup = (over = {}) => kt.registerMerchant({ phone: phone(), shop: "Studio One", mpesaName: "STUDIO ONE", pin: "294710",
  agree: true, lang: "en", face: "studio", bio: "Paint and light.", ...over });

test("studio signup stores face, bio, works, settle and art terms", async () => {
  const works = [
    { title: "Dawn", kes: 5000, kind: "art", fulfil: "Pickup Saturday." },
    { title: "Single", kes: 200, kind: "music", fulfil: "MP3 by WhatsApp after payment." },
  ];
  const { merchant: m } = await signup({ works });
  assert.equal(m.face, "studio");
  assert.equal(m.bio, "Paint and light.");
  assert.deepEqual(m.works.map((w) => ({ title: w.title, kes: w.kes, kind: w.kind, fulfil: w.fulfil })), works);
  assert.ok(m.works.every((w) => /^[A-Za-z0-9_-]{1,16}$/.test(w.id)), "works carry stable ids");
  assert.ok(m.works.every((w) => w.img === false), "no photos yet");
  assert.equal(m.settle, "mpesa");
  assert.equal(m.agreedTerms.version, kt.ART_TERMS_VERSION);
  const pub = kt.publicMerchant(m, "https://altradits.test");
  assert.equal(pub.face, "studio");
  assert.equal(pub.works.length, 2);
});

test("studio validation names each bad field", async () => {
  const works = [{ title: "Dawn", kes: 5000, kind: "art", fulfil: "Pickup." }];
  await assert.rejects(signup({ works: [...works, ...works, ...works, ...works, ...works, ...works] }), /up to 5 works/);
  await assert.rejects(signup({ works: [{ title: "", kes: 5, kind: "art", fulfil: "x" }] }), /Work 1 needs a title/);
  await assert.rejects(signup({ works: [{ title: "D", kes: 0, kind: "art", fulfil: "x" }] }), /whole KES price/);
  await assert.rejects(signup({ works: [{ title: "D", kes: 5, kind: "dance", fulfil: "x" }] }), /needs a kind/);
  await assert.rejects(signup({ works: [{ title: "D", kes: 5, kind: "art", fulfil: "" }] }), /fulfil line/);
  await assert.rejects(signup({ settle: "sats" }), /Lightning address/);
  await assert.rejects(signup({ settle: "sats", lnaddr: "not-an-address" }), /Lightning address/);
});

test("shop signup defaults are unchanged", async () => {
  const { merchant: m } = await kt.registerMerchant({ phone: phone(), shop: "Duka", mpesaName: "DUKA", pin: "294710", agree: true, lang: "en" });
  assert.equal(m.face, "shop");
  assert.equal(m.settle, "mpesa");
  assert.deepEqual(m.works, []);
  assert.equal(m.agreedTerms.version, kt.KTOWN_TERMS_VERSION);
  const pub = kt.publicMerchant(m, "https://altradits.test");
  assert.equal(pub.face, "shop");
  assert.deepEqual(pub.works, []);
  assert.equal(pub.settle, "mpesa");
});

test("settings update bio, works, settle and address", async () => {
  const { merchant: m } = await signup({});
  const grown = await kt.updateSettings(m, { bio: "New line.", works: [{ title: "Dusk", kes: 3000, kind: "photo", fulfil: "Print by courier." }] });
  assert.equal(grown.bio, "New line.");
  assert.equal(grown.works.length, 1);
  const sats = await kt.updateSettings(grown, { settle: "sats", lnaddr: "artist@wallet.example" });
  assert.equal(sats.settle, "sats");
  assert.equal(sats.lnaddr, "artist@wallet.example");
  await assert.rejects(kt.updateSettings(sats, { settle: "gold" }), /mpesa or sats/);
  await assert.rejects(kt.updateSettings(sats, { settle: "sats", lnaddr: "bad" }), /Lightning address/);
});

test("address quotes resolve with sane limits; cross-host allowed, bad callbacks refused", async () => {
  const q = await kt.addressQuote("artist@wallet.example", { fresh: true });
  assert.equal(q.minMsat, 1000);
  assert.equal(q.maxMsat, 100000000);
  assert.ok(q.callback.startsWith("https://wallet.example/"));
  mock.addrMode = "error";
  kt.clearAddressCache();
  await assert.rejects(kt.addressQuote("artist@wallet.example", { fresh: true }), /isn't answering/);
  // WoS-shaped cross-host callback succeeds: same rule as lib/lnaddr.js.
  mock.addrMode = "off_host";
  const cross = await kt.addressQuote("artist@wallet.example", { fresh: true });
  assert.equal(cross.callback, "https://livingroom.test/cb/artist");
  for (const mode of ["bad_cb", "plain_cb", "literal_cb"]) {
    mock.addrMode = mode;
    await assert.rejects(kt.addressQuote("artist@wallet.example", { fresh: true }), /isn't answering/, mode);
  }
  mock.addrMode = "ok";
  assert.throws(() => kt.normalizeLnaddr("nope"), /Lightning address/);
});

test("sats-direct invoices pay the seller exactly, unknown works refused", async () => {
  const { merchant: m } = await signup({ settle: "sats", lnaddr: "artist@wallet.example",
    works: [{ title: "Dawn", kes: 5000, kind: "art", fulfil: "Pickup." }] });
  const { invoice: inv, entry } = await kt.addressInvoice(m, { sats: 2000, work: "Dawn" });
  assert.ok(inv.pr.startsWith("lnbc20000n1"), "exact millisats asked");
  assert.equal(entry.mode, "direct");
  assert.equal(entry.feeKes, 0);
  assert.equal(entry.work, "Dawn");
  assert.equal(entry.address, "artist@wallet.example");
  await assert.rejects(kt.addressInvoice(m, { sats: 2000, work: "Nope" }), /isn't on this seller's list/);
  await assert.rejects(kt.addressInvoice({ ...m, lnaddr: "" }, { sats: 2000 }), /M-Pesa only/);
  mock.addrMode = "wrong_msats";
  await assert.rejects(kt.addressInvoice(m, { sats: 2000 }), /different amount/);
  mock.addrMode = "ok";
});

test("direct receipts are terminal and honest, never confirmed later", async () => {
  const { merchant: m } = await signup({ settle: "sats", lnaddr: "artist@wallet.example" });
  const { entry } = await kt.addressInvoice(m, { sats: 1500 });
  const rc = await kt.confirmPayment(entry.hash);
  assert.equal(rc.status, "sent");
  assert.equal(rc.paid, false);
  assert.equal(rc.sent, true);
  assert.equal(rc.address, "artist@wallet.example");
  const sweep = await kt.confirmPending(m.id, 5);
  assert.equal(sweep.pending, 0, "direct entries are never polled");
});

test("kept-extra math is exact; lifetime sums completed sales only", async () => {
  assert.equal(kt.keptExtraKes(10000, 100), 4900);
  assert.equal(kt.keptExtraKes(20, 1), 9);
  assert.equal(kt.keptExtraKes(0, 0), 0);
  assert.equal(kt.keptExtraKes(100, 60), 0, "never below zero");
  const id = "mktotals1";
  await store.setJSON(`kt:${id}`, { id, phone: "254700000001", shop: "S", mpesaName: "S" });
  const put = async (i, e) => { await store.setJSON(`kte:e${i}`, { id: `e${i}`, merchantId: id, ...e }); await store.pushId(`kt:tx:${id}`, `e${i}`); };
  await put(1, { status: "completed", kesReceived: 10000, feeKes: 100 });
  await put(2, { status: "completed", kesReceived: 500, feeKes: 3 });
  await put(3, { status: "pending", kesReceived: null, feeKes: 0 });
  await put(4, { status: "sent", kesReceived: null, feeKes: 0 });
  assert.deepEqual(await kt.lifetimeKept(id), { sales: 2, keptKes: 4900 + 247 });
});

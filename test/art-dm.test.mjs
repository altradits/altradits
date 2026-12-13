// Art buyer questions over Nostr (NIP-17 gift wrap): the relay network is
// the mailbox, Altradits stores no message content. Relays mocked; the
// crypto is real. Run: node --test test/art-dm.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-artdm-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "KTOWN", "KTOWN_MAX_MERCHANTS", "ART", "ART_MAX_MERCHANTS", "ADMIN_TOKEN"]) delete process.env[k];
Object.assign(process.env, { ART: "on", SITE_URL: "https://altradits.test", ART_MAX_MERCHANTS: "1000", ADMIN_TOKEN: "dm-test-admin-token" });

const dm = await import("../lib/dm.js");
const api = await import("../api/art.js");
const kt = await import("../lib/ktown.js");
const tools = await import("nostr-tools");
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const J = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
kt.setKtownFetcher(async (raw) => {
  const u = new URL(String(raw));
  if (u.hostname === "bitcoin.co.ke") {
    const pay = u.pathname.match(/^\/\.well-known\/lnurlp\/(\d+)$/);
    if (pay && u.searchParams.get("amount") === null) {
      return J({ tag: "payRequest", callback: `https://bitcoin.co.ke/.well-known/lnurlp/${pay[1]}`,
        minSendable: 150000, maxSendable: 500000000, metadata: `[["text/plain","x"]]`,
        currency: { code: "KES", minSendable: 15, maxSendable: 50000, multiplier: 10000 } });
    }
    throw new Error(`unexpected tando path ${u.pathname}`);
  }
  throw new Error(`unexpected host ${u.hostname}`);
});

let n = 0;
const call = (method, p, body, { ip = null, token = null } = {}) => api[method](new Request(`https://altradits.test/api/art/${p}`, {
  method, headers: { "Content-Type": "application/json", "x-forwarded-for": ip || `9.9.${Math.floor(n / 250)}.${(n++ % 250) + 1}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}));
const get = async (p, opts) => { const r = await call("GET", p, null, opts); return { status: r.status, body: await r.json() }; };
const post = async (p, body, opts) => { const r = await call("POST", p, body, opts); return { status: r.status, body: await r.json() }; };
let m = 0;
const phone = () => `2547${String(30000000 + (m++)).padStart(8, "0")}`;
const reg = (over = {}) => post("register", { phone: phone(), shop: "Ayo", mpesaName: "AYO O", pin: "294710",
  agree: true, lang: "en", bio: "Paint and light.",
  works: [{ title: "Dawn", kes: 5000, kind: "art", fulfil: "Pickup Saturday." }], ...over });

const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (h) => new Uint8Array([...h.matchAll(/../g)].map((x) => parseInt(x[0], 16)));
const giftTo = (fromPrivHex, toPubHex, text) => tools.nip17.wrapEvent(unhex(fromPrivHex), { publicKey: toPubHex }, text);
const mockPool = ({ events = [], publishOk = true } = {}) => ({
  publish: async () => { if (!publishOk) throw new Error("relay refused"); return ["ok"]; },
  subscribeMany: (_relays, _filter, params) => {
    queueMicrotask(() => {
      for (const ev of events) params.onevent(ev);
      for (let i = 0; i < 4; i++) params.oneose();
    });
    return { close: () => {} };
  },
  close: () => {},
});

test("keys provision real identities; bad addresses refuse with plain words", () => {
  const k = dm.provisionDmKeys();
  assert.match(k.pubkey, /^[0-9a-f]{64}$/);
  assert.match(k.privHex, /^[0-9a-f]{64}$/);
  assert.equal(dm.pubkeyOfNpub(k.npub), k.pubkey);
  assert.equal(tools.getPublicKey(unhex(k.privHex)), k.pubkey);
  for (const bad of ["", "npub1xyz", "not-an-npub", "a".repeat(64)]) {
    assert.throws(() => dm.pubkeyOfNpub(bad), /not a valid npub/);
  }
});

test("one relay set for everything Nostr: DM hosts equal the NWC allowlist", async () => {
  const { NWC_RELAYS } = await import("../yebente/src/services/nwcUri.js");
  const hosts = dm.DM_RELAYS.map((u) => new URL(u).hostname).sort();
  assert.deepEqual(hosts, [...NWC_RELAYS].sort());
  for (const u of dm.DM_RELAYS) assert.ok(u.startsWith("wss://"), `${u}: sealed transport only`);
});

test("send validates before it touches a relay; one acceptance delivers", async () => {
  const a = dm.provisionDmKeys(), b = dm.provisionDmKeys();
  await assert.rejects(dm.sendDm({ fromPrivHex: "xyz", toPubHex: b.pubkey, text: "hi" }), /sender key/);
  await assert.rejects(dm.sendDm({ fromPrivHex: a.privHex, toPubHex: "xyz", text: "hi" }), /recipient key/);
  await assert.rejects(dm.sendDm({ fromPrivHex: a.privHex, toPubHex: b.pubkey, text: "  " }), /Write the message/);
  await assert.rejects(dm.sendDm({ fromPrivHex: a.privHex, toPubHex: b.pubkey, text: "x".repeat(501) }), /under 500/);
  dm.setDmPool(mockPool({ publishOk: false }));
  await assert.rejects(dm.sendDm({ fromPrivHex: a.privHex, toPubHex: b.pubkey, text: "hi" }), /No relay took/);
  dm.setDmPool(mockPool({ publishOk: true }));
  assert.deepEqual(await dm.sendDm({ fromPrivHex: a.privHex, toPubHex: b.pubkey, text: "Is Dawn still there?" }), { sent: true });
});

test("reading decrypts newest first and skips what will not open", async () => {
  const buyer = dm.provisionDmKeys(), seller = dm.provisionDmKeys(), stranger = dm.provisionDmKeys();
  const q = giftTo(buyer.privHex, seller.pubkey, "Is Dawn still there?");
  const other = giftTo(stranger.privHex, stranger.pubkey, "not for us");
  dm.setDmPool(mockPool({ events: [{ ...other, id: "e2" }, { ...q, id: "e1" }, { id: "junk", kind: 1059, content: "???", tags: [], created_at: 1, pubkey: "x", sig: "y" }] }));
  const inbox = await dm.readDms({ privHex: seller.privHex });
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].text, "Is Dawn still there?");
  assert.equal(inbox[0].from, buyer.pubkey);
  assert.equal(dm.pubkeyOfNpub(inbox[0].npub), buyer.pubkey);
  await assert.rejects(dm.readDms({ privHex: "nope" }), /not valid/);
});

test("the studio address is public on works; shops have none", async () => {
  const r = await reg({});
  assert.equal(r.status, 200);
  assert.match(r.body.merchant.npub, /^npub1/);
  const w = await get(`works/${r.body.merchant.id}`);
  assert.equal(w.body.npub, r.body.merchant.npub);
  assert.equal(kt.publicMerchant({ face: "shop", shop: "S" }, "https://altradits.test").npub, "");
  assert.equal(kt.publicMerchant({ face: "studio", shop: "S" }, "https://altradits.test").npub, "", "studios from before DMs show no address");
});

test("inbox, reply and rotate: signed in only, validated, then delivered", async () => {
  assert.equal((await get("dm/inbox")).status, 401);
  assert.equal((await post("dm/reply", { to: "x", text: "y" })).status, 401);
  assert.equal((await post("dm/rotate", {})).status, 401);
  const r = await reg({});
  const token = r.body.session;
  const buyer = dm.provisionDmKeys();
  const store = await import("../lib/store.js");
  const seller = await store.getJSON(`kt:${r.body.merchant.id}`);
  dm.setDmPool(mockPool({ events: [{ ...giftTo(buyer.privHex, seller.dm.pubkey, "Framed?"), id: "q1" }] }));
  const inbox = await get("dm/inbox", { token });
  assert.equal(inbox.status, 200);
  assert.equal(inbox.body.messages.length, 1);
  assert.equal(inbox.body.messages[0].text, "Framed?");
  dm.setDmPool(mockPool({ publishOk: false }));
  assert.equal((await post("dm/reply", { to: buyer.npub, text: "Yes, framed." }, { token })).status, 502);
  assert.equal((await post("dm/reply", { to: "bad", text: "x" }, { token })).status, 400);
  assert.equal((await post("dm/reply", { to: buyer.npub, text: "  " }, { token })).status, 400);
  dm.setDmPool(mockPool({ publishOk: true }));
  assert.equal((await post("dm/reply", { to: buyer.npub, text: "Yes, framed." }, { token })).status, 200);
  const old = r.body.merchant.npub;
  const rot = await post("dm/rotate", {}, { token });
  assert.equal(rot.status, 200);
  assert.match(rot.body.npub, /^npub1/);
  assert.notEqual(rot.body.npub, old);
  assert.equal((await get("me", { token })).body.merchant.npub, rot.body.npub);
});

test("no message content is ever stored: the DM core touches no store", () => {
  const src = read("lib/dm.js");
  assert.doesNotMatch(src, /\.\/store|setJSON|getJSON|localStorage/, "lib/dm.js: relays hold the mailbox, never us");
  const apiSrc = read("api/art.js");
  assert.doesNotMatch(apiSrc, /dm\/inbox[\s\S]{0,400}?setJSON/, "dm/inbox writes nothing");
});

test("the buyer page pins exactly the DM relays, and only that page", () => {
  const marker = read("art/pay.html").match(/<!-- csp-extra-connect: ([^>]+) -->/)[1].trim().split(/\s+/);
  assert.deepEqual(marker, dm.DM_RELAYS);
  const csp = read("art/pay.html").match(/connect-src[^"]*/)[0];
  for (const u of dm.DM_RELAYS) assert.ok(csp.includes(u), `pay.html CSP allows ${u}`);
  assert.doesNotMatch(read("art/pay.html"), /connect-src[^;]*wss:(?!\/\/)/, "no wss wildcard");
  for (const f of ["art/index.html", "art/terms.html", "ktown/index.html", "ktown/pay.html"]) {
    assert.doesNotMatch(read(f), /csp-extra-connect/, `${f}: no relay exception`);
  }
  const buyer = read("art/dm.js");
  const listed = [...buyer.matchAll(/"(wss:\/\/[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(listed, dm.DM_RELAYS);
});

test("the vendor bundle is pinned, versioned and complete", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies["nostr-tools"], "2.26.1", "server pins the same version as Ye₿ente");
  const bundle = read("art/vendor/nostr.js");
  assert.ok(bundle.startsWith("// nostr-tools 2.26.1,"), "bundle banners its version");
  for (const k of ["wrapEvent", "unwrapEvent", "npubEncode", "SimplePool", "generateSecretKey"]) {
    assert.ok(bundle.includes(k), `bundle carries ${k}`);
  }
  assert.ok(read("server.mjs").includes("vendor\\/[\\w.-]+\\.js"), "server.mjs serves the vendor path");
  const vault = read("art/dm-vault.js");
  assert.match(vault, /generateKey\(\{ name: "AES-GCM", length: 256 \}, false/, "buyer key sealed under a non-extractable key");
});

test("the CSP marker refuses anything but named wss relays", async () => {
  const { pagePolicy } = await import("../deploy/page-csp.mjs");
  assert.throws(() => pagePolicy("<!-- csp-extra-connect: wss://* -->"), /bad csp-extra-connect/);
  assert.throws(() => pagePolicy("<!-- csp-extra-connect: https://evil.example.com -->"), /bad csp-extra-connect/);
  assert.ok(pagePolicy("<!-- csp-extra-connect: wss://relay.example.com/v1 -->").includes("wss://relay.example.com/v1"));
});

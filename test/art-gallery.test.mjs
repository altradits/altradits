// Mchoro gallery: the public directory of studios. Lists only what buyers
// may see; paused studios and shops never appear. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-gallery-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "KTOWN", "KTOWN_MAX_MERCHANTS", "ART", "ART_MAX_MERCHANTS", "ADMIN_TOKEN"]) delete process.env[k];
Object.assign(process.env, { ART: "on", SITE_URL: "https://altradits.test", ART_MAX_MERCHANTS: "1000", ADMIN_TOKEN: "gallery-test-admin-token" });

const api = await import("../api/art.js");
const kt = await import("../lib/ktown.js");
const store = await import("../lib/store.js");
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const PUB = eval(read("server.mjs").match(/const PUBLIC = (\/.*\/);/)[1]);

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
    throw new Error(`unexpected Tando call ${u.pathname}`);
  }
  throw new Error(`unexpected host ${u.hostname}`);
});

let n = 0;
const call = (method, p, body, { ip = null } = {}) => api[method](new Request(`https://altradits.test/api/art/${p}`, {
  method, headers: { "Content-Type": "application/json", "x-forwarded-for": ip || `7.7.${Math.floor(n / 250)}.${(n++ % 250) + 1}` },
  body: body ? JSON.stringify(body) : undefined,
}));
const get = async (p, opts) => { const r = await call("GET", p, null, opts); return { status: r.status, body: await r.json() }; };
const post = async (p, body, opts) => { const r = await call("POST", p, body, opts); return { status: r.status, body: await r.json() }; };
let m = 0;
const phone = () => `2547${String(30000000 + (m++)).padStart(8, "0")}`;
const reg = (over = {}) => post("register", { phone: phone(), shop: "Ayo", mpesaName: "AYO O", pin: "294710",
  agree: true, lang: "en", bio: "Paint and light.",
  works: [{ title: "Dawn", kes: 5000, kind: "art", fulfil: "Pickup Saturday." }], ...over });

test("empty gallery lists nothing; closed studios refuse", async () => {
  assert.deepEqual((await get("studios")).body, { success: true, studios: [] });
  delete process.env.ART;
  try {
    assert.equal((await get("studios")).status, 501);
  } finally {
    process.env.ART = "on";
  }
});

test("the gallery shows public fields only: no numbers, no keys", async () => {
  const r = await reg({ shop: "Ayo One" });
  assert.equal(r.status, 200);
  const g = await get("studios");
  assert.equal(g.status, 200);
  assert.equal(g.body.studios.length, 1);
  const s = g.body.studios[0];
  assert.deepEqual(Object.keys(s).sort(), ["bio", "id", "payUrl", "settle", "shop", "verified", "works"]);
  assert.equal(s.shop, "Ayo One");
  assert.equal(s.payUrl, `https://altradits.test/a/ayo-one`, "gallery uses the proper slug link");
  const blob = JSON.stringify(g.body);
  assert.doesNotMatch(blob, /2547/, "no phone numbers");
  assert.doesNotMatch(blob, /npub1/, "no message addresses");
  assert.doesNotMatch(blob, /AYO O/, "no M-Pesa names");
});

test("paused studios and shops never appear", async () => {
  const r = await reg({ shop: "Ayo Two" });
  const id = r.body.merchant.id;
  await store.setJSON(`art:due:${id}:2026-09`, { merchantId: id, month: "2026-09", sales: 1, kesFee: 200, creditApplied: 0,
    status: "unpaid", claim: null, claimAttempts: 0, createdAt: "2026-10-01T10:00:00Z" });
  const ids = (await get("studios")).body.studios.map((s) => s.id);
  assert.ok(!ids.includes(id), "overdue studio hidden until paid or claimed");
  const shop = await kt.registerMerchant({ phone: phone(), shop: "Shop", mpesaName: "SHOP", pin: "294710", agree: true, lang: "en", face: "shop" }).catch(() => null);
  assert.equal(shop, null, "kTown off in this file: no shop to leak");
});

test("the gallery page is routed, listed and self-contained", () => {
  assert.ok(PUB.test("/art/gallery.html"), "Node allowlists gallery.html");
  assert.ok(PUB.test("/art/gallery.js"), "Node allowlists gallery.js");
  assert.match(read("server.mjs"), /art\/gallery/, "Node routes /art/gallery");
  assert.match(read(".htaccess"), /art\/gallery/, "Apache routes /art/gallery");
  assert.match(read("sitemap.xml"), /<loc>https:\/\/altradits\.com\/art\/gallery<\/loc><lastmod>20\d\d-\d\d-\d\d<\/lastmod>/);
  assert.ok(read("llms.txt").includes("/art/gallery"), "llms.txt mentions /art/gallery");
  const html = read("art/gallery.html");
  assert.match(html, /connect-src 'self'/, "calls only this site's API");
  assert.doesNotMatch(html, /connect-src[^;]*wss?:/, "no relay or API host: the buyer page keeps the only exception");
  assert.doesNotMatch(html, /csp-extra-connect/, "no relay marker");
  assert.match(html, /name="theme-color" content="#0f1b2d"/, "install theme color set");
  const js = read("art/gallery.js");
  for (const [, key] of html.matchAll(/data-i18n="([a-zA-Z]+)"/g))
    assert.ok(js.includes(`${key}:`), `label "${key}" has wording in gallery.js`);
  for (const [, id] of js.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `gallery.js: #${id} is missing from gallery.html`);
});

test("terms disclose the public listing, both languages, version bumped", () => {
  assert.equal(kt.ART_TERMS_VERSION, "2026-12-13");
  const terms = read("art/terms.html");
  assert.ok(terms.includes("appear in the public gallery"), "EN discloses the listing");
  assert.ok(terms.includes("kwenye ghala ya wazi"), "SW discloses the listing");
});

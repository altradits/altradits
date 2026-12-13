// Visual storefront: work photos (raster only, metadata stripped), slug
// buyer links, and the trimmed signup. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-visual-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "KTOWN", "KTOWN_MAX_MERCHANTS", "ART", "ART_MAX_MERCHANTS", "ADMIN_TOKEN"]) delete process.env[k];
Object.assign(process.env, { ART: "on", SITE_URL: "https://altradits.test", ART_MAX_MERCHANTS: "1000", ADMIN_TOKEN: "visual-test-admin-token" });

const api = await import("../api/art.js");
const kt = await import("../lib/ktown.js");
const store = await import("../lib/store.js");
const { cleanImage, IMG_MAX_BYTES } = await import("../lib/artimg.js");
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
    throw new Error(`unexpected Tando call ${u.pathname}`);
  }
  throw new Error(`unexpected host ${u.hostname}`);
});

let n = 0;
const call = (method, p, body, { ip = null, token = null } = {}) => api[method](new Request(`https://altradits.test/api/art/${p}`, {
  method, headers: { "Content-Type": "application/json", "x-forwarded-for": ip || `6.6.${Math.floor(n / 250)}.${(n++ % 250) + 1}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}));
const get = async (p, opts) => { const r = await call("GET", p, null, opts); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
const post = async (p, body, opts) => { const r = await call("POST", p, body, opts); return { status: r.status, body: await r.json() }; };
let m = 0;
const phone = () => `2547${String(30000000 + (m++)).padStart(8, "0")}`;
const reg = (over = {}) => post("register", { phone: phone(), shop: "Ayo", mpesaName: "AYO O", pin: "294710",
  agree: true, lang: "en", bio: "Paint and light.",
  works: [{ title: "Dawn", kes: 5000, kind: "art", fulfil: "Pickup Saturday." }], ...over });

const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32BE(data.length, 0); h.write(type, 4); return Buffer.concat([h, data, Buffer.alloc(4)]); };
const pngWithText = () => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"),
  chunk("IHDR", Buffer.from("00000001000000010802000000", "hex")),
  chunk("tEXt", Buffer.from("Comment\0secret here")), chunk("IDAT", Buffer.from("xy")), chunk("IEND", Buffer.alloc(0))]);
const jpegWithExif = () => Buffer.concat([Buffer.from("ffd8ffe1", "hex"), Buffer.from([0, 20]),
  Buffer.from("Exif\0\0" + "x".repeat(12)), Buffer.from("ffd9", "hex")]);
const webpVp8 = () => Buffer.concat([Buffer.from("RIFF"), Buffer.from([10, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.from([2, 0, 0, 0]), Buffer.from("zz")]);

test("photos: raster only, metadata stripped, size capped", () => {
  const png = cleanImage(pngWithText());
  assert.equal(png.mime, "image/png");
  assert.ok(!png.data.includes("secret"), "text chunks stripped");
  const jpg = cleanImage(jpegWithExif());
  assert.equal(jpg.mime, "image/jpeg");
  assert.ok(!jpg.data.includes("Exif"), "EXIF stripped");
  assert.equal(cleanImage(webpVp8()).mime, "image/webp");
  assert.throws(() => cleanImage(Buffer.from("GIF89a....")), /not a photo/);
  assert.throws(() => cleanImage(Buffer.alloc(IMG_MAX_BYTES + 1)), /too big/);
  assert.throws(() => cleanImage(Buffer.alloc(0)), /not a photo/);
});

test("upload roundtrip: signed in only, served back byte-clean with sniffing off", async () => {
  assert.equal((await post("img", { work: "x", data: "y" })).status, 401);
  const r = await reg({});
  const token = r.body.session;
  const id = r.body.merchant.id;
  const workId = r.body.merchant.works[0].id;
  assert.equal((await post("img", { work: "nope", data: "eA==" }, { token })).status, 404);
  assert.equal((await post("img", { work: workId, data: "notbytes!!" }, { token })).status, 400);
  const up = await post("img", { work: workId, data: pngWithText().toString("base64") }, { token });
  assert.equal(up.status, 200);
  assert.equal((await get("me", { token })).body.merchant.works[0].img, true);
  const r2 = await call("GET", `img/${id}/${workId}`);
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get("content-type"), "image/png");
  assert.equal(r2.headers.get("x-content-type-options"), "nosniff");
  const served = Buffer.from(await r2.arrayBuffer());
  assert.ok(served.length > 0, "bytes served");
  assert.ok(!served.includes("secret"), "served bytes carry no metadata");
  assert.equal((await get(`img/${id}/unknownwork12`)).status, 404);
});

test("proper links: slugs at signup, unique, old id links keep working", async () => {
  const a = await reg({ shop: "Stan" });
  assert.equal(a.body.merchant.slug, "stan");
  assert.equal(a.body.merchant.payUrl, "https://altradits.test/a/stan");
  const b = await reg({ shop: "Stan" });
  assert.equal(b.body.merchant.slug, "stan-2");
  assert.equal((await get(`works/${a.body.merchant.id}`)).status, 200, "id link works");
  assert.equal((await get("works/stan")).status, 200, "slug link works");
  assert.equal((await get("works/stan-2")).body.shop, "Stan");
  assert.equal((await get("works/nobody-here")).status, 404);
  // Studios from before slugs get theirs on first visit, even slug-first.
  const legacy = await store.getJSON(`kt:${a.body.merchant.id}`);
  delete legacy.slug;
  await store.setJSON(`kt:${legacy.id}`, legacy);
  await store.deleteKeys([`kt:slug:stan`]);
  assert.equal((await get("works/stan")).status, 200, "slug-first visit finds the legacy studio");
  assert.equal((await store.getJSON(`kt:${legacy.id}`)).slug, "stan", "backfilled");
  assert.equal((await get(`works/${legacy.id}`)).status, 200);
});

test("signup asks only name, phone, PIN; the M-Pesa name arrives later", async () => {
  const r = await reg({ mpesaName: "" });
  assert.equal(r.status, 200);
  assert.equal(r.body.merchant.mpesaName, "");
  assert.equal(r.body.merchant.verified, false);
  const s = await post("settings", { mpesaName: "AYO O" }, { token: r.body.session });
  assert.equal(s.status, 200);
  assert.equal(s.body.merchant.mpesaName, "AYO O");
});

test("photos follow their work id; dropped works lose their photos", async () => {
  const r = await reg({ works: [
    { title: "Dawn", kes: 5000, kind: "art", fulfil: "Pickup." },
    { title: "Dusk", kes: 3000, kind: "art", fulfil: "Pickup." },
  ] });
  const token = r.body.session;
  const id = r.body.merchant.id;
  const [w1, w2] = r.body.merchant.works;
  await post("img", { work: w1.id, data: pngWithText().toString("base64") }, { token });
  await post("img", { work: w2.id, data: pngWithText().toString("base64") }, { token });
  // Rename keeps the photo: the id pins it, not the title.
  await post("settings", { works: [
    { id: w1.id, title: "Sunrise", kes: 5000, kind: "art", fulfil: "Pickup." },
    { id: w2.id, title: "Dusk", kes: 3000, kind: "art", fulfil: "Pickup." },
  ] }, { token });
  assert.equal((await get("me", { token })).body.merchant.works[0].img, true);
  assert.equal((await call("GET", `img/${id}/${w1.id}`)).status, 200);
  // Dropping the work deletes its photo.
  await post("settings", { works: [{ id: w2.id, title: "Dusk", kes: 3000, kind: "art", fulfil: "Pickup." }] }, { token });
  assert.equal((await call("GET", `img/${id}/${w1.id}`)).status, 404);
  assert.equal((await call("GET", `img/${id}/${w2.id}`)).status, 200);
});

test("deleting a studio deletes its photos; terms disclose them", async () => {
  const r = await reg({});
  const token = r.body.session;
  const id = r.body.merchant.id;
  const workId = r.body.merchant.works[0].id;
  await post("img", { work: workId, data: pngWithText().toString("base64") }, { token });
  assert.equal((await call("GET", `img/${id}/${workId}`)).status, 200);
  await kt.deleteMerchant(id, "Ayo");
  assert.equal((await call("GET", `img/${id}/${workId}`)).status, 404);
  assert.ok(read("art/terms.html").includes("work photos appear in the public gallery"), "terms disclose photo display");
});

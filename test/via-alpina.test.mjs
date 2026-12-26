// Via Alpina booking: room quotes, a real Ye₿ente lodge wallet in a
// throwaway local store, and honest refusals. No fake node: this suite
// runs with no LND configured, so invoice creation must refuse (503)
// and nothing may ever confirm. The real-payment path is exercised live
// with bin/via-alpina-live-test.mjs against a server whose node is
// connected, paid from a real wallet into the lodge wallet.
// Run: node --test test/via-alpina.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "altradits-via-alpina-"));
process.chdir(tmp);
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "LND_REST_URL", "LND_INVOICE_MACAROON", "LND_READONLY_MACAROON", "VIA_ALPINA_DOUBLE_KES", "VIA_ALPINA_TWIN_KES"]) delete process.env[k];
Object.assign(process.env, { YEBENTE_WALLETS: "on", SITE_URL: "https://altradits.test" });
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const api = await import(`${ROOT}/api/via-alpina.js`);
const { quote, publicRooms } = await import(`${ROOT}/lib/via-alpina.js`);
const yw = await import(`${ROOT}/lib/ywallet.js`);
const { setJSON, getJSON, locked } = await import(`${ROOT}/lib/store.js`);

const day = (offset) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const bookReq = (body, ip = "10.1.0.1") => new Request("https://altradits.test/api/via-alpina/book",
  { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
const pollReq = (id, hash, ip = "10.1.0.2") => new Request(`https://altradits.test/api/via-alpina/book/${id}?hash=${hash}`,
  { headers: { "x-forwarded-for": ip } });
const validStay = { room: "double", checkin: day(7), checkout: day(8), guests: 2, name: "Amina Otieno", contact: "0712000000" };

test("quote prices nights and rejects impossible stays", () => {
  const today = "2026-12-26";
  const q = quote({ room: "double", checkin: "2026-12-30", checkout: "2027-01-01", guests: 2 }, today);
  assert.equal(q.nights, 2);
  assert.equal(q.kesPerNight, 6500);
  assert.equal(q.kesTotal, 13000);
  const twin = quote({ room: "twin", checkin: "2026-12-30", checkout: "2026-12-31", guests: 1 }, today);
  assert.equal(twin.kesTotal, 6000);
  assert.throws(() => quote({ room: "double", checkin: "2026-12-25", checkout: "2026-12-26", guests: 1 }, today), /past/);
  assert.throws(() => quote({ room: "double", checkin: "2026-12-30", checkout: "2026-12-30", guests: 1 }, today), /after check-in/);
  assert.throws(() => quote({ room: "double", checkin: "2026-12-30", checkout: "2027-01-01", guests: 3 }, today), /sleeps 2/);
  assert.throws(() => quote({ room: "suite", checkin: "2026-12-30", checkout: "2026-12-31", guests: 1 }, today), /Choose a room/);
  assert.throws(() => quote({ room: "double", checkin: "2026-02-30", checkout: "2026-12-31", guests: 1 }, today), /date/);
  assert.throws(() => quote({ room: "double", checkin: "2026-12-30", checkout: "2027-02-15", guests: 1 }, today), /30 nights/);
});

test("rooms endpoint lists both rooms at their direct rates", async () => {
  const r = await api.GET(new Request("https://altradits.test/api/via-alpina/rooms"));
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.currency, "KES");
  assert.deepEqual(body.rooms.map((x) => [x.id, x.kesPerNight]), [["double", 6500], ["twin", 6000]]);
  assert.ok(publicRooms().every((x) => x.img.startsWith("/via-alpina/img/")));
});

test("rooms carries lodge WhatsApp digits from env only, digits only, else null", async () => {
  const call = async () => (await api.GET(new Request("https://altradits.test/api/via-alpina/rooms"))).json();
  delete process.env.VIA_ALPINA_WHATSAPP;
  assert.equal((await call()).whatsapp, null, "unset: no WhatsApp buttons on the site");
  process.env.VIA_ALPINA_WHATSAPP = "+254 712-345 678";
  assert.equal((await call()).whatsapp, "254712345678", "formatted international number: digits only");
  process.env.VIA_ALPINA_WHATSAPP = "not-a-number";
  assert.equal((await call()).whatsapp, null, "malformed: hidden, never a broken wa.me link");
  delete process.env.VIA_ALPINA_WHATSAPP;
});

test("impossible stays and missing guest details are refused before any invoice", async () => {
  const cases = [
    [{ room: "double", checkin: day(-1), checkout: day(1), guests: 1, name: "X Y", contact: "0712000000" }, "10.1.0.20"],
    [{ room: "double", checkin: day(3), checkout: day(3), guests: 1, name: "X Y", contact: "0712000000" }, "10.1.0.21"],
    [{ room: "double", checkin: day(3), checkout: day(4), guests: 3, name: "X Y", contact: "0712000000" }, "10.1.0.22"],
    [{ room: "double", checkin: day(3), checkout: day(4), guests: 1, name: "", contact: "0712000000" }, "10.1.0.23"],
    [{ room: "double", checkin: day(3), checkout: day(4), guests: 1, name: "X Y", contact: "" }, "10.1.0.24"],
  ];
  for (const [body, ip] of cases) {
    const r = await api.POST(bookReq(body, ip));
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal((await r.json()).success, false);
  }
});

test("booking refuses until the lodge wallet is set up", async () => {
  assert.equal(await getJSON("va:lodge"), null);
  const r = await api.POST(bookReq(validStay, "10.1.0.30"));
  assert.equal(r.status, 503);
  const body = await r.json();
  assert.match(body.error, /not set up/);
  assert.equal(body.bolt11, undefined);
});

test("lodge wallet setup: a real Ye₿ente wallet, pointed to by booking", async () => {
  const { wallet, recovery } = await yw.createWallet({ pin: "739284", handle: "viaalpina" });
  assert.equal(wallet.handle, "viaalpina");
  assert.equal(wallet.address, "viaalpina@altradits.test");
  assert.equal(wallet.balance, 0);
  assert.equal(recovery.split(" ").length, 12);
  await setJSON("va:lodge", { walletId: wallet.id, handle: wallet.handle, address: wallet.address, createdAt: new Date().toISOString() });
  const found = await yw.walletByHandle("viaalpina");
  assert.equal(found.id, wallet.id);
});

test("with the wallet set up but no node, booking refuses offline and confirms nothing", async () => {
  const r = await api.POST(bookReq(validStay, "10.1.0.31"));
  assert.equal(r.status, 503);
  const body = await r.json();
  assert.equal(body.success, false);
  assert.equal(body.bolt11, undefined, "no invoice is handed out when the node cannot make one");
  const lodge = await yw.walletByHandle("viaalpina");
  assert.equal(lodge.balance, 0, "an unpaid attempt moves no sats");
});

test("store locked serializes same-key work and survives rejections", async () => {
  const order = [];
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = locked("mint-test", async () => { await delay(20); order.push("a"); return 1; });
  const b = locked("mint-test", async () => { order.push("b"); return 2; });
  assert.deepEqual(await Promise.all([a, b]), [1, 2]);
  assert.deepEqual(order, ["a", "b"], "same-key work runs one at a time, in order");
  await assert.rejects(locked("mint-test", async () => { throw new Error("boom"); }), /boom/);
  assert.equal(await locked("mint-test", async () => 3), 3, "the chain continues after a rejection");
});

test("polling needs the invoice hash: unknown bookings answer 404", async () => {
  const wrong = await api.GET(pollReq("00000000-0000-4000-8000-000000000000", "f".repeat(64)));
  assert.equal(wrong.status, 404);
  const noHash = await api.GET(pollReq("00000000-0000-4000-8000-000000000000", ""));
  assert.equal(noHash.status, 404);
});

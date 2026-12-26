// Send Mobile's payout options come from one list (lib/rails.js): the app shows
// only the switched-on ones, and a switched-off partner is never paid, whichever
// way someone tries.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-rails-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "LND_REST_URL", "LND_INVOICE_MACAROON", "YEBENTE_LND_PAY_MACAROON", "RESEND_API_KEY", "SMTP_HOST", "YEBENTE_TELEBIRR", "YEBENTE_TELEBIRR_HOST"]) delete process.env[k];
Object.assign(process.env, { YEBENTE_WALLETS: "on", SITE_URL: "https://altradits.test", EMAIL_APPROVAL: "off" });

const yw = await import("../lib/ywallet.js");
const api = await import("../api/yebente.js");
// Partner health checks never reach the network in tests: every partner answers.
(await import("../lib/rails.js")).setRailFetcher(async () => ({ status: 200 }));
const email = await import("../lib/email.js");
email.setMailer({ sendMail: async () => {} });

const rails = async () => (await (await api.GET(new Request("https://altradits.test/api/yebente/rails"))).json()).rails;
const device = () => crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ type: "spki", format: "der" }).toString("base64url");

test("the app gets M-Pesa only, until Telebirr has a partner host AND is switched on", async () => {
  assert.deepEqual((await rails()).map((r) => r.id), ["mpesa"]);
  const mpesa = (await rails())[0];
  assert.equal(mpesa.host, "bitcoin.co.ke");
  assert.equal(mpesa.on, undefined, "the switch itself is never sent");

  process.env.YEBENTE_TELEBIRR = "on";
  assert.deepEqual((await rails()).map((r) => r.id), ["mpesa"], "switched on without a host: still hidden");
  process.env.YEBENTE_TELEBIRR_HOST = "pay.example.et";
  const both = await rails();
  assert.deepEqual(both.map((r) => r.id), ["mpesa", "telebirr"], "a setting, no code: the button appears");
  assert.equal(both[1].currency, "ETB");
  assert.equal(both[1].dial, "251");
  delete process.env.YEBENTE_TELEBIRR;
});

test("a switched-off partner is never paid, even by typing number@host into Send Sats", async () => {
  process.env.YEBENTE_TELEBIRR_HOST = "pay.example.et";
  const w = await (await api.POST(new Request("https://altradits.test/api/yebente/wallet/create", {
    method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "9.9.9.9" },
    body: JSON.stringify({ pin: "715293", handle: "rails-payer", device: device() }),
  }))).json();
  await yw.credit({ walletId: w.wallet.id, sats: 5000, kind: "receive", ref: "fund-rails" });
  let asked = 0;
  yw.setLnurlFetcher(async () => { asked++; throw new Error("must not be called"); });
  const r = await api.POST(new Request("https://altradits.test/api/yebente/wallet/send", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${w.session}` },
    body: JSON.stringify({ to: "251912345678@pay.example.et", sats: 1000, pin: "715293" }),
  }));
  const body = await r.json();
  assert.equal(r.status, 403, body.error);
  assert.match(body.error, /aren't switched on yet/);
  assert.equal(asked, 0, "the partner was never even asked for an invoice");
  assert.equal((await yw.walletByHandle("rails-payer")).balance, 5000, "nothing left the wallet");
  delete process.env.YEBENTE_TELEBIRR_HOST;
});

test("health probes the quote path, not the homepage: a 5xx or a timeout is down, a 404 is up", async () => {
  const mod = await import("../lib/rails.js");
  let probed = "";
  mod.setRailFetcher(async (u) => { probed = String(u); return { status: 200 }; });
  assert.equal((await rails())[0].down, false);
  assert.match(probed, /\.well-known\/lnurlp\/254\d+$/, `probed ${probed}`);
  mod.setRailFetcher(async () => ({ status: 502 }));
  assert.equal((await rails())[0].down, true, "dead pay backend behind a live homepage still shows down");
  mod.setRailFetcher(async () => { throw new Error("socket hang up"); });
  assert.equal((await rails())[0].down, true);
  mod.setRailFetcher(async () => ({ status: 404 }));
  assert.equal((await rails())[0].down, false, "the router answered; the probe number is just unknown");
  mod.setRailFetcher(async () => ({ status: 200 }));
});

test("down rails sort last, so the app opens on one that works", async () => {
  const mod = await import("../lib/rails.js");
  process.env.YEBENTE_TELEBIRR = "on";
  process.env.YEBENTE_TELEBIRR_HOST = "pay.example.et";
  mod.setRailFetcher(async (u) => ({ status: String(u).includes("bitcoin.co.ke") ? 503 : 200 }));
  const list = await rails();
  assert.deepEqual(list.map((r) => r.id), ["telebirr", "mpesa"]);
  assert.equal(list[1].down, true);
  assert.equal(list[0].down, false);
  delete process.env.YEBENTE_TELEBIRR;
  delete process.env.YEBENTE_TELEBIRR_HOST;
  mod.setRailFetcher(async () => ({ status: 200 }));
});

test("the direct rail reports down while its float cannot cover the smallest payout", async () => {
  const NEEDED = { MPESA_B2C_CONSUMER_KEY: "ck", MPESA_B2C_CONSUMER_SECRET: "cs", MPESA_B2C_SHORTCODE: "600000",
    MPESA_B2C_INITIATOR: "apiop", MPESA_B2C_INITIATOR_PASSWORD: "x", MPESA_B2C_CERT: "pem",
    YEBENTE_B2C_CALLBACK_SECRET: "0123456789abcdef", YEBENTE_B2C: "on", YEBENTE_SHOW_TEST_FEATURES: "on",
    MPESA_ENVIRONMENT: "sandbox", YEBENTE_B2C_FLOAT_KES: "0" };
  Object.assign(process.env, NEEDED);
  const mod = await import("../lib/rails.js");
  mod.setRailFetcher(async () => ({ status: 200 }));
  assert.equal((await rails()).find((r) => r.direct).down, true, "empty float: down, not silently failing at quote time");
  process.env.YEBENTE_B2C_FLOAT_KES = "20000";
  assert.equal((await rails()).find((r) => r.direct).down, false);
  for (const k of Object.keys(NEEDED)) delete process.env[k];
});

// A parseable invoice for any amount, as in yebente-send-node-down.test.mjs.
const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function invoice(sats) {
  const hash = crypto.randomBytes(32).toString("hex");
  const w5 = (hex) => [...Buffer.from(hex, "hex")].map((b) => b.toString(2).padStart(8, "0")).join("").padEnd(260, "0").match(/.{5}/g).map((b) => parseInt(b, 2));
  const words = [...Array(7).fill(0), 1, 1, 20, ...w5(hash), ...Array(104).fill(0)];
  return `lnbc${sats * 10}n1` + words.map((w) => BECH[w]).join("") + "qqqqqq";
}

test("a rail invoice above its quote is refused before anything moves", async () => {
  const w = await (await api.POST(new Request("https://altradits.test/api/yebente/wallet/create", {
    method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "9.9.9.10" },
    body: JSON.stringify({ pin: "604392", handle: "rails-maxsats", device: device() }),
  }))).json();
  await yw.credit({ walletId: w.wallet.id, sats: 20000, kind: "receive", ref: "fund-maxsats" });
  const send = (body) => api.POST(new Request("https://altradits.test/api/yebente/wallet/send", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${w.session}` },
    body: JSON.stringify({ pin: "604392", ...body }),
  }));
  const r = await send({ to: invoice(5000), maxSats: 1000 });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /above the quoted 1,000\. Nothing was taken/);
  assert.equal((await yw.walletByHandle("rails-maxsats")).balance, 20000, "not a sat moved");
  const ok = await send({ to: invoice(500), maxSats: 1000 });
  assert.equal(ok.status, 501, "inside the quote: past the guard, stopped only by the missing node");
  assert.match((await ok.json()).error, /isn't switched on yet/);
  assert.equal((await yw.walletByHandle("rails-maxsats")).balance, 20000);
});

test("airtel-tz stays hidden until the switch plus settings are all present", async () => {
  const air = await import("../lib/airtel.js");
  air.setAirtelFetcher(async () => Response.json({ access_token: "tok" }));
  const ids = async () => (await rails()).map((r) => r.id);
  assert.ok(!(await ids()).includes("airtel-tz"), "nothing configured: hidden");
  process.env.AIRTEL_TZ = "on";
  assert.ok(!(await ids()).includes("airtel-tz"), "switch without settings: hidden");
  Object.assign(process.env, { AIRTEL_TZ_ENV: "sandbox", AIRTEL_TZ_CLIENT_ID: "id", AIRTEL_TZ_CLIENT_SECRET: "secret" });
  assert.ok(!(await ids()).includes("airtel-tz"), "sandbox creds: hidden until test features show");
  process.env.YEBENTE_SHOW_TEST_FEATURES = "on";
  const list = await rails();
  assert.ok(list.map((r) => r.id).includes("airtel-tz"), "a setting, no code: the button appears");
  const tz = list.find((r) => r.id === "airtel-tz");
  assert.deepEqual([tz.currency, tz.dial, tz.country], ["TZS", "255", "Tanzania"]);
  for (const k of ["AIRTEL_TZ", "AIRTEL_TZ_ENV", "AIRTEL_TZ_CLIENT_ID", "AIRTEL_TZ_CLIENT_SECRET", "YEBENTE_SHOW_TEST_FEATURES"]) delete process.env[k];
  air.setAirtelFetcher(async () => { throw new Error("no network in tests"); });
});

test("airtel health is the OAuth sign-in: Tando down reorders to airtel first", async () => {
  const mod = await import("../lib/rails.js");
  const air = await import("../lib/airtel.js");
  Object.assign(process.env, { AIRTEL_TZ: "on", AIRTEL_TZ_ENV: "sandbox", AIRTEL_TZ_CLIENT_ID: "id", AIRTEL_TZ_CLIENT_SECRET: "secret", YEBENTE_SHOW_TEST_FEATURES: "on" });
  air.setAirtelFetcher(async () => { throw new Error("no network in tests"); });
  assert.equal((await rails()).find((r) => r.id === "airtel-tz").down, true, "sign-in refused: down");
  air.setAirtelFetcher(async () => Response.json({ access_token: "tok" }));
  assert.equal((await rails()).find((r) => r.id === "airtel-tz").down, false, "sign-in works: up");
  // The simulated failover demo: Tando down, Airtel up, the list reorders.
  mod.setRailFetcher(async (u) => ({ status: String(u).includes("bitcoin.co.ke") ? 503 : 200 }));
  const list = await rails();
  assert.deepEqual(list.map((r) => r.id), ["airtel-tz", "mpesa"]);
  assert.equal(list[0].down, false);
  assert.equal(list[1].down, true);
  for (const k of ["AIRTEL_TZ", "AIRTEL_TZ_ENV", "AIRTEL_TZ_CLIENT_ID", "AIRTEL_TZ_CLIENT_SECRET", "YEBENTE_SHOW_TEST_FEATURES"]) delete process.env[k];
  mod.setRailFetcher(async () => ({ status: 200 }));
  air.setAirtelFetcher(async () => { throw new Error("no network in tests"); });
});

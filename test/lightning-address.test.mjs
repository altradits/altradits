import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-lnaddr-"));
process.env.LIGHTNING_ADDR_FILE = path.join(dir, "addrs.json");
process.env.SPARK_MINTER_FILE = path.join(dir, "minter.json");
const ln = await import("../lib/lightning-address.mjs");
const adapter = await import("../selfcustody/assets/spark-wallet.js");

const PUB1 = "02" + "ab".repeat(32);
const PUB2 = "03" + "cd".repeat(32);

test("name and pubkey validation", () => {
  assert.equal(ln.validName("  Satoshi.1 "), "satoshi.1");
  assert.equal(ln.validName("ab"), null);
  assert.equal(ln.validName("a".repeat(31)), null);
  assert.equal(ln.validName("bad name"), null);
  assert.equal(ln.validName("admin"), null);
  assert.equal(ln.validName("altradits"), null);
  assert.equal(ln.validPubkey(PUB1), PUB1);
  assert.equal(ln.validPubkey(PUB1.toUpperCase()), PUB1);
  assert.equal(ln.validPubkey("04" + "ab".repeat(32)), null);
  assert.equal(ln.validPubkey("02short"), null);
});

test("register binds name to pubkey idempotently and refuses takeover", () => {
  const first = ln.registerName("Buza", PUB1);
  assert.equal(first.created, true);
  assert.equal(first.address, "buza@altradits.com");
  assert.equal(ln.lookupName("buza"), PUB1);
  const again = ln.registerName("buza", PUB1);
  assert.equal(again.created, false);
  assert.throws(() => ln.registerName("buza", PUB2), (e) => e.status === 409);
  assert.throws(() => ln.registerName("bad name", PUB1), (e) => e.status === 400);
});

test("store file is owner-only", () => {
  ln.registerName("one-more-name", PUB2);
  const mode = fs.statSync(path.join(dir, "addrs.json")).mode & 0o777;
  assert.equal(mode, 0o600);
});

test("minting delegates the receive to the registered pubkey", async () => {
  const calls = [];
  ln._test.setMinterWallet({
    createLightningInvoice: async (args) => { calls.push(args); return { invoice: { encodedInvoice: "lnbc10u1fake" } }; },
  });
  const pr = await ln.mintInvoiceFor("buza", 1000);
  assert.equal(pr, "lnbc10u1fake");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].amountSats, 1000);
  assert.equal(calls[0].receiverIdentityPubkey, PUB1);
  await assert.rejects(() => ln.mintInvoiceFor("nobody-here", 1000), (e) => e.status === 404);
});

test("adapter lightning address shape", () => {
  assert.ok(adapter._test.isLightningAddress("buza@altradits.com"));
  assert.ok(adapter._test.isLightningAddress("a.b-c_d@altradits.com"));
  assert.ok(!adapter._test.isLightningAddress("ab@altradits.com"));
  assert.ok(!adapter._test.isLightningAddress("not-an-address"));
});

test("registration fails closed when the custodial check is unavailable (UNI-06)", () => {
  // Subprocess with a corrupt custodial store: walletByHandle throws, and the
  // name must NOT register (never shadow a custodial wallet by accident).
  const corrupt = fs.mkdtempSync(path.join(os.tmpdir(), "ye-failclosed-"));
  fs.writeFileSync(path.join(corrupt, "db.json"), "not json");
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const script = `
    const { Readable } = await import("node:stream");
    const ln = await import(${JSON.stringify(path.join(root, "lib/lightning-address.mjs"))});
    const body = JSON.stringify({ name: "failclosed9", pubkey: "02" + "ab".repeat(32) });
    const req = Readable.from([Buffer.from(body)]);
    req.method = "POST"; req.headers = {}; req.socket = { remoteAddress: "127.0.0.1" };
    let status = 0, payload = "";
    const res = { writeHead(c) { status = c; }, end(b) { payload = String(b || ""); } };
    await ln.handleLightningAddress(req, res, new URL("https://altradits.test/api/lnaddr/register"));
    console.log(JSON.stringify({ status, payload, lookup: ln.lookupName("failclosed9") }));
  `;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: root, encoding: "utf8", timeout: 60000,
    env: { ...process.env, YEBENTE_WALLETS: "on", DATA_DIR: corrupt,
      LIGHTNING_ADDR_FILE: path.join(corrupt, "addrs.json"),
      SPARK_MINTER_FILE: path.join(corrupt, "minter.json") },
  });
  const got = JSON.parse(out.trim().split("\n").pop());
  assert.equal(got.status, 503);
  assert.match(got.payload, /Name check unavailable/);
  assert.equal(got.lookup, null);
});

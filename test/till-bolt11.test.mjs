// The till's local BOLT11 hash reader (assets/till-core.js bolt11Hash):
// cross-checked against the server's own parser (lib/lightning.js) so the
// shop ding and receipt poll key off the same hash the invoice contains,
// even when an invoice response carries no hash field. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";

process.env.DATA_DIR = process.env.DATA_DIR || "/tmp";
const { bolt11PaymentHash } = await import("../lib/lightning.js");

const src = fs.readFileSync(new URL("../assets/till-core.js", import.meta.url), "utf8");
const stubEl = () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} });
const sandbox = {
  document: { createElement: stubEl, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} },
  navigator: {}, location: { href: "http://localhost/" }, console,
};
sandbox.window = sandbox;
const ctx = vm.createContext(sandbox);
const Till = vm.runInContext(src + "\nTill;", ctx);

// --- a real BOLT11-shaped invoice with a valid bech32 checksum ---------------
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const polymod = (values) => {
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3][i];
  }
  return chk;
};
const hrpExpand = (hrp) => [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
const bech32 = (hrp, words) => {
  const pm = polymod(hrpExpand(hrp).concat(words).concat([0, 0, 0, 0, 0, 0])) ^ 1;
  const check = [...Array(6)].map((_, i) => (pm >> (5 * (5 - i))) & 31);
  return hrp + "1" + words.concat(check).map((w) => CHARSET[w]).join("");
};
const hashWords = (hex) => [...Buffer.from(hex, "hex")].map((b) => b.toString(2).padStart(8, "0")).join("").padEnd(260, "0").match(/.{5}/g).map((b) => parseInt(b, 2));
const makeInvoice = (hashHex) => bech32("lnbc10n",
  [...Array(7).fill(0), 1, 1, 20, ...hashWords(hashHex), 6, 0, 3, 0, 0, 0, ...Array(104).fill(0)]);

test("bolt11Hash reads the same payment hash as the server parser", () => {
  const hash = crypto.randomBytes(32).toString("hex");
  const pr = makeInvoice(hash);
  assert.equal(bolt11PaymentHash(pr), hash, "the fixture is a valid invoice for the server parser");
  assert.equal(Till.bolt11Hash(pr), hash, "the till reads the identical hash");
  assert.equal(Till.bolt11Hash(pr.toUpperCase()), hash, "uppercase invoices read too");
});

test("bolt11Hash refuses malformed invoices instead of guessing", () => {
  const hash = crypto.randomBytes(32).toString("hex");
  const pr = makeInvoice(hash);
  const flipped = pr.slice(0, -1) + (pr.endsWith("q") ? "p" : "q");
  assert.equal(Till.bolt11Hash(flipped), null, "a bad checksum never yields a hash");
  assert.equal(Till.bolt11Hash(""), null);
  assert.equal(Till.bolt11Hash("not-an-invoice"), null);
  assert.equal(Till.bolt11Hash(pr.slice(0, 40)), null, "a truncated invoice never yields a hash");
});

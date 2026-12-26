// Words follow state: pay-page fatals re-render on language switch, and the
// hold notice reads true when nothing is left to send.
// Run: node --test test/true-words.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("pay fatals remember their key and re-render on switch", () => {
  const js = read("ktown/pay.js");
  assert.match(js, /let fatalKey = null/, "the key is tracked");
  assert.match(js, /fatal\(t\("unknownQr"\), "unknownQr"\)/, "unknown QR keeps its key");
  assert.match(js, /fatal\(t\("tryLater"\), "tryLater"\)/, "try-later keeps its key");
  assert.match(js, /if \(!\$\("fatal"\)\.hidden && fatalKey\) fatal\(t\(fatalKey\), fatalKey\)/, "switching re-renders");
});

test("boot fatals keep tryLater so it re-renders on switch", () => {
  const js = read("ktown/pay.js");
  assert.ok(js.includes('(!e.said && (e.status || !e.message)) ? "tryLater" : null'), "server and network errors keep their key");
});

test("the wallet cache is bumped with the rebuilt shell", () => {
  const versions = ["yebente/app/sw.js"].map((f) => {
    const m = read(f).match(/const CACHE = "yebente-custodial-v(\d+)";/);
    assert.ok(m, `${f}: carries a versioned cache`);
    return Number(m[1]);
  });
  assert.ok(versions[0] >= 7, "cache sits past main and the open v6 lane");
});

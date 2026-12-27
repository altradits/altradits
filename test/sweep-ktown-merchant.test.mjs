// kTown merchant sweep: the QR tab never sits there doing nothing. Signed
// out, showScreen() forces the Settings screen, so a visible QR tab was a
// dead end on first run: tapping it changed nothing. The tab now hides until
// register or log in puts a merchant in place. Static guards, like
// ktown-fit: the live proof is opening /ktown with no session.
// Run: node --test test/sweep-ktown-merchant.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const app = read("ktown/app.js");
const page = read("ktown/index.html");
const sw = read("ktown/sw.js");

test("merchant QR tab: hidden while signed out, back after sign in", () => {
  const body = app.match(/function showScreen\(which\) \{([\s\S]*?)\n\}/)[1];
  assert.match(body, /\$\("tab-qr"\)\.hidden = !merchant/,
    "ktown/app.js: showScreen hides the QR tab exactly while no merchant is set");
  assert.match(body, /if \(!merchant\) which = "settings"/,
    "ktown/app.js: showScreen still falls back to Settings with no merchant");
  for (const id of ["tab-qr", "tab-settings"])
    assert.match(page, new RegExp(`id="${id}"`),
      `ktown/index.html: the ${id} button still exists (toggled, not deleted)`);
});

test("merchant app ships the fix to installed apps", () => {
  assert.match(sw, /const CACHE = "ktown-v\d+"/,
    "ktown/sw.js: a versioned cache");
  assert.doesNotMatch(sw, /ktown-v11/,
    "ktown/sw.js: the cache moved past v11, so installed apps fetch the new app.js");
  assert.match(sw, /"\/ktown\/app\.js"/,
    "ktown/sw.js: app.js stays in the cached shell");
});

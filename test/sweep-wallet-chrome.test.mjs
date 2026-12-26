// Wallet chrome sweep: every PIN field and per-phone Remove button in
// PhonesAndSecurity carries a spoken name, so screen reader and voice
// users can tell the fields apart. Run: node --test test/sweep-wallet-chrome.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("every PIN input in PhonesAndSecurity has a spoken name", () => {
  const src = read("yebente/src/components/PhonesAndSecurity.tsx");
  const inputs = [...src.matchAll(/<input\b[\s\S]*?\/>/g)].filter((m) => m[0].includes('type="password"'));
  assert.equal(inputs.length, 5, `expected 5 PIN inputs, found ${inputs.length}`);
  for (const m of inputs) {
    assert.ok(m[0].includes("aria-label"), `a PIN input has no spoken name: ${m[0].slice(0, 80)}`);
  }
});

test("each PIN name contains its visible placeholder text", () => {
  const src = read("yebente/src/components/PhonesAndSecurity.tsx");
  for (const [placeholder, label] of [
    ["Old PIN", "Old PIN"],
    ["New PIN", "New PIN"],
    ["Again", "New PIN again"],
  ]) {
    assert.match(src, new RegExp(`placeholder="${placeholder}" aria-label="${label}"`), `${placeholder} keeps its name`);
  }
  assert.match(src, /placeholder="PIN" aria-label="PIN to cancel recovery"/, "cancel PIN is named");
  assert.match(src, /placeholder="PIN" aria-label="PIN to remove phone"/, "remove PIN is named");
});

test("each phone Remove button names its own phone", () => {
  const src = read("yebente/src/components/PhonesAndSecurity.tsx");
  const hits = src.split(">Remove</button>").length - 1;
  assert.equal(hits, 1, `expected 1 Remove button template, found ${hits}`);
  const tag = src.slice(src.lastIndexOf("<button", src.indexOf(">Remove</button>")), src.indexOf(">Remove</button>"));
  assert.ok(tag.includes("aria-label"), "the Remove button has no spoken name");
  assert.ok(tag.includes("Remove this phone") && tag.includes("Remove phone added"), "Remove names this phone vs each dated phone");
});

test("wallet chrome labels use short plain copy", () => {
  const src = read("yebente/src/components/PhonesAndSecurity.tsx");
  assert.ok(!src.includes("—"), "no em-dashes in wallet chrome copy");
  for (const m of src.matchAll(/aria-label="([^"]+)"/g)) {
    assert.ok(m[1].split(" ").length <= 5, `label too long: ${m[1]}`);
  }
});

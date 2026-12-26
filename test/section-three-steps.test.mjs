import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("three-steps: the three steps keep their meaning", () => {
  const html = read("index.html");
  const ol = (html.match(/<ol class="steps">[\s\S]*?<\/ol>/) || [""])[0];
  assert.ok(ol.includes("<b>Register your M-Pesa number.</b>"), "step 1 title kept");
  assert.ok(ol.includes("6-digit PIN"), "step 1 keeps the PIN");
  assert.ok(ol.includes("<b>Print your QR.</b>"), "step 2 title kept");
  assert.ok(ol.includes("<b>Money lands in your M-Pesa.</b>"), "step 3 title kept");
  assert.ok(ol.includes("with its code"), "step 3 keeps the M-Pesa code");
  assert.ok(ol.includes("every payment in your history"), "step 3 keeps the history");
  assert.equal((ol.match(/<li>/g) || []).length, 3, "exactly three steps");
});

test("three-steps: no repetition of the hero, pilot, or FAQ lines", () => {
  const html = read("index.html");
  const ol = (html.match(/<ol class="steps">[\s\S]*?<\/ol>/) || [""])[0];
  assert.ok(!ol.includes("It takes a few minutes"), "registration time lives only in the FAQ");
  assert.ok(!ol.includes("Get paid in shillings"), "hero already says the shop gets shillings");
  assert.ok(!ol.includes("—"), "no em-dashes in the steps");
});

test("three-steps: open airy rows, not boxed cards", () => {
  const html = read("index.html");
  const css = (html.match(/<style>[\s\S]*?<\/style>/) || [""])[0];
  assert.match(css, /\.steps li\{[^}]*padding:1\.[3-9]rem/, "roomy row padding");
  assert.match(css, /\.steps li\{[^}]*border-top:1px solid var\(--line\)/, "hairline dividers");
  assert.ok(!css.match(/\.steps li\{[^}]*background:/), "no card background on rows");
  assert.ok(!css.match(/\.steps li\{[^}]*border-radius/), "no card radius on rows");
  assert.ok(!css.match(/\.steps[^{]*\{[^}]*scale\(/), "no hover scale on rows");
});

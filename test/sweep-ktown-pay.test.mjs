// Sweep ktown-pay: the paid confirmation is not a dead end. After a
// successful payment the customer can start a new payment without a
// browser refresh, and the confirmation is announced to screen readers.
// Run: node --test test/sweep-ktown-pay.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const html = read("ktown/pay.html");
const js = read("ktown/pay.js");

const paidSection = (html.match(/<section id="view-paid"[\s\S]*?<\/section>/) || [])[0] || "";

test("paid view: a new-payment action leaves the confirmation", () => {
  assert.ok(paidSection, "ktown/pay.html still has a view-paid section");
  assert.match(paidSection, /id="link-again"/,
    "ktown/pay.html: the paid confirmation holds a new-payment button");
  assert.match(paidSection, /data-i18n="newPayment"/,
    "ktown/pay.html: the button label is localised through data-i18n");
});

test("paid view: the confirmation is announced to screen readers", () => {
  assert.match(paidSection, /id="paid-title" role="status"/,
    "ktown/pay.html: the paid heading carries role=status");
});

test("paid view: the button returns to the amount view in both languages", () => {
  assert.match(js, /newPayment: "New payment"/,
    "ktown/pay.js: the English new-payment label exists");
  assert.match(js, /newPayment: "Malipo mapya"/,
    "ktown/pay.js: the Kiswahili new-payment label exists");
  const handler = (js.match(/\$\("link-again"\)\.addEventListener\("click", \(\) => \{[\s\S]*?\}\);/) || [])[0] || "";
  assert.ok(handler, "ktown/pay.js wires a click handler for link-again");
  assert.match(handler, /\$\("view-paid"\)\.hidden = true/,
    "ktown/pay.js: the handler hides the paid view");
  assert.match(handler, /\$\("view-pay"\)\.hidden = false/,
    "ktown/pay.js: the handler shows the amount view again");
  assert.match(handler, /refreshReceive\(\)/,
    "ktown/pay.js: the handler refreshes the amount state");
});

test("paid view: no em-dash in the new copy", () => {
  const btn = (paidSection.match(/id="link-again"[^>]*>[^<]*/) || [])[0] || "";
  assert.doesNotMatch(btn, /—/, "the button label holds no em-dash");
});

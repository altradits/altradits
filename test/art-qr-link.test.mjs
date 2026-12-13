// QR screen next steps: a fresh artist sees the buyer link with copy,
// plus a first-work prompt while works are empty. Static wiring checks
// over the shipped page and script.
// Run: node --test test/art-qr-link.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "art/index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "art/app.js"), "utf8");

test("the QR screen shows the buyer link with a copy button", () => {
  assert.ok(html.includes('id="qr-buyer"'), "buyer link element exists");
  assert.ok(html.includes('id="btn-buyer-copy"'), "copy button exists");
  assert.ok(html.includes('data-i18n="buyerPage"'), "buyer label is translated");
  assert.ok(app.includes("qr-buyer") && app.includes("merchant.payUrl"), "link points at the buyer page");
  assert.ok(app.includes("Till.copyText(merchant.payUrl)"), "copy sends the buyer URL");
});

test("empty works prompt the first work and hide once works exist", () => {
  assert.ok(html.includes('id="qr-no-works"'), "prompt element exists");
  assert.ok(html.includes('id="btn-goto-works"'), "prompt button exists");
  assert.ok(html.includes('data-i18n="addFirstWork"'), "prompt is translated");
  assert.ok(app.includes("qr-no-works") && app.includes("merchant.works"), "prompt follows the works list");
  assert.ok(app.includes("works-list") && app.includes("showScreen"), "prompt opens the works editor");
});

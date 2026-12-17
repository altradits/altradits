// Review list rendering: newest five first, the rest behind Show every
// review, deep links expand the list, terminals mount on every paint.
// Run: node --test test/reviews-render.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "tracker.html"), "utf8");
const js = fs.readFileSync(path.join(root, "assets/tracker.js"), "utf8");

test("five first, the rest behind a button, hash links expand", () => {
  assert.match(html, /id="moreReviews" hidden/);
  assert.match(js, /paintReviews\(T\.reviews\.slice\(0, 5\)\)/);
  assert.match(js, /location\.hash\.startsWith\("#review-"\)/);
  assert.match(js, /scrollIntoView/);
});

test("terminals mount after every paint, never twice", () => {
  assert.match(js, /const mountAll = \(\) =>/);
  assert.ok(js.indexOf("const mountAll = () =>") < js.indexOf("const expandReviews = () =>"), "mountAll is initialized before expandReviews can run on a hash deep-link");
  assert.match(js, /getElementById\(location\.hash\.slice\(1\)\)/, "hash lookup uses getElementById instead of querySelector");
  assert.match(js, /querySelector\(`\[data-pract="\$\{t\._k\}"\]:empty`\)/);
  assert.match(js, /expandReviews = \(\) => \{ paintReviews\(T\.reviews\); mountAll\(\);/);
});

test("api failure leaves a message in every live section", () => {
  assert.match(js, /\["reviews", "billboard", "journey", "remembered", "rules", "projects", "done", "miles"\]/);
});

// Clear-panels section: airy open rows, no card sameness, no repeated claims.
// Run: node --test test/section-clear-panels.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const home = read("index.html");
const section = home.slice(
  home.indexOf("<h2>Clear for everyone at the till</h2>"),
  home.indexOf("<h2>Three names, one project</h2>"),
);

test("clear-panels: the heading and all three points survive", () => {
  assert.ok(section.length > 100, "section sits between its heading and the next section");
  const blocks = [...section.matchAll(/<section>\s*<h3>([^<]+)<\/h3>\s*<p>([^<]+)<\/p>\s*<\/section>/g)];
  assert.equal(blocks.length, 3, "exactly three h3 plus one-paragraph points");
  assert.match(blocks[0][1], /Any Lightning wallet works/, "point 1: any wallet");
  assert.match(blocks[1][1], /kTown is free for shops/, "point 2: free for shops");
  assert.match(blocks[2][1], /kTown never holds money/, "point 3: never holds money");
  for (const [, head, body] of blocks) {
    assert.ok(head.split(" ").length <= 6, `"${head}": headline stays short`);
    for (const sentence of body.split(".").map((s) => s.trim()).filter(Boolean)) {
      assert.ok(sentence.split(" ").length <= 12, `"${sentence}": sentences stay short`);
    }
  }
});

test("clear-panels: no card chrome, no kickers, no em-dashes", () => {
  assert.ok(!section.includes("pillars") && !section.includes("panel"), "old card classes are gone");
  assert.ok(!section.includes('class="tag"'), "tracked micro-kickers are gone");
  assert.ok(!section.includes("—"), "no em-dashes in the copy");
  const css = home.slice(home.indexOf("<style>"), home.indexOf("</style>"));
  assert.ok(!css.includes(".pillars") && !css.includes(".panel"), "old card CSS is gone");
  assert.ok(/\.till-points\{[^}]*gap:2\.75rem/.test(css), "rows breathe with a wide gap");
  assert.ok(!/\.till-points[^{]*\{[^}]*(box-shadow|border-radius|background:)/.test(css), "rows carry no card chrome");
});

test("clear-panels: nothing the hero, pilot or siblings already say", () => {
  for (const repeat of ["full price", "checks the exact shillings", "pays in sats", "shop's number", "payment in your history", "One QR on the counter", "Print your QR"]) {
    assert.ok(!section.includes(repeat), `section repeats nothing: "${repeat}" is gone`);
  }
});

test("clear-panels: neighbors untouched (hero, pilot, questions, closing)", () => {
  assert.ok(home.includes("<h1>Take bitcoin. <em>Get M-Pesa.</em></h1>"), "hero headline intact");
  assert.equal((home.match(/<span class="kicker">/g) || []).length, 2, "pilot contrast keeps both cards");
  assert.equal((home.match(/<details>/g) || []).length, 10, "all ten questions intact");
  assert.ok(home.includes('id="pilot-cta"'), "closing pilot block intact");
});

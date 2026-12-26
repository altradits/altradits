// Three names section: airy definition list, names and links pinned, no hero echo.
// Run: node --test test/section-three-names.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const section = html.slice(html.indexOf("<h2>Three names, one project</h2>"), html.indexOf('<div class="faq"'));

test("the heading and all three names survive", () => {
  assert.ok(section.startsWith("<h2>Three names, one project</h2>"), "heading intact");
  for (const name of ["Altradits", "Ye₿ente", "kTown"]) {
    assert.ok(section.includes(`<dt><b>${name}</b></dt>`), `name kept: ${name}`);
  }
});

test("all three onward links survive with exact targets and labels", () => {
  for (const [href, label] of [["/portfolio", "See both products"], ["/wallet-guide", "Read the guide"], ["/ktown", "Get kTown"]]) {
    assert.ok(section.includes(`<a href="${href}">${label}</a>`), `link kept: ${label} -> ${href}`);
  }
});

test("no repetition of the hero or pilot lines", () => {
  assert.doesNotMatch(section, /takes bitcoin/i, "kTown row does not echo the hero headline");
  assert.doesNotMatch(section, /You get M-Pesa/i, "kTown row does not echo the hero subline");
  assert.doesNotMatch(section, /One QR/i, "no QR line (the join section owns it)");
  assert.doesNotMatch(section, /—/, "no em-dashes in the section");
});

test("short sentences only", () => {
  const text = section.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const words = sentence.split(" ").filter(Boolean).length;
    assert.ok(words <= 12, `short sentence (${words} words): ${sentence}`);
  }
});

test("airy rows: hairline dividers and generous padding, no cards", () => {
  assert.match(html, /\.names div\{[^}]*padding:1\.5rem 0/, "rows breathe");
  assert.match(html, /\.names div\{[^}]*border-top:1px solid var\(--line\)/, "hairline dividers");
  assert.doesNotMatch(section, /class="(card|plain|steps|btn)/, "no card, button or bullet-list chrome");
  assert.ok(!html.includes(".names div:hover"), "no hover motion on the rows");
});

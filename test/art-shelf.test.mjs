// Mchoro shelf: the sample data is exactly 9 products (1 per category)
// across 5 creatives, mock mode is fenced to ?mock=1 and labeled, and the
// shelf styling ships. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const KINDS = ["music", "film", "art", "photo", "fashion", "words", "craft", "stage", "other"];

function mockStudios() {
  const window = {};
  vm.runInNewContext(read("art/mock-shelf.js"), { window });
  return window.MockShelf;
}

test("sample shelf: 5 creatives, 9 products, 1 per category", () => {
  const studios = mockStudios();
  assert.equal(studios.length, 5);
  const works = [...studios.flatMap((s) => s.works)];
  assert.equal(works.length, 9);
  assert.deepEqual([...works.map((w) => w.kind)].sort(), [...KINDS].sort(), "one product per category");
  assert.equal(new Set(works.map((w) => w.id)).size, 9, "ids unique");
  for (const s of studios) {
    assert.ok(s.shop && s.bio, `${s.id}: named with bio`);
    assert.ok(s.id.startsWith("mock-"), `${s.id}: mock ids never collide with real ones`);
    for (const w of s.works) {
      assert.ok(w.title && Number.isInteger(w.kes) && w.kes >= 1 && w.fulfil, `${w.id}: priced with fulfil line`);
      assert.match(w.cover, /^#[0-9a-f]{6}$/, `${w.id}: valid cover color`);
      assert.ok(w.blurb, `${w.id}: one-line blurb`);
      assert.equal(w.img, false, `${w.id}: covers drawn, never fetched`);
    }
  }
});

test("mock mode is fenced to ?mock=1 and labeled sample", () => {
  const js = read("art/gallery.js");
  assert.match(js, /mock=1/, "mock needs the flag");
  assert.ok(js.includes("window.MockShelf"), "mock reads the sample file");
  assert.ok(js.includes("sample-note"), "sample banner shows in mock mode");
  assert.ok(js.includes("det-note"), "detail marks sample threads");
  const html = read("art/gallery.html");
  assert.ok(html.includes('src="/art/mock-shelf.js"'), "sample file loads with the page");
  assert.ok(html.includes('id="sample-note"'), "sample banner exists");
  assert.ok(html.includes('id="view-detail"'), "detail card exists");
  assert.ok(html.includes("Sample shelf"), "fallback labels the shelf before JS runs");
});

test("the shelf styling ships; new copy stays plain", () => {
  const css = read("art/style.css");
  for (const sel of [".shelf-row", ".shelf-card", ".shelf-cover", ".shelf-plank", ".det-cover", ".shelf-title"]) {
    assert.ok(css.includes(sel), `${sel} styled`);
  }
  for (const f of ["art/mock-shelf.js", "art/gallery.js", "art/gallery.html"]) {
    assert.doesNotMatch(read(f), /—/, `${f}: no em-dashes`);
  }
});

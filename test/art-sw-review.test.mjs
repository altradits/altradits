// Baraza language review sheet (#748): every row renders, and the sheet
// stays complete as the art pages change. The sheet is the source of
// truth; these checks prove each listed string is in the named source.
// Run: node --test test/art-sw-review.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const SHEET = "docs/art-sw-review.md";
const PAGES = {
  studio: { files: ["art/index.html", "art/app.js"], html: "art/index.html", js: "art/app.js" },
  pay: { files: ["art/pay.html", "art/pay.js", "art/dm.js"], html: "art/pay.html", js: "art/pay.js" },
  terms: { files: ["art/terms.html"], html: "art/terms.html", js: null },
};
const SHOWS = new Set(["html", "js", "both", "dead", "static", "template"]);
const MISSING = "(missing)";

// One STR language block from a page script: braces balanced, last key wins.
function strBlock(src, lang) {
  const start = src.indexOf(`${lang}: {`);
  assert.ok(start >= 0, `${lang} block found`);
  let i = src.indexOf("{", start), depth = 0, out = "";
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "{") depth++;
    if (c === "}") { depth--; if (depth === 0) { out += c; break; } }
    out += c;
  }
  return out;
}
function strTable(src, lang) {
  const values = {}, dups = [];
  for (const m of strBlock(src, lang).matchAll(/([A-Za-z0-9_]+):\s*"((?:[^"\\]|\\.)*)"/g)) {
    if (m[1] in values) dups.push(m[1]);
    values[m[1]] = m[2];
  }
  return { values, dups };
}
const core = read("assets/till-core.js");
const appJs = read("art/app.js"), payJs = read("art/pay.js");
// One named top-level table from a script, braces balanced. The till
// core holds the shared words (APP_STR, PAY_STR); each face pack holds
// its overrides (FACE_STR). The shipped table is the merge, face wins.
function namedBlock(src, name) {
  const start = src.indexOf(`${name} = {`);
  assert.ok(start >= 0, `${name} block found`);
  let i = src.indexOf("{", start), depth = 0, out = "";
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "{") depth++;
    if (c === "}") { depth--; if (depth === 0) { out += c; break; } }
    out += c;
  }
  return out;
}
function mergedTable(shared, face, lang) {
  const a = strTable(shared, lang), b = strTable(face, lang);
  return { values: { ...a.values, ...b.values }, dups: [...a.dups, ...b.dups] };
}
const coreApp = namedBlock(core, "APP_STR"), corePay = namedBlock(core, "PAY_STR");
const appFace = namedBlock(appJs, "FACE_STR"), payFace = namedBlock(payJs, "FACE_STR");
const STR = {
  studio: { en: mergedTable(coreApp, appFace, "en"), sw: mergedTable(coreApp, appFace, "sw") },
  pay: { en: mergedTable(corePay, payFace, "en"), sw: mergedTable(corePay, payFace, "sw") },
};
const i18nKeys = (html) => new Set([...html.matchAll(/data-i18n="([A-Za-z0-9]+)"/g)].map((m) => m[1]));
const tKeys = (js) => new Set([...js.matchAll(/\bt\("([A-Za-z0-9_]+)"\)/g)].map((m) => m[1]));

function sheetRows() {
  const rows = [];
  for (const line of read(SHEET).split("\n")) {
    if (!line.startsWith("| ")) continue;
    if (line.startsWith("| Key |") || line.startsWith("| ---")) continue;
    const cells = line.split("|").map((c) => c.trim());
    assert.equal(cells.length, 7, `sheet row has 5 cells: ${line.slice(0, 60)}`);
    const [key, en, sw, page, shows] = cells.slice(1, 6);
    assert.ok(key && en && page && shows, `sheet row is filled: ${line.slice(0, 60)}`);
    assert.ok(PAGES[page], `${key}: known page ${page}`);
    assert.ok(SHOWS.has(shows), `${key}: known Shows ${shows}`);
    rows.push({ key, en, sw, page, shows });
  }
  return rows;
}

test("sheet hygiene: one row per string, no em-dashes, flags kept", () => {
  const sheet = read(SHEET);
  assert.doesNotMatch(sheet, /—/, "sheet: no em-dashes");
  const rows = sheetRows();
  assert.ok(rows.length >= 200, `sheet lists every string (${rows.length} rows)`);
  const keys = rows.map((r) => `${r.page}:${r.key}`);
  assert.equal(new Set(keys).size, keys.length, "sheet page plus key pairs are unique");
  for (let n = 1; n <= 12; n++) assert.ok(sheet.includes(`F${n}.`), `flag F${n} is kept`);
});

test("both languages define the same keys; the known duplicate stays known", () => {
  for (const page of ["studio", "pay"]) {
    const en = new Set(Object.keys(STR[page].en.values));
    const sw = new Set(Object.keys(STR[page].sw.values));
    assert.deepEqual([...en].filter((k) => !sw.has(k)), [], `${page}: no EN-only keys`);
    assert.deepEqual([...sw].filter((k) => !en.has(k)), [], `${page}: no SW-only keys`);
  }
  assert.deepEqual(STR.studio.en.dups, [], "studio: no duplicate keys (F1 closed by the core split)");
  assert.deepEqual(STR.studio.sw.dups, [], "studio SW: no duplicate keys (F1 closed by the core split)");
  assert.deepEqual(STR.pay.en.dups, [], "pay.js: no duplicate keys");
  assert.deepEqual(STR.pay.sw.dups, [], "pay.js SW: no duplicate keys");
});

test("every sheet row renders where the sheet says it does", () => {
  for (const r of sheetRows()) {
    const text = PAGES[r.page].files.map(read).join("\n") + "\n" + core;
    if (r.shows === "html" || r.shows === "js" || r.shows === "both" || r.shows === "dead") {
      assert.equal(STR[r.page].en.values[r.key], r.en, `${r.key}: sheet EN matches the table`);
      assert.equal(STR[r.page].sw.values[r.key], r.sw, `${r.key}: sheet SW matches the table`);
      const html = read(PAGES[r.page].html), js = read(PAGES[r.page].js);
      const inHtml = i18nKeys(html).has(r.key), inJs = tKeys(js + core).has(r.key);
      if (r.shows === "html") assert.ok(inHtml && !inJs, `${r.key}: html only`);
      if (r.shows === "js") assert.ok(inJs && !inHtml, `${r.key}: js only`);
      if (r.shows === "both") assert.ok(inHtml && inJs, `${r.key}: both`);
      if (r.shows === "dead") assert.ok(!inHtml && !inJs, `${r.key}: stays dead (F3)`);
    } else if (r.shows === "template") {
      assert.match(r.en, /\{[A-Za-z]+\}/, `${r.key}: EN names its filled value`);
      const bare = text.replace(/\\/g, "");
      for (const part of r.en.split(/\{[A-Za-z]+\}/)) {
        if (part) assert.ok(bare.includes(part), `${r.key}: EN part renders: ${part.slice(0, 40)}`);
      }
      if (r.sw !== MISSING) {
        for (const part of r.sw.split(/\{[A-Za-z]+\}/)) {
          if (part) assert.ok(bare.includes(part), `${r.key}: SW part renders: ${part.slice(0, 40)}`);
        }
      }
    } else {
      assert.ok(text.includes(r.en), `${r.key}: EN renders: ${r.en.slice(0, 50)}`);
      if (r.sw !== MISSING) assert.ok(text.includes(r.sw), `${r.key}: SW renders: ${r.sw.slice(0, 50)}`);
    }
  }
});

test("short rows are pinned to their exact spot, not just any match", () => {
  const rows = sheetRows();
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  const kinds = [...appJs.match(/const KINDS = \[([^\]]*)\]/)[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
  const sheetKinds = rows.filter((r) => r.key.startsWith("kind-")).map((r) => r.en);
  assert.deepEqual(kinds, sheetKinds, "the 9 kind names match the KINDS array in order (F11)");
  for (const k of ["aria-home", "aria-messages", "aria-fee", "aria-invoice", "aria-thread", "aria-works", "qr-aria-initial"]) {
    const page = byKey[k].page;
    const text = PAGES[page].files.map(read).join("\n");
    assert.ok(text.includes(`aria-label="${byKey[k].en}"`), `${k}: the aria label renders (F9)`);
  }
  assert.ok(core.includes('("span", "word", "bitcoin")'), "print-bitcoin: the card brand word renders from the core (F8)");
});

test("the sheet is complete: every key, fallback, server error and message error is listed", () => {
  const rows = sheetRows();
  const listed = new Set(rows.map((r) => `${r.page}:${r.key}`));
  for (const page of ["studio", "pay"]) {
    for (const k of Object.keys(STR[page].en.values)) assert.ok(listed.has(`${page}:${k}`), `${page}: ${k} is listed`);
    for (const k of i18nKeys(read(PAGES[page].html))) assert.ok(listed.has(`${page}:${k}`), `${page} html: ${k} is listed`);
    for (const k of tKeys(read(PAGES[page].js))) assert.ok(listed.has(`${page}:${k}`), `${page} js: ${k} is listed`);
  }
  const swerr = strBlock(appJs.replace("const SW_ERR = {", "xx: {"), "xx");
  const sharedErr = namedBlock(core, "SW_ERR_SHARED");
  for (const src of [swerr, sharedErr]) {
    for (const m of src.matchAll(/"((?:[^"\\]|\\.)*)":\s*"((?:[^"\\]|\\.)*)"/g)) {
      assert.ok(rows.some((r) => r.en === m[1] && r.sw === m[2]), `SW_ERR pair listed: ${m[1].slice(0, 40)}`);
    }
  }
  const dmThrows = [...read("art/dm.js").matchAll(/throw new Error\("([^"]+)"(\s*\+\s*TEXT_MAX\s*\+\s*"([^"]+)")?\)/g)]
    .map((m) => (m[2] ? `${m[1]}{N}${m[3]}` : m[1]))
    .filter((msg) => msg !== "bad"); // "bad" is an internal marker, never shown
  assert.ok(dmThrows.length >= 8, `dm.js errors found (${dmThrows.length})`);
  for (const msg of dmThrows) assert.ok(rows.some((r) => r.key.startsWith("dm-") && r.en === msg), `dm error listed: ${msg.slice(0, 40)}`);
  const dead = rows.filter((r) => r.shows === "dead").map((r) => r.key).sort();
  assert.deepEqual(dead, ["artistGets", "confirmed", "noNpub", "notConfirmed", "satsApprox"], "the dead set is exactly the 5 known keys (F3)");
});

test("html fallbacks show English before JavaScript runs", () => {
  const fallbacks = (html) => {
    const map = {};
    for (const m of html.matchAll(/data-i18n="([A-Za-z0-9]+)"[^>]*>([^<]*)</g)) {
      (map[m[1]] = map[m[1]] || new Set()).add(m[2]);
    }
    return map;
  };
  const studioFb = fallbacks(read("art/index.html"));
  for (const [k, set] of Object.entries(studioFb)) {
    if (k === "offlineNote") assert.deepEqual([...set], [""], "offlineNote starts empty, JS fills it");
    else if (k === "mpesaName") assert.deepEqual([...set].sort(), ["M-Pesa name (as M-Pesa shows it)", "M-Pesa name, exactly as M-Pesa shows it"].sort(), "mpesaName keeps both fallbacks until F2 is decided");
    else assert.deepEqual([...set], [STR.studio.en.values[k]], `${k}: fallback matches EN`);
  }
  const payFb = fallbacks(read("art/pay.html"));
  for (const [k, set] of Object.entries(payFb)) {
    assert.deepEqual([...set], [STR.pay.en.values[k]], `${k}: fallback matches EN`);
  }
  assert.ok(read("art/pay.html").includes(`<p class="receive" id="loading" role="status">${STR.pay.en.values.loading}</p>`), "pay loading line starts in English");
});

test("terms page keeps 6 terms plus 4 privacy lines in each language", () => {
  const terms = read("art/terms.html");
  const [en, sw] = terms.split('<section lang="sw">');
  assert.equal((en.match(/<li>/g) || []).length, 10, "EN side: 10 paragraphs");
  assert.equal((sw.match(/<li>/g) || []).length, 10, "SW side: 10 paragraphs");
  assert.equal((terms.match(/Sanaa/g) || []).length, 6, "SW side names Sanaa 6 times (F4)");
});

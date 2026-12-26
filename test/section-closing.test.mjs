// Closing section: the homepage ends with one calm push, not a second hero.
// The section keeps its /ktown CTA, says nothing the hero, pilot block or
// siblings already say, and leaves hero, pilot, FAQs, scripts and footer alone.
// Run: node --test test/section-closing.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const section = (html.match(/<section class="closing"[\s\S]*?<\/section>/) || [""])[0];

test("the closing is one labelled section with a short heading, one line and one CTA", () => {
  assert.ok(section, "index.html: closing section present");
  assert.match(section, /aria-labelledby="pilot-cta"/, "closing: labelled by pilot-cta");
  assert.match(section, /<h2 id="pilot-cta">([^<]+)<\/h2>/, "closing: h2 carries the label id");
  const heading = section.match(/<h2 id="pilot-cta">([^<]+)<\/h2>/)[1];
  assert.ok(heading.split(/\s+/).length <= 7, `closing: heading stays short, found "${heading}"`);
  assert.equal([...section.matchAll(/<p>/g)].length, 1, "closing: exactly one line of copy");
  const ctas = [...section.matchAll(/<a class="btn" href="([^"]+)">/g)];
  assert.equal(ctas.length, 1, "closing: exactly one CTA");
  assert.equal(ctas[0][1], "/ktown", "closing: CTA destination stays /ktown");
});

test("the closing repeats nothing the hero, pilot block or siblings already say", () => {
  const rest = html.replace(section, "");
  for (const said of ["Kisumu pilot", "One QR on the counter", "Exact shillings", "takes a few minutes", "limited places", "kTown is free"]) {
    assert.ok(!section.includes(said), `closing: drops the repeated line "${said}"`);
  }
  assert.ok(rest.includes("Pilot in Kisumu"), "pilot block untouched");
  assert.ok(rest.includes("Your till takes bitcoin."), "hero untouched");
});

test("the closing is airy: a quiet divider and generous spacing, no banned dressing", () => {
  const css = (html.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];
  assert.match(css, /\.closing\{[^}]*border-top:1px solid var\(--line\)/, "closing: quiet hairline divider");
  assert.match(css, /\.closing\{[^}]*margin-top:5rem/, "closing: wide gap above the divider");
  assert.match(css, /\.closing\{[^}]*padding:4\.5rem 0 4rem/, "closing: tall airy padding");
  for (const banned of ["linear-gradient", "radial-gradient", "backdrop-filter", "scale(1.05)", "uppercase"]) {
    const rules = [...css.matchAll(/\.closing[^{]*\{[^}]*\}/g)].join(" ");
    assert.ok(!rules.includes(banned), `closing CSS: no ${banned}`);
  }
  assert.ok(!section.includes("—"), "closing copy: no em-dashes");
  assert.ok(!section.includes("class=\"intro\""), "closing: retired intro line gone");
  assert.ok(!css.includes(".intro{"), "closing: retired .intro rule gone");
});

// Portfolio top nav (#667): the kTown pillar link and the Get kTown primary
// CTA share one destination by design. The unified 4-pillar nav (Part of
// #577) requires both on every inner page, so the "repeat" stays.
// Run: node --test test/portfolio-nav.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const html = fs.readFileSync(path.join(process.cwd(), "portfolio.html"), "utf8");
const nav = (html.match(/<nav class="topnav"[^>]*>[\s\S]*?<\/nav>/) || [""])[0];

test("portfolio keeps the kTown pillar link and the Get kTown CTA", () => {
  assert.ok(nav.length > 50, "topnav present");
  assert.ok(nav.includes('<a href="/ktown">kTown</a>'), "pillar link present");
  assert.ok(nav.includes('<a class="launch" href="/ktown">Get kTown</a>'), "primary CTA present");
  assert.equal([...nav.matchAll(/href="\/ktown"/g)].length, 2, "exactly the pillar and the CTA point at /ktown");
});

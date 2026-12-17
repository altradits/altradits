// Three-face top nav (#818): kTown, Ye₿ente and Ndalashi only, on every
// public page. The old Get kTown launch CTA retired with the unified nav;
// hero and in-page CTAs are unchanged, so /ktown appears exactly once here.
// Run: node --test test/portfolio-nav.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const html = fs.readFileSync(path.join(process.cwd(), "portfolio.html"), "utf8");
const nav = (html.match(/<nav class="topnav"[^>]*>[\s\S]*?<\/nav>/) || [""])[0];

test("portfolio top nav shows the three faces only", () => {
  assert.ok(nav.length > 50, "topnav present");
  assert.equal([...nav.matchAll(/<a\b/g)].length, 3, "exactly three links");
  assert.ok(nav.includes('<a href="/ktown">kTown</a>'), "kTown link present");
  assert.ok(nav.includes('<a href="/wallet-guide">Ye₿ente</a>'), "Ye₿ente link present");
  assert.ok(nav.includes('<a href="/ndalashi">Ndalashi</a>'), "Ndalashi link present");
  assert.equal([...nav.matchAll(/href="\/ktown"/g)].length, 1, "only the kTown link points at /ktown");
});

// Unified top nav (#818, Vuka added per Stanley): Shop, Wallet, Till, Vuka and a Donate button, on every
// public page. The old Get kTown launch CTA retired with the unified nav;
// hero and in-page CTAs are unchanged, so /ktown appears exactly once here.
// Run: node --test test/portfolio-nav.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const html = fs.readFileSync(path.join(process.cwd(), "portfolio.html"), "utf8");
const nav = (html.match(/<nav class="topnav"[^>]*>[\s\S]*?<\/nav>/) || [""])[0];

test("portfolio top nav shows the three faces plus Vuka and Donate", () => {
  assert.ok(nav.length > 50, "topnav present");
  assert.equal([...nav.matchAll(/<a\b/g)].length, 5, "three faces plus Vuka and the Donate button");
  assert.ok(nav.includes('<a href="/vuka">Vuka</a>'), "Vuka link present");
  assert.ok(nav.includes('<a class="launch" href="/donate">Donate</a>'), "Donate pill present");
  assert.ok(nav.includes('<a href="/ktown">Shop</a>'), "Shop link present (kTown)");
  assert.ok(nav.includes('<a href="/wallet-guide">Wallet</a>'), "Wallet link present");
  assert.ok(nav.includes('<a href="/ndalashi">Till</a>'), "Till link present (Ndalashi)");
  assert.equal([...nav.matchAll(/href="\/ktown"/g)].length, 1, "only the kTown link points at /ktown");
});

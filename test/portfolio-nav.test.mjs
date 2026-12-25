// Unified top nav (#818, renamed 22 Dec 2026; BlueChat added same day): kTown, Ndalashi, both wallets, Roam, BlueChat, Donate, on every
// public page. The old Get kTown launch CTA retired with the unified nav;
// hero and in-page CTAs are unchanged, so /ktown appears exactly once here.
// Run: node --test test/portfolio-nav.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const html = fs.readFileSync(path.join(process.cwd(), "portfolio.html"), "utf8");
const nav = (html.match(/<nav class="topnav"[^>]*>[\s\S]*?<\/nav>/) || [""])[0];

test("portfolio top nav shows shop faces, both wallets, Roam, BlueChat, Vuka and Donate", () => {
  assert.ok(nav.length > 50, "topnav present");
  assert.equal([...nav.matchAll(/<a\b/g)].length, 8, "shop faces, both wallets, Roam, BlueChat, Vuka plus the Donate button");
  assert.ok(nav.includes('<a class="launch" href="/donate">Donate</a>'), "Donate pill present");
  assert.ok(nav.includes('<a href="/ktown">kTown</a>'), "kTown link present");
  assert.ok(nav.includes('<a href="/yebente/app/">Ye₿ente</a>'), "Ye₿ente custodial link present");
  assert.ok(nav.includes('<a href="/self-custody/">Your keys</a>'), "Your keys self-custody link present");
  assert.ok(nav.includes('<a href="/roam">Roam</a>'), "Roam link present");
  assert.ok(nav.includes('<a href="/bluechat">BlueChat</a>'), "BlueChat link present");
  assert.ok(nav.includes('<a href="/ndalashi">Ndalashi</a>'), "Ndalashi link present");
  assert.ok(nav.includes('<a href="/vuka">Vuka</a>'), "Vuka link present");
  assert.equal([...nav.matchAll(/href="\/ktown"/g)].length, 1, "only the kTown link points at /ktown");
});

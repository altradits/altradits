// Footer section redesign: every link and icon stays, in order, with airy
// grouped spacing and small-screen wrapping. Middot separators are gone,
// replaced by flex gaps so wrapped lines never strand a separator.
// Run: node --test test/section-footer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const html = read("index.html");
const foot = (html.match(/<footer class="sitefoot">[\s\S]*?<\/footer>/) || [""])[0];

test("footer keeps all 11 links in their original order", () => {
  assert.ok(foot.length > 100, "footer found");
  assert.equal([...foot.matchAll(/<a\b/g)].length, 11, "11 links");
  const hrefs = [...foot.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, [
    "https://bitcoin.org/bitcoin.pdf",
    "/ktown",
    "/ktown/terms",
    "/yebente",
    "/wallet-guide",
    "/developer",
    "/contact",
    "https://github.com/altradits",
    "https://www.linkedin.com/in/stanmobitech/",
    "https://x.com/altradits",
    "https://www.tiktok.com/@5tan_lee",
  ]);
});

test("footer keeps whitepaper line, copyright and labeled social icons", () => {
  assert.ok(foot.includes("Bitcoin whitepaper"), "whitepaper link text");
  assert.ok(foot.includes("A purely peer-to-peer version of electronic cash."), "whitepaper quote");
  assert.ok(foot.includes("Satoshi Nakamoto, 2008."), "whitepaper credit");
  assert.ok(foot.includes("© Altradits"), "copyright");
  for (const label of ["GitHub profile", "LinkedIn profile", "X profile", "TikTok profile"]) {
    assert.ok(foot.includes(`aria-label="${label}"`), `names ${label}`);
  }
  assert.equal([...foot.matchAll(/<svg/g)].length, 4, "4 icons");
  assert.ok(!foot.includes("—"), "no em-dash in footer copy");
});

test("footer groups links with airy spacing and no middot separators", () => {
  assert.ok(!foot.includes("·"), "no middot separators stranded on wrap");
  assert.ok(foot.includes('<nav class="sitelinks" aria-label="Footer">'), "core links grouped in a nav");
  assert.ok(foot.includes('<div class="socs">'), "social icons grouped");
  assert.ok(html.includes(".sitelinks{display:flex;flex-wrap:wrap"), "link row wraps with gaps");
  assert.ok(html.includes(".socs{display:flex;flex-wrap:wrap"), "social row wraps with gaps");
  assert.ok(html.includes(".sitefoot{padding:3rem 0 3.5rem"), "airy footer padding");
  assert.ok(html.includes("@media (max-width:560px)"), "small-screen footer rules");
});

test("footer redesign leaves hero, pilot block and FAQs alone", () => {
  assert.ok(html.includes("<h1>Your till takes bitcoin. <em>You get M-Pesa.</em></h1>"), "hero intact");
  assert.ok(html.includes("Open now in Kisumu, with limited places for the first shops."), "pilot block intact");
  assert.equal([...html.matchAll(/<details>/g)].length, 10, "10 FAQs");
});

// Homepage footer: three scannable groups in an editorial rail + content grid.
// The credit line, the labelled nav and the social icon row keep every link,
// icon, href, aria-label and order; flex gaps replace the old middot row.
// Run: node --test test/section2-footer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("index.html", "utf8");
const foot = (html.match(/<footer class="sitefoot">[\s\S]*?<\/footer>/) || [""])[0];
const css = (html.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];

test("footer keeps all 14 links, icons and order", () => {
  assert.ok(foot.length > 100, "footer markup found");
  assert.equal([...foot.matchAll(/<a\b/g)].length, 14, "whitepaper + 9 core links + 4 social icons");
  assert.deepEqual(
    [...foot.matchAll(/href="([^"]*)"/g)].map((m) => m[1]),
    ["https://bitcoin.org/bitcoin.pdf", "/ktown", "/ndalashi", "/ktown/terms", "/yebente", "/wallet-guide",
      "/developer", "/library", "/roam", "/contact", "https://github.com/altradits",
      "https://www.linkedin.com/in/stanmobitech/", "https://x.com/altradits",
      "https://www.tiktok.com/@5tan_lee"],
  );
  for (const label of ["GitHub profile", "LinkedIn profile", "X profile", "TikTok profile"])
    assert.ok(foot.includes(`aria-label="${label}"`), `social keeps its label: ${label}`);
  assert.equal((foot.match(/<svg/g) || []).length, 4, "four icon svgs, no text names");
  assert.ok(html.includes('<a href="/yebente">Ye₿ente wallet</a>'), "wallet anchor byte-identical");
  assert.ok(html.includes('<a href="/wallet-guide">Ye₿ente guide</a>'), "guide anchor byte-identical");
});

test("footer reads as the one site-wide footer: whitepaper line, inline links, social row", () => {
  assert.ok(foot.includes('<p class="wp">Built on the'), "whitepaper line first");
  assert.ok(foot.includes("© Altradits ·"), "credit line kept inline");
  assert.ok(foot.includes('<a href="/ndalashi">Ndalashi</a>'), "Ndalashi in the footer");
  assert.ok(foot.includes('<a href="/library">Library</a>'), "Library in the footer");
  assert.ok(foot.includes('<a href="/roam">Roam</a>'), "Roam in the footer");
  assert.ok(!foot.includes("footgrid") && !foot.includes("footnav"), "no homepage-only footer groups");
  assert.ok(foot.indexOf("bitcoin.org/bitcoin.pdf") < foot.indexOf("© Altradits"), "whitepaper line before the credit");
});

test("footer CSS matches the one site-wide footer markup", () => {
  for (const dead of [".footgrid", ".footnav", ".footmain", ".socials", ".credit"])
    assert.ok(!css.includes(dead), `no homepage-only footer CSS: ${dead}`);
  assert.ok(css.includes(".sitefoot .wp a{color:var(--muted)}"), "whitepaper link styled");
  assert.ok(css.includes(".sitefoot .soc{"), "social icons styled");
});

test("tap targets are padded and the section opens with a rule", () => {
  assert.ok(!css.includes(".footnav"), "no dead footer nav CSS");
  assert.ok(css.includes("min-width:2.75rem;min-height:2.75rem"), "44px social targets");
  assert.ok(css.includes(".sitefoot{padding:clamp(2rem,4vw,3rem) 0 clamp(2.5rem,5vw,3.5rem);"),
    "clamp padding under the top rule");
  assert.ok(css.includes("border-top:1px solid var(--line)"), "top rule kept");
});

test("footer hover and transitions live inside the motion-allowed guard", () => {
  const lines = css.split("\n");
  const guarded = lines.filter((l) => l.startsWith("@media (prefers-reduced-motion:no-preference)")).join("\n");
  const unguarded = lines.filter((l) => !l.startsWith("@media (prefers-reduced-motion")).join("\n");
  assert.ok(guarded.includes(".sitefoot a{transition:color .18s ease}"), "eased footer links for motion-allowed visitors");
  assert.ok(guarded.includes("a.soc:hover"), "social hover guarded");
  assert.ok(guarded.includes(".sitefoot .wp a:hover"), "whitepaper hover guarded");
  assert.ok(!unguarded.includes(".sitefoot") || !/\.sitefoot[^{]*:hover/.test(unguarded), "no footer hover outside the guard");
  assert.ok(!/\.sitefoot[^{]*\{[^}]*transition:/.test(unguarded), "no footer transition outside the guard");
});

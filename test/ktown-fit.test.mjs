// kTown fit: every screen fits one viewport with no page scrolling, on
// every screen height. Static guards for the app shell (a 100dvh column of
// header, content and tab bar; only a content area ever scrolls) and the
// height-driven rules. The live proof is the headless height check with
// screenshots (landscape phones, tablets, desktops, and the portrait
// phones 320x568 to 412x915).
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const css = read("ktown/style.css");

test("kTown shell: one dynamic viewport, the page itself never scrolls", () => {
  assert.match(css, /height:100vh;height:100dvh/,
    "ktown/style.css: the app shell fills 100dvh with a 100vh fallback");
  assert.match(css, /body\.has-tabs,body\.pay\{[^}]*display:flex;flex-direction:column/,
    "ktown/style.css: header, content and tab bar are one column");
  assert.match(css, /body\.has-tabs,body\.pay\{[^}]*overflow:hidden\}/,
    "ktown/style.css: the page clips instead of scrolling");
  assert.match(css, /body\.has-tabs \.wrap,body\.pay \.wrap\{[^}]*flex:1 1 auto;min-height:0;[^}]*overflow-y:auto/,
    "ktown/style.css: only the content area scrolls inside itself");
  assert.doesNotMatch(css, /\.tabs\{[^}]*position:fixed/,
    "ktown/style.css: the tab bar sits in the column, not bolted over content");
  assert.match(css, /env\(safe-area-inset-bottom\)/,
    "ktown/style.css: the tab bar respects the home indicator");
  assert.match(css, /env\(safe-area-inset-top\)/,
    "ktown/style.css: the header respects the notch");
});

test("kTown fit: the QR scales to the free space, forms and history stay usable", () => {
  assert.match(css, /calc\(100dvh - [\d.]+rem\)/,
    "ktown/style.css: the QR width is capped by the viewport height");
  assert.match(css, /max\(16rem,min\(/,
    "ktown/style.css: the QR never shrinks below a scannable 220px plus padding");
  assert.match(css, /input,select\{[^}]*min-height:3rem/,
    "ktown/style.css: inputs stay 48px tall");
  assert.match(css, /\.tx\{[^}]*max-height:20rem;overflow-y:auto/,
    "ktown/style.css: a long history scrolls inside its own list");
  for (const page of ["ktown/index.html", "ktown/pay.html"])
    assert.match(read(page), /viewport-fit=cover/,
      `${page}: the viewport reaches under the notch`);
  assert.match(read("ktown/app.js"), /Till\.keepFocusedVisible\(\)/,
    "ktown/app.js: the keyboard never hides the focused field");
  assert.match(read("assets/till-core.js"), /scrollIntoView\(\{ block: "nearest" \}\)/,
    "assets/till-core.js: the keyboard never hides the focused field");
  assert.match(read("ktown/pay.js"), /Till\.keepFocusedVisible\(\)/,
    "ktown/pay.js: the keyboard never hides the focused field");
});

test("kTown height: landscape phones go two-column, short screens stay scannable", () => {
  assert.match(css, /@media \(orientation: landscape\) and \(max-height:30rem\)\{/,
    "ktown/style.css: landscape phones get their own height-driven layout");
  assert.match(css, /#screen-qr\{display:grid;grid-template-columns:auto 1fr/,
    "ktown/style.css: the merchant code sits beside the shop name and buttons");
  assert.match(css, /#view-invoice\{display:grid;grid-template-columns:auto 1fr/,
    "ktown/style.css: the invoice code sits beside its actions");
  assert.match(css, /#view-pay\{display:grid;grid-template-columns:1fr 1fr/,
    "ktown/style.css: the pay form splits into shop and amount columns");
  assert.match(css, /max\(14rem,min\(17rem,calc\(100dvh - 8rem\)\)\)/,
    "ktown/style.css: the landscape code is capped by height, floored at 200px");
  assert.match(css, /@media screen and \(max-height:52rem\)\{/,
    "ktown/style.css: short-screen tightening covers short landscape windows");
  assert.match(css, /#view-invoice \.qr-card\{padding:\.75rem\}/,
    "ktown/style.css: the invoice code stays scannable on short screens");
  assert.match(css, /#screen-qr,#view-pay,#view-invoice\{display:block\}/,
    "ktown/style.css: printing from a landscape phone keeps the stacked card");
});

test("kTown auth fit: compact two-column forms, the submit stays visible", () => {
  assert.match(css, /#f-register,#f-login\{display:grid;grid-template-columns:1fr 1fr/,
    "ktown/style.css: short screens pair the auth fields side by side");
  assert.match(css, /\.field>label\{margin:0 0 \.3rem\}/,
    "ktown/style.css: field labels drop their top margin inside the grid");
  assert.match(css, /#btn-register,#btn-login\{position:sticky;bottom:\.5rem/,
    "ktown/style.css: the submit pins above the tab bar when the form scrolls");
  assert.match(css, /#signed-out:has\(#f-login:not\(\[hidden\]\)\) #btn-register\{position:static\}/,
    "ktown/style.css: the pinned register button unpins once log in shows");
  assert.match(css, /#signed-out>p\{grid-row:1\}/,
    "ktown/style.css: the log-in link moves above the card where forms scroll");
  assert.match(read("ktown/index.html"), /M-Pesa name \(as M-Pesa shows it\)/,
    "ktown/index.html: the shorter M-Pesa name label");
  assert.match(read("assets/till-core.js"), /M-Pesa name \(as M-Pesa shows it\)/,
    "assets/till-core.js: the shorter M-Pesa name label in English");
  assert.match(read("assets/till-core.js"), /\(kama M-Pesa\)/,
    "assets/till-core.js: the shorter M-Pesa name label in Kiswahili");
  assert.match(read("ktown/app.js"), /\$\("f-login"\)\.scrollIntoView\(\{ block: "nearest" \}\)/,
    "ktown/app.js: revealing log in brings it into view");
});

test("kTown height: the code fits with the shop notes, settings groups up", () => {
  assert.match(css, /max\(14rem,min\(/,
    "ktown/style.css: the short-screen code floor stays scannable near 200px");
  assert.match(css, /#screen-qr \.qr-card\{[^}]*padding:\.5rem\}/,
    "ktown/style.css: tighter code padding buys height on short screens");
  assert.match(css, /html\[lang="sw"\] body\.has-tabs #screen-qr \.qr-card\{[^}]*100dvh - 26rem/,
    "ktown/style.css: the Kiswahili code gives way to the longer footer");
  assert.match(css, /#signed-in\{display:grid;grid-template-columns:1fr 1fr/,
    "ktown/style.css: wide screens pair the settings cards side by side");
  assert.match(css, /#f-names\{display:grid;grid-template-columns:1fr 1fr/,
    "ktown/style.css: wide screens pair the names fields too");
  assert.match(read("ktown/index.html"), /<div class="field"><label for="s-shop"/,
    "ktown/index.html: the names fields are wrapped for the grid");
  assert.match(css, /\.tx\{[^}]*max-height:10rem/,
    "ktown/style.css: compact screens cap the history list lower");
  assert.match(css, /background-attachment: local, local, scroll, scroll/,
    "ktown/style.css: scroll shadows hint at more content, not just a scrollbar");
});

test("kTown fit: no fixed heights that force overflow", () => {
  assert.doesNotMatch(css, /height:\d+(\.\d+)?px/,
    "ktown/style.css: no pixel heights that could push content off a small phone");
  assert.doesNotMatch(css, /min-height:\d+(\.\d+)?px/,
    "ktown/style.css: no pixel min-heights either");
  assert.match(css, /@media print\{[\s\S]*overflow:visible/,
    "ktown/style.css: print releases the shell, so the card is never clipped");
});

test("kTown landscape auth: the whole card and its submit fit above the tab bar", () => {
  // The headless check (667x375, 740x360) measures each primary button's
  // bottom above the tab bar's top with no page scroll; these guard the rules.
  const land = css.split("@media (orientation:landscape) and (max-height:30rem){").slice(1).join("\n");
  assert.match(land, /#f-register,#f-login,#f-names\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/,
    "ktown/style.css: landscape phones lay the auth and names fields out in three columns");
  assert.match(land, /#f-register>\.agree,#f-register>\.btn,#f-login>\.btn,#f-names>\.btn\{grid-column:auto\}/,
    "ktown/style.css: the submit shares the last field row instead of a row of its own");
  assert.match(land, /#signed-out>p\{grid-row:1;grid-column:1;justify-self:end/,
    "ktown/style.css: the log-in link rides on the register heading row");
  assert.match(land, /body\.signed-out #set-title\{position:absolute;width:\.0625rem;height:\.0625rem;overflow:hidden;clip-path:inset\(50%\)/,
    "ktown/style.css: the signed-out title stays for screen readers only");
  assert.match(land, /#signed-out \.card \.btn,#f-names \.btn\{margin-top:0;min-height:3rem/,
    "ktown/style.css: landscape submits keep a 48px target");
});

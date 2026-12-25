// Vuka ramp demo: page registered both stacks, wallet picker links it,
// the Go demo wallet has exactly the four promised controls (wallet,
// phone, Buy, Send) at fixed demo amounts, and no Tando/Bitika rail
// appears anywhere in the new surface.
// Run: node --test test/vuka.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("vuka page is routed, listed, and labelled sandbox", () => {
  const html = read("vuka.html");
  assert.match(html, /<title>Vuka:/, "title names Vuka");
  assert.match(html, /sandbox/i, "page says sandbox");
  assert.match(html, /No real money/, "page says no real money moves");
  assert.ok(read("server.mjs").includes("vuka"), "server routes /vuka");
  assert.ok(read(".htaccess").includes("vuka"), "apache routes /vuka");
  assert.match(read("sitemap.xml"), /<loc>https:\/\/altradits\.com\/vuka<\/loc>/, "sitemap lists /vuka");
  assert.match(read("llms.txt"), /^.*https:\/\/altradits\.com\/vuka$/m, "llms.txt lists /vuka");
  assert.doesNotMatch(html, /—/, "no em-dashes on the page");
});

test("wallet picker offers Vuka without hijacking saved choices", () => {
  const html = read("yebente/choose.html");
  assert.match(html, /href="\/vuka"/, "picker links /vuka");
  assert.match(html, /Vuka demo/, "picker names Vuka");
  assert.doesNotMatch(html, /data-choice="vuka"/, "no data-choice: saved-choice forwarding stays wallet-only");
});

test("demo wallet has exactly four controls: wallet, phone, Buy, Send", () => {
  const html = read("yebente-ramp/cmd/server/web/index.html");
  const js = read("yebente-ramp/cmd/server/web/app.js");
  for (const id of ["wallet", "phone", "btn-buy", "btn-send"]) {
    assert.ok(html.includes(`id="${id}"`), `control #${id} present`);
  }
  assert.doesNotMatch(html, /id="amount"/, "no amount input box");
  const inputs = [...html.matchAll(/<(?:input|button)\b/g)].length;
  assert.equal(inputs, 4, `exactly 4 input/button controls, found ${inputs}`);
  assert.match(html, /Buy sats from KES/, "buy button labelled");
  assert.match(html, /Send sats to KES/, "send button labelled");
  assert.match(html, /Sandbox/, "sandbox labelled in the wallet");
  assert.match(html, /KES 1,000/, "fixed buy amount shown");
  assert.match(js, /DEMO_SELL_SATS = 10000/, "fixed send amount in demo wallet");
  assert.doesNotMatch(js, /amountEl|parseWholeInt/, "no amount parsing left in demo wallet");
});

test("vuka page embeds the working sandbox wallet", () => {
  const html = read("vuka.html");
  for (const id of ["ramp-form", "wallet", "phone", "btn-buy", "btn-send"]) {
    assert.ok(html.includes(`id="${id}"`), `page control #${id} present`);
  }
  assert.doesNotMatch(html, /id="amount"/, "no amount input box on the page wallet");
  assert.match(html, /<script src="\/vuka-app\.js"><\/script>/, "page loads the wallet script");
  assert.ok(read("server.mjs").includes("vuka-app\\.js"), "server serves the wallet script");
  assert.ok(read("server.mjs").includes('api[1] !== "vuka"'), "server routes /api/vuka");
  assert.ok(fs.existsSync(path.join(ROOT, "api/vuka.js")), "sandbox API exists");
  assert.ok(fs.existsSync(path.join(ROOT, "vuka-app.js")), "wallet script exists");
  const app = read("vuka-app.js");
  assert.match(app, /\/api\/vuka\/quotes/, "wallet calls the sandbox API");
  assert.doesNotMatch(app, /\/v1\//, "no Go-service paths left in the page wallet");
});

test("no Tando or Bitika anywhere in the vuka surface", () => {
  const surfaces = [
    read("vuka.html"),
    read("yebente/choose.html"),
    read("yebente-ramp/README.md"),
    read("yebente-ramp/docs/api.md"),
    read("yebente-ramp/docs/state_machines.md"),
  ];
  for (const s of surfaces) {
    assert.doesNotMatch(s, /tando|bitika/i, "third-party rail named");
  }
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })
    .flatMap((e) => e.isDirectory()
      ? walk(`${d}/${e.name}`)
      : (e.name.endsWith(".go") ? [read(`${d}/${e.name}`)] : []));
  for (const code of walk("yebente-ramp")) {
    assert.doesNotMatch(code, /tando|bitika/i, "third-party rail in Go code");
  }
});

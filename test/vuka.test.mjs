// Vuka live application contract: installable responsive PWA on both stacks,
// zero mock/sandbox data on live surfaces, real trade controls, and zero
// third-party ramp providers anywhere in the Vuka surface.
// Run: node --test test/vuka.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("vuka app is routed on both stacks, installable, and free of mock/demo copy", () => {
  const html = read("vuka/index.html");
  const css = read("vuka/style.css");
  const js = read("vuka/app.js");
  const man = JSON.parse(read("vuka/manifest.webmanifest"));
  const sw = read("vuka/sw.js");

  assert.match(html, /<title>Vuka:/, "title names Vuka");
  assert.doesNotMatch(html, /sandbox|no real money|demo wallet|fake m-pesa/i, "no mock or sandbox copy in vuka/index.html");
  assert.doesNotMatch(js, /sk_test_vuka|DEMO_BUY|DEMO_SELL|1_200_000_000|1200000000|sandbox/i, "no mock keys, demo constants, or hardcoded rates in vuka/app.js");
  assert.doesNotMatch(read("api/vuka.js"), /DEMO_KEY|STAGE_MS|1_200_000_000|sk_test_vuka_demo/i, "no mock simulation in api/vuka.js");
  assert.doesNotMatch(read("lib/vuka.js"), /sandbox\.safaricom\.co\.ke|DEMO_KEY|1_200_000_000/i, "lib/vuka.js uses production Daraja host and live rates only");
  assert.ok(!fs.existsSync(path.join(ROOT, "vuka.html")), "retired static vuka.html removed");
  assert.ok(!fs.existsSync(path.join(ROOT, "vuka-app.js")), "retired sandbox vuka-app.js removed");

  // Routing & discovery parity
  assert.ok(read("server.mjs").includes('"/vuka/index.html"'), "server routes /vuka to vuka/index.html");
  assert.ok(read(".htaccess").includes("RewriteRule ^vuka/?$ vuka/index.html [L]"), "apache routes /vuka to vuka/index.html");
  assert.match(read("sitemap.xml"), /<loc>https:\/\/altradits\.com\/vuka<\/loc>/, "sitemap lists /vuka");
  assert.match(read("llms.txt"), /^.*https:\/\/altradits\.com\/vuka$/m, "llms.txt lists /vuka");
  assert.doesNotMatch(read("llms.txt"), /Vuka demo|sandbox API/i, "llms.txt describes live Vuka");
  assert.doesNotMatch(html, /—/, "no em-dashes on the page");

  // PWA manifest, icons, and service worker (slashed scope so SW controls /vuka/)
  assert.match(html, /rel="manifest" href="\/vuka\/manifest\.webmanifest"/, "manifest linked");
  assert.equal(man.start_url, "/vuka/");
  assert.equal(man.scope, "/vuka/");
  assert.equal(man.display, "standalone");
  assert.equal(man.orientation, "any", "adapts to portrait, landscape, tablet, and desktop");
  for (const icon of man.icons) {
    assert.ok(fs.existsSync(path.join(ROOT, icon.src.replace(/^\//, ""))), `icon exists on disk: ${icon.src}`);
  }
  assert.match(sw, /const CACHE = "vuka-v\d+"/, "versioned service worker cache");
  assert.match(sw, /u\.pathname\.startsWith\("\/api\/"\)/, "service worker never caches live API calls");
  assert.match(sw, /u\.origin !== self\.location\.origin/, "service worker is same-origin only");
  assert.ok(!sw.includes('"/vuka",'), "service worker precache avoids 301 bare /vuka redirect");

  // Responsive to screen size on installation (viewport, safe areas, keyboard, wide layouts)
  assert.match(html, /viewport-fit=cover, interactive-widget=resizes-content/, "viewport adapts to notch and soft keyboard");
  assert.match(css, /100dvh/, "dynamic viewport height");
  assert.match(css, /env\(safe-area-inset-top\)/, "safe area top inset");
  assert.match(css, /env\(safe-area-inset-bottom\)/, "safe area bottom inset");
  assert.match(css, /env\(titlebar-area-height/, "desktop PWA window-controls-overlay safe area");
  assert.match(css, /@media \(min-width:768px\)/, "wide tablet and desktop layout");
  assert.match(css, /@media \(display-mode:standalone\)/, "standalone installed display styling");
  assert.match(js, /window\.visualViewport/, "tracks visualViewport changes");
  assert.match(js, /beforeinstallprompt/, "supports PWA install prompt");
  assert.match(js, /serviceWorker\.register\("\/vuka\/sw\.js"\)/, "registers service worker with natural /vuka/ scope");
  assert.match(js, /ev\.key === "Escape"/, "Escape closes the iOS install modal");
});

test("wallet picker links live Vuka without hijacking saved choices", () => {
  const html = read("yebente/choose.html");
  assert.match(html, /href="\/vuka"/, "picker links /vuka");
  assert.doesNotMatch(html, /Vuka demo|Sandbox API demo/i, "picker does not label Vuka as a demo");
  assert.doesNotMatch(html, /data-choice="vuka"/, "no data-choice: saved-choice forwarding stays wallet-only");
});

test("Go embedded web UI has no hardcoded demo amounts or mock keys", () => {
  const html = read("yebente-ramp/cmd/server/web/index.html");
  const js = read("yebente-ramp/cmd/server/web/app.js");
  assert.doesNotMatch(html, /Sandbox demo|No real money|Demo amount/i, "no sandbox demo copy in Go UI");
  assert.doesNotMatch(js, /DEMO_BUY_KES|DEMO_SELL_SATS|demo_api_key/i, "no hardcoded demo amounts or keys in Go UI");
  assert.ok(html.includes('id="amount"'), "amount input present");
  assert.ok(html.includes('id="api-key"'), "live API key input present");
});

test("no Tando or Bitika anywhere in the vuka surface", () => {
  const surfaces = [
    read("vuka/index.html"),
    read("vuka/app.js"),
    read("vuka/style.css"),
    read("lib/vuka.js"),
    read("api/vuka.js"),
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

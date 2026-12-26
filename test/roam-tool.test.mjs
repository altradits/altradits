// Roam tool (assets/roam-app.js on roam.html): the checker a visitor
// actually uses. Corridors load live from the public rails endpoint;
// quotes come from the signed-in wallet endpoints in lib/roam.js and
// render best-first with fees named. Quoting moves no money.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

globalThis.window = globalThis;
const read = (p) => fs.readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
vm.runInThisContext(read("assets/roam-app.js"));
const App = window.RoamApp;

test("quote lines state sats, fee and local delivery from the server fields", () => {
  assert.deepEqual(
    App.quoteLines({ name: "M-Pesa", partner: "Tando", ok: true, sats: 8500, feeSats: 0, deliverLocal: 5000, currency: "KES" }, "off"),
    ["M-Pesa · Tando", "8,500 sats · delivers 5,000 KES"],
  );
  assert.match(
    App.quoteLines({ name: "M-Pesa", partner: "Ye₿ente", ok: true, sats: 8400, feeSats: 84, deliverLocal: 5000, currency: "KES" }, "off")[1],
    /fee 84 sats/,
  );
  assert.deepEqual(
    App.quoteLines({ name: "M-Pesa", partner: "Bitika", ok: true, sats: 8200, feeLocal: 150, spendLocal: 5000, currency: "KES" }, "on"),
    ["M-Pesa · Bitika", "8,200 sats · fee 150 KES · spend 5,000 KES"],
  );
  assert.deepEqual(
    App.quoteLines({ name: "Telebirr", partner: "Partner", ok: false, error: "Not answering right now." }, "off"),
    ["Telebirr · Partner", "Not answering right now."],
  );
});

test("page opens the tool: checker first, live rails, signed-in quotes, no money moved", () => {
  const page = read("roam.html");
  assert.match(page, /<section id="rm-tool"/, "Roam tool section is on the page");
  assert.ok(page.indexOf('id="rm-tool"') < page.indexOf('id="how-h"'), "tool comes before the story");
  assert.match(page, /src="\/assets\/roam-app\.js\?v=5"/, "page loads the tool wiring");
  assert.match(page, /id="rmAmount"[^>]*step="1"/, "amounts are whole local units");
  assert.match(page, /href="#rm-tool"/, "hero button lands on the tool");
  assert.match(page, /Quotes move no money\./, "the no-money promise is on the tool");
  for (const id of ["rmDirOff", "rmDirOn", "rmCurrency", "rmAmount", "rmPhone", "rmCheck", "rmSignin", "rmState", "rmQuotes", "rmCorridors", "rmHelp", "rmHelpCard", "rmHelpCountry", "rmHelpBody"]) {
    assert.ok(page.includes(`id="${id}"`), `page carries #${id}`);
  }
  const src = read("assets/roam-app.js");
  assert.match(src, /\/api\/yebente\/rails/, "corridors load from the live rails endpoint");
  assert.match(src, /wallet\/roam\/\$\{mode\}-quote/, "quotes use the signed-in roam endpoints");
  assert.match(src, /credentials: "include"/, "the Ye₿ente session carries into the quote call");
  assert.match(src, /status === 401/, "signed-out visitors get the sign-in path, not a dead form");
  assert.match(src, /finally \{\s*els\.check\.disabled = false;/, "Check quotes re-enables even on the sign-in reply");
  assert.match(src, /yw_session/, "quotes ride the wallet session this site already holds");
  assert.match(src, /wallet\/send/, "a partner invoice is paid inside Roam");
  assert.match(src, /wallet\/mobile/, "a direct-rail payout is sent inside Roam");
  assert.match(src, /buy\/bitika/, "sats are bought inside Roam");
  assert.match(src, /Pay here/, "cash-out completes in the page");
  assert.match(src, /Copy invoice/, "signed-out partner quotes copy the invoice for any wallet");
  assert.match(src, /wallet\/payment\//, "partner payments poll their status in the page");
  assert.match(src, /wallet\/mobile\//, "direct payouts poll their receipt in the page");
  assert.match(src, /manual-rails/, "the Help card loads the pay-by-hand registry");
  assert.match(src, /refused: true/, "rescue retries only refusals from before money moved");
  assert.match(src, /Buy here/, "buy completes in the page");
  assert.doesNotMatch(src, /phoneWrap\.hidden/, "the phone number stays on the page in both directions");
  assert.doesNotMatch(src, /\.innerHTML\s*=/, "quotes render as text, never HTML");
});

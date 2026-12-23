// Ndalashi stock book (assets/stock-core.js in ndalashi/app.js): where a
// shop owner registers items. Pure register operations on the shop
// phone's own list: add once, a sale decrements, restock adds back,
// low counts flag themselves. No server copy, no money moves.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

globalThis.window = globalThis;
const read = (p) => fs.readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
vm.runInThisContext(read("assets/stock-core.js"));
const SB = window.StockBook;

test("registering an item keeps name, whole-shilling price and stock count", () => {
  const list = SB.addItem([], { name: "  Unga 2kg ", price: "120.6", stock: "7.9" }, "i1");
  assert.deepEqual(list, [{ id: "i1", name: "Unga 2kg", price: 121, stock: 7 }]);
  assert.deepEqual(SB.addItem(list, { name: "   ", price: 10, stock: 1 }, "i2"), list, "a nameless item never registers");
  assert.deepEqual(SB.addItem(list, { name: "Maziwa", price: -5, stock: -2 }, "i3").at(-1),
    { id: "i3", name: "Maziwa", price: 0, stock: 0 }, "negative price and stock clamp to zero");
});

test("a sale decrements and floors at zero; restock adds back; remove forgets", () => {
  let list = SB.addItem([], { name: "Mkate", price: 80, stock: 2 }, "i1");
  list = SB.adjustStock(list, "i1", -1);
  assert.equal(list[0].stock, 1);
  list = SB.adjustStock(list, "i1", -5);
  assert.equal(list[0].stock, 0, "stock never goes below the shelf");
  list = SB.adjustStock(list, "i1", 3);
  assert.equal(list[0].stock, 3);
  assert.deepEqual(SB.removeItem(list, "i1"), []);
  assert.deepEqual(SB.removeItem(list, "missing"), list);
});

test("low stock flags itself, out stock says out, and the shelf value totals", () => {
  assert.equal(SB.lowState({ stock: 0 }), "out");
  assert.equal(SB.lowState({ stock: 2 }), "low");
  assert.equal(SB.lowState({ stock: 3 }), "ok");
  const list = [
    { id: "a", name: "Unga", price: 120, stock: 3 },
    { id: "b", name: "Maziwa", price: 60, stock: 2 },
  ];
  assert.equal(SB.stockValue(list), 480);
  assert.equal(SB.sanitize([...list, list[0], null, { name: "" }]).length, 2, "saved lists sanitize and dedupe");
  assert.deepEqual(SB.sanitize("not a list"), []);
});

test("the till page opens the register and a sale puts the price in the amount", () => {
  const page = read("ndalashi/index.html");
  assert.match(page, /id="view-items"/, "items view is on the till page");
  assert.ok(page.indexOf("/assets/stock-core.js") < page.indexOf("/ndalashi/app.js"), "stock core loads before the app");
  for (const id of ["item-name", "item-price", "item-stock", "btn-add-item", "items-list", "link-items", "link-back-items"]) {
    assert.ok(page.includes(`id="${id}"`), `page carries #${id}`);
  }
  const app = read("ndalashi/app.js");
  assert.match(app, /StockBook\.addItem\(items/, "add goes through the stock core");
  assert.match(app, /StockBook\.adjustStock\(items, it\.id, -1\)/, "a sale decrements stock");
  assert.match(app, /\$\("amount"\)\.value = String\(it\.price\)/, "the sale puts the item price in the till amount");
  assert.match(app, /"nd\.items"/, "the book persists on the shop phone");
  assert.match(app, /head\.textContent/, "item rows render as text");
  const sw = read("ndalashi/sw.js");
  assert.match(sw, /\/assets\/stock-core\.js/, "offline shell carries the stock core");
  assert.match(sw, /ndalashi-v2/, "service worker cache bumped past the stale shell");
});

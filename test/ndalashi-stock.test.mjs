// Ndalashi stock book (assets/stock-core.js in ndalashi/app.js): where a
// shop owner registers items. Pure register operations on the shop
// phone's own list: add once, a sale decrements, restock adds back,
// low counts flag themselves. No server copy, no money moves.
// Run: npm test
import { test, describe } from "node:test";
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
  assert.deepEqual(list, [{ id: "i1", name: "Unga 2kg", price: 121, stock: 7, reserved: 0, code: "" }]);
  assert.deepEqual(SB.addItem(list, { name: "   ", price: 10, stock: 1 }, "i2"), list, "a nameless item never registers");
  assert.deepEqual(SB.addItem(list, { name: "Maziwa", price: -5, stock: -2 }, "i3").at(-1),
    { id: "i3", name: "Maziwa", price: 0, stock: 0, reserved: 0, code: "" }, "negative price and stock clamp to zero");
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

test("the till page opens the book: basket, deni, lay-by, supplier, print", () => {
  const page = read("ndalashi/index.html");
  assert.match(page, /id="view-items"/, "items view is on the till page");
  assert.ok(page.indexOf("/assets/stock-core.js") < page.indexOf("/ndalashi/app.js"), "stock core loads before the app");
  for (const id of ["item-name", "item-price", "item-stock", "item-code", "btn-add-item", "items-list", "link-items", "link-back-items",
    "shelf-value", "basket-line", "btn-pay-basket", "btn-scan", "d-name", "d-amount", "d-date", "d-add", "deni-list",
    "lb-item", "lb-start", "layby-list", "btn-order", "order-text", "orders-list",
    "btn-print-card", "btn-print-sheet", "btn-png", "print-sheet"]) {
    assert.ok(page.includes(`id="${id}"`), `page carries #${id}`);
  }
  const app = read("ndalashi/app.js");
  assert.match(app, /StockBook\.addItem\(items/, "add goes through the stock core");
  assert.doesNotMatch(app, /adjustStock\(items, it\.id, -1\)/, "no decrement before payment any more");
  assert.match(app, /StockBook\.applySale\(items, pendingBasket\)/, "the basket settles only when payment lands");
  assert.match(app, /Till\.wirePrint\(/, "print card and sheet are wired to the invoice view");
  assert.match(app, /Till\.ding\(\)/, "a paid till dings");
  assert.match(app, /"nd\.items"/, "the book persists on the shop phone");
  assert.match(app, /head\.textContent/, "item rows render as text");
  assert.doesNotMatch(app.slice(app.lastIndexOf("if (phone) {")), /toNumber\(\)/, "a failed quote at boot never deletes the saved till number");
  const sw = read("ndalashi/sw.js");
  assert.match(sw, /\/assets\/stock-core\.js/, "offline shell carries the stock core");
  assert.match(sw, /ndalashi-v35/, "service worker cache bumped past the stale shell");
  assert.match(sw, /SHELL_CODE/, "shell code goes network-first so a stale page can never mix with fresh code");
  assert.match(page, /html\{background:#120e16\}/, "the page backdrop is the dark app colour, never white");
  assert.match(page, /html,body\{height:100%\}/, "the height chain fills the viewport");
  assert.match(page, /\.pos-footer\{[^}]*max\(calc\(\.6rem[^}]*calc\(\(100vw - 640px\) \/ 2\)\)/, "footer icons group inside the centred 640px column");
});

test("basket totals name their lines and a settled sale floors at zero", () => {
  let list = SB.addItem([], { name: "Unga", price: 120, stock: 3 }, "a");
  list = SB.addItem(list, { name: "Mkate", price: 80, stock: 1 }, "b");
  const basket = { a: 2, b: 1, missing: 5, a2: 0 };
  const { lines, total } = SB.basketTotal(list, basket);
  assert.equal(total, 320);
  assert.deepEqual(lines.map((l) => l.id), ["a", "b"]);
  assert.equal(list[0].stock, 3, "totalling never moves stock");
  const sold = SB.applySale(list, basket);
  assert.equal(sold[0].stock, 1);
  assert.equal(sold[1].stock, 0);
  assert.equal(SB.applySale(sold, { b: 9 })[1].stock, 0, "an oversale floors at zero, never negative");
  assert.equal(SB.basketTotal(list, {}).total, 0);
});

test("price edits and barcode lookup use the registered record", () => {
  let list = SB.addItem([], { name: "Soda", price: 100, stock: 5, code: " 6161100 " }, "s1");
  assert.equal(list[0].code, "6161100");
  list = SB.setPrice(list, "s1", "130.7");
  assert.equal(list[0].price, 131);
  assert.equal(SB.setPrice(list, "missing", 10)[0].price, 131, "unknown items keep their price");
  assert.equal(SB.findByCode(list, "6161100").id, "s1");
  assert.equal(SB.findByCode(list, "0000"), null);
  assert.equal(SB.findByCode(list, ""), null, "an empty scan matches nothing");
});

test("deni owed today lists what is due, sorted, and paid leaves the list", () => {
  let book = SB.sanitizeDeni([
    { id: "d1", name: "Amina", item: "Unga", amount: 300, date: "2026-12-24", phone: "0700" },
    { id: "d2", name: "Brian", item: "Mkate", amount: 160, date: "2026-12-20" },
    { id: "d3", name: "Ciku", item: "Maziwa", amount: 120, date: "2026-12-30" },
    { id: "d4", name: "", amount: 50 },
  ]);
  assert.equal(book.length, 3, "a nameless deni never registers");
  const owed = SB.owedToday(book, "2026-12-24");
  assert.deepEqual(owed.map((r) => r.id), ["d2", "d1"], "due and overdue only, earliest first");
  book = SB.markDeniPaid(book, "d2");
  assert.deepEqual(SB.owedToday(book, "2026-12-24").map((r) => r.id), ["d1"], "paid deni leaves the owed list");
});

test("lay-by counts parts paid and keeps the item until completion", () => {
  assert.equal(SB.cleanLayby({ name: "Radio", total: 0 }), null, "a zero total never starts");
  let rec = SB.cleanLayby({ itemId: "i9", name: "Radio", total: 2000 }, "l1");
  rec = { ...rec, payments: [{ amount: 500, at: "2026-12-20" }, { amount: 700, at: "2026-12-22" }, { amount: -50 }] };
  rec = SB.sanitizeLayby([rec])[0];
  assert.equal(SB.laybyPaid(rec), 1200);
  assert.equal(SB.laybyRemaining(rec), 800);
  const done = SB.sanitizeLayby([{ ...rec, payments: [...rec.payments, { amount: 800, at: "2026-12-24" }] }])[0];
  assert.equal(SB.laybyRemaining(done), 0, "completion is remaining zero, nothing more");
});

test("supplier draft lists only the low shelf, in sendable text", () => {
  const list = [
    { id: "a", name: "Unga", price: 120, stock: 0 },
    { id: "b", name: "Mkate", price: 80, stock: 2 },
    { id: "c", name: "Soda", price: 100, stock: 9 },
  ];
  const d = SB.supplierDraft(list);
  assert.deepEqual(d.lines.map((l) => l.id), ["a", "b"]);
  assert.equal(d.text, "Unga (stock 0)\nMkate (stock 2)");
  assert.deepEqual(SB.supplierDraft([{ id: "c", name: "Soda", price: 100, stock: 9 }]).lines, []);
});

test("the Items screen is a tap-to-add POS: sale bar, search, footer, checkout, history", () => {
  const page = read("ndalashi/index.html");
  for (const id of ["saleTotalBar", "saleTotalText", "saleCountText", "pos-search", "pos-list",
    "pos-basket-lines", "pos-checkout-lines", "pos-checkout-total", "pos-pay-status",
    "btn-new-item", "link-checkout-back", "sales-list", "sales-empty"]) {
    assert.ok(page.includes(`id="${id}"`), `POS page carries #${id}`);
  }
  for (const pane of ["sell", "checkout", "manage", "deni", "layby", "supplier", "history"])
    assert.match(page, new RegExp(`data-pos-pane="${pane}"`), `POS pane ${pane} exists`);
  for (const foot of ["till", "sell", "manage", "deni", "layby", "supplier", "history"])
    assert.match(page, new RegExp(`data-pos-foot="${foot}"`), `POS footer button ${foot} exists`);
  assert.doesNotMatch(page, /pos-tabs|data-pos-tab/, "the old POS tab row is gone");
  assert.match(page, /--nd-purple:#763698/, "POS wears the Ye₿ente purple from Your Keys");
  assert.match(page, /--nd-bg:#120e16/, "POS screen uses the Ye₿ente plum-black");
  assert.doesNotMatch(page, /#0f1622|#e8c268|#d9a521/, "navy and gold reference colors are out");
  assert.match(page, /prefers-color-scheme: light/, "light Ye₿ente theme rides along");
  assert.match(page, /\.pos-footer\{position:fixed/, "sticky icon footer grounds the POS");
  assert.match(page, /body\.nd-pos \.top\{max-width:none;width:100%/ , "Items header spans the whole screen width");
  assert.match(page, /body\.nd-pos \.wrap\{max-width:none;width:100%;padding:0;background:none;overflow:hidden\}/, "Items open edge to edge and the wrap never scrolls");
  assert.match(page, /#view-items\{[^}]*height:100%;min-height:0;overflow:hidden/, "Items shell is fixed to exactly the screen area");
  assert.match(page, /#view-items>\[data-pos-pane\]:not\(\[hidden\]\)\{overflow:hidden\}/, "panes never scroll the shell");
  assert.match(page, /\.face-body\{flex:1 1 0px;min-height:64px;overflow-y:auto/, "each face body scrolls inside the fixed shell");
  assert.match(page, /\.face-action\{flex:none;width:100%;min-height:48px\}/, "primary actions pin above the footer at 48px");
  assert.match(page, /\.pos-list\{[^}]*overflow-y:auto/, "the product list scrolls inside its own area");
  assert.match(page, /body\.nd-pos #fatal\{display:none!important\}/, "the till-level banner never pushes the fixed POS down");
  assert.match(page, /\.pos-footer\{position:fixed;left:0;right:0/, "footer spans the whole screen width");
  assert.doesNotMatch(page, /width:min\(100vw,760px\)/, "footer is no longer capped at a centred column");
  assert.match(page, /#view-items>\[data-pos-pane\]\{width:100%;max-width:640px;margin-inline:auto\}/, "content stacks in one centred 640px column");
  assert.match(page, /\.face-title\{flex:none;margin:0;text-align:left\}/, "face titles are left-aligned, never centred");
  assert.match(page, /\.face-body \.receive\{font-size:\.95rem;text-align:left\}/, "helper and empty-state text stays quiet body size");
  assert.doesNotMatch(page, /id="items-title"/, "the global Items heading is gone; each face carries its own title");
  assert.equal((page.match(/shop face-title/g) || []).length, 9, "exactly one face-title per pane (till, sell, manage, deni, lay-by, supplier, orders, history), plus the entry title");
  assert.doesNotMatch(page, /pos-side|pos-main/, "the old two-column wrappers are gone");
  assert.doesNotMatch(page, /grid-template-columns:minmax\(0,1fr\) 330px|repeat\(auto-fill/, "no two-column product grid remains");
  assert.match(page, /\[data-pos-pane="sell"\]\{display:flex;flex-direction:column;gap:8px\}/, "Sell stacks vertically in DOM order");
  assert.match(page, /\.face-body \.item-btns \.btn\{width:auto/, "item row controls stay compact inline, not full-width pills");
  assert.match(page, /id="items-list" class="face-list"/, "Manage list is its own scroll region");
  assert.match(page, /\.face-list\{flex:1 1 0px;min-height:88px;overflow-y:auto/, "the Manage list alone scrolls and never collapses below a usable height");
  assert.match(page, /\.face-form\{flex:0 1 auto;min-height:0;overflow-y:auto/, "the Manage form sits above the list and scrolls itself on short screens instead of crushing the list");
  assert.match(page, /\.face-fixed\{flex:0 0 auto;min-height:0;overflow:visible/, "the Sell fixed stack keeps its natural height on short screens; only the product list shrinks and scrolls");
  assert.match(page, /\.pos-list\{display:grid;flex:1 1 0px;min-height:56px;overflow-y:auto/, "the product list keeps a usable scroll height even on short screens, where the fixed stack above it never shrinks");
  assert.doesNotMatch(page, /face-action" id="btn-add-item"/, "Add item submits from inside the form, not pinned over the list");
  assert.match(page, /#items-list>p\{font-size:\.95rem/, "the empty state is compact muted body text");
  assert.doesNotMatch(page, /face-action" id="btn-new-item"/, "New item lives in the Sell stack, not pinned over the footer");
  assert.match(page, /class="face-fixed"/, "the Sell top stack is one fixed block");
  assert.match(page, /class="back-row"/, "Back to till sits in its own row directly above the footer");
  const app = read("ndalashi/app.js");
  assert.match(app, /row\.dataset\.posAdd = it\.id/, "product rows are tap targets");
  assert.match(app, /posStep\(row\.getAttribute\("data-pos-add"\), "inc"\)/, "tapping a product adds one unit");
  assert.match(app, /showPosPane\("checkout"\)/, "tapping the amount opens checkout");
  assert.match(app, /recordSale\(StockBook\.basketTotal\(items, pendingBasket\), d\)/, "a paid basket sale is recorded before stock moves");
  assert.match(app, /"nd\.sales"/, "sale history persists on the shop phone");
  assert.match(app, /showPosPane\("manage"\)/, "new-item and unknown-scan paths land in Manage, off the selling surface");
  assert.match(app, /data-pos-foot/, "footer clicks switch panes like the old tabs");
  assert.match(app, /ndScreenMode/, "screen detection names the current screen size");
  assert.match(app, /dataset\.ndScreen/, "detected screen is exposed on the document");
  assert.match(app, /shelf-value"\)\.textContent = `\$\{t\("shelfValue"\)\}/, "Shelf value always shows, even on an empty shelf");
  assert.match(app, /nd-till/, "the till entry screen joins the same shell styling");
  assert.match(app, /function mpesaLocal/, "Open till normalises every accepted number spelling to one local form");
  assert.match(app, /numError\(t\("badNumber"\)\)/, "bad numbers fail inline before any request");
  assert.match(app, /e\.status === 501 \? t\("notOpen"\)/, "a closed till answers in the shopkeeper's language, inline");
  assert.match(app, /typeof window\.BarcodeDetector === "function"/, "Scan tag only appears where barcode reading actually exists");
  assert.doesNotMatch(page, /<textarea id="order-text"/, "the draft order is a designed message block, not a raw textarea");
  assert.match(page, /id="draft-rows"/, "draft rows render as a designed list");
  assert.match(page, /\.sup-list\{flex:1 1 auto;min-height:88px;overflow-y:auto/, "Supplier rows scroll inside their own region");
  assert.match(page, /id="exp-csv"/, "CSV export button exists");
  assert.match(page, /id="exp-pdf"/, "PDF export button exists");
  assert.match(app, /date,time,items,quantity,total_kes,mpesa_code/, "CSV carries the agreed columns");
  assert.match(app, /text\/csv;charset=utf-8/, "CSV downloads as a text/csv blob, offline");
  assert.match(app, /window\.print\(\)/, "PDF uses the browser print path, offline");
  assert.match(app, /expRow\.hidden = sales\.length === 0/, "export buttons stay hidden while the shelf has no sales");
  assert.match(app, /name: t\("amountSale"\), qty: 1, price: d\.kes/, "amount-view sales join History as one synthetic line");
  assert.doesNotMatch(app, /slice\(0, 50\)/, "the sales book keeps full history for exports");
  assert.match(app, /altradits-ndalashi-book/, "backups carry the app tag");
  assert.match(app, /BOOK_VERSION = 1/, "backups are versioned");
  assert.match(app, /restoreBookFile/, "restore exists beside backup");
  assert.match(page, /id="btn-backup"/, "backup control lives on the entry screen");
  assert.ok(page.indexOf('id="fatal"') > page.indexOf('id="btn-open"'), "the warning line sits below the Open till button, never above the title");
  assert.match(page, /class="shop face-title" id="num-title"/, "Ndalashi is the single left-aligned entry title");
  assert.match(page, /body\.nd-till \.top,body\.nd-pos \.top\{max-width:none/, "the top bar spans full width on the entry screen too");
  assert.match(page, /#btn-open\{[^}]*min-height:48px/, "Open till matches the primary action height");
  assert.doesNotMatch(page, /margin-top:auto|margin-bottom:auto/, "the entry form stacks from the title instead of floating mid-viewport");
  assert.match(page, /#num-title\{margin-bottom:28px\}/, "the form starts a tight beat below the title band");
  assert.match(page, /#phone\{display:block;width:100%/, "the M-Pesa input is block-level full width and cannot shrink to fit");
  assert.match(page, /#view-number \.row\{display:block;width:100%/, "the input row is a plain full-width block");
  assert.match(page, /#view-number>p\{margin:16px auto 0;text-align:center\}/, "Items, helper, and fine print centre on the column axis");
  assert.doesNotMatch(app, /api\/ndalashi[",'].*pos|fetch\("[^"]*pos/, "no new payment endpoints were introduced");
});

describe("gap 2 stock policy: reserved, deni deduct, lay-by reserve", () => {
  test("cleanItem keeps reserved; shelf value counts reserved units", () => {
    const list = StockBook.sanitize([{ id: "a", name: "Eggs", price: 30, stock: 4, reserved: 2 }]);
    assert.equal(list[0].reserved, 2);
    assert.equal(StockBook.stockValue(list), 30 * 6);
    const legacy = StockBook.sanitize([{ id: "b", name: "Soda", price: 50, stock: 3 }]);
    assert.equal(legacy[0].reserved, 0);
  });
  test("reserve moves shelf to reserved only when available; release returns it; unreserve consumes", () => {
    let list = StockBook.sanitize([{ id: "a", name: "Eggs", price: 30, stock: 2 }]);
    list = StockBook.reserve(list, "a", 1);
    assert.deepEqual([list[0].stock, list[0].reserved], [1, 1]);
    const refused = StockBook.reserve(list, "a", 5);
    assert.deepEqual([refused[0].stock, refused[0].reserved], [1, 1]);
    const back = StockBook.release(list, "a", 1);
    assert.deepEqual([back[0].stock, back[0].reserved], [2, 0]);
    const consumed = StockBook.unreserve(list, "a", 1);
    assert.deepEqual([consumed[0].stock, consumed[0].reserved], [1, 0]);
  });
  test("deduct takes shelf stock floored at zero (deni at record time)", () => {
    let list = StockBook.sanitize([{ id: "a", name: "Eggs", price: 30, stock: 3 }]);
    list = StockBook.deduct(list, "a", 2);
    assert.equal(list[0].stock, 1);
    assert.equal(StockBook.deduct(list, "a", 9)[0].stock, 0);
  });
  test("deni keeps item link and voided state; owed list skips voided", () => {
    const list = StockBook.sanitizeDeni([
      { id: "d1", name: "Amina", item: "Eggs", amount: 60, itemId: "a", qty: 2, unitPrice: 30 },
      { id: "d2", name: "Baraka", item: "Eggs", amount: 30, itemId: "a", qty: 1, unitPrice: 30, voided: true },
    ]);
    assert.equal(list[0].itemId, "a");
    assert.equal(list[0].qty, 2);
    assert.equal(list[1].voided, true);
    assert.deepEqual(StockBook.owedToday(list, "2099-01-01").map((r) => r.id), ["d1"]);
  });
  test("lay-by keeps reservedQty and released; legacy records default to no reservation", () => {
    const fresh = StockBook.cleanLayby({ itemId: "a", name: "Eggs", total: 30, reservedQty: 1 });
    assert.equal(fresh.reservedQty, 1);
    assert.equal(fresh.released, false);
    const legacy = StockBook.cleanLayby({ itemId: "a", name: "Eggs", total: 30, payments: [{ amount: 10 }] });
    assert.equal(legacy.reservedQty, 0);
  });
});

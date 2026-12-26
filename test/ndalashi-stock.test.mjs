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

test("the POS page wires stock core, silent Spark payments, exports, and offline shell", () => {
  const page = read("ndalashi/index.html");
  assert.match(page, /id="pane-sell"/, "Sell pane is on the POS page");
  assert.ok(page.indexOf("/assets/stock-core.js") < page.indexOf("/ndalashi/app.js"), "stock core loads before the app");
  for (const id of ["cat-search", "cat-list", "pos-search", "pos-list", "sell-badge", "pos-basket-lines", "checkout-total", "btn-pay-now",
    "item-name", "item-price", "item-stock", "item-code", "btn-add-item", "btn-toggle-add", "shelf-value",
    "sales-list", "exp-csv", "exp-pdf", "btn-backup", "btn-restore", "btn-open-recovery",
    "view-quick", "quick-amount", "btn-quick-pay", "view-pay", "pay-qr", "pay-kes", "pay-sats", "pay-bal",
    "view-paid", "paid-bal", "btn-new-sale", "view-backup", "backup-words",
    "backup-ln-box", "backup-ln-name", "btn-backup-ln-save", "backup-next-actions", "btn-backup-send", "btn-backup-hide",
    "btn-top-wallet", "btn-owner-unlock", "btn-wallet-hide", "w-hide-box", "view-owner-unlock", "owner-words",
    "btn-staff-switch", "btn-owner-dash", "btn-wallet-dash", "orders-seg", "item-reorder",
    "view-staff-pin", "staff-pin-input", "view-dashboard", "dash-industry", "emp-name", "emp-pin", "emp-role", "emp-rights",
    "dash-tab-restock", "dash-panel-restock", "po-out-list", "po-in-list", "sup-name", "sup-email", "sup-ln", "sup-auto", "btn-sup-add", "item-supplier", "item-reorder-qty",
    "dash-tab-branches", "dash-panel-branches", "brand-name", "brand-royalty", "brand-price-lock", "btn-brand-save", "btn-brand-sync-cat", "br-new-name", "br-new-industry", "br-new-ownership", "btn-br-create", "br-list", "roy-list", "tr-box", "tr-from", "tr-to", "tr-item", "tr-qty", "btn-tr-send",
    "cat-tier-pill", "item-b2b-fields", "item-moq", "item-tiers", "item-route", "item-batch", "item-is-raw", "supply-ops-card", "supply-routes-sec", "supply-pick-sec", "supply-mfg-sec", "bom-finished", "bom-raw", "bom-qty", "btn-bom-add", "bat-finished", "bat-qty", "bat-no", "btn-bat-run", "bat-list",
    "item-svc-fields", "item-pharma-fields", "item-generic", "item-expiry", "item-pharma-batch", "item-controlled", "item-dur-wrap", "item-duration", "item-ngo-wrap", "item-project-code", "svc-basket-bar", "svc-ref-input", "svc-note-input", "svc-staff-select", "svc-comm-pct", "btn-svc-ticket", "svc-tickets-wrap", "svc-tickets-list", "svc-dash-card", "svc-dash-list",
    "btn-pub-poster",
    "w-send-paste", "w-send-avail", "w-send-max", "w-send-kes", "w-recent-wrap", "w-recent-list"]) {
    assert.ok(page.includes(`id="${id}"`), `page carries #${id}`);
  }
  const app = read("ndalashi/app.js");
  assert.match(app, /StockBook\.addItem\(items/, "add goes through the stock core");
  assert.doesNotMatch(app, /adjustStock\(items, it\.id, -1\)/, "no decrement before payment");
  assert.match(app, /StockBook\.applySale\(items, order\.basketSnapshot\)/, "the basket settles only when payment lands");
  assert.match(app, /Till\.ding\(\)/, "a paid sale dings");
  assert.match(app, /"nd\.items"/, "the book persists on the shop phone");
  assert.match(app, /name\.textContent = it\.name/, "item rows render as text");
  const sw = read("ndalashi/sw.js");
  assert.match(sw, /\/assets\/stock-core\.js/, "offline shell carries the stock core");
  assert.match(sw, /ndalashi-v60/, "service worker cache bumped past the old shell");
  assert.match(sw, /\/assets\/ndalashi-templates\.js/, "offline shell carries the industry templates");
  assert.match(sw, /\/ndalashi\/restock\.js/, "offline shell carries the restock & supplier controller");
  assert.match(sw, /\/ndalashi\/supply\.js/, "offline shell carries the supply-chain controller");
  assert.match(sw, /\/ndalashi\/service\.js/, "offline shell carries the service industry controller");
  assert.match(sw, /\/ndalashi\/brand\.js/, "offline shell carries the brand & multi-branch controller");
  assert.match(sw, /\/ndalashi\/team\.js/, "offline shell carries the team & dashboard controller");
  assert.match(sw, /SHELL_CODE/, "shell code goes network-first so a stale page can never mix with fresh code");
  assert.match(page, /background:#fff;border-bottom:/, "top header bar is white so the logo reads clearly");
  assert.match(page, /--nd-bg:#120e16/, "the page backdrop is the dark app colour");
  assert.match(page, /html,body\{height:100%/, "the height chain fills the viewport");
  assert.match(page, /\.send-preview\[hidden\]\{display:none!important\}/, "wallet send preview stays genuinely hidden before quote");
  assert.match(page, /id="w-send-preview" class="send-preview" hidden/, "wallet send preview has no inline display:flex overriding hidden");
  assert.match(page, /id="w-send-review" data-i18n="reviewSend">Pay</, "wallet send button reads Pay instead of Review");
  assert.match(page, /id="btn-wallet-shops" href="\/ndalashi\/shops"/, "Seller POS Wallet links directly to Shops directory");
  assert.match(page, /<button type="button" class="paid-alert" id="paid-order-alert"/, "Paid order alert is a global clickable banner");
  assert.match(page, /id="orders-pin-nudge"/, "Orders pane shows inline unlock nudge when shop wallet is PIN-locked");
  assert.match(page, /id="orders-pin-box"/, "Orders pane carries inline PIN unlock card");
  assert.match(app, /function scheduleCatalogSync\(/, "Seller POS auto-syncs published shelf on stock edits");
  assert.match(app, /function waPhoneDigits\(/, "Seller POS formats WhatsApp rider/buyer dispatch links");
  assert.match(read("ndalashi/shops.html"), /id="od-confirm-done"/, "Buyer shops page carries Confirm received button");
  assert.match(read("ndalashi/orders.html"), /id="od-confirm-done"/, "Buyer orders page carries Confirm received button");
  assert.match(read("selfcustody/index.html"), /id="sendPay" data-i18n="reviewPayment">Pay</, "Your Keys send button reads Pay instead of Review");
  assert.doesNotMatch(read("selfcustody/index.html"), /class="eye-slash"[^>]*style="/, "Self-Custody eye-slash avoids inline style CSP violations");
  for (const p of ["ndalashi/index.html", "ndalashi/shops.html", "ndalashi/orders.html"]) {
    const html = read(p);
    assert.match(html, /interactive-widget=resizes-content/, `${p} requests viewport resize when mobile keyboard opens`);
    assert.match(html, /html\.nd-kb /, `${p} adapts layout for open mobile keyboard`);
  }
  assert.match(read("assets/till-core.js"), /nd-kb-form/, "till core tracks keyboard-open form state for mobile visibility");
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

test("the POS shell is a clean 4-tab mobile layout with Catalogue, Sell, Items, Sales", () => {
  const page = read("ndalashi/index.html");
  for (const pane of ["catalogue", "sell", "items", "sales"])
    assert.match(page, new RegExp(`data-pos-pane="${pane}"`), `POS pane ${pane} exists`);
  for (const nav of ["catalogue", "sell", "items", "sales"])
    assert.match(page, new RegExp(`data-nav="${nav}"`), `POS nav button ${nav} exists`);
  assert.doesNotMatch(page, /data-pos-foot=|view-number|view-amount/, "old 8-icon footer and M-Pesa screens are gone");
  assert.match(page, /--nd-purple:#763698/, "POS wears the Ye₿ente purple");
  assert.match(page, /--nd-bg:#120e16/, "POS wears the Ye₿ente plum-black");
  assert.match(page, /prefers-color-scheme: light/, "light theme rides along");
  assert.match(page, /body\.nd-app\{position:fixed;inset:0;width:100%;height:var\(--nd-vvh,100dvh\);min-height:0;max-height:100dvh;display:flex;flex-direction:column;overflow:hidden\}/, "fixed viewport shell never scrolls and overrides ktown 100vh min-height");
  assert.match(page, /\.nd-scroll\{flex:1 1 0;min-height:72px;overflow-y:auto/, "lists keep a usable scroll height inside the fixed shell");
  const app = read("ndalashi/app.js");
  assert.match(app, /row\.dataset\.posAdd = it\.id/, "product rows are tap targets");
  assert.match(app, /addToBasket\(row\.getAttribute\("data-pos-add"\)\)/, "tapping a product adds one unit");
  assert.match(app, /startPayment\(\{ kes: total, lines, basketSnapshot: \{ \.\.\.basket \} \}\)/, "tapping Pay launches Lightning checkout directly");
  assert.match(app, /"nd\.sales"/, "sale history persists on the shop phone");
  assert.match(app, /ndScreenMode/, "screen detection names the current screen size");
  assert.match(app, /dataset\.ndScreen/, "detected screen is exposed on the document");
  assert.match(app, /typeof window\.BarcodeDetector === "function"/, "Scan only appears where barcode reading exists");
  assert.match(app, /text\/csv;charset=utf-8/, "CSV downloads offline");
  assert.match(app, /window\.print\(\)/, "PDF uses browser print offline");
  assert.doesNotMatch(app, /slice\(0, 50\)/, "sales history keeps all sales without a 50-sale cap");
  assert.match(app, /altradits-ndalashi-book/, "book backups carry the app tag");
  assert.match(app, /BOOK_VERSION = 1/, "book backups are versioned");
  assert.match(app, /restoreBookFile/, "restore exists beside backup");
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

describe("Phase 1: per-item reorder thresholds and industry templates", () => {
  test("custom reorderAt controls lowState and lowItems without altering default items", () => {
    let list = SB.addItem([], { name: "Flour 2kg", price: 180, stock: 6, reorderAt: 8 }, "f1");
    assert.equal(list[0].reorderAt, 8);
    assert.equal(SB.lowState(list[0]), "low");
    assert.equal(SB.lowItems(list).length, 1);
    list = SB.setReorder(list, "f1", 4, 20);
    assert.equal(list[0].reorderAt, 4);
    assert.equal(list[0].reorderQty, 20);
    assert.equal(SB.lowState(list[0]), "ok");
    assert.equal(SB.lowItems(list).length, 0);
  });
  test("industry templates cover physical goods, supply chain, and services with safe non-wallet role rights", () => {
    vm.runInThisContext(read("assets/ndalashi-templates.js"));
    const T = window.NdalashiTemplates;
    assert.ok(T.TEMPLATES.length >= 12, "includes all 10 commercial templates plus Solo Service and NGO / Community Program");
    for (const id of ["retail", "supermarket", "pharmacy", "hardware", "restaurant", "salon", "garage", "supplier", "wholesaler", "manufacturer", "solo_service", "ngo"]) {
      const tpl = T.templateById(id);
      assert.equal(tpl.id, id, `template ${id} exists`);
      assert.ok(tpl.roles.length >= 1, `template ${id} defines industry roles`);
    }
    assert.deepEqual(T.sanitizeRights(["sell", "wallet_send", "clear_data", "stock_edit"]), ["sell", "stock_edit"], "non-POS/wallet rights are never assignable to employees");
    assert.equal(T.hasRight(null, "sell"), true, "sole proprietor / owner has all POS rights");
    assert.equal(T.hasRight({ rights: ["sell"], paused: false }, "sell"), true);
    assert.equal(T.hasRight({ rights: ["sell"], paused: false }, "stock_edit"), false);
    assert.equal(T.hasRight({ rights: ["sell"], paused: true }, "sell"), false, "paused employee loses all access");
    const br = T.createBranchFromTemplate({ industry: "pharmacy", brandName: "GoodLife", branchName: "Kilimani", ownership: "franchisee", royaltyBps: 500 });
    assert.equal(br.industry, "pharmacy");
    assert.equal(br.ownership, "franchisee");
    assert.equal(br.royaltyBps, 500);
    assert.equal(br.defaultReorderAt, 5);
  });
});

describe("Phase 4: MOQ, bulk price tiers, B2B quote, and BOM production batches", () => {
  test("bulk price tiers parse, format, and automatically price basket and B2B quotes", () => {
    const tiers = SB.parseTiers("50:820, 10:900, 1:999");
    assert.deepEqual(tiers, [{ minQty: 10, price: 900 }, { minQty: 50, price: 820 }]);
    assert.equal(SB.formatTiers(tiers), "10:900, 50:820");
    let list = SB.addItem([], { name: "Sugar Bale", price: 1000, stock: 100, moq: 5, tiers: "10:900, 50:820" }, "w1");
    assert.equal(SB.minOrderQty(list[0]), 5);
    assert.equal(SB.unitPriceForQty(list[0], 5).price, 1000);
    assert.equal(SB.unitPriceForQty(list[0], 10).price, 900);
    assert.equal(SB.unitPriceForQty(list[0], 55).price, 820);
    assert.equal(SB.basketTotal(list, { w1: 12 }).total, 12 * 900);
    const qLow = SB.quoteB2bOrder(list, "sugar bale", 3);
    assert.equal(qLow.belowMoq, true);
    assert.equal(qLow.totalKes, 3000);
    const qBulk = SB.quoteB2bOrder(list, "w1", 20);
    assert.equal(qBulk.belowMoq, false);
    assert.equal(qBulk.unitPrice, 900);
    assert.equal(qBulk.totalKes, 18000);
  });

  test("BOM production batch checks raw shortages, depletes ingredients, stamps batchNo, and flags low raw stock", () => {
    let list = SB.addItem([], { name: "Maize Grain", price: 60, stock: 50, reorderAt: 15, isRaw: true, supplierId: "sup_1" }, "r1");
    list = SB.addItem(list, { name: "Flour Carton", price: 1500, stock: 2 }, "p1");
    list = SB.setBom(list, "p1", [{ itemId: "r1", qty: 20 }, { itemId: "p1", qty: 5 }]);
    assert.deepEqual(list.find((x) => x.id === "p1").bom, [{ itemId: "r1", qty: 20 }], "self-reference excluded from BOM");

    const blocked = SB.applyProductionBatch(list, "p1", 3, "LOT-1");
    assert.equal(blocked.ok, false, "refuses production when raw material is short (60 > 50)");
    assert.equal(blocked.shortages[0].need, 60);
    assert.equal(blocked.shortages[0].have, 50);

    const ran = SB.applyProductionBatch(list, "p1", 2, "LOT-2026-12Z");
    assert.equal(ran.ok, true);
    assert.equal(ran.items.find((x) => x.id === "p1").stock, 4);
    assert.equal(ran.items.find((x) => x.id === "p1").batchNo, "LOT-2026-12Z");
    assert.equal(ran.items.find((x) => x.id === "r1").stock, 10);
    assert.equal(ran.lowRawItems.length, 1, "depleted raw material below reorderAt flags for cascading restock");
    assert.equal(ran.lowRawItems[0].id, "r1");
  });
});

describe("Phase 5: Pharmacy FEFO expiry, generic search, and service commissions", () => {
  test("FEFO expiry states flag expired and near-expiry drugs in earliest-first order", () => {
    let list = SB.addItem([], { name: "Panadol Extra", generic: "Paracetamol 500mg", price: 150, stock: 20, expiry: "2026-11", batchNo: "B1", controlled: true }, "d1");
    list = SB.addItem(list, { name: "Amoxil", generic: "Amoxicillin 250mg", price: 320, stock: 10, expiry: "2027-02" }, "d2");
    list = SB.addItem(list, { name: "Vitamin C", price: 200, stock: 15, expiry: "2028-06" }, "d3");
    assert.equal(SB.expiryState(list[0], "2026-12"), "expired");
    assert.equal(SB.expiryState(list[1], "2026-12"), "soon");
    assert.equal(SB.expiryState(list[2], "2026-12"), "ok");
    assert.deepEqual(SB.expiringItems(list, "2026-12").map((x) => x.id), ["d1", "d2"], "FEFO sorts expired then soonest expiry first");
    assert.equal(SB.matchesSearch(list[0], "paracetamol"), true, "pharmacy search matches generic active ingredient");
    assert.equal(SB.matchesSearch(list[0], "b1"), true, "search matches batch number");
    assert.equal(SB.matchesSearch(list[0], "ibuprofen"), false);
  });

  test("service duration sanitizes and commission math rounds and clamps safely", () => {
    const list = SB.addItem([], { name: "Knotless Braids", price: 3000, stock: 99, durationMin: 90 }, "s1");
    assert.equal(list[0].durationMin, 90);
    assert.equal(SB.calcCommission(3000, 30), 900);
    assert.equal(SB.calcCommission(1500, 150), 1500, "commission clamps at 100%");
    assert.equal(SB.calcCommission(1500, -10), 0, "negative commission clamps at 0%");
    const ngoList = SB.addItem([], { name: "School Feeding Kit", price: 500, stock: 25, projectCode: "GRANT-2026-KSM" }, "n1");
    assert.equal(ngoList[0].projectCode, "GRANT-2026-KSM");
    assert.equal(SB.matchesSearch(ngoList[0], "grant-2026"), true, "search matches NGO Grant / Project code");
  });
});

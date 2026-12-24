/* Ndalashi till: any person with an M-Pesa number. The number opens the
till, the amount makes the invoice, the paid screen confirms the M-Pesa
landing. Then a new invoice, same number, as often as needed. The face
pack: its words and its flow on the shared till core
(/assets/till-core.js). Talks only to this site's own API.
Then the book, on this phone only: items, basket, deni, lay-by and
supplier orders. The book opens with no connection; only the till
payments need the network. */
"use strict";
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/ndalashi/sw.js").catch(() => {});
const $ = Till.$;
const hideErr = Till.hideErr;
const toTop = Till.scrollTop;
const kesFmt = Till.kesFmt;
const kesApprox = Till.kesApprox;

// The face pack's own lines, over the core's shared pay words.
const FACE_STR = {
  en: {
    tagline: "Your number is the till.",
    phone: "M-Pesa number",
    openTill: "Open till", badNumber: "Enter an M-Pesa number, like 07XX XXX XXX.",
    notOpen: "Ndalashi isn't open yet.",
    amount: "Amount", amountSale: "Amount sale",
    changeNumber: "New number",
    honest: "Ndalashi holds no money. Our payout partner converts sats to M-Pesa for a 1% fee.",
    between: "Between", and: "and", receive: "Receives",
    newAmount: "New amount",
    paidRecv: "Received", failedPay: "Payment failed. Try a new amount.",
    afterPayNote: "After paying, the M-Pesa message confirms it.",
    items: "Items", itemName: "Item name", price: "Price (KSh)", stock: "Stock",
    addItem: "Add item", sold: "Sale", restock: "+ Stock", removeItem: "Remove",
    lowStock: "Low stock", outStock: "Out of stock",
    noItems: "No items yet. Add the first one above.", reserved: "Reserved", released: "Released", release: "Release", voidDeni: "Void", deniStockErr: "Not enough in stock for that deni.", laybyStockErr: "That item is out of stock.", basketStockErr: "Not enough in stock.", walletPinAsk: "Wallet PIN", unlock: "Unlock", walletPinErr: "That PIN did not unlock the shop wallet.", shopWallet: "Shop wallet", walletNone: "No shop wallet on this device yet.", walletSetup: "Set up in Your Keys", walletConfirm: "I wrote down my recovery words", walletNeedConfirm: "Shop wallet found on this device. Confirm your words backup to use it at the till.", walletReadyTxt: "Shop wallet ready. Checkout mints on this phone.", walletBalance: "Balance", payoutNum: "M-Pesa payout number", walletSavePayout: "Save payout number", walletPayoutErr: "Enter a Kenyan mobile number, like 07XX XXX XXX.", walletSaved: "Payout number saved.", saveShort: "Save", shopName: "Shop name", shopTown: "Town or area", shopPublish: "Publish shop page", shopUnpublish: "Unpublish", shopsPage: "Shops page", shopPublished: "Shop page published.", shopUnpublished: "Shop page unpublished.", shopNameErr: "Give your shop a name first.", shopNeedTill: "Open your till first, then publish.", orders: "Orders", ordersRefresh: "Refresh", orderAccept: "Accept", orderDecline: "Decline", orderRelease: "Release", orderCheckPay: "Check payment", orderMarkPaid: "Mark paid", orderReady: "Ready", orderOut: "Out for delivery", orderDone: "Done", ordersNoPay: "No matching payment yet.", ordersReservedErr: "Not enough stock to accept that order.", orderRiderLabel: "Rider name", ordersNone: "No orders yet.", delivery: "Delivery", stRequested: "Waiting", stAccepted: "Accepted", stDeclined: "Declined", stReleased: "Released", stPaid: "Paid", stReady: "Ready", stOut: "Out", stDone: "Done", voidSale: "Void", deniSale: "Deni", saleWord: "Sale", stExpired: "Expired", lockedWord: "locked", riderFeeLabel: "Delivery estimate (KSh)", backTill: "Back to till",
    itemErr: "Enter a name, and a price and stock of 0 or more.",
    shelfValue: "Shelf value", addBasket: "Basket", basketEmpty: "Basket empty. Tap Basket on an item.",
    payBasket: "Pay basket", setPrice: "Set", qty: "Qty", code: "Barcode (optional)",
    scan: "Scan tag", scanFail: "Camera scan is not available here.",
    scanUnknown: "New code. Give it a name and price below.",
    deni: "Deni", deniName: "Name", deniPhone: "Phone", deniItem: "Item",
    deniAmount: "Amount (KSh)", deniDate: "Promised date", deniAdd: "Add to deni",
    deniErr: "Enter a name and an amount.", owedToday: "Owed today",
    deniPaidBtn: "Paid", deniPaid: "Paid",
    layby: "Lay-by", laybyStart: "Start lay-by", recordPay: "Record payment",
    collect: "Collect", collected: "Collected", complete: "Complete",
    remaining: "Remaining", paidOf: "Paid",
    supplier: "Supplier", orderLow: "Order low stock", orderNone: "Nothing is low right now.",
    orderSend: "Send order", recordDelivery: "Record delivery",
    payBy: "Pay by", paymentDue: "Payment due", ordersSaved: "Saved orders",
    printCard: "Print card", printSheet: "Print sheet", savePng: "Save PNG",
    pngFail: "Could not save the PNG. Try Print card.",
    sell: "Sell", manage: "Manage", history: "History", checkout: "Checkout",
    expCsv: "Export CSV", expPdf: "Export PDF",
    backupBook: "Backup book", restoreBook: "Restore book",
    restoreConfirm: "Replace the book on this phone with the file's book? This cannot be undone.",
    backupBad: "That file is not a Ndalashi book backup.",
    searchItems: "Search items", newItem: "New item",
    noSales: "No sales yet. Paid basket sales appear here.",
    backSell: "Back to selling", waitingPay: "Waiting for payment\u2026",
  },
  sw: {
    tagline: "Nambari yako ndiyo till.",
    phone: "Nambari ya M-Pesa",
    openTill: "Fungua till", badNumber: "Weka namba ya M-Pesa, kama 07XX XXX XXX.",
    notOpen: "Ndalashi haijafunguliwa bado.",
    amount: "Kiasi", amountSale: "Uuzaji wa kiasi",
    changeNumber: "Nambari mpya",
    honest: "Ndalashi haishiki pesa. Mshirika wetu wa malipo hubadilisha sats kuwa M-Pesa kwa asilimia 1.",
    between: "Kati ya", and: "na", receive: "Atapokea",
    newAmount: "Kiasi kipya",
    paidRecv: "Imepokelewa", failedPay: "Malipo yameshindikana. Jaribu kiasi kipya.",
    afterPayNote: "Baada ya kulipa, ujumbe wa M-Pesa ndio uthibitisho.",
    items: "Bidhaa", itemName: "Jina la bidhaa", price: "Bei (KSh)", stock: "Stoki",
    addItem: "Ongeza bidhaa", sold: "Uuzaji", restock: "+ Stoki", removeItem: "Ondoa",
    lowStock: "Stoki kidogo", outStock: "Stoki imeisha",
    noItems: "Hakuna bidhaa bado. Ongeza ya kwanza hapo juu.", backTill: "Rudi kwenye till", reserved: "Imehifadhiwa", released: "Imerejeshwa", release: "Achilia", voidDeni: "Ghairi", deniStockErr: "Stoki haitoshi kwa deni hiyo.", laybyStockErr: "Bidhaa hiyo imeisha stoki.", basketStockErr: "Stoki haitoshi.", walletPinAsk: "PIN ya pochi", unlock: "Fungua", walletPinErr: "PIN hiyo haikufungua pochi ya duka.", shopWallet: "Pochi ya duka", walletNone: "Hakuna pochi ya duka kwenye kifaa hiki bado.", walletSetup: "Weka katika Your Keys", walletConfirm: "Nimeandika maneno yangu ya kurejesha", walletNeedConfirm: "Pochi ya duka imepatikana. Thibitisha nakala ya maneno yako ili kuitumia dukani.", walletReadyTxt: "Pochi ya duka tayari. Malipo yanatengenezwa kwenye simu hii.", walletBalance: "Salio", payoutNum: "Nambari ya kulipwa ya M-Pesa", walletSavePayout: "Hifadhi nambari ya kulipwa", walletPayoutErr: "Weka namba ya simu ya Kenya, kama 07XX XXX XXX.", walletSaved: "Nambari ya kulipwa imehifadhiwa.", saveShort: "Hifadhi", shopName: "Jina la duka", shopTown: "Mjini au eneo", shopPublish: "Chapisha ukurasa wa duka", shopUnpublish: "Futa ukurasa", shopsPage: "Ukurasa wa maduka", shopPublished: "Ukurasa wa duka umechapishwa.", shopUnpublished: "Ukurasa wa duka umefutwa.", shopNameErr: "Weka jina la duka kwanza.", shopNeedTill: "Fungua till yako kwanza, kisha uchapishe.", orders: "Oda", ordersRefresh: "Onyesha upya", orderAccept: "Kubali", orderDecline: "Kataa", orderRelease: "Achilia", orderCheckPay: "Kagua malipo", orderMarkPaid: "Weka imelipwa", orderReady: "Tayari", orderOut: "Imetoka dukani", orderDone: "Imekamilika", ordersNoPay: "Hakuna malipo yanayolingana bado.", ordersReservedErr: "Stoki haitoshi kukubali oda hiyo.", orderRiderLabel: "Jina la dereva", ordersNone: "Hakuna oda bado.", delivery: "Imetolewa", stRequested: "Inasubiri", stAccepted: "Imekubaliwa", stDeclined: "Imekataliwa", stReleased: "Imerejeshwa", stPaid: "Imelipwa", stReady: "Tayari", stOut: "Imetoka", stDone: "Imekamilika", voidSale: "Imeghairiwa", deniSale: "Deni", saleWord: "Mauzo", stExpired: "Imepitwa", lockedWord: "imefungwa", riderFeeLabel: "Makadirio ya usafirishaji (KSh)",
    itemErr: "Weka jina, na bei na stoki kuanzia 0.",
    shelfValue: "Thamani ya stoki", addBasket: "Kikapu", basketEmpty: "Kikapu kiko tupu. Gusa Kikapu kwenye bidhaa.",
    payBasket: "Lipa kikapu", setPrice: "Weka", qty: "Idadi", code: "Baa(kodi), hiari",
    scan: "Changanua lebo", scanFail: "Kuchanganua na kamera hakupatikani hapa.",
    scanUnknown: "Kodi mpya. Ipe jina na bei hapo chini.",
    deni: "Deni", deniName: "Jina", deniPhone: "Simu", deniItem: "Bidhaa",
    deniAmount: "Kiasi (KSh)", deniDate: "Tarehe ya ahadi", deniAdd: "Ongeza deni",
    deniErr: "Weka jina na kiasi.", owedToday: "Deninai za leo",
    deniPaidBtn: "Imelipiwa", deniPaid: "Imelipiwa",
    layby: "Hifadhi kwa awamu", laybyStart: "Anza awamu", recordPay: "Rekodi malipo",
    collect: "Toa bidhaa", collected: "Imetolewa", complete: "Imekamilika",
    remaining: "Imesalia", paidOf: "Imelipwa",
    supplier: "Msambazaji", orderLow: "Agiza stoki kidogo", orderNone: "Hakuna kilicho pungua sasa.",
    orderSend: "Tuma agizo", recordDelivery: "Rekodi uwasilishaji",
    payBy: "Lipa kabla ya", paymentDue: "Malipo yanadaiwa", ordersSaved: "Maagizo yaliyohifadhiwa",
    printCard: "Chapisha kadi", printSheet: "Chapisha karatasi", savePng: "Hifadhi PNG",
    pngFail: "Imeshindwa kuhifadhi PNG. Jaribu Print card.",
    sell: "Uza", manage: "Dhibiti", history: "Historia", checkout: "Malipo",
    expCsv: "Hamisha CSV", expPdf: "Hamisha PDF",
    backupBook: "Hifadhi kitabu", restoreBook: "Rejesha kitabu",
    restoreConfirm: "Badili kitabu kilichopo kwenye simu hii na kitabu kilicho kwenye faili? Hii haiwezi kurudiwa.",
    backupBad: "Faili hiyo si nakala ya kitabu cha Ndalashi.",
    searchItems: "Tafuta bidhaa", newItem: "Bidhaa mpya",
    noSales: "Hakuna mauzo bado. Mauzo ya kikapu yaliyolipiwa yanaonekana hapa.",
    backSell: "Rudi kuuza", waitingPay: "Inasubiri malipo\u2026",
  },
};
const STR = Till.mergeStr(Till.PAY_STR, FACE_STR);
let lang = localStorage.getItem("nd.lang") || "en";
let fatalKey = null; // the fatal message's i18n key, when it has one
const t = Till.makeT(STR, () => lang);
const swErr = Till.makeSwErr(Till.SW_ERR_SHARED, () => lang);

let phone = localStorage.getItem("nd.number") || "";
let terms = null; // { kesMin, kesMax }
let payCtl = null; // the core's invoice handle ({ hash, stop }), while showing one
let lastPaid = null;

const VIEWS = ["view-number", "view-amount", "view-invoice", "view-paid", "view-items"];
function show(id) {
  if (id !== "view-items") stopScan();
  document.body.classList.toggle("nd-pos", id === "view-items");
  document.body.classList.toggle("nd-till", id === "view-number");
  for (const v of VIEWS) $(v).hidden = v !== id;
  toTop();
}

async function call(method, path, body) {
  let r;
  try {
    r = await fetch("/api/ndalashi/" + path, {
      method,
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(t("noConn"));
  }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.success === false) {
    const said = d && d.error;
    throw Object.assign(new Error(said || t("tryAgain")), { status: r.status, said: typeof said === "string" ? said : "" });
  }
  return d;
}
const get = (path) => call("GET", path);
const post = (path, body) => call("POST", path, body);

function fatal(msg, key) {
  $("loading").hidden = true;
  const el = $("fatal");
  el.textContent = msg;
  el.hidden = false;
  fatalKey = key || null;
}

let sparkMod = null;
let walletSession = false; // shop wallet unlocked in this page session
let walletPoll = null;

function stopPoll() {
  if (payCtl) payCtl.stop();
  payCtl = null;
  if (walletPoll) clearInterval(walletPoll);
  walletPoll = null;
}

function setLine(id, text) {
  $(id).textContent = text || "";
  $(id).parentElement.hidden = !text;
}

function kesOfInput() {
  // "1,000" is a thousand, "10,50" is ten and a half: a comma beside a dot,
  // or with three digits after it, groups thousands; otherwise it is decimal.
  let v = $("amount").value.replace(/\s/g, "");
  v = v.includes(".") || /,\d{3}([^0-9]|$)/.test(v) ? v.replace(/,/g, "") : v.replace(/,/g, ".");
  const val = Number(v.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(val) || val <= 0) return null;
  return Math.round(val);
}

function refreshReceive() {
  hideErr("pay-err");
  const kes = kesOfInput();
  const btn = $("btn-pay");
  // Before paying, only what the number will receive shows: no sats
  // figure, no fee line. The breakdown shows after the payment lands.
  if (kes == null || !terms) {
    $("receive").textContent = "";
    btn.disabled = true;
    return;
  }
  $("receive").textContent = `${t("receive")} ${kesFmt(kes)}`;
  const ok = kes >= terms.kesMin && kes <= terms.kesMax;
  btn.disabled = !ok;
  if (!ok) {
    const el = $("pay-err");
    el.textContent = `${t("between")} ${kesFmt(terms.kesMin)} ${t("and")} ${kesFmt(terms.kesMax)}.`;
    el.hidden = false;
  }
}

// POS-first landing (the Wallet-of-Satoshi lesson): a shop with a
// registered shelf opens straight on the selling screen; the manual
// amount till is one tap away (Till icon, Back to till).
function landAfterOpen() {
  if (items.length) toItems();
  else toAmount();
}

function toAmount() {
  stopPoll();
  const chips = $("amount-chips");
  if (chips) chips.hidden = !!pendingBasket;
  $("till-number").textContent = phone;
  $("limits").textContent = `${t("between")} ${kesFmt(terms.kesMin)} ${t("and")} ${kesFmt(terms.kesMax)}.`;
  show("view-amount");
  refreshReceive();
}

// One canonical local form for every accepted spelling (07XX, +2547XX,
// 2547XX), mirroring the server's normalizePhone: 9 digits starting
// 7, 11, or 14 after the country code and leading zeros come off.
function mpesaLocal(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("254")) d = d.slice(3);
  d = d.replace(/^0+/, "");
  if (d.length !== 9 || !(d.startsWith("7") || d.startsWith("11") || d.startsWith("14"))) return null;
  return "0" + d;
}
function numError(msg) {
  const el = $("num-err");
  el.textContent = msg;
  el.hidden = false;
  $("phone").focus();
}
async function openTill(number) {
  if ($("btn-open").disabled) return;
  hideErr("num-err");
  const local = mpesaLocal(number);
  if (!local) { numError(t("badNumber")); return; }
  $("btn-open").disabled = true;
  try {
    const q = await get(`quote?phone=${encodeURIComponent(local)}`);
    if (!(q.kesMax >= q.kesMin) || !(q.kesMin > 0)) throw new Error(t("tryLater"));
    phone = local;
    terms = { kesMin: q.kesMin, kesMax: q.kesMax };
    localStorage.setItem("nd.number", phone);
    $("phone").value = local;
    $("amount").value = "";
    landAfterOpen();
  } catch (e) {
    numError(e.status === 501 ? t("notOpen") : e.status === 429 ? t("tryLater") : swErr(e.message || t("tryAgain")));
  }
  $("btn-open").disabled = false;
}



// The book, kept on this phone: items and basket, deni, lay-by, supplier
// orders. Records only, never money. Stock moves only when a payment
// lands (the basket settles in showPaid) or a delivery is recorded.
function loadBook(key, sanitize) {
  try { return sanitize(JSON.parse(localStorage.getItem(key) || "[]")); } catch { return []; }
}
function saveBook(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }

let items = loadBook("nd.items", StockBook.sanitize);
let basket = {};
try { basket = JSON.parse(localStorage.getItem("nd.basket") || "{}") || {}; } catch { basket = {}; }
let pendingBasket = null; // the basket an open invoice was made for
let deni = loadBook("nd.deni", StockBook.sanitizeDeni);
let layby = loadBook("nd.layby", StockBook.sanitizeLayby);
let orders = [];
try { orders = JSON.parse(localStorage.getItem("nd.orders") || "[]"); } catch { orders = []; }
if (!Array.isArray(orders)) orders = [];
let pendingOrderLines = [];
let sales = [];
try { sales = JSON.parse(localStorage.getItem("nd.sales") || "[]"); } catch { sales = []; }
if (!Array.isArray(sales)) sales = [];
const saveSales = () => saveBook("nd.sales", sales);
function recordSale(bt, d) {
  sales = [{ at: new Date().toISOString(), lines: bt.lines, total: bt.total, kes: d.kes ?? null, sats: d.sats ?? null, code: d.mpesaCode || "", ...(d.kind ? { kind: d.kind } : {}), ...(d.source ? { source: d.source } : {}) }, ...sales];
  saveSales();
}
function renderSales() {
  const list = $("sales-list");
  if (!list) return;
  list.replaceChildren();
  $("sales-empty").hidden = sales.length > 0;
  const expRow = $("export-row");
  if (expRow) expRow.hidden = sales.length === 0;
  for (const srec of sales) {
    const row = document.createElement("div");
    row.className = "item-row";
    const head = document.createElement("p");
    const when = new Date(srec.at);
    const whenTxt = Number.isNaN(when.getTime()) ? "" : when.toLocaleString();
    head.textContent = `${whenTxt} - ${kesFmt(srec.total)}` + (srec.kind === "void" ? ` - ${t("voidSale")}` : srec.source === "deni" ? ` - ${t("deniSale")}` : "") + (srec.code ? ` - ${srec.code}` : "");
    const lines = document.createElement("p");
    lines.textContent = (srec.lines || []).map((l) => `${l.qty} x ${l.name}`).join(" - ");
    row.append(head, lines);
    list.append(row);
  }
}

// History export, offline from the on-phone sales book. CSV rule: one row
// per paid sale; the items cell joins "qty x name" parts with "; " and the
// quantity column is the sale's total units.
function csvCell(v) {
  const str = String(v ?? "");
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}
function localDateTime(d) {
  const p2 = (n) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`,
    time: `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`,
  };
}
function salesCsv(list) {
  const head = "date,time,items,quantity,total_kes,mpesa_code,status";
  const rows = list.map((srec) => {
    const d = new Date(srec.at);
    const { date, time } = Number.isNaN(d.getTime()) ? { date: "", time: "" } : localDateTime(d);
    const lines = srec.lines || [];
    const itemsCell = lines.map((l) => `${l.qty} x ${l.name}`).join("; ");
    const qty = lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
    const status = srec.kind === "void" ? "void" : srec.source === "deni" ? "deni" : "sale";
    return [date, time, itemsCell, qty, srec.total ?? "", srec.code || "", status].map(csvCell).join(",");
  });
  return [head, ...rows].join("\n") + "\n";
}
// Whole-book backup: one versioned JSON file holding every nd.* key, so a
// shopkeeper can carry the book to a new phone or keep a copy at home.
const BOOK_KEYS = ["nd.number", "nd.items", "nd.basket", "nd.deni", "nd.layby", "nd.orders", "nd.sales", "nd.lang"];
const BOOK_APP = "altradits-ndalashi-book";
const BOOK_VERSION = 1;
function bookBackupData() {
  const data = {};
  for (const k of BOOK_KEYS) { try { data[k] = localStorage.getItem(k); } catch {} }
  return { app: BOOK_APP, version: BOOK_VERSION, exportedAt: new Date().toISOString(), data };
}
function downloadBookBackup() {
  const blob = new Blob([JSON.stringify(bookBackupData(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `ndalashi-backup-${localDateTime(new Date()).date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function backupError(msg) {
  const el = $("backup-err");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
}
async function restoreBookFile(file) {
  const input = $("backup-file");
  if (input) input.value = "";
  let parsed;
  try { parsed = JSON.parse(await file.text()); } catch { backupError(t("backupBad")); return; }
  const ver = Number(parsed && parsed.version);
  if (!parsed || parsed.app !== BOOK_APP || !parsed.data || typeof parsed.data !== "object" || !(ver >= 1) || ver > BOOK_VERSION) {
    backupError(t("backupBad"));
    return;
  }
  const d = parsed.data;
  const arr = (v) => { try { const x = JSON.parse(v || "[]"); return Array.isArray(x) ? x : null; } catch { return null; } };
  const clean = {
    items: arr(d["nd.items"]),
    deni: arr(d["nd.deni"]),
    layby: arr(d["nd.layby"]),
    orders: arr(d["nd.orders"]),
    sales: arr(d["nd.sales"]),
  };
  let basketX = null;
  try { const b = JSON.parse(d["nd.basket"] || "{}"); if (b && typeof b === "object" && !Array.isArray(b)) basketX = b; } catch {}
  if (!clean.items || !clean.deni || !clean.layby || !clean.orders || !clean.sales || !basketX) {
    backupError(t("backupBad"));
    return;
  }
  if (!window.confirm(t("restoreConfirm"))) return;
  try {
    localStorage.setItem("nd.number", typeof d["nd.number"] === "string" ? d["nd.number"] : "");
    localStorage.setItem("nd.items", JSON.stringify(StockBook.sanitize(clean.items)));
    localStorage.setItem("nd.basket", JSON.stringify(basketX));
    localStorage.setItem("nd.deni", JSON.stringify(StockBook.sanitizeDeni(clean.deni)));
    localStorage.setItem("nd.layby", JSON.stringify(StockBook.sanitizeLayby(clean.layby)));
    localStorage.setItem("nd.orders", JSON.stringify(clean.orders.filter((o) => o && typeof o === "object")));
    localStorage.setItem("nd.sales", JSON.stringify(clean.sales.filter((o) => o && typeof o === "object")));
    localStorage.setItem("nd.lang", d["nd.lang"] === "sw" ? "sw" : "en");
  } catch { backupError(t("backupBad")); return; }
  location.reload();
}

function downloadHistoryCsv() {
  if (!sales.length) return;
  const blob = new Blob([salesCsv(sales)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `altradits-history-${localDateTime(new Date()).date}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function printSales() {
  if (!sales.length) return;
  const sheet = $("sales-print");
  sheet.replaceChildren();
  const h = document.createElement("h1");
  h.textContent = "Altradits - Sales History";
  const sorted = [...sales].reverse();
  const dates = sorted.map((srec) => new Date(srec.at)).filter((d) => !Number.isNaN(d.getTime()));
  const meta = document.createElement("p");
  const range = dates.length ? `${localDateTime(dates[0]).date} to ${localDateTime(dates[dates.length - 1]).date}` : "All sales";
  meta.textContent = [phone ? `${t("phone")}: ${phone}` : "", range].filter(Boolean).join(" - ");
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const hrow = document.createElement("tr");
  for (const label of ["Date", "Time", "Items", "Total", "M-Pesa code", "Status"]) {
    const th = document.createElement("th");
    th.textContent = label;
    hrow.append(th);
  }
  thead.append(hrow);
  const tbody = document.createElement("tbody");
  for (const srec of sorted) {
    const d = new Date(srec.at);
    const { date, time } = Number.isNaN(d.getTime()) ? { date: "", time: "" } : localDateTime(d);
    const tr = document.createElement("tr");
    for (const cell of [date, time, (srec.lines || []).map((l) => `${l.qty} x ${l.name}`).join("; "), kesFmt(srec.total), srec.code || "", srec.kind === "void" ? t("voidSale") : srec.source === "deni" ? t("deniSale") : t("saleWord")]) {
      const td = document.createElement("td");
      td.textContent = cell;
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  const totalLine = document.createElement("p");
  totalLine.textContent = `Total: ${kesFmt(sales.reduce((a, srec) => a + (Number(srec.total) || 0), 0))}`;
  sheet.append(h, meta, table, totalLine);
  const prevTitle = document.title;
  document.title = `altradits-history-${localDateTime(new Date()).date}`;
  const restore = () => { document.title = prevTitle; };
  window.addEventListener("afterprint", restore, { once: true });
  setTimeout(restore, 60000);
  window.print();
}

const saveItems = () => saveBook("nd.items", items);
const saveBasket = () => saveBook("nd.basket", basket);
const saveDeni = () => saveBook("nd.deni", deni);
const saveLayby = () => saveBook("nd.layby", layby);
const saveOrders = () => saveBook("nd.orders", orders);
const todayStr = () => new Date().toISOString().slice(0, 10);

function mkBtn(label, fn, disabled) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn small ghost";
  b.textContent = label;
  if (disabled) b.disabled = true;
  b.addEventListener("click", fn);
  return b;
}
function mkInput(value, placeholder, aria) {
  const i = document.createElement("input");
  i.value = value == null ? "" : String(value);
  if (placeholder) i.placeholder = placeholder;
  if (aria) i.setAttribute("aria-label", aria);
  i.setAttribute("inputmode", "numeric");
  i.setAttribute("autocomplete", "off");
  return i;
}

let sellErr = "";
function addToBasket(id) {
  const it = items.find((x) => x.id === id);
  if (!it) return;
  if (posQty(id) + 1 > it.stock) { sellErr = t("basketStockErr"); renderBasket(); return; }
  sellErr = "";
  basket[id] = posQty(id) + 1;
  saveBasket();
  renderBasket();
}
function renderBasket() {
  const { lines, total } = StockBook.basketTotal(items, basket);
  const bl = $("basket-line");
  if (sellErr) { bl.hidden = false; bl.textContent = sellErr; bl.classList.add("err"); }
  else {
    bl.classList.remove("err");
    bl.hidden = lines.length > 0;
    bl.textContent = lines.length ? "" : t("basketEmpty");
  }
  $("btn-pay-basket").disabled = total <= 0;
  renderPos();
}


function posQty(id) { return Math.max(0, Math.floor(Number(basket[id]) || 0)); }
function posStep(id, action) {
  const q = posQty(id);
  if (action === "inc") { addToBasket(id); return; }
  else if (action === "dec") { if (q <= 1) delete basket[id]; else basket[id] = q - 1; }
  else if (action === "del") delete basket[id];
  else return;
  saveBasket();
  renderBasket();
}
function renderPosLines(el) {
  if (!el) return 0;
  el.replaceChildren();
  const { lines, total } = StockBook.basketTotal(items, basket);
  for (const l of lines) {
    const row = document.createElement("div");
    row.className = "pos-line";
    const name = document.createElement("span");
    name.className = "pos-line-name";
    name.textContent = `${l.qty} x ${l.name}`;
    const amt = document.createElement("span");
    amt.className = "pos-line-amt";
    amt.textContent = kesFmt(l.price * l.qty);
    const dec = mkBtn("\u2212", () => posStep(l.id, "dec"));
    dec.className = "btn small ghost pos-step";
    const inc = mkBtn("+", () => posStep(l.id, "inc"));
    inc.className = "btn small ghost pos-step";
    const del = mkBtn("\u00d7", () => posStep(l.id, "del"));
    del.className = "btn small ghost pos-step";
    row.append(name, amt, dec, inc, del);
    el.append(row);
  }
  return total;
}
function renderPosList() {
  const list = $("pos-list");
  if (!list) return;
  const q = ($("pos-search").value || "").trim().toLowerCase();
  list.replaceChildren();
  const hits = items.filter((it) => !q || it.name.toLowerCase().includes(q) || (it.code && it.code.toLowerCase().includes(q)));
  if (!hits.length) {
    const p = document.createElement("p");
    p.className = "receive";
    p.textContent = items.length ? t("searchItems") : t("noItems");
    list.append(p);
    return;
  }
  for (const it of hits) {
    const row = document.createElement("button");
    row.type = "button";
    const qty = posQty(it.id);
    row.className = qty > 0 ? "pos-row has-qty" : "pos-row";
    row.dataset.posAdd = it.id;
    const state = StockBook.lowState(it);
    const name = document.createElement("span");
    name.className = "pos-row-name";
    name.textContent = it.name;
    const meta = document.createElement("span");
    meta.className = "pos-row-meta";
    meta.textContent = `${kesFmt(it.price)} - ${t("stock")} ${it.stock}`
      + (it.reserved > 0 ? ` - ${t("reserved")} ${it.reserved}` : "")
      + (state === "out" ? ` - ${t("outStock")}` : state === "low" ? ` - ${t("lowStock")}` : "");
    row.append(name, meta);
    if (qty > 0) {
      const badge = document.createElement("span");
      badge.className = "pos-qty";
      badge.textContent = `x${qty}`;
      row.append(badge);
    }
    list.append(row);
  }
}
function renderPos() {
  if (!$("pos-list")) return;
  const { total } = StockBook.basketTotal(items, basket);
  const count = Object.values(basket).reduce((sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)), 0);
  const bar = $("saleTotalBar");
  if (bar) {
    bar.disabled = total <= 0;
    $("saleTotalText").textContent = kesFmt(total);
    $("saleCountText").textContent = count ? `${count} ${t("items")}` : "";
  }
  renderPosList();
  renderPosLines($("pos-basket-lines"));
  const ct = renderPosLines($("pos-checkout-lines"));
  const ctot = $("pos-checkout-total");
  if (ctot) ctot.textContent = ct > 0 ? `${t("checkout")}: ${kesFmt(ct)}` : "";
}
function showPosPane(name) {
  document.querySelectorAll("[data-pos-pane]").forEach((el) => { el.hidden = el.getAttribute("data-pos-pane") !== name; });
  document.querySelectorAll("[data-pos-foot]").forEach((el) => {
    const on = el.getAttribute("data-pos-foot") === (name === "checkout" ? "sell" : name);
    el.classList.toggle("active", on);
    if (on) el.setAttribute("aria-current", "true"); else el.removeAttribute("aria-current");
  });
  if (name !== "sell") stopScan();
  if (name === "history") renderSales();
  if (name === "orders") renderOrdersInbox();
  if (name === "supplier") draftOrder();
  if (name === "checkout") renderPos();
}

function renderItems() {
  $("shelf-value").textContent = `${t("shelfValue")}: ${kesFmt(StockBook.stockValue(items))}`;
  void renderWalletBox();
  const list = $("items-list");
  list.replaceChildren();
  if (!items.length) {
    const p = document.createElement("p");
    p.className = "receive";
    p.textContent = t("noItems");
    list.append(p);
    renderBasket();
    return;
  }
  for (const it of items) {
    const row = document.createElement("div");
    row.className = "item-row";
    const head = document.createElement("p");
    const state = StockBook.lowState(it);
    head.textContent = `${it.name} - ${kesFmt(it.price)} - ${t("stock")} ${it.stock}`
      + (it.reserved > 0 ? ` - ${t("reserved")} ${it.reserved}` : "")
      + (state === "out" ? ` - ${t("outStock")}` : state === "low" ? ` - ${t("lowStock")}` : "");
    const btns = document.createElement("div");
    btns.className = "item-btns";
    const priceIn = mkInput(it.price, "", t("price"));
    const qtyIn = mkInput("", t("qty"), t("qty"));
    btns.append(
      mkBtn(t("addBasket"), () => addToBasket(it.id)),
      priceIn,
      mkBtn(t("setPrice"), () => { items = StockBook.setPrice(items, it.id, priceIn.value); saveItems(); renderItems(); renderBasket(); renderLayby(); }),
      qtyIn,
      mkBtn(t("restock"), () => {
        const n = Math.max(1, Math.floor(Number(String(qtyIn.value).replace(/[^0-9]/g, "")) || 1));
        items = StockBook.adjustStock(items, it.id, n); saveItems(); renderItems();
      }),
      mkBtn(t("removeItem"), () => { items = StockBook.removeItem(items, it.id); delete basket[it.id]; saveItems(); saveBasket(); renderItems(); renderBasket(); renderLayby(); }),
    );
    row.append(head, btns);
    list.append(row);
  }
  renderBasket();
}

function addItemFromForm() {
  const err = $("items-err");
  const name = $("item-name").value.trim();
  const price = Number($("item-price").value.replace(/[^0-9.]/g, ""));
  const stock = Number($("item-stock").value.replace(/[^0-9]/g, ""));
  if (!name || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
    err.textContent = t("itemErr");
    err.hidden = false;
    return;
  }
  err.hidden = true;
  items = StockBook.addItem(items, { name, price, stock, code: $("item-code").value });
  saveItems();
  $("item-name").value = "";
  $("item-price").value = "";
  $("item-stock").value = "";
  $("item-code").value = "";
  renderItems();
  renderLayby();
  $("item-name").focus();
}

function populateDeniItems() {
  const sel = $("d-item");
  if (!sel) return;
  const keep = sel.value;
  sel.replaceChildren();
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "\u2014";
  sel.append(none);
  for (const it of items) {
    const o = document.createElement("option");
    o.value = it.id;
    o.textContent = `${it.name} - ${kesFmt(it.price)} - ${t("stock")} ${it.stock}`;
    sel.append(o);
  }
  sel.value = keep || "";
}
function renderDeni() {
  populateDeniItems();
  const owed = StockBook.owedToday(deni, todayStr());
  const paidList = deni.filter((r) => r.paid);
  $("deni-owed-line").textContent = owed.length ? `${t("owedToday")}: ${owed.length} - ${kesFmt(owed.reduce((s, r) => s + r.amount, 0))}` : "";
  $("deni-paid-line").textContent = paidList.length ? `${t("deniPaid")}: ${paidList.map((r) => r.name).join(" - ")}` : "";
  const list = $("deni-list");
  list.replaceChildren();
  for (const r of owed) {
    const row = document.createElement("div");
    row.className = "item-row";
    const head = document.createElement("p");
    head.textContent = `${r.name}${r.item ? ` - ${r.item}` : ""} - ${kesFmt(r.amount)}${r.date ? ` - ${r.date}` : ""}`;
    const btns = document.createElement("div");
    btns.className = "item-btns";
    btns.append(mkBtn(t("deniPaidBtn"), () => { deni = StockBook.markDeniPaid(deni, r.id); saveDeni(); renderDeni(); }));
    if (r.itemId && r.qty > 0) btns.append(mkBtn(t("voidDeni"), () => {
      deni = StockBook.sanitizeDeni(deni).map((x) => (x.id === r.id ? { ...x, paid: true, voided: true } : x));
      items = StockBook.adjustStock(items, r.itemId, r.qty);
      recordSale({ lines: [{ id: r.itemId, name: r.item, qty: r.qty, price: r.unitPrice }], total: -(r.qty * r.unitPrice) }, { kes: null, mpesaCode: "", kind: "void", source: "deni" });
      saveItems(); saveDeni(); renderItems(); renderDeni(); renderSales();
    }));
    row.append(head, btns);
    list.append(row);
  }
}

function addDeniFromForm() {
  const err = $("d-err");
  const it = items.find((x) => x.id === $("d-item").value) || null;
  const qty = Math.max(0, Math.floor(Number(String($("d-qty").value).replace(/[^0-9]/g, "")) || 0));
  const amount = Number($("d-amount").value.replace(/[^0-9.]/g, ""));
  if (it && (qty < 1 || qty > it.stock)) {
    err.textContent = t("deniStockErr");
    err.hidden = false;
    return;
  }
  const rec = StockBook.cleanDeni({
    name: $("d-name").value, phone: $("d-phone").value,
    item: it ? it.name : "", itemId: it ? it.id : "", qty: it ? qty : 0,
    unitPrice: it ? it.price : 0,
    amount, date: $("d-date").value,
    createdAt: new Date().toISOString(),
  });
  if (!rec || rec.amount <= 0) {
    err.textContent = t("deniErr");
    err.hidden = false;
    return;
  }
  err.hidden = true;
  deni = [...StockBook.sanitizeDeni(deni), rec];
  if (it) {
    items = StockBook.deduct(items, it.id, qty);
    saveItems();
    recordSale({ lines: [{ id: it.id, name: it.name, qty, price: it.price }], total: qty * it.price }, { kes: null, mpesaCode: "", source: "deni" });
    renderItems(); renderLayby(); renderSales();
  }
  saveDeni();
  $("d-name").value = ""; $("d-phone").value = ""; $("d-item").value = ""; $("d-qty").value = "1"; $("d-amount").value = "";
  renderDeni();
  $("d-name").focus();
}

function renderLayby() {
  const sel = $("lb-item");
  const keep = sel.value;
  sel.replaceChildren();
  for (const it of items) {
    const o = document.createElement("option");
    o.value = it.id;
    o.textContent = `${it.name} - ${kesFmt(it.price)}`;
    sel.append(o);
  }
  if (keep) sel.value = keep;
  const list = $("layby-list");
  list.replaceChildren();
  for (const r of layby) {
    const paid = StockBook.laybyPaid(r);
    const rem = StockBook.laybyRemaining(r);
    const row = document.createElement("div");
    row.className = "item-row";
    const head = document.createElement("p");
    head.textContent = `${r.name} - ${t("paidOf")} ${kesFmt(paid)} / ${kesFmt(r.total)} - ${t("remaining")} ${kesFmt(rem)}`
      + (r.collected ? ` - ${t("collected")}` : r.released ? ` - ${t("released")}` : rem === 0 ? ` - ${t("complete")}` : "");
    const btns = document.createElement("div");
    btns.className = "item-btns";
    const amtIn = mkInput("", "KSh", t("recordPay"));
    btns.append(
      amtIn,
      mkBtn(t("recordPay"), () => {
        const amt = Math.max(0, Math.round(Number(String(amtIn.value).replace(/[^0-9.]/g, "")) || 0));
        if (!amt) return;
        layby = StockBook.sanitizeLayby(layby).map((x) => (x.id === r.id
          ? { ...x, payments: [...x.payments, { amount: amt, at: new Date().toISOString() }] } : x));
        saveLayby();
        renderLayby();
      }, r.collected || r.released),
      mkBtn(t("collect"), () => {
        if (r.reservedQty > 0 && r.itemId) {
          items = StockBook.unreserve(items, r.itemId, r.reservedQty);
          saveItems();
          recordSale({ lines: [{ id: r.itemId, name: r.name, qty: r.reservedQty, price: r.total }], total: r.total }, { kes: null, mpesaCode: "" });
          renderItems(); renderSales();
        }
        layby = StockBook.sanitizeLayby(layby).map((x) => (x.id === r.id ? { ...x, collected: true, reservedQty: 0 } : x));
        saveLayby();
        renderLayby();
      }, r.collected || rem > 0),
      mkBtn(t("release"), () => {
        if (r.reservedQty > 0 && r.itemId) {
          items = StockBook.release(items, r.itemId, r.reservedQty);
          saveItems();
          renderItems();
        }
        layby = StockBook.sanitizeLayby(layby).map((x) => (x.id === r.id ? { ...x, released: true, reservedQty: 0 } : x));
        saveLayby();
        renderLayby();
      }, r.collected || r.released || !(r.reservedQty > 0)),
    );
    row.append(head, btns);
    list.append(row);
  }
}

function startLayby() {
  const it = items.find((x) => x.id === $("lb-item").value);
  if (!it || it.price <= 0) return;
  const err = $("lb-err");
  if (it.stock < 1) {
    if (err) { err.textContent = t("laybyStockErr"); err.hidden = false; }
    return;
  }
  if (err) err.hidden = true;
  const rec = StockBook.cleanLayby({ itemId: it.id, name: it.name, total: it.price, reservedQty: 1 });
  if (!rec) return;
  layby = [...StockBook.sanitizeLayby(layby), rec];
  items = StockBook.reserve(items, it.id, 1);
  saveItems();
  saveLayby();
  renderItems();
  renderLayby();
}

function renderOrders() {
  $("orders-line").textContent = orders.length ? `${t("ordersSaved")}: ${orders.length}` : "";
  const list = $("orders-list");
  list.replaceChildren();
  for (const rec of orders) {
    const row = document.createElement("div");
    row.className = "item-row";
    const head = document.createElement("p");
    const due = rec.payDate ? (rec.payDate >= todayStr() ? `${t("payBy")} ${rec.payDate}` : t("paymentDue")) : "";
    head.textContent = String(rec.text || "").split("\n").join(" - ") + (due ? ` - ${due}` : "");
    const btns = document.createElement("div");
    btns.className = "item-btns";
    const dateIn = document.createElement("input");
    dateIn.type = "date";
    dateIn.value = rec.payDate || "";
    dateIn.setAttribute("aria-label", t("payBy"));
    const qtyIns = new Map();
    for (const line of rec.lines || []) {
      const qi = mkInput("", t("qty"), line.name);
      qtyIns.set(line.id, qi);
      btns.append(qi);
    }
    btns.append(
      dateIn,
      mkBtn(t("recordDelivery"), () => {
        for (const [id, qi] of qtyIns) {
          const n = Math.max(0, Math.floor(Number(String(qi.value).replace(/[^0-9]/g, "")) || 0));
          if (n > 0) items = StockBook.adjustStock(items, id, n);
        }
        rec.status = "delivered";
        if (dateIn.value) rec.payDate = dateIn.value;
        saveItems();
        saveOrders();
        renderItems();
        renderOrders();
      }),
    );
    row.append(head, btns);
    list.append(row);
  }
}

function draftOrder() {
  const d = StockBook.supplierDraft(items);
  const rows = $("draft-rows");
  rows.replaceChildren();
  const msg = $("order-text");
  if (!d.lines.length) {
    $("order-empty").hidden = false;
    msg.hidden = true;
    $("btn-order-send").hidden = true;
    pendingOrderLines = [];
    return;
  }
  $("order-empty").hidden = true;
  pendingOrderLines = d.lines;
  for (const l of d.lines) {
    const it = items.find((x) => x.id === l.id);
    const row = document.createElement("div");
    row.className = "sup-row";
    const name = document.createElement("span");
    name.className = "sup-row-name";
    name.textContent = l.name;
    const meta = document.createElement("span");
    meta.className = "sup-row-meta";
    meta.textContent = `${t("stock")} ${l.stock} - ${StockBook.lowState(it) === "out" ? t("outStock") : t("lowStock")}`;
    row.append(name, meta);
    rows.append(row);
  }
  msg.textContent = d.text;
  msg.hidden = false;
  $("btn-order-send").hidden = false;
}

async function sendOrder() {
  const text = $("order-text").textContent;
  if (!pendingOrderLines.length || !text.trim()) return;
  orders = [...orders, { id: `o${Date.now().toString(36)}`, at: new Date().toISOString(), text,
    lines: pendingOrderLines.map((l) => ({ id: l.id, name: l.name })), status: "sent", payDate: "", received: [] }];
  saveOrders();
  renderOrders();
  try {
    if (navigator.share) await navigator.share({ text });
    else if (Till.copyText) await Till.copyText(text);
  } catch { /* the draft stays saved and on screen either way */ }
}

// Scan a price tag: the camera reads the barcode, the registered item
// joins the basket. An unknown code waits in the add-item form.
let scanTimer = null;
let scanStream = null;
function stopScan() {
  if (scanTimer) clearInterval(scanTimer);
  scanTimer = null;
  if (scanStream) { for (const tr of scanStream.getTracks()) tr.stop(); scanStream = null; }
  const v = $("scan-video");
  if (v) v.hidden = true;
}
async function startScan() {
  try {
    const det = new window.BarcodeDetector();
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const v = $("scan-video");
    v.srcObject = scanStream;
    v.hidden = false;
    await v.play().catch(() => {});
    scanTimer = setInterval(async () => {
      try {
        const codes = await det.detect(v);
        const code = codes && codes[0] ? String(codes[0].rawValue || "").trim() : "";
        if (!code) return;
        stopScan();
        const hit = StockBook.findByCode(items, code);
        if (hit) {
          basket[hit.id] = (basket[hit.id] || 0) + 1;
          saveBasket();
          renderBasket();
        } else {
          $("item-code").value = code;
          const err = $("items-err");
          err.textContent = t("scanUnknown");
          err.hidden = false;
          showPosPane("manage");
          $("item-name").focus();
        }
      } catch { /* keep scanning through blips */ }
    }, 450);
  } catch {
    const err = $("items-err");
    err.textContent = t("scanFail");
    err.hidden = false;
  }
}

function toItems() {
  stopPoll();
  showPosPane("sell");
  renderItems();
  renderDeni();
  renderLayby();
  renderOrders();
  show("view-items");
}

function backToTill() {
  stopPoll();
  if (terms) toAmount();
  else { $("phone").value = phone; show("view-number"); }
}

function toNumber() {
  stopPoll();
  pendingBasket = null;
  terms = null;
  localStorage.removeItem("nd.number");
  phone = "";
  $("phone").value = "";
  hideErr("num-err");
  show("view-number");
  $("phone").focus();
}

// Shop-wallet checkout (phase 1): when the owner confirmed their words
// backup on this phone, the till mints the invoice on-device from the
// shop's own Spark wallet and polls it here. Any miss (no wallet,
// locked, quote off) falls back to the partner invoice unchanged.
// Ndalashi only ever calls receive/read adapter functions.
async function loadSpark() {
  if (!sparkMod) sparkMod = await import("/selfcustody/assets/spark-wallet.js");
  return sparkMod;
}
const walletReadyFlag = () => localStorage.getItem("nd.walletReady") === "1";

function askWalletPin(pinIds) {
  const ids = pinIds || { row: "wallet-pin-row", inp: "wallet-pin", go: "wallet-pin-go" };
  return new Promise((resolve) => {
    const row = $(ids.row);
    const inp = $(ids.inp);
    const go = $(ids.go);
    row.hidden = false;
    inp.value = "";
    inp.focus();
    const done = (v) => {
      row.hidden = true;
      go.onclick = null;
      inp.onkeydown = null;
      resolve(v);
    };
    go.onclick = () => done(inp.value.trim());
    inp.onkeydown = (e) => { if (e.key === "Enter") done(inp.value.trim()); };
  });
}

async function unlockShopWallet(sp, pinIds) {
  if (walletSession) return true;
  const pinFlow = async () => {
    const pin = await askWalletPin(pinIds);
    if (!pin) return false;
    try { await sp.unlockWithPin(pin); walletSession = true; return true; }
    catch { return "badpin"; }
  };
  if (sp.hasPinWallet && sp.hasPinWallet()) return pinFlow();
  try { await sp.openStoredWallet(); walletSession = true; return true; }
  catch (e) { return e && e.code === "NEED_PIN" ? pinFlow() : false; }
}

function showWalletInvoice(sp, inv, kes, sats) {
  stopPoll();
  $("view-amount").hidden = true;
  $("view-invoice").hidden = false;
  const qr = $("inv-qr");
  try {
    const doc = new DOMParser().parseFromString(Till.framedQr(inv.invoice), "image/svg+xml");
    qr.replaceChildren(doc.documentElement);
  } catch {
    qr.replaceChildren();
    const e = $("inv-err");
    e.textContent = t("tryAgain");
    e.hidden = false;
  }
  $("btn-open-wallet").href = "lightning:" + inv.invoice;
  $("wait-text").textContent = t("waitingPay");
  $("copied").hidden = true;
  $("inv-err").hidden = true;
  $("btn-copy").onclick = async () => {
    try { await navigator.clipboard.writeText(inv.invoice); } catch { /* clipboard unavailable */ }
    const c = $("copied");
    c.textContent = t("copied");
    c.hidden = false;
  };
  toTop();
  let count = 0;
  const tick = async () => {
    count++;
    let st = "unknown";
    try { st = await sp.invoiceStatus(inv.id); } catch { st = "unknown"; }
    if (st === "paid") { stopPoll(); showPaid({ kes, sats }); return; }
    if (st === "failed") {
      stopPoll();
      const e = $("inv-err");
      e.textContent = t("failedPay");
      e.hidden = false;
      return;
    }
    if (count >= 100) {
      stopPoll();
      $("wait-text").textContent = t("stillWaiting");
      const again = document.createElement("button");
      again.type = "button";
      again.className = "link";
      again.textContent = t("checkAgain");
      again.addEventListener("click", () => {
        again.remove();
        count = 0;
        $("wait-text").textContent = t("waitingPay");
        walletPoll = setInterval(tick, 3000);
      });
      $("inv-wait").append(again);
    }
  };
  walletPoll = setInterval(tick, 3000);
  tick();
}

// Returns true when the wallet path owns the screen, "handled" when it
// stopped with an error shown, null when partner checkout should run.
async function tryWalletInvoice(kes) {
  if (!walletReadyFlag()) return null;
  let sp;
  try { sp = await loadSpark(); } catch { return null; }
  if (!sp.hasStoredWallet()) return null;
  const unlocked = await unlockShopWallet(sp);
  if (unlocked === "badpin") {
    const el = $("pay-err");
    el.textContent = t("walletPinErr");
    el.hidden = false;
    return "handled";
  }
  if (!unlocked) return null;
  let q;
  try { q = await post("wallet-quote", { amount: kes }); } catch { return null; }
  if (!q || !(Number(q.sats) > 0)) return null;
  let inv;
  try { inv = await sp.createInvoice(q.sats); } catch { return null; }
  if (!inv || !inv.invoice || !inv.id) return null;
  showWalletInvoice(sp, inv, kes, Number(q.sats));
  return true;
}

// Publish the shop's snapshot (name, town, Spark address, catalog
// flags). The payout number and exact stock counts never leave the
// phone: the server stores only what this payload carries.
async function publishFromBox() {
  const st = $("wallet-status");
  const phone = localStorage.getItem("nd.number") || "";
  const name = $("shop-name").value.trim();
  if (!phone) { st.textContent = t("shopNeedTill"); return; }
  if (!name) { st.textContent = t("shopNameErr"); return; }
  localStorage.setItem("nd.shopName", name);
  localStorage.setItem("nd.shopTown", $("shop-town").value.trim());
  let sparkAddress = "";
  try {
    const sp = await loadSpark();
    if (sp.hasStoredWallet && sp.hasStoredWallet()) {
      if (!walletSession) {
        try { await sp.openStoredWallet(); walletSession = true; } catch { /* PIN wallets publish without an address until unlocked */ }
      }
      if (walletSession) sparkAddress = await sp.sparkAddress();
    }
  } catch { sparkAddress = ""; }
  const catalog = items.map((it) => ({
    name: it.name, price: it.price,
    avail: it.stock > 0 ? (it.stock <= 2 ? "low" : "in") : "out",
  }));
  try {
    await post("publish", { phone, name, town: $("shop-town").value.trim(), sparkAddress, catalog, riderFee: Math.max(0, Math.round(Number(localStorage.getItem("nd.riderFee") || 0) || 0)) });
    st.textContent = t("shopPublished");
  } catch (e) {
    st.textContent = e.message || t("tryAgain");
  }
}

async function unpublishFromBox() {
  const st = $("wallet-status");
  const phone = localStorage.getItem("nd.number") || "";
  if (!phone) { st.textContent = t("shopNeedTill"); return; }
  try {
    await post("unpublish", { phone });
    st.textContent = t("shopUnpublished");
  } catch (e) {
    st.textContent = e.message || t("tryAgain");
  }
}

// Orders inbox (D2/D3): accept-first. Acceptance reserves the shelf
// lines on this phone; payment is detected in the shop wallet's own
// activity (or marked by the shop when collected outside it); only
// then does stock settle and History gain the sale. Rider paid
// separately by the shop, never part of the order total.
const ORDERS_PIN = { row: "orders-pin-row", inp: "orders-pin", go: "orders-pin-go" };
function trackedReservations() {
  try { return JSON.parse(localStorage.getItem("nd.orderReserved") || "{}"); } catch { return {}; }
}
function trackReservation(orderId, lines) {
  const m = trackedReservations();
  m[orderId] = lines.map((l) => ({ itemId: l.item.id, qty: l.qty }));
  localStorage.setItem("nd.orderReserved", JSON.stringify(m));
}
function clearReservation(orderId) {
  const m = trackedReservations();
  if (orderId in m) {
    delete m[orderId];
    localStorage.setItem("nd.orderReserved", JSON.stringify(m));
  }
}
function restockTracked(orderId) {
  const lines = trackedReservations()[orderId];
  if (!lines) return;
  for (const l of lines) items = StockBook.release(items, l.itemId, l.qty);
  clearReservation(orderId);
  saveItems();
}
function consumeTracked(orderId) {
  const lines = trackedReservations()[orderId];
  if (!lines) return;
  for (const l of lines) items = StockBook.unreserve(items, l.itemId, l.qty);
  clearReservation(orderId);
  saveItems();
}
function orderLocks() {
  try { return JSON.parse(localStorage.getItem("nd.orderLocks") || "{}"); } catch { return {}; }
}
function storeLock(o) {
  if (!o || !o.sats) return;
  const m = orderLocks();
  m[o.id] = { sats: o.sats, rate: o.rate || null, at: o.satsLockedAt || new Date().toISOString() };
  localStorage.setItem("nd.orderLocks", JSON.stringify(m));
}
function orderErr(msg) {
  const e = $("orders-err");
  e.textContent = msg || t("tryAgain");
  e.hidden = false;
}
function matchedTransfers() {
  try { return JSON.parse(localStorage.getItem("nd.orderMatched") || "{}"); } catch { return {}; }
}
function markTransferUsed(orderId, transferId) {
  const m = matchedTransfers();
  m[orderId] = transferId;
  localStorage.setItem("nd.orderMatched", JSON.stringify(m));
}
function resolveOrderLines(order) {
  const out = [];
  for (const l of order.items || []) {
    const it = items.find((x) => x.name === l.name);
    if (!it) return null;
    out.push({ item: it, qty: l.qty });
  }
  return out;
}
async function acceptOrderRow(order) {
  const lines = resolveOrderLines(order);
  if (!lines || lines.some((l) => l.item.stock < l.qty)) { orderErr(t("ordersReservedErr")); return; }
  for (const l of lines) items = StockBook.reserve(items, l.item.id, l.qty);
  saveItems();
  let accepted = order;
  try {
    const res = await post(`order/${order.id}/accept`, { phone });
    accepted = res.order || order;
  } catch (e) {
    for (const l of lines) items = StockBook.release(items, l.item.id, l.qty);
    saveItems(); renderItems();
    orderErr(e.message || t("tryAgain"));
    return;
  }
  trackReservation(order.id, lines);
  storeLock(accepted);
  // Best effort: mint this order's own invoice (memo = pickup code) so
  // payment detection keys on the invoice itself. The Spark address
  // plus locked sats amount remains the fallback when minting fails.
  if (accepted.sats && accepted.sparkAddress) {
    try {
      const sp = await loadSpark();
      if (sp.hasStoredWallet() && (await unlockShopWallet(sp, ORDERS_PIN))) {
        const inv = await sp.createInvoice(accepted.sats, accepted.pickupCode);
        if (inv && inv.id && inv.invoice) {
          await post(`order/${order.id}/invoice`, { phone, invoiceId: inv.id, invoicePr: inv.invoice });
        }
      }
    } catch { /* address fallback still stands */ }
  }
  renderItems();
  renderOrdersInbox();
}
async function releaseOrderRow(order) {
  const lines = resolveOrderLines(order);
  if (lines) {
    for (const l of lines) items = StockBook.release(items, l.item.id, l.qty);
    saveItems(); renderItems();
  }
  try { await post(`order/${order.id}/release`, { phone }); }
  catch (e) { orderErr(e.message || t("tryAgain")); return; }
  clearReservation(order.id);
  renderOrdersInbox();
}
async function settleOrderPaid(order, transferId) {
  try { await post(`order/${order.id}/paid`, { phone }); }
  catch (e) { orderErr(e.message || t("tryAgain")); return; }
  if (transferId) markTransferUsed(order.id, transferId);
  if (trackedReservations()[order.id]) consumeTracked(order.id);
  else {
    const lines = resolveOrderLines(order);
    if (lines) {
      for (const l of lines) items = StockBook.unreserve(items, l.item.id, l.qty);
      saveItems();
    }
  }
  recordSale({ lines: (order.items || []).map((l) => ({ id: "", name: l.name, qty: l.qty, price: l.price })), total: order.totalKes }, { kes: null, mpesaCode: "" });
  renderItems(); renderSales(); renderOrdersInbox();
}
// Detection keys on this order's own invoice first (exact), then on a
// transfer whose memo carries the pickup code, and only then on the
// locked amount inside the acceptance window, single-use per transfer.
// The shop presses the button; nothing settles by itself.
async function checkOrderPayment(order) {
  let sp;
  try { sp = await loadSpark(); } catch { orderErr(t("walletNone")); return; }
  const unlocked = await unlockShopWallet(sp, ORDERS_PIN);
  if (unlocked === "badpin") { orderErr(t("walletPinErr")); return; }
  if (!unlocked) { orderErr(t("tryAgain")); return; }
  if (order.invoiceId) {
    let st = "unknown";
    try { st = await sp.invoiceStatus(order.invoiceId); } catch { st = "unknown"; }
    if (st === "paid") { await settleOrderPaid(order, null); return; }
    if (st === "failed") { orderErr(t("failedPay")); return; }
    orderErr(t("ordersNoPay"));
    return;
  }
  let acts = [];
  try { acts = await sp.activityItems(); } catch { acts = []; }
  const used = new Set(Object.values(matchedTransfers()));
  const since = Date.parse(order.acceptedAt || order.updatedAt || "") || 0;
  const fresh = (a) => a && a.kind === "RECV" && (!a.id || !used.has(a.id));
  const byMemo = (acts || []).find((a) => fresh(a) && a.note && order.pickupCode && a.note.includes(order.pickupCode));
  const byAmount = (acts || []).find((a) => fresh(a) && Number(a.amount_sat) === Number(order.sats)
    && (!since || (a.created_at_unix || 0) * 1000 >= since - 60000));
  const hit = byMemo || byAmount;
  if (!hit) { orderErr(t("ordersNoPay")); return; }
  await settleOrderPaid(order, hit.id || null);
}
async function advanceOrderRow(order, riderName) {
  try { await post(`order/${order.id}/advance`, { phone, riderName: riderName || "" }); }
  catch (e) { orderErr(e.message || t("tryAgain")); return; }
  renderOrdersInbox();
}
async function renderOrdersInbox() {
  const list = $("orders-inbox");
  if (!list) return;
  list.replaceChildren();
  let orders = [];
  try {
    const d = await get(`orders?phone=${encodeURIComponent(phone)}`);
    orders = d.orders || [];
  } catch (e) {
    orderErr(e.message || t("tryAgain"));
    return;
  }
  for (const o of orders) storeLock(o);
  let reconciled = false;
  for (const o of orders) {
    if (!trackedReservations()[o.id]) continue;
    if (["expired", "released", "declined"].includes(o.status)) { restockTracked(o.id); reconciled = true; }
    else if (["paid", "ready", "out", "done"].includes(o.status)) { consumeTracked(o.id); reconciled = true; }
  }
  if (reconciled) renderItems();
  const rf = $("rider-fee");
  if (rf && !rf.value) rf.value = localStorage.getItem("nd.riderFee") || "";
  if (!orders.length) {
    const p = document.createElement("p");
    p.className = "receive";
    p.textContent = t("ordersNone");
    list.append(p);
    return;
  }
  const statusWord = (s) => t({ requested: "stRequested", accepted: "stAccepted", declined: "stDeclined", released: "stReleased", paid: "stPaid", ready: "stReady", out: "stOut", done: "stDone", expired: "stExpired" }[s] || "stRequested");
  for (const o of orders) {
    const row = document.createElement("div");
    row.className = "item-row";
    const head = document.createElement("p");
    const showCode = ["paid", "ready", "out", "done"].includes(o.status);
    const lock = orderLocks()[o.id];
    head.textContent = `${o.customerName} - ${o.customerPhone || ""} - ${(o.items || []).map((l) => `${l.qty} x ${l.name}`).join(" - ")} = ${kesFmt(o.totalKes)} - ${statusWord(o.status)}`
      + (lock && o.sats ? ` - ${Number(lock.sats).toLocaleString("en-US")} ${t("satsUnit")} ${t("lockedWord")}` : "")
      + (o.fulfilment === "delivery" ? ` - ${t("delivery")}` : "")
      + (o.riderName ? ` - ${o.riderName}` : "")
      + (showCode && o.pickupCode ? ` - ${o.pickupCode}` : "");
    const btns = document.createElement("div");
    btns.className = "item-btns";
    if (o.status === "requested" || o.status === "released") {
      btns.append(
        mkBtn(t("orderAccept"), () => acceptOrderRow(o)),
        mkBtn(t("orderDecline"), async () => {
          try { await post(`order/${o.id}/decline`, { phone }); renderOrdersInbox(); }
          catch (e) { orderErr(e.message || t("tryAgain")); }
        }),
      );
    } else if (o.status === "accepted") {
      btns.append(mkBtn(t("orderRelease"), () => releaseOrderRow(o)));
      if (o.sparkAddress && o.sats) btns.append(mkBtn(t("orderCheckPay"), () => checkOrderPayment(o)));
      else btns.append(mkBtn(t("orderMarkPaid"), () => settleOrderPaid(o)));
    } else if (o.status === "paid") {
      if (o.fulfilment === "delivery") {
        const riderIn = mkInput("", t("orderRiderLabel"), t("orderRiderLabel"));
        btns.append(riderIn, mkBtn(t("orderOut"), () => advanceOrderRow(o, riderIn.value)));
      } else {
        btns.append(mkBtn(t("orderReady"), () => advanceOrderRow(o, "")));
      }
    } else if (o.status === "ready" || o.status === "out") {
      btns.append(mkBtn(t("orderDone"), () => advanceOrderRow(o, "")));
    }
    row.append(head, btns);
    list.append(row);
  }
}

async function renderWalletBox() {
  const st = $("wallet-status");
  if (!st) return;
  const bs = $("wallet-balance");
  bs.textContent = "";
  const payout = $("wallet-payout");
  if (payout && !payout.value) payout.value = localStorage.getItem("nd.payoutNumber") || "";
  const sn = $("shop-name");
  if (sn && !sn.value) sn.value = localStorage.getItem("nd.shopName") || "";
  const stn = $("shop-town");
  if (stn && !stn.value) stn.value = localStorage.getItem("nd.shopTown") || "";
  let sp = null;
  try { sp = await loadSpark(); } catch { sp = null; }
  const has = !!(sp && sp.hasStoredWallet && sp.hasStoredWallet());
  $("wallet-setup").hidden = has;
  $("wallet-confirm").hidden = !has || walletReadyFlag();
  if (!has) { st.textContent = t("walletNone"); return; }
  if (!walletReadyFlag()) { st.textContent = t("walletNeedConfirm"); return; }
  st.textContent = t("walletReadyTxt");
  if (walletSession && sp) {
    try {
      const b = await sp.balanceSats();
      if (b != null) bs.textContent = `${t("walletBalance")}: ${Number(b).toLocaleString("en-US")} ${t("satsUnit")}`;
    } catch { /* locked wallet: no balance shown */ }
  }
}

function showPaid(d) {
  lastPaid = d;
  if (Till.ding) Till.ding();
  // Money landed: only now does the basket leave the shelf.
  if (pendingBasket) {
    recordSale(StockBook.basketTotal(items, pendingBasket), d);
    items = StockBook.applySale(items, pendingBasket);
    saveItems();
    pendingBasket = null;
    basket = {};
    saveBasket();
    renderItems();
    renderBasket();
  } else if (d.kes != null) {
    // Amount-view sale: no basket lines, one synthetic line carries it
    // into the same History and exports the basket sales use.
    recordSale({ lines: [{ id: "", name: t("amountSale"), qty: 1, price: d.kes }], total: d.kes }, d);
  }
  $("view-invoice").hidden = true;
  $("view-paid").hidden = false;
  $("paid-title").textContent = `✓ ${t("paid")}`;
  $("paid-code").textContent = d.mpesaCode || "";
  setLine("paid-sub", d.kes != null ? `${t("paidRecv")} ${kesFmt(d.kes)}` : "");
  setLine("paid-fee", d.kes != null && d.feeKes != null
    ? `${t("tandoFee")} ${t("about")} ${kesApprox(d.feeKes)} ${t("pctNote")}` : "");
  setLine("paid-sats", d.kes != null && d.feeKes != null && d.sats != null
    ? `${t("youPaid")} ${Number(d.sats).toLocaleString("en-US")} ${t("satsUnit")} (${t("about")} ${kesApprox(d.kes + d.feeKes)})` : "");
  toTop();
}

async function savePng() {
  const svg = $("inv-qr").querySelector(".tq > svg");
  if (!svg) return;
  Till.savePng({ svg, slug: "ndalashi-qr", errEl: $("inv-err"), btn: $("btn-png"), failText: t("pngFail") });
}

async function boot() {
  const applyLang = () => {
    Till.applyBase(lang, t);
    Till.paintPressed($("lang-en"), $("lang-sw"), lang);
    $("loading").textContent = t("loading");
    $("pos-search").placeholder = t("searchItems");
    if (!$("fatal").hidden && fatalKey) fatal(t(fatalKey), fatalKey);
    if (terms) {
      $("limits").textContent = `${t("between")} ${kesFmt(terms.kesMin)} ${t("and")} ${kesFmt(terms.kesMax)}.`;
      refreshReceive();
    }
    if (!$("view-paid").hidden && lastPaid) showPaid(lastPaid);
    renderItems();
    renderDeni();
    renderLayby();
    renderOrders();
    renderBasket();
    renderPos();
    renderSales();
  };
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "nd.lang", (l) => { lang = l; applyLang(); });
  Till.keepFocusedVisible();
  applyLang();

  // Controls wire before any network call: the book opens offline, the
  // till keeps working once the connection answers.
  Till.wirePrint({
    toQr: () => show("view-invoice"),
    sheet: $("print-sheet"), cardBtn: $("btn-print-card"), sheetBtn: $("btn-print-sheet"),
    getMerchant: () => ({ shop: phone || "Ndalashi" }),
    makeCard: (m) => Till.buildCard({ shop: m.shop, fine: phone || "", qrEl: $("inv-qr") }),
  });
  $("btn-png").addEventListener("click", savePng);
  $("btn-open").addEventListener("click", () => openTill($("phone").value.trim()));
  $("phone").addEventListener("keydown", (e) => { if (e.key === "Enter") openTill($("phone").value.trim()); });
  $("link-change").addEventListener("click", toNumber);
  $("link-items").addEventListener("click", toItems);
  $("link-items-2").addEventListener("click", toItems);
  $("link-back-items").addEventListener("click", backToTill);
  $("btn-add-item").addEventListener("click", addItemFromForm);
  $("btn-pay-basket").addEventListener("click", () => {
    const { total } = StockBook.basketTotal(items, basket);
    if (total <= 0) return;
    pendingBasket = { ...basket };
    $("amount").value = String(total);
    if (terms) toAmount();
    else { $("phone").value = phone; show("view-number"); $("phone").focus(); }
  });
  $("btn-scan").addEventListener("click", startScan);
  $("d-add").addEventListener("click", addDeniFromForm);
  $("wallet-toggle").addEventListener("click", () => {
    const body = $("wallet-body");
    const open = body.hidden;
    body.hidden = !open;
    $("wallet-toggle").setAttribute("aria-expanded", String(open));
    localStorage.setItem("nd.walletOpen", open ? "1" : "0");
  });
  if (localStorage.getItem("nd.walletOpen") === "1") {
    $("wallet-body").hidden = false;
    $("wallet-toggle").setAttribute("aria-expanded", "true");
  }
  $("wallet-confirm").addEventListener("click", async () => {
    localStorage.setItem("nd.walletReady", "1");
    try {
      const sp = await loadSpark();
      await sp.openStoredWallet();
      walletSession = true;
    } catch { /* PIN wallets open at checkout */ }
    renderWalletBox();
  });
  $("wallet-save-payout").addEventListener("click", () => {
    const local = mpesaLocal($("wallet-payout").value);
    const st = $("wallet-status");
    if (!local) { st.textContent = t("walletPayoutErr"); return; }
    localStorage.setItem("nd.payoutNumber", local);
    $("wallet-payout").value = local;
    st.textContent = t("walletSaved");
  });
  $("lb-start").addEventListener("click", startLayby);
  $("shop-publish").addEventListener("click", publishFromBox);
  $("shop-unpublish").addEventListener("click", unpublishFromBox);
  $("orders-refresh").addEventListener("click", renderOrdersInbox);
  $("rider-fee").addEventListener("change", () => {
    const v = Math.max(0, Math.round(Number(String($("rider-fee").value).replace(/[^0-9]/g, "")) || 0));
    localStorage.setItem("nd.riderFee", String(v));
    $("rider-fee").value = v ? String(v) : "";
  });
  $("btn-order").addEventListener("click", draftOrder);
  $("exp-csv").addEventListener("click", downloadHistoryCsv);
  $("btn-backup").addEventListener("click", downloadBookBackup);
  $("btn-restore").addEventListener("click", () => $("backup-file").click());
  $("backup-file").addEventListener("change", () => {
    const f = $("backup-file").files && $("backup-file").files[0];
    if (f) restoreBookFile(f);
  });
  $("exp-pdf").addEventListener("click", printSales);
  $("btn-order-send").addEventListener("click", sendOrder);
  document.querySelectorAll("[data-pos-foot]").forEach((el) => el.addEventListener("click", () => {
    const foot = el.getAttribute("data-pos-foot");
    if (foot === "till") backToTill();
    else showPosPane(foot);
  }));
  $("pos-search").addEventListener("input", renderPosList);
  $("pos-list").addEventListener("click", (e) => {
    const row = e.target.closest("[data-pos-add]");
    if (!row) return;
    posStep(row.getAttribute("data-pos-add"), "inc");
  });
  const saleBar = $("saleTotalBar");
  if (saleBar) saleBar.addEventListener("click", () => { if (!saleBar.disabled) showPosPane("checkout"); });
  const newItemBtn = $("btn-new-item");
  if (newItemBtn) newItemBtn.addEventListener("click", () => { showPosPane("manage"); $("item-name").focus(); });
  const checkoutBack = $("link-checkout-back");
  if (checkoutBack) checkoutBack.addEventListener("click", () => showPosPane("sell"));
  $("btn-pay-basket").addEventListener("click", () => { const st = $("pos-pay-status"); if (st) st.textContent = t("waitingPay"); });
  if (!$("d-date").value) $("d-date").value = todayStr();
  if (typeof window.BarcodeDetector === "function" && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) $("btn-scan").hidden = false;
  $("loading").hidden = true;

  // Health only refuses the till payments; it never hides the book, and
  // a failed check (offline) keeps the saved number for the next try.
  try {
    const h = await get("health");
    if (!h.on) fatal(t("notOpen"), "notOpen");
  } catch { /* offline: the book opens, till actions say no connection */ }

  if (phone) {
    phone = mpesaLocal(phone) || phone;
    try {
      const q = await get(`quote?phone=${encodeURIComponent(phone)}`);
      if (!(q.kesMax >= q.kesMin) || !(q.kesMin > 0)) throw new Error("bad terms");
      terms = { kesMin: q.kesMin, kesMax: q.kesMax };
      landAfterOpen();
    } catch {
      $("phone").value = phone;
      show("view-number");
    }
  } else {
    show("view-number");
    $("phone").focus();
  }

  $("amount").addEventListener("input", refreshReceive);
  $("amount").addEventListener("keydown", (e) => { if (e.key === "Enter" && !$("btn-pay").disabled) $("btn-pay").click(); });

  $("btn-pay").addEventListener("click", async () => {
    const kes = kesOfInput();
    if (kes == null || kes < terms.kesMin || kes > terms.kesMax) return;
    $("btn-pay").disabled = true;
    hideErr("pay-err");
    try {
      const w = await tryWalletInvoice(kes);
      if (w === true) return;
      if (w === "handled") { $("btn-pay").disabled = false; return; }
      const inv = await post("invoice", { phone, amount: kes });
      const pr = String(inv.pr || "").toUpperCase();
      if (!pr) throw new Error(t("tryAgain"));
      stopPoll();
      payCtl = Till.showInvoice({ pr, paymentHash: String(inv.hash || ""), url: String((inv.successAction && inv.successAction.url) || inv.hash || ""),
        t, get, onPaid: showPaid,
        els: { pay: $("view-amount"), inv: $("view-invoice"), qr: $("inv-qr"), open: $("btn-open-wallet"),
          wait: $("wait-text"), copied: $("copied"), err: $("inv-err"), copy: $("btn-copy"), waitWrap: $("inv-wait") } });
    } catch (e) {
      pendingBasket = null;
      const el = $("pay-err");
      el.textContent = swErr(e.message || t("tryAgain"));
      el.hidden = false;
      $("btn-pay").disabled = false;
    }
  });

  $("link-amount").addEventListener("click", () => { pendingBasket = null; toAmount(); });
  $("amount-chips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-kes]");
    if (!btn) return;
    $("amount").value = btn.getAttribute("data-kes");
    refreshReceive();
    $("amount").focus();
  });
  $("link-paid-new").addEventListener("click", () => {
    stopPoll();
    pendingBasket = null;
    $("amount").value = "";
    hideErr("pay-err");
    if (items.length) toItems();
    else { toAmount(); $("amount").focus(); }
  });
  $("link-paid-number").addEventListener("click", toNumber);
}

function ndScreenMode() {
  const w = window.innerWidth || document.documentElement.clientWidth || 0;
  const mode = w >= 1100 ? "desktop" : w >= 760 ? "tablet" : "phone";
  document.documentElement.dataset.ndScreen = mode;
  const vi = $("view-items");
  if (vi) vi.dataset.screen = mode;
}
["(min-width: 760px)", "(min-width: 1100px)"].forEach((q) => {
  const mq = window.matchMedia(q);
  if (mq.addEventListener) mq.addEventListener("change", ndScreenMode);
});
window.addEventListener("resize", ndScreenMode);
ndScreenMode();

boot();

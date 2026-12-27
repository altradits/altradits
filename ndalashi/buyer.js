/* Ndalashi Buyer App (/ndalashi/shops and /ndalashi/orders):
   Mobile-first Bitcoin buyer experience matching the Ndalashi seller POS.
   Shops (browse & tap items into cart) -> Cart (live orange count badge,
   pickup/delivery, send order) -> My Orders (live status, scannable
   Lightning QR once accepted, pickup code once paid). DOM-only rendering,
   Bitcoin Lightning only, bilingual EN/SW. */
"use strict";

const $ = Till.$;
const kesFmt = Till.kesFmt;

const BUYER_STR = {
  en: {
    shopsTab: "Shops",
    cartTab: "Cart",
    myOrdersTab: "My Orders",
    allShops: "All shops",
    refresh: "Refresh",
    clear: "Clear",
    back: "Back",
    orderWord: "Order",
    shopsNote: "Tap a shop to browse and pick items into your cart.",
    shopShelfNote: "Tap items to add to your cart. Stock was true when published.",
    searchShops: "Search shops",
    searchItems: "Search items",
    noShopsTitle: "No shops listed yet",
    noShopsSub: "Published Ndalashi shops will appear here as soon as owners share their shelves.",
    noMatch: "Nothing matches that search.",
    inStock: "In stock",
    lowStock: "Low stock",
    outStock: "Out of stock",
    itemWord: "item",
    itemsWord: "items",
    shopsWord: "shops",
    cartEmptyTitle: "Your cart is empty",
    cartEmptySub: "Pick items from a shop to start an order.",
    browseShops: "Browse shops",
    pickup: "Pickup",
    delivery: "Delivery",
    riderNote: "Delivery estimate paid separately to the rider (outside total):",
    yourName: "Your name",
    yourNameOpt: "Name (optional)",
    yourPhone: "Phone",
    orderNote: "Note (optional)",
    pickupZeroKyc: "No personal details needed for pickup. Show your pickup code at the shop.",
    locationPinLabel: "WhatsApp or Google Maps pin",
    dropPinBtn: "Drop pin",
    pinFinding: "Finding location...",
    pinReady: "Location pin added.",
    pinFail: "Could not read GPS. Paste your Google Maps or WhatsApp pin instead.",
    addToCart: "Add to Cart",
    confirmFirst: "The shop confirms first. You pay only after they accept.",
    payDirectNote: "Pay directly with Bitcoin Lightning. Your shop is notified the moment payment lands.",
    sendOrder: "Pay now",
    sending: "Preparing...",
    downloadReceipt: "Download Receipt (PDF)",
    trackPaid: "Payment received",
    trackPreparing: "Shop preparing your order",
    trackOut: "Out for delivery",
    trackReady: "Ready for pickup",
    trackDelivered: "Delivered",
    trackCollected: "Collected",
    callRider: "Call",
    msgRider: "WhatsApp rider",
    confirmReceivedBtn: "Confirm received",
    confirmingReceived: "Confirming...",
    confirmedDoneOk: "Delivery confirmed. Thank you.",
    needItems: "Pick at least one item first.",
    needContact: "Enter a phone number so the shop can coordinate delivery.",
    switchShopConfirm: "Your cart has items from another shop. Start a new cart for this shop?",
    noOrdersTitle: "No orders yet",
    noOrdersSub: "Orders you send to shops appear here with live status and Lightning payment.",
    totalLabel: "Total",
    eachWord: "each",
    satsUnit: "sats",
    copy: "Copy",
    copied: "Copied.",
    autoCopied: "Invoice copied. Scan QR or open your wallet to pay.",
    openWallet: "Open wallet",
    payInWallet: "Pay in wallet",
    payHintInvoice: "Scan or open in any Lightning wallet. Locked amount includes your pickup code.",
    payHintAddress: "Pay from any Spark or Lightning wallet. Include this code in the note:",
    payWaitSats: "The shop confirmed. Exact sats amount will appear shortly, tap Refresh.",
    payOfflineShop: "The shop confirmed and will guide payment directly.",
    pickupCodeLabel: "Pickup code",
    riderCodeLabel: "Out with rider",
    stRequested: "Waiting for shop",
    stAccepted: "Ready to pay",
    stDeclined: "Declined",
    stReleased: "Released",
    stPaid: "Paid",
    stReady: "Ready for pickup",
    stOut: "Out for delivery",
    stDone: "Completed",
    stExpired: "Expired",
    descRequested: "Waiting for the shop to confirm stock. Nothing is charged yet.",
    descAccepted: "Pay this Lightning invoice to complete your order immediately.",
    descDeclined: "The shop declined this order.",
    descReleased: "The shop released its hold on this order.",
    descPaid: "Payment received. The shop is preparing your order.",
    descReady: "Your order is ready for pickup at the shop.",
    descOut: "Your order is on the way with the rider.",
    descDone: "Order completed. Thank you.",
    descExpired: "This order expired before payment. Place a new order anytime.",
    loadErr: "Could not load right now. Try again.",
    shopMissing: "That shop is not published.",
    orderMissing: "That order could not be found.",
    walletBtn: "Wallet",
    saveShopBtn: "Save",
    savedShopBtn: "Saved",
    shareBtn: "Share",
    shareCopied: "Shop link copied. Paste in WhatsApp.",
    shareShopText: "Browse and order with Bitcoin Lightning:",
    secAll: "All",
    secFavs: "My Shops",
    secRetail: "Retail",
    secFood: "Food",
    secPharmacy: "Pharmacy",
    secSalon: "Salon",
    secGarage: "Garage",
    secWholesale: "Wholesale",
    secServices: "Services",
    secCommunity: "Community / NGO",
    allTownsOpt: "All towns",
    instantLnBadge: "Instant Lightning",
    verifiedOrdersWord: "verified orders",
    verifiedOrderOne: "verified order",
    rxTag: "Rx",
    bulkTierTag: "Bulk tier",
    minTag: "min",
    salonNoteLbl: "Stylist or preferred time (optional)",
    salonNotePh: "Grace · 2pm",
    garageNoteLbl: "Vehicle plate / job note (optional)",
    garageNotePh: "KDA 456B · Oil change",
    foodNoteLbl: "Table # or modifiers (optional)",
    foodNotePh: "No onions, takeaway",
    ngoNoteLbl: "Project / Reference (optional)",
    ngoNotePh: "GRANT-2026-KSM · School feeding",
    addAsSupplierBtn: "Add as my supplier",
    supplierAddedOk: "Added to your Seller POS suppliers for auto-restock.",
    supplierAlreadyAdded: "Already in your Seller POS suppliers.",
    orderAgainBtn: "Order again",
    reorderLoaded: "Previous order loaded into cart.",
  },
  sw: {
    shopsTab: "Maduka",
    cartTab: "Kikapu",
    myOrdersTab: "Oda Zangu",
    allShops: "Maduka yote",
    refresh: "Onyesha upya",
    clear: "Futa",
    back: "Rudi",
    orderWord: "Oda",
    shopsNote: "Gusa duka ili uone bidhaa na kuongeza kwenye kikapu.",
    shopShelfNote: "Gusa bidhaa kuongeza kwenye kikapu. Stoki ilikuwa sahihi wakati wa kuchapishwa.",
    searchShops: "Tafuta maduka",
    searchItems: "Tafuta bidhaa",
    noShopsTitle: "Hakuna maduka bado",
    noShopsSub: "Maduka ya Ndalashi yaliyochapishwa yataonekana hapa.",
    noMatch: "Hakuna kinacholingana na utafutaji.",
    inStock: "Ipo",
    lowStock: "Kidogo",
    outStock: "Imeisha",
    itemWord: "bidhaa",
    itemsWord: "bidhaa",
    shopsWord: "maduka",
    cartEmptyTitle: "Kikapu chako kiko tupu",
    cartEmptySub: "Chagua bidhaa kutoka duka ili uanze oda.",
    browseShops: "Tazama maduka",
    pickup: "Chukua dukani",
    delivery: "Uwasilishaji",
    riderNote: "Makadirio ya usafirishaji hulipwa kwa dereva kando (nje ya jumla):",
    yourName: "Jina lako",
    yourNameOpt: "Jina (hiari)",
    yourPhone: "Simu",
    orderNote: "Maelezo (hiari)",
    pickupZeroKyc: "Hakuna taarifa binafsi zinazohitajika kuchukua dukani. Onyesha msimbo wako tu.",
    locationPinLabel: "Pin ya WhatsApp au Google Maps",
    dropPinBtn: "Weka pin",
    pinFinding: "Inatafuta mahali...",
    pinReady: "Pin ya mahali imewekwa.",
    pinFail: "GPS haikupatikana. Bandika kiungo cha Google Maps au WhatsApp.",
    addToCart: "Ongeza kwenye Kikapu",
    confirmFirst: "Duka linathibitisha kwanza. Unalipa baada ya kukubaliwa.",
    payDirectNote: "Lipa moja kwa moja kwa Bitcoin Lightning. Duka linajulishwa mara tu malipo yakifika.",
    sendOrder: "Lipa sasa",
    sending: "Inaandaa...",
    downloadReceipt: "Pakua Risiti (PDF)",
    trackPaid: "Malipo yamepokelewa",
    trackPreparing: "Duka linaandaa oda yako",
    trackOut: "Njiani na dereva",
    trackReady: "Tayari kuchukuliwa dukani",
    trackDelivered: "Imefika",
    trackCollected: "Imechukuliwa",
    callRider: "Piga simu",
    msgRider: "WhatsApp dereva",
    confirmReceivedBtn: "Thibitisha kupokea",
    confirmingReceived: "Inathibitisha...",
    confirmedDoneOk: "Uwasilishaji umethibitishwa. Asante.",
    needItems: "Chagua angalau bidhaa moja kwanza.",
    needContact: "Weka nambari ya simu ili duka liratibu uwasilishaji.",
    switchShopConfirm: "Kikapu chako kina bidhaa za duka jingine. Anza kikapu kipya kwa duka hili?",
    noOrdersTitle: "Hakuna oda bado",
    noOrdersSub: "Oda unazotuma madukani zitaonekana hapa na malipo ya Lightning.",
    totalLabel: "Jumla",
    eachWord: "kila moja",
    satsUnit: "sats",
    copy: "Nakili",
    copied: "Imenakiliwa.",
    autoCopied: "Ankara imenakiliwa. Skani QR au fungua pochi kulipa.",
    openWallet: "Fungua pochi",
    payInWallet: "Lipa kwenye pochi",
    payHintInvoice: "Skani au fungua kwenye pochi yoyote ya Lightning.",
    payHintAddress: "Lipa kutoka pochi ya Spark au Lightning. Weka msimbo huu:",
    payWaitSats: "Duka limethibitisha. Kiasi cha sats kitaonekana punde, gusa Onyesha upya.",
    payOfflineShop: "Duka limethibitisha na litakuongoza jinsi ya kulipa.",
    pickupCodeLabel: "Msimbo wa kuchukua",
    riderCodeLabel: "Imetoka na dereva",
    stRequested: "Inasubiri duka",
    stAccepted: "Tayari kulipa",
    stDeclined: "Imekataliwa",
    stReleased: "Imeachiliwa",
    stPaid: "Imelipwa",
    stReady: "Tayari kuchukua",
    stOut: "Njiani",
    stDone: "Imekamilika",
    stExpired: "Imepitwa",
    descRequested: "Inasubiri duka lithibitishe stoki. Hakuna malipo bado.",
    descAccepted: "Lipa ankara hii ya Lightning kukamilisha oda yako mara moja.",
    descDeclined: "Duka limekataa oda hii.",
    descReleased: "Duka limeachilia oda hii.",
    descPaid: "Malipo yamepokelewa. Duka linaandaa oda yako.",
    descReady: "Oda yako iko tayari kuchukuliwa dukani.",
    descOut: "Oda yako iko njiani na dereva.",
    descDone: "Oda imekamilika. Asante.",
    descExpired: "Oda hii imeisha muda kabla ya kulipwa.",
    loadErr: "Haikuweza kupakia sasa. Jaribu tena.",
    shopMissing: "Duka hilo halijachapishwa.",
    orderMissing: "Oda hiyo haikupatikana.",
    walletBtn: "Pochi",
    saveShopBtn: "Hifadhi",
    savedShopBtn: "Imehifadhiwa",
    shareBtn: "Shiriki",
    shareCopied: "Kiungo cha duka kimenakiliwa.",
    shareShopText: "Agiza na lipa kwa Bitcoin Lightning:",
    secAll: "Yote",
    secFavs: "Maduka Yangu",
    secRetail: "Rejareja",
    secFood: "Chakula",
    secPharmacy: "Dawa",
    secSalon: "Saluni",
    secGarage: "Gereji",
    secWholesale: "Jumla",
    secServices: "Huduma",
    secCommunity: "Jamii / NGO",
    allTownsOpt: "Miji yote",
    instantLnBadge: "Lightning ya Papo Hapo",
    verifiedOrdersWord: "oda zilizothibitishwa",
    verifiedOrderOne: "oda iliyothibitishwa",
    rxTag: "Rx",
    bulkTierTag: "Bei ya jumla",
    minTag: "dak",
    salonNoteLbl: "Mhudumu au saa (hiari)",
    salonNotePh: "Grace · Saa 8",
    garageNoteLbl: "Nambari ya gari / maelezo (hiari)",
    garageNotePh: "KDA 456B · Huduma",
    foodNoteLbl: "Meza au maelekezo (hiari)",
    foodNotePh: "Bila vitunguu, takeaway",
    ngoNoteLbl: "Msimbo wa mradi / maelezo (hiari)",
    ngoNotePh: "GRANT-2026-KSM · Shule",
    addAsSupplierBtn: "Ongeza kama msambazaji",
    supplierAddedOk: "Imeongezwa kwa wasambazaji wako wa Seller POS.",
    supplierAlreadyAdded: "Tayari yupo kwenye wasambazaji wako.",
    orderAgainBtn: "Agiza tena",
    reorderLoaded: "Oda iliyopita imerejeshwa kwenye kikapu.",
  },
};

let lang = localStorage.getItem("nd.lang") || "en";
const t = Till.makeT(BUYER_STR, () => lang);

function loadJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v == null ? fallback : v;
  } catch { return fallback; }
}
function saveJson(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

let shops = [];
let currentShop = null; // null = directory list, object = opened shop catalogue
let spotlightItemName = "";
let activeSector = "all";
let activeTown = "";
let favShopIds = loadJson("nd.buyerFavs", []);
if (!Array.isArray(favShopIds)) favShopIds = [];
let cart = loadJson("nd.buyerCart", { tillId: "", shopName: "", industry: "retail", riderFee: 0, lines: {} });
if (!cart || typeof cart !== "object" || !cart.lines || typeof cart.lines !== "object") {
  cart = { tillId: "", shopName: "", industry: "retail", riderFee: 0, lines: {} };
}
const saveFavs = () => saveJson("nd.buyerFavs", favShopIds.slice(0, 100));

function isFavShop(tillId) {
  return Boolean(tillId && favShopIds.includes(tillId));
}

function pinFavShop(tillId) {
  if (!tillId || favShopIds.includes(tillId)) return;
  favShopIds = [tillId, ...favShopIds].slice(0, 100);
  saveFavs();
}

function toggleFavShop(tillId) {
  if (!tillId) return;
  if (favShopIds.includes(tillId)) favShopIds = favShopIds.filter((id) => id !== tillId);
  else favShopIds = [tillId, ...favShopIds].slice(0, 100);
  saveFavs();
  renderShopsPane();
}

function sectorGroupOf(industry) {
  const ind = String(industry || "retail").toLowerCase();
  if (ind === "restaurant") return "food";
  if (ind === "pharmacy") return "pharmacy";
  if (ind === "salon") return "salon";
  if (ind === "garage") return "garage";
  if (ind === "supplier" || ind === "wholesaler" || ind === "manufacturer") return "wholesale";
  if (ind === "solo_service") return "services";
  if (ind === "ngo") return "community";
  return "retail";
}

function sectorLabel(group) {
  return t({
    all: "secAll", favs: "secFavs", retail: "secRetail", food: "secFood",
    pharmacy: "secPharmacy", salon: "secSalon", garage: "secGarage",
    wholesale: "secWholesale", services: "secServices", community: "secCommunity",
  }[group] || "secRetail");
}

function lineUnitPrice(line) {
  let p = Number(line?.price) || 0;
  const q = Math.max(1, Math.floor(Number(line?.qty) || 1));
  if (Array.isArray(line?.tiers)) {
    for (const tier of line.tiers) {
      if (q >= Number(tier.minQty)) p = Number(tier.price);
    }
  }
  return p;
}
let fulfilment = "pickup";
let myOrders = loadJson("nd.buyerOrders", []);
if (!Array.isArray(myOrders)) myOrders = [];
let activeTab = "shops";
let activeOrderId = null;
let lastOrderData = null;
let orderPoll = null;
let lastBadgeCount = 0;

const saveCart = () => saveJson("nd.buyerCart", cart);
const saveOrders = () => saveJson("nd.buyerOrders", myOrders);

async function apiJson(url, opts) {
  const r = await fetch(url, {
    ...opts,
    headers: { Accept: "application/json", ...(opts && opts.headers ? opts.headers : {}) },
  });
  const d = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, d };
}

function stopOrderPoll() {
  if (orderPoll) clearInterval(orderPoll);
  orderPoll = null;
}

function cartEntries() {
  return Object.values(cart.lines || {}).filter((l) => l && l.qty > 0);
}

function cartCount() {
  return cartEntries().reduce((sum, l) => sum + Math.max(0, Math.floor(Number(l.qty) || 0)), 0);
}

function cartTotalKes() {
  return cartEntries().reduce((sum, l) => sum + lineUnitPrice(l) * (Number(l.qty) || 0), 0);
}

function updateCartBadge(animate) {
  const count = cartCount();
  const badge = $("cart-badge");
  badge.hidden = count <= 0;
  badge.textContent = count > 99 ? "99+" : String(count);
  if (animate && count > 0 && count !== lastBadgeCount) {
    badge.classList.remove("pop");
    void badge.offsetWidth;
    badge.classList.add("pop");
  }
  lastBadgeCount = count;
}

function showTab(tab) {
  if (tab !== "orders") stopOrderPoll();
  activeTab = tab;
  for (const name of ["shops", "cart", "orders"]) {
    $(`pane-${name}`).hidden = name !== tab;
  }
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    const on = btn.getAttribute("data-nav") === tab;
    btn.classList.toggle("active", on);
    if (on) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  if (tab === "shops") renderShopsPane();
  if (tab === "cart") renderCart();
  if (tab === "orders") {
    if (activeOrderId) openOrderDetail(activeOrderId);
    else renderOrdersList();
  }
}

function addItemToCart(shop, item) {
  if (item.avail === "out") return;
  if (cart.tillId && cart.tillId !== shop.tillId && cartCount() > 0) {
    if (!window.confirm(t("switchShopConfirm"))) return;
    cart = { tillId: shop.tillId, shopName: shop.name, industry: shop.industry || "retail", riderFee: shop.riderFee || 0, lines: {} };
  }
  if (!cart.tillId || cart.tillId !== shop.tillId) {
    cart.tillId = shop.tillId;
    cart.shopName = shop.name;
    cart.industry = shop.industry || "retail";
    cart.riderFee = shop.riderFee || 0;
  }
  const prev = cart.lines[item.name];
  const moq = Number.isInteger(item.moq) && item.moq >= 2 ? item.moq : 1;
  const nextQty = prev ? Math.min(10000, prev.qty + 1) : moq;
  cart.lines[item.name] = {
    name: item.name,
    price: item.price,
    qty: nextQty,
    moq,
    tiers: Array.isArray(item.tiers) ? item.tiers : [],
  };
  saveCart();
  updateCartBadge(true);
  renderShopsPane();
}

function stepCart(name, action) {
  const cur = cart.lines[name];
  if (!cur) return;
  const moq = Number.isInteger(cur.moq) && cur.moq >= 2 ? cur.moq : 1;
  if (action === "inc") cur.qty = Math.min(10000, cur.qty + 1);
  else if (action === "dec") {
    if (cur.qty - 1 < moq) delete cart.lines[name];
    else cur.qty -= 1;
  } else if (action === "del") {
    delete cart.lines[name];
  }
  if (cartCount() === 0) cart = { tillId: "", shopName: "", industry: "retail", riderFee: 0, lines: {} };
  saveCart();
  updateCartBadge(false);
  renderCart();
  renderShopsPane();
}

function clearCart() {
  cart = { tillId: "", shopName: "", industry: "retail", riderFee: 0, lines: {} };
  saveCart();
  updateCartBadge(false);
  renderCart();
  renderShopsPane();
}

function renderSpotlight() {
  const card = $("spotlight-card");
  if (!currentShop || !spotlightItemName) { card.hidden = true; return; }
  const wanted = spotlightItemName.toLowerCase();
  const hit = (currentShop.catalog || []).find((c) => c.name.toLowerCase() === wanted);
  if (!hit) { card.hidden = true; return; }
  const qty = cart.tillId === currentShop.tillId && cart.lines[hit.name] ? cart.lines[hit.name].qty : 0;
  $("spot-name").textContent = hit.name;
  $("spot-price").textContent = kesFmt(hit.price);
  const availTxt = hit.avail === "out" ? t("outStock") : hit.avail === "low" ? t("lowStock") : t("inStock");
  $("spot-meta").textContent = qty > 0 ? `${availTxt} · x${qty}` : availTxt;
  const btn = $("btn-spot-add");
  btn.disabled = hit.avail === "out";
  btn.onclick = () => addItemToCart(currentShop, hit);
  card.hidden = false;
}

function addCurrentShopAsSupplier() {
  if (!currentShop || !currentShop.lightningAddress) return;
  const lnName = String(currentShop.lightningAddress).split("@")[0].trim().toLowerCase();
  if (!lnName) return;
  const existing = loadJson("nd.suppliers", []);
  const list = Array.isArray(existing) ? existing : [];
  const okEl = $("shops-ok");
  if (list.some((s) => s && String(s.lnName || "").toLowerCase() === lnName)) {
    okEl.textContent = t("supplierAlreadyAdded");
    okEl.hidden = false;
    return;
  }
  list.push({
    id: `sup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: currentShop.name,
    email: "",
    lnName,
    autoNotify: true,
  });
  saveJson("nd.suppliers", list);
  okEl.textContent = t("supplierAddedOk");
  okEl.hidden = false;
}

async function shareCurrentShop() {
  if (!currentShop) return;
  const url = `${location.origin}/ndalashi/shops?id=${encodeURIComponent(currentShop.tillId)}`;
  const text = `${currentShop.name}${currentShop.town ? ` (${currentShop.town})` : ""}\n${t("shareShopText")}`;
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: currentShop.name, text, url });
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  await Till.copyText(`${text}\n${url}`);
  $("shops-ok").textContent = t("shareCopied");
  $("shops-ok").hidden = false;
}

function renderSectorAndTownFilters() {
  const bar = $("sector-bar");
  const townSel = $("town-filter");
  if (currentShop || !shops.length) {
    bar.hidden = true;
    townSel.hidden = true;
    return;
  }
  const presentSectors = new Set(shops.map((s) => sectorGroupOf(s.industry)));
  const ordered = ["all"];
  if (favShopIds.some((id) => shops.some((s) => s.tillId === id))) ordered.push("favs");
  for (const g of ["retail", "food", "pharmacy", "salon", "garage", "wholesale", "services", "community"]) {
    if (presentSectors.has(g) || activeSector === g) ordered.push(g);
  }
  bar.replaceChildren();
  bar.hidden = ordered.length <= 1;
  for (const key of ordered) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip-btn";
    b.dataset.sectorChip = key;
    b.setAttribute("aria-pressed", String(activeSector === key));
    b.textContent = sectorLabel(key);
    b.addEventListener("click", () => { activeSector = key; renderShopsPane(); });
    bar.append(b);
  }

  const towns = [...new Set(shops.map((s) => String(s.town || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  townSel.hidden = towns.length < 2;
  if (!townSel.hidden) {
    townSel.replaceChildren();
    const allOpt = document.createElement("option");
    allOpt.value = "";
    allOpt.textContent = t("allTownsOpt");
    townSel.append(allOpt);
    for (const tw of towns) {
      const opt = document.createElement("option");
      opt.value = tw;
      opt.textContent = tw;
      if (tw === activeTown) opt.selected = true;
      townSel.append(opt);
    }
  } else {
    activeTown = "";
  }
}

function makeTrustBadges(s) {
  const row = document.createElement("div");
  row.className = "shop-badges";
  const add = (txt, cls) => {
    const sp = document.createElement("span");
    sp.className = cls ? `trust-badge ${cls}` : "trust-badge";
    sp.textContent = txt;
    row.append(sp);
  };
  add(sectorLabel(sectorGroupOf(s.industry)), "");
  if (s.brandName) add(s.brandName, "");
  if (s.instantPay || s.lightningAddress) add(`⚡ ${t("instantLnBadge")}`, "pay");
  if (s.completedOrders > 0) {
    add(`✓ ${s.completedOrders} ${s.completedOrders === 1 ? t("verifiedOrderOne") : t("verifiedOrdersWord")}`, "ok");
  }
  return row;
}

const expandedWalletGroups = new Set();

// Group directory hits by wallet: shops sharing one Spark wallet sit
// under one expandable row, so every listing stays discoverable
// without hiding any shop's products. Listings with no wallet stand
// alone. The freshest publish fronts a group.
function groupHitsByWallet(hits) {
  const groups = new Map();
  for (const s of hits) {
    const key = s.sparkAddress ? `w:${String(s.sparkAddress).toLowerCase()}` : `t:${s.tillId}`;
    if (!groups.has(key)) groups.set(key, { key, members: [] });
    groups.get(key).members.push(s);
  }
  const out = [...groups.values()];
  for (const g of out) {
    g.rep = g.members.reduce((best, s) =>
      String(s.publishedAt || "") > String(best.publishedAt || "") ? s : best, g.members[0]);
  }
  return out;
}

function makeShopRow(s) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "shop-row";
  btn.dataset.openShop = s.tillId;

  const main = document.createElement("span");
  main.className = "row-main";
  const name = document.createElement("span");
  name.className = "row-name";
  name.textContent = isFavShop(s.tillId) ? `★ ${s.name}` : s.name;
  const count = (s.catalog || []).length;
  const meta = document.createElement("span");
  meta.className = "row-meta";
  meta.textContent = [s.town, `${count} ${count === 1 ? t("itemWord") : t("itemsWord")}`].filter(Boolean).join(" · ");
  main.append(name, meta, makeTrustBadges(s));

  const chev = document.createElement("span");
  chev.className = "row-chev";
  chev.textContent = ">";
  btn.append(main, chev);
  btn.addEventListener("click", () => openShopById(s.tillId, s));
  return btn;
}

function renderShopsPane() {
  const list = $("shops-list");
  list.replaceChildren();
  const q = ($("buyer-search").value || "").trim().toLowerCase();

  if (currentShop) {
    $("shops-head").hidden = true;
    $("shop-view-head").hidden = false;
    $("shop-view-name").textContent = currentShop.name;
    const favBtn = $("btn-shop-fav");
    const saved = isFavShop(currentShop.tillId);
    favBtn.setAttribute("aria-pressed", String(saved));
    favBtn.textContent = saved ? `★ ${t("savedShopBtn")}` : t("saveShopBtn");

    $("shops-sub").textContent = [currentShop.town, t("shopShelfNote")].filter(Boolean).join(" · ");
    $("shop-trust-bar").hidden = false;
    $("shop-trust-badges").replaceChildren(...makeTrustBadges(currentShop).childNodes);
    const isB2b = ["supplier", "wholesaler", "manufacturer"].includes(String(currentShop.industry || "").toLowerCase());
    $("btn-add-as-supplier").hidden = !(isB2b && currentShop.lightningAddress);
    $("sector-bar").hidden = true;
    $("town-filter").hidden = true;
    $("buyer-search").placeholder = t("searchItems");
    $("shops-empty").hidden = true;
    renderSpotlight();

    const catalog = (currentShop.catalog || []).filter((c) => !q
      || c.name.toLowerCase().includes(q)
      || (c.generic && c.generic.toLowerCase().includes(q)));
    if (!catalog.length) {
      const p = document.createElement("p");
      p.className = "nd-sub";
      p.textContent = t("noMatch");
      list.append(p);
      return;
    }
    for (const item of catalog) {
      const qty = cart.tillId === currentShop.tillId && cart.lines[item.name] ? cart.lines[item.name].qty : 0;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = qty > 0 ? "shop-row has-qty" : "shop-row";
      btn.dataset.pickItem = item.name;
      if (item.avail === "out") btn.disabled = true;

      const main = document.createElement("span");
      main.className = "row-main";
      const name = document.createElement("span");
      name.className = "row-name";
      name.textContent = item.name;
      const meta = document.createElement("span");
      meta.className = item.avail === "out" ? "row-meta out" : item.avail === "low" ? "row-meta warn" : "row-meta";
      const metaParts = [item.avail === "out" ? t("outStock") : item.avail === "low" ? t("lowStock") : t("inStock")];
      if (item.generic) metaParts.push(item.generic);
      if (item.controlled) metaParts.push(t("rxTag"));
      if (item.durationMin >= 1) metaParts.push(`${item.durationMin} ${t("minTag")}`);
      if (item.moq >= 2) metaParts.push(`MOQ ${item.moq}`);
      if (Array.isArray(item.tiers) && item.tiers.length) metaParts.push(`${item.tiers[0].minQty}+: ${kesFmt(item.tiers[0].price)}`);
      meta.textContent = metaParts.join(" · ");
      main.append(name, meta);

      const right = document.createElement("span");
      right.className = "row-right";
      const price = document.createElement("span");
      price.className = "row-price";
      price.textContent = kesFmt(item.price);
      right.append(price);
      if (qty > 0) {
        const pill = document.createElement("span");
        pill.className = "row-qty";
        pill.textContent = `x${qty}`;
        right.append(pill);
      }
      btn.append(main, right);
      btn.addEventListener("click", () => addItemToCart(currentShop, item));
      list.append(btn);
    }
    return;
  }

  $("shops-head").hidden = false;
  $("shop-view-head").hidden = true;
  $("shop-trust-bar").hidden = true;
  $("shops-ok").hidden = true;
  $("spotlight-card").hidden = true;
  $("shops-sub").textContent = t("shopsNote");
  $("buyer-search").placeholder = t("searchShops");
  renderSectorAndTownFilters();

  const payableShops = shops.filter((s) => (s.catalog || []).length > 0 && (s.instantPay || s.lightningAddress));
  const pool = payableShops.length > 0 ? payableShops : shops;
  const hits = pool.filter((s) => {
    if (activeSector === "favs" && !isFavShop(s.tillId)) return false;
    if (activeSector !== "all" && activeSector !== "favs" && sectorGroupOf(s.industry) !== activeSector) return false;
    if (activeTown && String(s.town || "").trim() !== activeTown) return false;
    if (!q) return true;
    return s.name.toLowerCase().includes(q)
      || (s.town && s.town.toLowerCase().includes(q))
      || (s.brandName && s.brandName.toLowerCase().includes(q));
  });
  $("shops-empty").hidden = pool.length > 0;
  if (!pool.length) return;
  if (!hits.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noMatch");
    list.append(p);
    return;
  }
  for (const group of groupHitsByWallet(hits)) {
    if (group.members.length === 1) {
      list.append(makeShopRow(group.members[0]));
      continue;
    }
    const rep = group.rep;
    const expanded = Boolean(q) || expandedWalletGroups.has(group.key);
    const head = document.createElement("div");
    head.className = "shop-row shop-group-head";
    const main = document.createElement("span");
    main.className = "row-main";
    const name = document.createElement("span");
    name.className = "row-name";
    name.textContent = rep.name;
    const meta = document.createElement("span");
    meta.className = "row-meta";
    const totalItems = group.members.reduce((n, s) => n + (s.catalog || []).length, 0);
    meta.textContent = [rep.town, `${group.members.length} ${t("shopsWord")}`, `${totalItems} ${totalItems === 1 ? t("itemWord") : t("itemsWord")}`].filter(Boolean).join(" · ");
    main.append(name, meta, makeTrustBadges(rep));
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "row-chev shop-group-toggle";
    toggle.textContent = expanded ? "⌄" : "›";
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-label", rep.name);
    toggle.addEventListener("click", () => {
      if (expandedWalletGroups.has(group.key)) expandedWalletGroups.delete(group.key);
      else expandedWalletGroups.add(group.key);
      renderShopsPane();
    });
    head.append(main, toggle);
    list.append(head);
    if (expanded) {
      for (const s of group.members) {
        const row = makeShopRow(s);
        row.classList.add("shop-sub-row");
        list.append(row);
      }
    }
  }
}

async function loadShopsList() {
  $("shops-err").hidden = true;
  try {
    const x = await apiJson("/api/ndalashi/shops");
    if (!x.ok || !x.d) throw new Error((x.d && x.d.error) || t("loadErr"));
    shops = Array.isArray(x.d.shops) ? x.d.shops : [];
    renderShopsPane();
  } catch (e) {
    $("shops-err").textContent = e && e.message ? e.message : t("loadErr");
    $("shops-err").hidden = false;
  }
}

async function openShopById(tillId, cached) {
  $("shops-err").hidden = true;
  if (cached) {
    currentShop = cached;
    $("buyer-search").value = "";
    renderShopsPane();
  }
  try {
    const x = await apiJson(`/api/ndalashi/shop/${encodeURIComponent(tillId)}`);
    if (!x.ok || !x.d || !x.d.shop) {
      $("shops-err").textContent = t("shopMissing");
      $("shops-err").hidden = false;
      return;
    }
    currentShop = x.d.shop;
    // Keep any search typed while the fetch was in flight: the cached
    // render above already reset the box on shop entry, so clearing here
    // would only clobber the user's own query (and unfilter the shelf).
    renderShopsPane();
  } catch {
    if (!cached) {
      $("shops-err").textContent = t("loadErr");
      $("shops-err").hidden = false;
    }
  }
}

function renderCart() {
  const entries = cartEntries();
  const count = cartCount();
  const total = cartTotalKes();
  const has = entries.length > 0;

  $("btn-cart-clear").hidden = !has;
  $("cart-shop-label").hidden = !has;
  $("cart-shop-label").textContent = cart.shopName || "";
  $("cart-empty").hidden = has;
  $("cart-scroll").hidden = !has;
  $("btn-send-order").hidden = !has;

  const linesEl = $("cart-lines");
  linesEl.replaceChildren();
  for (const l of entries) {
    const card = document.createElement("div");
    card.className = "cart-card";

    const main = document.createElement("div");
    main.className = "row-main";
    const name = document.createElement("span");
    name.className = "row-name";
    name.textContent = l.name;
    const effPrice = lineUnitPrice(l);
    const sub = document.createElement("span");
    sub.className = "row-meta";
    sub.textContent = effPrice < l.price
      ? `${l.qty} x ${kesFmt(effPrice)} ${t("eachWord")} · ${t("bulkTierTag")}`
      : `${l.qty} x ${kesFmt(effPrice)} ${t("eachWord")}`;
    main.append(name, sub);

    const ctrl = document.createElement("div");
    ctrl.className = "cart-ctrl";
    const amt = document.createElement("span");
    amt.className = "cart-amt";
    amt.textContent = kesFmt(effPrice * l.qty);
    const dec = document.createElement("button");
    dec.type = "button"; dec.className = "step-btn"; dec.textContent = "-";
    dec.addEventListener("click", () => stepCart(l.name, "dec"));
    const inc = document.createElement("button");
    inc.type = "button"; inc.className = "step-btn"; inc.textContent = "+";
    inc.addEventListener("click", () => stepCart(l.name, "inc"));
    const del = document.createElement("button");
    del.type = "button"; del.className = "step-btn"; del.textContent = "x";
    del.addEventListener("click", () => stepCart(l.name, "del"));
    ctrl.append(amt, dec, inc, del);

    card.append(main, ctrl);
    linesEl.append(card);
  }

  $("btn-fulfil-pickup").setAttribute("aria-pressed", String(fulfilment === "pickup"));
  $("btn-fulfil-delivery").setAttribute("aria-pressed", String(fulfilment === "delivery"));
  const isDelivery = fulfilment === "delivery";
  $("pickup-hint").hidden = isDelivery;
  $("delivery-fields").hidden = !isDelivery;
  const showRider = isDelivery && Number(cart.riderFee) > 0;
  $("cart-rider-note").hidden = !showRider;
  if (showRider) $("cart-rider-note").textContent = `${t("riderNote")} ${kesFmt(cart.riderFee)}`;

  const ind = String(cart.industry || "retail").toLowerCase();
  if (ind === "salon") {
    $("c-note-label").textContent = t("salonNoteLbl");
    $("c-note").placeholder = t("salonNotePh");
  } else if (ind === "garage") {
    $("c-note-label").textContent = t("garageNoteLbl");
    $("c-note").placeholder = t("garageNotePh");
  } else if (ind === "restaurant") {
    $("c-note-label").textContent = t("foodNoteLbl");
    $("c-note").placeholder = t("foodNotePh");
  } else if (ind === "ngo") {
    $("c-note-label").textContent = t("ngoNoteLbl");
    $("c-note").placeholder = t("ngoNotePh");
  } else {
    $("c-note-label").textContent = t("orderNote");
    $("c-note").placeholder = "";
  }

  $("send-order-text").textContent = `${t("sendOrder")} · ${kesFmt(total)}`;
  $("send-order-count").textContent = `${count} ${count === 1 ? t("itemWord") : t("itemsWord")}`;
}

function dropDeliveryPin() {
  const st = $("c-pin-status");
  if (!navigator.geolocation) {
    st.textContent = t("pinFail");
    st.hidden = false;
    return;
  }
  st.textContent = t("pinFinding");
  st.hidden = false;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = Number(pos.coords.latitude).toFixed(6);
      const lng = Number(pos.coords.longitude).toFixed(6);
      $("c-pin").value = `https://maps.google.com/?q=${lat},${lng}`;
      st.textContent = t("pinReady");
      st.hidden = false;
    },
    () => {
      st.textContent = t("pinFail");
      st.hidden = false;
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

async function submitOrder() {
  const errEl = $("cart-err");
  errEl.hidden = true;
  const entries = cartEntries();
  if (!entries.length || !cart.tillId) {
    errEl.textContent = t("needItems");
    errEl.hidden = false;
    return;
  }
  const isDelivery = fulfilment === "delivery";
  const customerName = isDelivery ? $("c-name").value.trim() : "";
  const customerPhone = isDelivery ? $("c-phone").value.trim() : "";
  const deliveryPin = isDelivery ? $("c-pin").value.trim() : "";
  const note = $("c-note").value.trim();
  if (isDelivery && !customerPhone) {
    errEl.textContent = t("needContact");
    errEl.hidden = false;
    return;
  }
  if (customerName) localStorage.setItem("nd.buyerName", customerName);
  if (customerPhone) localStorage.setItem("nd.buyerPhone", customerPhone);

  const btn = $("btn-send-order");
  btn.disabled = true;
  $("send-order-text").textContent = t("sending");
  try {
    const x = await apiJson("/api/ndalashi/order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tillId: cart.tillId,
        items: entries.map((l) => ({ name: l.name, qty: l.qty })),
        fulfilment,
        customerName,
        customerPhone,
        deliveryPin,
        note,
        payerAddress: buyerWalletAddress(),
      }),
    });
    if (!x.ok || !x.d || !x.d.order) {
      throw new Error((x.d && x.d.error) || t("loadErr"));
    }
    const order = x.d.order;
    const snapShop = cart.shopName;
    upsertLocalOrder(order, snapShop);
    $("c-note").value = "";
    clearCart();
    activeOrderId = order.id;
    lastOrderData = order;
    showTab("orders");
    paintOrderDetail(order);
    if (order.status === "accepted" && order.invoicePr) {
      Till.copyText(order.invoicePr).then((ok) => {
        if (ok && activeOrderId === order.id && !$("od-pay-actions").hidden) {
          $("od-copied").textContent = t("autoCopied");
          $("od-copied").hidden = false;
        }
      }).catch(() => {});
    }
  } catch (e) {
    errEl.textContent = e && e.message ? e.message : t("loadErr");
    errEl.hidden = false;
    renderCart();
  } finally {
    btn.disabled = false;
  }
}

function hasSameDeviceSparkWallet() {
  try {
    return Boolean(localStorage.getItem("ye-spark-wallet"));
  } catch {
    return false;
  }
}

function buyerWalletAddress() {
  try {
    const ln = String(localStorage.getItem("ye-spark-lnname") || "").trim().toLowerCase();
    if (/^[a-z0-9][a-z0-9._-]{2,29}$/.test(ln)) return `${ln}@altradits.com`;
  } catch {}
  return "";
}

let sdkPrefetched = false;
function prefetchSparkSdk() {
  if (sdkPrefetched || !hasSameDeviceSparkWallet()) return;
  sdkPrefetched = true;
  try {
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.as = "script";
    link.href = "/self-custody/assets/spark-sdk.js?v=10";
    document.head.append(link);
  } catch {}
}

function walletPayHref(order) {
  prefetchSparkSdk();
  return `/self-custody/spark/#pay=${encodeURIComponent(order.invoicePr)}&order=${encodeURIComponent(order.id)}`;
}

function upsertLocalOrder(order, shopName) {
  const idx = myOrders.findIndex((o) => o.id === order.id);
  const entry = {
    id: order.id,
    tillId: order.tillId,
    shopName: shopName || (idx >= 0 ? myOrders[idx].shopName : "") || t("orderWord"),
    totalKes: order.totalKes,
    status: order.status,
    createdAt: order.createdAt || new Date().toISOString(),
  };
  if (idx >= 0) myOrders[idx] = entry;
  else myOrders = [entry, ...myOrders];
  saveOrders();
}

function statusMeta(st) {
  const labelKey = {
    requested: "stRequested", accepted: "stAccepted", declined: "stDeclined",
    released: "stReleased", paid: "stPaid", ready: "stReady", out: "stOut",
    done: "stDone", expired: "stExpired",
  }[st] || "stRequested";
  const descKey = {
    requested: "descRequested", accepted: "descAccepted", declined: "descDeclined",
    released: "descReleased", paid: "descPaid", ready: "descReady", out: "descOut",
    done: "descDone", expired: "descExpired",
  }[st] || "descRequested";
  const tone = ["paid", "ready", "out", "done"].includes(st) ? "ok"
    : st === "accepted" ? "pay"
    : ["declined", "expired"].includes(st) ? "bad" : "";
  return { label: t(labelKey), desc: t(descKey), tone };
}

function renderQrInto(el, text) {
  const qr = qrcode(0, "H");
  qr.addData(String(text || "").toUpperCase());
  qr.make();
  const svgText = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true }).replace('fill="black"', 'fill="#1d1d1f"');
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = doc.documentElement;
  if (!svg || svg.nodeName !== "svg") { el.replaceChildren(); return; }
  const wrap = document.createElement("div");
  wrap.className = "tq";
  const mid = document.createElement("div");
  mid.className = "tq-mid";
  const logo = document.createElement("img");
  logo.src = "/assets/logo.png";
  logo.alt = "";
  logo.width = 325;
  logo.height = 119;
  mid.append(logo);
  wrap.append(document.importNode(svg, true), mid);
  el.replaceChildren(wrap);
}

function renderOrdersList() {
  stopOrderPoll();
  activeOrderId = null;
  $("orders-list-head").hidden = false;
  $("order-detail-head").hidden = true;
  $("order-detail").hidden = true;
  $("orders-list").hidden = false;
  $("orders-empty").hidden = myOrders.length > 0;

  const list = $("orders-list");
  list.replaceChildren();
  for (const o of myOrders) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "shop-row";
    btn.dataset.openOrder = o.id;

    const main = document.createElement("span");
    main.className = "row-main";
    const name = document.createElement("span");
    name.className = "row-name";
    name.textContent = o.shopName || t("orderWord");
    const d = new Date(o.createdAt);
    const when = Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
    const meta = document.createElement("span");
    meta.className = "row-meta";
    meta.textContent = [kesFmt(o.totalKes), when].filter(Boolean).join(" · ");
    main.append(name, meta);

    const sm = statusMeta(o.status);
    const pill = document.createElement("span");
    pill.className = sm.tone ? `status-pill ${sm.tone}` : "status-pill";
    pill.textContent = sm.label;

    btn.append(main, pill);
    btn.addEventListener("click", () => openOrderDetail(o.id));
    list.append(btn);
  }
}

function waPhoneDigits(raw) {
  let d = String(raw || "").replace(/[^0-9]/g, "");
  if (/^0[17]\d{8}$/.test(d)) d = `254${d.slice(1)}`;
  return d.length >= 10 && d.length <= 15 ? d : "";
}

function fmtTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function renderOrderTracker(order) {
  const el = $("od-tracker");
  el.replaceChildren();
  const paidFlow = ["paid", "ready", "out", "done"].includes(order.status);
  el.hidden = !paidFlow;
  if (!paidFlow) return;

  const isDelivery = order.fulfilment === "delivery";
  const rank = { paid: 1, ready: 2, out: 2, done: 3 }[order.status] || 1;
  const steps = isDelivery
    ? [
      { label: t("trackPaid"), time: fmtTime(order.paidAt), done: rank >= 1, now: false },
      { label: t("trackPreparing"), time: "", done: rank >= 2, now: rank === 1 },
      {
        label: order.riderName ? `${t("trackOut")} · ${order.riderName}` : t("trackOut"),
        time: fmtTime(order.dispatchedAt),
        phone: order.riderPhone || "",
        done: rank >= 2,
        now: rank === 2,
      },
      { label: t("trackDelivered"), time: fmtTime(order.doneAt), done: rank >= 3, now: false },
    ]
    : [
      { label: t("trackPaid"), time: fmtTime(order.paidAt), done: rank >= 1, now: false },
      { label: t("trackPreparing"), time: "", done: rank >= 2, now: rank === 1 },
      { label: t("trackReady"), time: fmtTime(order.readyAt), done: rank >= 2, now: rank === 2 },
      { label: t("trackCollected"), time: fmtTime(order.doneAt), done: rank >= 3, now: false },
    ];

  for (const s of steps) {
    const row = document.createElement("div");
    row.className = s.done ? "track-step done" : s.now ? "track-step now" : "track-step";
    const dot = document.createElement("span");
    dot.className = "track-dot";
    const meta = document.createElement("div");
    meta.className = "track-meta";
    const lbl = document.createElement("span");
    lbl.textContent = s.label;
    meta.append(lbl);
    if (s.time) {
      const tm = document.createElement("span");
      tm.className = "track-time";
      tm.textContent = s.time;
      meta.append(tm);
    }
    if (s.phone && /^[0-9+\s-]{6,20}$/.test(s.phone)) {
      const links = document.createElement("div");
      links.style.cssText = "display:flex;gap:12px;flex-wrap:wrap;align-items:center";
      const callA = document.createElement("a");
      callA.className = "nd-link";
      callA.href = `tel:${s.phone.replace(/\s+/g, "")}`;
      callA.textContent = `${t("callRider")}: ${s.phone}`;
      links.append(callA);
      const waD = waPhoneDigits(s.phone);
      if (waD) {
        const waA = document.createElement("a");
        waA.className = "nd-link";
        waA.target = "_blank";
        waA.rel = "noopener noreferrer";
        const msg = `Hi ${order.riderName || ""}, checking on order ${order.receiptNo || order.pickupCode || ""} from ${order.shopName || "Ndalashi"}.`;
        waA.href = `https://wa.me/${waD}?text=${encodeURIComponent(msg)}`;
        waA.textContent = t("msgRider");
        links.append(waA);
      }
      meta.append(links);
    }
    row.append(dot, meta);
    el.append(row);
  }
}

function paintOrderDetail(order) {
  lastOrderData = order;
  const rec = myOrders.find((x) => x.id === order.id);
  const shopName = order.shopName || (rec && rec.shopName) || t("orderWord");
  upsertLocalOrder(order, shopName);
  const sm = statusMeta(order.status);

  $("order-detail-title").textContent = shopName;
  const pill = $("od-pill");
  pill.className = sm.tone ? `status-pill ${sm.tone}` : "status-pill";
  pill.textContent = sm.label;
  $("od-status-text").textContent = sm.desc;

  // Pickup code + live tracking + Altradits confirmation receipt once paid
  const showCode = ["paid", "ready", "out", "done"].includes(order.status) && order.pickupCode;
  if (showCode && order.tillId) pinFavShop(order.tillId);
  $("od-pickup-box").hidden = !showCode;
  if (showCode) {
    $("od-pickup-label").textContent = order.status === "out" && order.riderName
      ? `${t("riderCodeLabel")}: ${order.riderName}`
      : t("pickupCodeLabel");
    $("od-pickup-code").textContent = order.pickupCode;
  }
  renderOrderTracker(order);
  const confirmBtn = $("od-confirm-done");
  const canConfirm = Boolean((order.status === "out" || order.status === "ready") && order.pickupCode);
  confirmBtn.hidden = !canConfirm;
  if (canConfirm) {
    confirmBtn.disabled = false;
    confirmBtn.textContent = t("confirmReceivedBtn");
    confirmBtn.onclick = async () => {
      confirmBtn.disabled = true;
      confirmBtn.textContent = t("confirmingReceived");
      $("ord-err").hidden = true;
      try {
        const x = await apiJson(`/api/ndalashi/order/${encodeURIComponent(order.id)}/confirm-delivery`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pickupCode: order.pickupCode }),
        });
        if (!x.ok || !x.d || !x.d.order) throw new Error((x.d && x.d.error) || t("loadErr"));
        paintOrderDetail(x.d.order);
      } catch (e) {
        $("ord-err").textContent = e && e.message ? e.message : t("loadErr");
        $("ord-err").hidden = false;
        confirmBtn.disabled = false;
        confirmBtn.textContent = t("confirmReceivedBtn");
      }
    };
  }
  const rcWrap = $("od-receipt-wrap");
  if (showCode && window.NdalashiReceipt) {
    $("od-receipt").replaceChildren(window.NdalashiReceipt.buildCard(order, { lang, shopName }));
    $("od-receipt-pdf").onclick = () => window.NdalashiReceipt.printReceipt(order, "receipt-print", { lang, shopName });
    rcWrap.hidden = false;
  } else {
    rcWrap.hidden = true;
  }

  // Lightning QR payment when accepted
  const canPayInvoice = order.status === "accepted" && order.invoicePr;
  const canPayAddress = order.status === "accepted" && !order.invoicePr && order.sparkAddress && order.sats;
  $("od-copied").hidden = true;
  if (canPayInvoice || canPayAddress) {
    const payStr = canPayInvoice ? order.invoicePr : order.sparkAddress;
    $("od-pay-hero").hidden = false;
    $("od-kes").textContent = kesFmt(order.totalKes);
    $("od-sats").textContent = order.sats ? `${Number(order.sats).toLocaleString("en-US")} ${t("satsUnit")}` : "";
    renderQrInto($("od-qr"), payStr);
    $("od-qr").hidden = false;
    $("od-pay-actions").hidden = false;
    $("od-open-wallet").hidden = !canPayInvoice;
    if (canPayInvoice) {
      const useLocalWallet = hasSameDeviceSparkWallet();
      $("od-open-wallet").href = useLocalWallet ? walletPayHref(order) : `lightning:${order.invoicePr}`;
      $("od-open-wallet").textContent = useLocalWallet ? t("payInWallet") : t("openWallet");
    }
    $("od-copy").onclick = async () => {
      await Till.copyText(payStr);
      $("od-copied").textContent = t("copied");
      $("od-copied").hidden = false;
    };
    $("od-pay-hint").hidden = false;
    $("od-pay-hint").textContent = canPayInvoice
      ? t("payHintInvoice")
      : `${t("payHintAddress")} ${order.pickupCode}`;
  } else {
    $("od-pay-hero").hidden = true;
    $("od-qr").hidden = true;
    $("od-pay-actions").hidden = true;
    if (order.status === "accepted") {
      $("od-pay-hint").hidden = false;
      $("od-pay-hint").textContent = order.sparkAddress && order.satsOpen !== false
        ? t("payWaitSats")
        : t("payOfflineShop");
    } else {
      $("od-pay-hint").hidden = true;
    }
  }

  // Order summary lines
  const linesCard = $("od-lines");
  linesCard.replaceChildren();
  for (const it of order.items || []) {
    const row = document.createElement("div");
    row.className = "detail-line";
    const left = document.createElement("span");
    left.textContent = `${it.qty} x ${it.name}`;
    const right = document.createElement("span");
    right.textContent = kesFmt(it.price * it.qty);
    row.append(left, right);
    linesCard.append(row);
  }
  const tot = document.createElement("div");
  tot.className = "detail-line total";
  const tl = document.createElement("span");
  tl.textContent = t("totalLabel");
  const tr = document.createElement("span");
  tr.textContent = kesFmt(order.totalKes);
  tot.append(tl, tr);
  linesCard.append(tot);

  const ful = document.createElement("div");
  ful.className = "row-meta";
  ful.textContent = order.fulfilment === "delivery"
    ? (order.riderFee > 0 ? `${t("delivery")} · ${t("riderNote")} ${kesFmt(order.riderFee)}` : t("delivery"))
    : t("pickup");
  linesCard.append(ful);

  const reorderBtn = $("od-reorder");
  const canReorder = Boolean(order.tillId && Array.isArray(order.items) && order.items.length
    && ["paid", "ready", "out", "done", "expired", "declined"].includes(order.status));
  reorderBtn.hidden = !canReorder;
  if (canReorder) {
    reorderBtn.onclick = async () => {
      reorderBtn.disabled = true;
      try {
        const x = await apiJson(`/api/ndalashi/shop/${encodeURIComponent(order.tillId)}`);
        const liveShop = x.ok && x.d && x.d.shop ? x.d.shop : null;
        if (!liveShop) throw new Error(t("shopMissing"));
        const nextLines = {};
        for (const it of order.items) {
          const cat = (liveShop.catalog || []).find((c) => c.name === it.name && c.avail !== "out");
          if (!cat) continue;
          const moq = Number.isInteger(cat.moq) && cat.moq >= 2 ? cat.moq : 1;
          nextLines[cat.name] = {
            name: cat.name,
            price: cat.price,
            qty: Math.max(moq, Math.min(10000, Math.floor(Number(it.qty) || 1))),
            moq,
            tiers: Array.isArray(cat.tiers) ? cat.tiers : [],
          };
        }
        if (!Object.keys(nextLines).length) throw new Error(t("noMatch"));
        cart = { tillId: liveShop.tillId, shopName: liveShop.name, industry: liveShop.industry || "retail", riderFee: liveShop.riderFee || 0, lines: nextLines };
        saveCart();
        updateCartBadge(true);
        showTab("cart");
      } catch (e) {
        $("ord-err").textContent = e && e.message ? e.message : t("loadErr");
        $("ord-err").hidden = false;
      } finally {
        reorderBtn.disabled = false;
      }
    };
  }
}

async function fetchOrderDetail(id) {
  $("ord-err").hidden = true;
  try {
    const x = await apiJson(`/api/ndalashi/order/${encodeURIComponent(id)}`);
    if (!x.ok || !x.d || !x.d.order) {
      $("ord-err").textContent = t("orderMissing");
      $("ord-err").hidden = false;
      return;
    }
    paintOrderDetail(x.d.order);
  } catch {
    $("ord-err").textContent = t("loadErr");
    $("ord-err").hidden = false;
  }
}

function openOrderDetail(id) {
  stopOrderPoll();
  activeOrderId = id;
  $("orders-list-head").hidden = true;
  $("order-detail-head").hidden = false;
  $("orders-empty").hidden = true;
  $("orders-list").hidden = true;
  $("order-detail").hidden = false;
  fetchOrderDetail(id);
  orderPoll = setInterval(() => {
    if (activeTab === "orders" && activeOrderId === id) fetchOrderDetail(id);
  }, 4000);
}

async function refreshAllMyOrders() {
  if (!myOrders.length) return;
  await Promise.all(myOrders.slice(0, 15).map(async (o) => {
    try {
      const x = await apiJson(`/api/ndalashi/order/${encodeURIComponent(o.id)}`);
      if (x.ok && x.d && x.d.order) upsertLocalOrder(x.d.order, o.shopName);
    } catch {}
  }));
  if (activeTab === "orders" && !activeOrderId) renderOrdersList();
}

function applyLang() {
  Till.applyBase(lang, t);
  Till.paintPressed($("lang-en"), $("lang-sw"), lang);
  renderShopsPane();
  renderCart();
  if (activeTab === "orders") {
    if (activeOrderId) fetchOrderDetail(activeOrderId);
    else renderOrdersList();
  }
}

function boot() {
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "nd.lang", (l) => { lang = l; applyLang(); });
  Till.keepFocusedVisible();

  $("c-name").value = localStorage.getItem("nd.buyerName") || "";
  $("c-phone").value = localStorage.getItem("nd.buyerPhone") || "";

  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-nav");
      if (target === "orders") activeOrderId = null;
      showTab(target);
    });
  });

  $("buyer-search").addEventListener("input", renderShopsPane);
  $("town-filter").addEventListener("change", () => { activeTown = $("town-filter").value; renderShopsPane(); });
  $("btn-shops-refresh").addEventListener("click", loadShopsList);
  $("btn-shop-fav").addEventListener("click", () => { if (currentShop) toggleFavShop(currentShop.tillId); });
  $("btn-shop-share").addEventListener("click", shareCurrentShop);
  $("btn-add-as-supplier").addEventListener("click", addCurrentShopAsSupplier);
  $("btn-all-shops").addEventListener("click", () => {
    currentShop = null;
    spotlightItemName = "";
    $("buyer-search").value = "";
    renderShopsPane();
    if (!shops.length) loadShopsList();
  });

  $("btn-cart-clear").addEventListener("click", clearCart);
  $("btn-browse-shops").addEventListener("click", () => showTab("shops"));
  $("btn-fulfil-pickup").addEventListener("click", () => { fulfilment = "pickup"; renderCart(); });
  $("btn-fulfil-delivery").addEventListener("click", () => { fulfilment = "delivery"; renderCart(); });
  $("btn-drop-pin").addEventListener("click", dropDeliveryPin);
  $("btn-send-order").addEventListener("click", submitOrder);

  $("btn-orders-refresh").addEventListener("click", refreshAllMyOrders);
  $("btn-orders-browse").addEventListener("click", () => showTab("shops"));
  $("btn-orders-back").addEventListener("click", renderOrdersList);
  $("od-refresh").addEventListener("click", () => { if (activeOrderId) fetchOrderDetail(activeOrderId); });

  updateCartBadge(false);
  applyLang();

  const params = new URLSearchParams(location.search);
  const start = document.body.dataset.buyerStart || "shops";
  const idParam = params.get("id");
  const orderParam = params.get("order") || (start === "orders" ? idParam : null);
  const tidParam = params.get("tid");
  spotlightItemName = (params.get("item") || "").trim().slice(0, 60);

  if (orderParam) {
    activeOrderId = orderParam;
    showTab("orders");
    loadShopsList();
  } else if (tidParam) {
    showTab("shops");
    openShopById(tidParam, null);
  } else if (start === "shops" && idParam) {
    showTab("shops");
    openShopById(idParam, null);
  } else if (start === "orders") {
    showTab("orders");
    refreshAllMyOrders();
    loadShopsList();
  } else {
    showTab("shops");
    loadShopsList();
  }
}

function syncBuyerViewport() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  if (h > 0) document.documentElement.style.setProperty("--nd-vvh", `${Math.round(h)}px`);
}
window.addEventListener("resize", syncBuyerViewport);
window.addEventListener("orientationchange", syncBuyerViewport);
if (window.visualViewport) window.visualViewport.addEventListener("resize", syncBuyerViewport);
syncBuyerViewport();
boot();

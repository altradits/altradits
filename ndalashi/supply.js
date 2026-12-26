/* Ndalashi Phase 4: Physical Goods Supply-Chain POS Faces
   (Supplier / Distributor, Wholesaler / HQ Warehouse, Manufacturer / Processor).
   Adds route dispatch sheets, warehouse pick-lists, BOM raw-material recipes,
   production batch runs, and cascading upward auto-restock with zero clutter
   on standard Retail or Service shops. DOM-only, zero innerHTML, zero em-dashes. */
"use strict";
window.NdalashiSupply = (() => {
const $ = Till.$;

const SUPPLY_TIERS = new Set(["supplier", "wholesaler", "manufacturer"]);
let ctx = null;
let batches = [];

function loadJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

function saveJson(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

function currentTier() {
  const ind = window.NdalashiTeam ? String(window.NdalashiTeam.getConfig().industry || "").toLowerCase() : "";
  return SUPPLY_TIERS.has(ind) ? ind : "";
}

function isSupplyTier() {
  return Boolean(currentTier());
}

function tierLabel(tier) {
  const t = ctx ? ctx.t : (k) => k;
  if (tier === "supplier") return t("tierSupplierBadge");
  if (tier === "wholesaler") return t("tierWholesalerBadge");
  if (tier === "manufacturer") return t("tierManufacturerBadge");
  return "";
}

function loadLocalBatches() {
  const saved = loadJson("nd.supplyBatches", []);
  batches = Array.isArray(saved) ? saved.slice(0, 100) : [];
}

function saveLocalBatches() {
  saveJson("nd.supplyBatches", batches.slice(0, 100));
}

async function ownerAuthMeta() {
  const cfg = window.NdalashiTeam ? window.NdalashiTeam.getConfig() : {};
  const shop = ctx.getShop();
  const headers = {};
  let sparkAddress = "";
  if (!ctx.isStaffMode()) {
    const sp = await ctx.ensureWalletReadySilent();
    if (sp) {
      headers["X-Ndalashi-Auth"] = await ctx.getShopAuthKey(sp);
      if (typeof sp.sparkAddress === "function") sparkAddress = await sp.sparkAddress().catch(() => "");
    }
  }
  return {
    headers,
    tillId: shop.tillId || "",
    branchId: cfg.branchId || "",
    sparkAddress,
  };
}

function syncIndustryUi() {
  const tier = currentTier();
  const isSupply = Boolean(tier);

  const pill = $("cat-tier-pill");
  if (pill && (isSupply || !(window.NdalashiService && window.NdalashiService.isServiceFace()))) {
    pill.hidden = !isSupply;
    pill.textContent = tierLabel(tier);
  }

  const b2bBox = $("item-b2b-fields");
  if (b2bBox) b2bBox.hidden = !isSupply;
  const routeWrap = $("item-route-wrap");
  if (routeWrap) routeWrap.hidden = tier !== "supplier";
  const batchWrap = $("item-batch-wrap");
  if (batchWrap) batchWrap.hidden = tier !== "manufacturer";
  const rawWrap = $("item-raw-wrap");
  if (rawWrap) rawWrap.hidden = tier !== "manufacturer";

  const card = $("supply-ops-card");
  if (card) card.hidden = !isSupply;
  if (isSupply) renderPanel();
}

function renderSupplierRoutes() {
  const list = $("supply-routes-list");
  const t = ctx.t;
  list.replaceChildren();
  const incoming = window.NdalashiRestock && typeof window.NdalashiRestock.getIncomingOrders === "function"
    ? window.NdalashiRestock.getIncomingOrders()
    : [];
  const active = incoming.filter((po) => po && (po.status === "paid" || po.status === "dispatched"));
  if (!active.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noRoutesYet");
    list.append(p);
    return;
  }
  const byZone = new Map();
  for (const po of active) {
    const zone = (po.routeZone || po.buyerTown || t("unassignedRoute")).trim();
    const cur = byZone.get(zone) || { zone, orders: 0, totalQty: 0, items: [] };
    cur.orders += 1;
    cur.totalQty += Number(po.qty) || 0;
    cur.items.push(`${po.buyerShopName}: ${po.qty} x ${po.itemName}`);
    byZone.set(zone, cur);
  }
  for (const grp of byZone.values()) {
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.routeGroup = grp.zone;
    const top = document.createElement("div");
    top.className = "order-top";
    const nm = document.createElement("span");
    nm.textContent = grp.zone;
    const badge = document.createElement("span");
    badge.className = "order-pill ok";
    badge.textContent = `${grp.orders} · ${grp.totalQty} ${t("unitsWord")}`;
    top.append(nm, badge);
    const meta = document.createElement("div");
    meta.className = "order-meta";
    meta.textContent = grp.items.join(" | ");
    card.append(top, meta);
    list.append(card);
  }
}

function renderWholesalerPickList() {
  const list = $("supply-pick-list");
  const t = ctx.t;
  list.replaceChildren();
  const incoming = window.NdalashiRestock && typeof window.NdalashiRestock.getIncomingOrders === "function"
    ? window.NdalashiRestock.getIncomingOrders()
    : [];
  const paid = incoming.filter((po) => po && po.status === "paid");
  if (!paid.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noPickListYet");
    list.append(p);
    return;
  }
  const items = ctx.getItems();
  const byItem = new Map();
  for (const po of paid) {
    const k = String(po.itemName || "").toLowerCase();
    const cur = byItem.get(k) || { name: po.itemName, qty: 0, buyers: 0 };
    cur.qty += Number(po.qty) || 0;
    cur.buyers += 1;
    byItem.set(k, cur);
  }
  for (const row of byItem.values()) {
    const local = items.find((it) => it.name.toLowerCase() === row.name.toLowerCase());
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.pickItem = row.name;
    const top = document.createElement("div");
    top.className = "order-top";
    const nm = document.createElement("span");
    nm.textContent = `${row.qty} x ${row.name}`;
    const pill = document.createElement("span");
    const enough = !local || local.stock >= row.qty;
    pill.className = enough ? "order-pill ok" : "order-pill bad";
    pill.textContent = local ? `${t("stock")} ${local.stock}` : `${row.buyers} ${t("ordersTab")}`;
    top.append(nm, pill);
    card.append(top);
    list.append(card);
  }
}

function populateMfgSelects() {
  const items = ctx.getItems();
  const finished = items.filter((it) => !it.isRaw);
  const rawPool = items.filter((it) => it.isRaw);
  const bomFinSel = $("bom-finished");
  const bomRawSel = $("bom-raw");
  const batFinSel = $("bat-finished");
  const prevBomFin = bomFinSel.value;
  const prevBatFin = batFinSel.value;

  const fill = (sel, list, prev, emptyText) => {
    sel.replaceChildren();
    if (!list.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = emptyText;
      sel.append(opt);
      return;
    }
    for (const it of list) {
      const opt = document.createElement("option");
      opt.value = it.id;
      opt.textContent = `${it.name} (${ctx.t("stock")} ${it.stock})`;
      if (it.id === prev) opt.selected = true;
      sel.append(opt);
    }
  };

  fill(bomFinSel, finished, prevBomFin, ctx.t("noFinishedItems"));
  fill(bomRawSel, rawPool.length ? rawPool : items, bomRawSel.value, ctx.t("noRawItems"));
  fill(batFinSel, finished, prevBatFin, ctx.t("noFinishedItems"));
}

function renderBomList() {
  const list = $("bom-list");
  const t = ctx.t;
  list.replaceChildren();
  const items = ctx.getItems();
  const finId = $("bom-finished").value;
  const target = items.find((x) => x.id === finId);
  const bom = target && Array.isArray(target.bom) ? target.bom : [];
  if (!bom.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noBomYet");
    list.append(p);
    return;
  }
  for (const ing of bom) {
    const rawIt = items.find((x) => x.id === ing.itemId);
    const row = document.createElement("div");
    row.className = "order-card";
    row.dataset.bomIng = ing.itemId;
    const top = document.createElement("div");
    top.className = "order-top";
    const nm = document.createElement("span");
    nm.textContent = `${ing.qty} x ${rawIt ? rawIt.name : ing.itemId}`;
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "nd-link";
    rm.textContent = t("removeItem");
    rm.addEventListener("click", () => {
      const nextBom = bom.filter((b) => b.itemId !== ing.itemId);
      ctx.updateItemBom(finId, nextBom);
      renderBomList();
    });
    top.append(nm, rm);
    row.append(top);
    list.append(row);
  }
}

function renderBatches() {
  const list = $("bat-list");
  const t = ctx.t;
  list.replaceChildren();
  if (!batches.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noBatchesYet");
    list.append(p);
    return;
  }
  for (const b of batches.slice(0, 20)) {
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.batchId = b.id;
    const top = document.createElement("div");
    top.className = "order-top";
    const title = document.createElement("span");
    title.textContent = `${b.batchNo} · +${b.qty} ${b.itemName}`;
    const pill = document.createElement("span");
    pill.className = "order-pill ok";
    pill.textContent = t("producedTag");
    top.append(title, pill);
    card.append(top);
    if (Array.isArray(b.depleted) && b.depleted.length) {
      const meta = document.createElement("div");
      meta.className = "order-meta";
      meta.textContent = b.depleted.map((d) => `-${d.used} ${d.name}`).join(" · ");
      card.append(meta);
    }
    list.append(card);
  }
}

function renderPanel() {
  const tier = currentTier();
  const card = $("supply-ops-card");
  if (!card) return;
  card.hidden = !tier;
  if (!tier) return;
  $("supply-tier-title").textContent = tierLabel(tier);
  $("supply-routes-sec").hidden = tier !== "supplier";
  $("supply-pick-sec").hidden = tier !== "wholesaler";
  $("supply-mfg-sec").hidden = tier !== "manufacturer";
  if (tier === "supplier") renderSupplierRoutes();
  if (tier === "wholesaler") renderWholesalerPickList();
  if (tier === "manufacturer") {
    populateMfgSelects();
    renderBomList();
    renderBatches();
  }
}

function addBomIngredient() {
  $("supply-err").hidden = true;
  $("supply-ok").hidden = true;
  const finId = $("bom-finished").value;
  const rawId = $("bom-raw").value;
  const qty = Math.floor(Number(String($("bom-qty").value || "").replace(/[^0-9]/g, "")) || 0);
  if (!finId || !rawId || finId === rawId || !(qty >= 1)) {
    $("supply-err").textContent = ctx.t("badBomInput");
    $("supply-err").hidden = false;
    return;
  }
  const items = ctx.getItems();
  const target = items.find((x) => x.id === finId);
  const existing = target && Array.isArray(target.bom) ? target.bom.slice() : [];
  const next = existing.filter((b) => b.itemId !== rawId);
  next.push({ itemId: rawId, qty });
  ctx.updateItemBom(finId, next);
  $("bom-qty").value = "";
  $("supply-ok").textContent = ctx.t("bomSavedOk");
  $("supply-ok").hidden = false;
  renderBomList();
}

async function runProductionBatch() {
  $("supply-err").hidden = true;
  $("supply-ok").hidden = true;
  const finId = $("bat-finished").value;
  const qty = Math.floor(Number(String($("bat-qty").value || "").replace(/[^0-9]/g, "")) || 0);
  const rawNo = $("bat-no").value.trim().slice(0, 32);
  if (!finId || !(qty >= 1)) {
    $("supply-err").textContent = ctx.t("badBatchInput");
    $("supply-err").hidden = false;
    return;
  }
  const batchNo = rawNo || `LOT-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const res = StockBook.applyProductionBatch(ctx.getItems(), finId, qty, batchNo);
  if (!res.ok) {
    if (res.shortages && res.shortages.length) {
      const detail = res.shortages.map((s) => `${s.name} (${s.have}/${s.need})`).join(", ");
      $("supply-err").textContent = `${ctx.t("rawShortageErr")}: ${detail}`;
    } else {
      $("supply-err").textContent = ctx.t("badBatchInput");
    }
    $("supply-err").hidden = false;
    return;
  }
  ctx.replaceItems(res.items);
  let rec = {
    id: `bat_${Date.now().toString(36)}`,
    itemId: res.produced.itemId,
    itemName: res.produced.name,
    qty: res.produced.qty,
    batchNo: res.produced.batchNo,
    depleted: res.depleted,
    at: new Date().toISOString(),
  };
  try {
    const meta = await ownerAuthMeta();
    if (meta.headers["X-Ndalashi-Auth"]) {
      const apiRes = await ctx.postApi("supply/batch", {
        tillId: meta.tillId,
        branchId: meta.branchId,
        sparkAddress: meta.sparkAddress,
        itemId: rec.itemId,
        itemName: rec.itemName,
        qty: rec.qty,
        batchNo: rec.batchNo,
        depleted: rec.depleted,
      }, meta.headers);
      if (apiRes && apiRes.batch) rec = apiRes.batch;
      if (apiRes && Array.isArray(apiRes.batches)) batches = apiRes.batches;
      else batches = [rec, ...batches].slice(0, 100);
    } else {
      batches = [rec, ...batches].slice(0, 100);
    }
  } catch {
    batches = [rec, ...batches].slice(0, 100);
  }
  saveLocalBatches();
  if (window.NdalashiTeam) {
    window.NdalashiTeam.reportEvent({
      kind: "batch",
      itemName: rec.itemName,
      stock: (ctx.getItems().find((x) => x.id === rec.itemId) || {}).stock,
      note: `${rec.batchNo} · +${rec.qty}`,
    });
  }
  // Cascading upward auto-restock for any depleted raw materials that hit reorderAt
  let autoCount = 0;
  if (window.NdalashiRestock && Array.isArray(res.lowRawItems)) {
    for (const rawIt of res.lowRawItems) {
      const po = await window.NdalashiRestock.checkAutoRestock(rawIt);
      if (po) autoCount += 1;
    }
  }
  $("bat-qty").value = "";
  $("bat-no").value = "";
  $("supply-ok").textContent = autoCount > 0
    ? `${ctx.t("batchRecordedOk")}: ${rec.batchNo} (+${rec.qty}) · ${ctx.t("cascadeTriggeredNote")} (${autoCount})`
    : `${ctx.t("batchRecordedOk")}: ${rec.batchNo} (+${rec.qty})`;
  $("supply-ok").hidden = false;
  renderPanel();
}

async function refreshBatches() {
  if (currentTier() !== "manufacturer") return;
  try {
    const meta = await ownerAuthMeta();
    if (!meta.headers["X-Ndalashi-Auth"]) return;
    const qs = new URLSearchParams();
    if (meta.tillId) qs.set("tillId", meta.tillId);
    if (meta.sparkAddress) qs.set("sparkAddress", meta.sparkAddress);
    const res = await ctx.apiFetch(`supply/batches?${qs.toString()}`, { headers: meta.headers });
    if (res && Array.isArray(res.batches)) {
      batches = res.batches;
      saveLocalBatches();
      renderBatches();
    }
  } catch { /* keep cached batches offline */ }
}

function init(options) {
  ctx = options;
  loadLocalBatches();
  $("bom-finished").addEventListener("change", renderBomList);
  $("btn-bom-add").addEventListener("click", addBomIngredient);
  $("btn-bat-run").addEventListener("click", runProductionBatch);
  syncIndustryUi();
}

return {
  init,
  currentTier,
  isSupplyTier,
  syncIndustryUi,
  renderPanel,
  refreshBatches,
};
})();

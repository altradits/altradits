/* Ndalashi Phase 2: Suppliers Directory, Automated Low-Stock Restock,
   Supplier Email Notification & Ndalashi B2B Lightning Invoice Loop.
   DOM-only rendering, zero innerHTML, zero em-dashes, non-custodial. */
"use strict";
window.NdalashiRestock = (() => {
const $ = Till.$;
const kesFmt = Till.kesFmt;

let ctx = null;
let suppliers = [];
let outOrders = [];
let inOrders = [];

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

function cleanLnHandle(raw) {
  return String(raw || "").trim().toLowerCase().replace(/@altradits\.com$/i, "").replace(/[^a-z0-9._-]/g, "");
}

function loadSuppliers() {
  const saved = loadJson("nd.suppliers", []);
  suppliers = Array.isArray(saved) ? saved.filter((s) => s && s.id && s.name) : [];
}

function saveSuppliers() {
  saveJson("nd.suppliers", suppliers);
}

function loadOutOrders() {
  const saved = loadJson("nd.restockOut", []);
  outOrders = Array.isArray(saved) ? saved.slice(0, 100) : [];
}

function saveOutOrders() {
  saveJson("nd.restockOut", outOrders.slice(0, 100));
}

function getSuppliers() {
  return suppliers.slice();
}

function supplierById(id) {
  return suppliers.find((s) => s.id === id) || null;
}

function populateSupplierSelect(sel, selectedId, wrapEl) {
  if (!sel) return;
  if (wrapEl) wrapEl.hidden = suppliers.length === 0;
  sel.replaceChildren();
  const none = document.createElement("option");
  none.value = "";
  none.textContent = ctx ? ctx.t("noSupplierOpt") : "No supplier";
  sel.append(none);
  for (const s of suppliers) {
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = s.lnName ? `${s.name} (${s.lnName}@altradits.com)` : s.name;
    if (s.id === selectedId) opt.selected = true;
    sel.append(opt);
  }
}

async function ownerAuthHeadersAndMeta() {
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
    lnName: cleanLnHandle(localStorage.getItem("ye-spark-lnname") || shop.lightningAddress || ""),
  };
}

function hasOpenPoForItem(itemId, itemName) {
  return outOrders.some((po) =>
    po && ["requested", "invoiced", "paid", "dispatched"].includes(po.status)
    && ((itemId && po.itemId === itemId) || (!itemId && po.itemName.toLowerCase() === String(itemName || "").toLowerCase()))
  );
}

async function sendRestockOrder(item, supplier, qtyOverride) {
  if (!item || !supplier) return null;
  const qty = Math.max(1, Math.floor(Number(qtyOverride || item.reorderQty || 10) || 10));
  const meta = await ownerAuthHeadersAndMeta();
  const shop = ctx.getShop();
  const res = await ctx.postApi("restock/request", {
    tillId: meta.tillId,
    branchId: meta.branchId,
    sparkAddress: meta.sparkAddress,
    buyerShopName: shop.name || "Ndalashi Shop",
    buyerTown: shop.town || "",
    itemId: item.id || "",
    itemName: item.name,
    currentStock: item.stock,
    reorderAt: window.StockBook && window.StockBook.reorderLimit ? window.StockBook.reorderLimit(item) : 2,
    qty,
    supplierName: supplier.name,
    supplierEmail: supplier.email || "",
    supplierLnName: supplier.lnName || "",
  }, meta.headers);
  if (res && res.order) {
    outOrders = [res.order, ...outOrders.filter((x) => x.id !== res.order.id)].slice(0, 100);
    saveOutOrders();
    if (window.NdalashiTeam) {
      window.NdalashiTeam.reportEvent({
        kind: "restock",
        itemName: item.name,
        stock: item.stock,
        note: `${ctx.t("restockSentNote")}: ${qty} x ${item.name} -> ${supplier.name}`,
      });
    }
    renderPanel();
    return res.order;
  }
  return null;
}

async function checkAutoRestock(item) {
  if (!item || !item.supplierId) return null;
  const sup = supplierById(item.supplierId);
  if (!sup || !sup.autoNotify) return null;
  if (hasOpenPoForItem(item.id, item.name)) return null;
  try {
    return await sendRestockOrder(item, sup, item.reorderQty || 10);
  } catch {
    return null;
  }
}

async function refreshOrders() {
  try {
    const meta = await ownerAuthHeadersAndMeta();
    if (meta.headers["X-Ndalashi-Auth"] || meta.branchId) {
      const qs = new URLSearchParams({ role: "buyer" });
      if (meta.tillId) qs.set("tillId", meta.tillId);
      if (meta.sparkAddress) qs.set("sparkAddress", meta.sparkAddress);
      if (meta.branchId) qs.set("branchId", meta.branchId);
      const resOut = await ctx.apiFetch(`restock/list?${qs.toString()}`, { headers: meta.headers });
      if (resOut && Array.isArray(resOut.orders)) {
        outOrders = resOut.orders;
        saveOutOrders();
      }
    }
    if (meta.headers["X-Ndalashi-Auth"] && meta.lnName) {
      const qsIn = new URLSearchParams({ role: "supplier", lnName: meta.lnName });
      if (meta.tillId) qsIn.set("tillId", meta.tillId);
      if (meta.sparkAddress) qsIn.set("sparkAddress", meta.sparkAddress);
      const resIn = await ctx.apiFetch(`restock/list?${qsIn.toString()}`, { headers: meta.headers });
      if (resIn && Array.isArray(resIn.orders)) {
        inOrders = resIn.orders;
      }
    }
  } catch { /* keep cached orders offline */ }
  renderPanel();
}

function poStatusMeta(status) {
  const t = ctx.t;
  if (status === "invoiced") return { label: t("poInvoiced"), cls: "order-pill new" };
  if (status === "paid") return { label: t("poPaid"), cls: "order-pill ok" };
  if (status === "dispatched") return { label: t("poDispatched"), cls: "order-pill new" };
  if (status === "delivered") return { label: t("poDelivered"), cls: "order-pill ok" };
  if (status === "declined") return { label: t("poDeclined"), cls: "order-pill bad" };
  return { label: t("poRequested"), cls: "order-pill" };
}

function renderSuppliers() {
  const list = $("sup-list");
  const t = ctx.t;
  list.replaceChildren();
  if (!suppliers.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noSuppliersYet");
    list.append(p);
    return;
  }
  for (const s of suppliers) {
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.supId = s.id;
    const top = document.createElement("div");
    top.className = "order-top";
    const nm = document.createElement("span");
    nm.textContent = s.name;
    const badge = document.createElement("span");
    badge.className = s.autoNotify ? "order-pill ok" : "order-pill";
    badge.textContent = s.autoNotify ? t("autoRestockBadge") : t("manualBadge");
    top.append(nm, badge);

    const meta = document.createElement("div");
    meta.className = "order-meta";
    meta.textContent = [s.email, s.lnName ? `${s.lnName}@altradits.com` : ""].filter(Boolean).join(" · ");

    const btns = document.createElement("div");
    btns.className = "order-btns";
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "nd-btn ghost rm sm";
    rm.textContent = t("removeItem");
    rm.addEventListener("click", () => {
      suppliers = suppliers.filter((x) => x.id !== s.id);
      saveSuppliers();
      renderSuppliers();
      ctx.onSuppliersChanged();
    });
    btns.append(rm);
    card.append(top, meta, btns);
    list.append(card);
  }
}

function renderOutgoing() {
  const list = $("po-out-list");
  const t = ctx.t;
  list.replaceChildren();
  if (!outOrders.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noRestockOut");
    list.append(p);
    return;
  }
  for (const po of outOrders) {
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.poOut = po.id;
    const top = document.createElement("div");
    top.className = "order-top";
    const title = document.createElement("span");
    title.textContent = `${po.qty} x ${po.itemName}`;
    const st = poStatusMeta(po.status);
    const pill = document.createElement("span");
    pill.className = st.cls;
    pill.textContent = st.label;
    top.append(title, pill);

    const meta = document.createElement("div");
    meta.className = "order-meta";
    const parts = [po.supplierName];
    if (po.totalKes > 0) parts.push(`${kesFmt(po.totalKes)}${po.sats ? ` (${Number(po.sats).toLocaleString("en-US")} ${t("satsUnit")})` : ""}`);
    if (po.routeZone) parts.push(po.routeZone);
    if (po.batchNo) parts.push(po.batchNo);
    if (po.emailed) parts.push(t("emailedTag"));
    if (po.receiptNo) parts.push(po.receiptNo);
    meta.textContent = parts.join(" · ");

    card.append(top, meta);
    const btns = document.createElement("div");
    btns.className = "order-btns";
    if (po.status === "invoiced" && po.invoicePr) {
      const payBtn = document.createElement("button");
      payBtn.type = "button";
      payBtn.className = "nd-btn";
      payBtn.dataset.poPay = po.id;
      payBtn.textContent = `${t("payInvoiceBtn")} · ${kesFmt(po.totalKes)}`;
      payBtn.addEventListener("click", () => {
        if (window.NdalashiWallet) window.NdalashiWallet.open("send", po.invoicePr);
      });
      btns.append(payBtn);
    } else if (po.status === "paid" || po.status === "dispatched") {
      const delivBtn = document.createElement("button");
      delivBtn.type = "button";
      delivBtn.className = "nd-btn";
      delivBtn.dataset.poDeliver = po.id;
      delivBtn.textContent = `${t("receiveDeliveryBtn")} (+${po.qty})`;
      delivBtn.addEventListener("click", async () => {
        $("restock-err").hidden = true;
        delivBtn.disabled = true;
        try {
          const metaAuth = await ownerAuthHeadersAndMeta();
          const res = await ctx.postApi(`restock/${encodeURIComponent(po.id)}/deliver`, {
            tillId: metaAuth.tillId,
            branchId: metaAuth.branchId,
            sparkAddress: metaAuth.sparkAddress,
          }, metaAuth.headers);
          if (res && res.order) {
            outOrders = outOrders.map((x) => (x.id === po.id ? res.order : x));
            saveOutOrders();
            ctx.applyDeliveryStock(po.itemId, po.itemName, po.qty);
            $("restock-ok").textContent = `${t("deliveryAddedOk")}: +${po.qty} ${po.itemName}`;
            $("restock-ok").hidden = false;
            renderPanel();
          }
        } catch (e) {
          $("restock-err").textContent = e && e.message ? e.message : t("tryAgain");
          $("restock-err").hidden = false;
          delivBtn.disabled = false;
        }
      });
      btns.append(delivBtn);
    }
    if (btns.childNodes.length) card.append(btns);
    list.append(card);
  }
}

function renderIncoming() {
  const list = $("po-in-list");
  const t = ctx.t;
  list.replaceChildren();
  if (!inOrders.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noRestockIn");
    list.append(p);
    return;
  }
  for (const po of inOrders) {
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.poIn = po.id;
    const top = document.createElement("div");
    top.className = "order-top";
    const title = document.createElement("span");
    title.textContent = `${po.buyerShopName} · ${po.qty} x ${po.itemName}`;
    const st = poStatusMeta(po.status);
    const pill = document.createElement("span");
    pill.className = st.cls;
    pill.textContent = st.label;
    top.append(title, pill);

    const meta = document.createElement("div");
    meta.className = "order-meta";
    const parts = [po.buyerTown, po.routeZone, po.batchNo, po.receiptNo];
    if (po.totalKes > 0) parts.push(`${kesFmt(po.totalKes)} (${Number(po.sats || 0).toLocaleString("en-US")} ${t("satsUnit")})`);
    meta.textContent = parts.filter(Boolean).join(" · ");
    card.append(top, meta);

    const localItems = typeof ctx.getItems === "function" ? ctx.getItems() : [];
    const quote = window.StockBook && typeof window.StockBook.quoteB2bOrder === "function"
      ? window.StockBook.quoteB2bOrder(localItems, po.itemId || po.itemName, po.qty)
      : null;

    if (po.status === "requested") {
      if (quote) {
        const hint = document.createElement("div");
        hint.className = quote.belowMoq ? "order-meta" : "nd-sub";
        const hParts = [
          quote.tier ? `${quote.tier.minQty}+ ${t("tierTag")} · ${kesFmt(quote.unitPrice)}/u` : `${kesFmt(quote.unitPrice)}/u`,
        ];
        if (quote.belowMoq) hParts.push(`${t("belowMoqWarn")} (${quote.moq})`);
        hint.textContent = hParts.join(" · ");
        card.append(hint);
      }
      const row = document.createElement("div");
      row.className = "rider-row";
      const amtIn = document.createElement("input");
      amtIn.setAttribute("inputmode", "numeric");
      amtIn.setAttribute("autocomplete", "off");
      amtIn.placeholder = t("invoiceTotalPh");
      amtIn.dataset.poQuote = po.id;
      if (quote && quote.totalKes > 0) amtIn.value = String(quote.totalKes);
      const acceptBtn = document.createElement("button");
      acceptBtn.type = "button";
      acceptBtn.className = "nd-btn sm";
      acceptBtn.dataset.poAccept = po.id;
      acceptBtn.textContent = t("acceptInvoiceBtn");
      acceptBtn.addEventListener("click", async () => {
        $("restock-err").hidden = true;
        const totalKes = Math.round(Number(String(amtIn.value || "").replace(/[^0-9.]/g, "")) || 0);
        if (!(totalKes > 0)) {
          $("restock-err").textContent = t("badAmount");
          $("restock-err").hidden = false;
          return;
        }
        acceptBtn.disabled = true;
        try {
          const metaAuth = await ownerAuthHeadersAndMeta();
          const res = await ctx.postApi(`restock/${encodeURIComponent(po.id)}/accept`, {
            tillId: metaAuth.tillId,
            sparkAddress: metaAuth.sparkAddress,
            supplierLnName: metaAuth.lnName || po.supplierLnName,
            totalKes,
          }, metaAuth.headers);
          if (res && res.order) {
            inOrders = inOrders.map((x) => (x.id === po.id ? res.order : x));
            $("restock-ok").textContent = `${t("invoiceSentOk")} · ${kesFmt(res.order.totalKes)}`;
            $("restock-ok").hidden = false;
            renderPanel();
          }
        } catch (e) {
          $("restock-err").textContent = e && e.message ? e.message : t("tryAgain");
          $("restock-err").hidden = false;
          acceptBtn.disabled = false;
        }
      });
      row.append(amtIn, acceptBtn);
      card.append(row);
    } else if (po.status === "paid") {
      const tier = window.NdalashiSupply ? window.NdalashiSupply.currentTier() : "";
      const row = document.createElement("div");
      row.className = "rider-row";
      const refIn = document.createElement("input");
      refIn.setAttribute("autocomplete", "off");
      refIn.maxLength = 40;
      refIn.dataset.poRef = po.id;
      if (tier === "manufacturer") {
        refIn.placeholder = t("batchNoLabel");
        if (quote && quote.item && quote.item.batchNo) refIn.value = quote.item.batchNo;
      } else {
        refIn.placeholder = t("routeZoneLabel");
        refIn.value = po.routeZone || (quote && quote.item && quote.item.route) || po.buyerTown || "";
      }
      const dispBtn = document.createElement("button");
      dispBtn.type = "button";
      dispBtn.className = "nd-btn sm";
      dispBtn.dataset.poDispatch = po.id;
      dispBtn.textContent = t("dispatchPoBtn");
      dispBtn.addEventListener("click", async () => {
        $("restock-err").hidden = true;
        $("restock-ok").hidden = true;
        dispBtn.disabled = true;
        try {
          const metaAuth = await ownerAuthHeadersAndMeta();
          const refVal = refIn.value.trim();
          const payload = {
            tillId: metaAuth.tillId,
            sparkAddress: metaAuth.sparkAddress,
            supplierLnName: metaAuth.lnName || po.supplierLnName,
          };
          if (tier === "manufacturer") payload.batchNo = refVal;
          else payload.routeZone = refVal;
          const res = await ctx.postApi(`restock/${encodeURIComponent(po.id)}/dispatch`, payload, metaAuth.headers);
          if (res && res.order) {
            inOrders = inOrders.map((x) => (x.id === po.id ? res.order : x));
            let cascaded = false;
            if (typeof ctx.applyDispatchStock === "function") {
              const out = await ctx.applyDispatchStock(po.itemId, po.itemName, po.qty);
              cascaded = Boolean(out && out.cascaded);
            }
            $("restock-ok").textContent = cascaded
              ? `${t("dispatchedOk")}: ${po.qty} x ${po.itemName} · ${t("cascadeTriggeredNote")}`
              : `${t("dispatchedOk")}: ${po.qty} x ${po.itemName}`;
            $("restock-ok").hidden = false;
            renderPanel();
          }
        } catch (e) {
          $("restock-err").textContent = e && e.message ? e.message : t("tryAgain");
          $("restock-err").hidden = false;
          dispBtn.disabled = false;
        }
      });
      row.append(refIn, dispBtn);
      card.append(row);
    }
    list.append(card);
  }
}

function renderPanel() {
  renderSuppliers();
  renderOutgoing();
  renderIncoming();
  if (window.NdalashiSupply) window.NdalashiSupply.renderPanel();
}

function addSupplier() {
  $("restock-err").hidden = true;
  $("restock-ok").hidden = true;
  const name = $("sup-name").value.trim().slice(0, 60);
  const email = $("sup-email").value.trim().toLowerCase();
  const lnName = cleanLnHandle($("sup-ln").value);
  const autoNotify = $("sup-auto").checked;
  if (!name || (!email && !lnName)) {
    $("restock-err").textContent = ctx.t("needSupplierInfo");
    $("restock-err").hidden = false;
    return;
  }
  if (email && !/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    $("restock-err").textContent = ctx.t("badEmail");
    $("restock-err").hidden = false;
    return;
  }
  suppliers.push({
    id: `sup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    email,
    lnName,
    autoNotify,
  });
  saveSuppliers();
  $("sup-name").value = "";
  $("sup-email").value = "";
  $("sup-ln").value = "";
  $("sup-auto").checked = true;
  $("restock-ok").textContent = `${ctx.t("supplierSavedOk")}: ${name}`;
  $("restock-ok").hidden = false;
  renderSuppliers();
  ctx.onSuppliersChanged();
}

function init(options) {
  ctx = options;
  loadSuppliers();
  loadOutOrders();
  $("btn-sup-add").addEventListener("click", addSupplier);
}

return {
  init,
  getSuppliers,
  getIncomingOrders: () => inOrders.slice(),
  supplierById,
  populateSupplierSelect,
  sendRestockOrder,
  checkAutoRestock,
  refreshOrders,
  renderPanel,
};
})();

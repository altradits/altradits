/* Ndalashi Phase 3: Brand HQ, 1-Tap Multi-Branch Provisioning from Industry
   Templates, Franchise Royalty Lightning Invoices & Inter-Branch Transfers.
   DOM-only rendering, zero innerHTML, zero em-dashes, non-custodial. */
"use strict";
window.NdalashiBrand = (() => {
const $ = Till.$;
const kesFmt = Till.kesFmt;

let ctx = null;
let brand = null;
let branchStats = [];
let transfers = [];
let royalties = [];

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

function getBrand() {
  if (!brand) {
    const saved = loadJson("nd.brandHq", null);
    const ops = window.NdalashiTeam ? window.NdalashiTeam.getConfig() : {};
    brand = {
      brandId: saved?.brandId || ops.brandId || `br_${Date.now().toString(36)}`,
      brandName: saved?.brandName || "",
      industry: saved?.industry || ops.industry || "retail",
      hqLnName: saved?.hqLnName || "",
      royaltyBps: Number(saved?.royaltyBps) || 0,
      allowPriceOverride: saved?.allowPriceOverride !== false,
      masterCatalog: Array.isArray(saved?.masterCatalog) ? saved.masterCatalog : [],
      branches: Array.isArray(saved?.branches) ? saved.branches : [],
    };
    saveJson("nd.brandHq", brand);
  }
  return brand;
}

function saveBrandLocal() {
  saveJson("nd.brandHq", getBrand());
}

function loadLocalLists() {
  const tr = loadJson("nd.brandTransfers", []);
  transfers = Array.isArray(tr) ? tr.slice(0, 100) : [];
  const roy = loadJson("nd.brandRoyalties", []);
  royalties = Array.isArray(roy) ? roy.slice(0, 50) : [];
}

function isPriceLocked() {
  const br = getBrand();
  if (br.allowPriceOverride !== false) return false;
  const isEmp = window.NdalashiTeam && Boolean(window.NdalashiTeam.getActiveStaff());
  return Boolean(ctx && (ctx.isStaffMode() || isEmp));
}

async function ownerAuthMeta() {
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
    sparkAddress,
    hqLnName: cleanLnHandle(localStorage.getItem("ye-spark-lnname") || shop.lightningAddress || getBrand().hqLnName || ""),
  };
}

async function syncBrandToServer() {
  try {
    const meta = await ownerAuthMeta();
    if (!meta.headers["X-Ndalashi-Auth"]) return;
    const br = getBrand();
    const res = await ctx.postApi("brand/save", {
      tillId: meta.tillId,
      sparkAddress: meta.sparkAddress,
      brandName: br.brandName || ctx.getShop().name || "",
      industry: br.industry,
      hqLnName: meta.hqLnName || br.hqLnName,
      royaltyBps: br.royaltyBps,
      allowPriceOverride: br.allowPriceOverride,
      masterCatalog: br.masterCatalog,
    }, meta.headers);
    if (res && res.brand) {
      brand = { ...getBrand(), ...res.brand, branches: res.brand.branches?.length ? res.brand.branches : getBrand().branches };
      saveBrandLocal();
    }
  } catch { /* offline-first local save */ }
}

async function refreshSummary() {
  try {
    const meta = await ownerAuthMeta();
    if (!meta.headers["X-Ndalashi-Auth"]) { renderPanel(); return; }
    const qs = new URLSearchParams();
    if (meta.tillId) qs.set("tillId", meta.tillId);
    if (meta.sparkAddress) qs.set("sparkAddress", meta.sparkAddress);
    const res = await ctx.apiFetch(`brand/summary?${qs.toString()}`, { headers: meta.headers });
    if (res && res.brand) {
      const localBranches = getBrand().branches;
      brand = {
        ...getBrand(),
        ...res.brand,
        branches: Array.isArray(res.brand.branches) && res.brand.branches.length ? res.brand.branches : localBranches,
      };
      saveBrandLocal();
    }
    if (res && Array.isArray(res.branchStats)) branchStats = res.branchStats;
    if (res && Array.isArray(res.transfers)) {
      transfers = res.transfers;
      saveJson("nd.brandTransfers", transfers);
    }
    if (res && Array.isArray(res.royalties)) {
      royalties = res.royalties;
      saveJson("nd.brandRoyalties", royalties);
    }
  } catch { /* keep cached data offline */ }
  renderPanel();
}

function populateNewBranchIndustry() {
  const sel = $("br-new-industry");
  if (!sel || !window.NdalashiTemplates) return;
  const cur = sel.value || getBrand().industry || "retail";
  const isSw = ctx && ctx.getLang() === "sw";
  sel.replaceChildren();
  for (const tpl of window.NdalashiTemplates.TEMPLATES) {
    const opt = document.createElement("option");
    opt.value = tpl.id;
    opt.textContent = isSw ? tpl.sw : tpl.en;
    if (tpl.id === cur) opt.selected = true;
    sel.append(opt);
  }
}

function populateTransferSelects() {
  const br = getBrand();
  const box = $("tr-box");
  const fromSel = $("tr-from");
  const toSel = $("tr-to");
  if (!box || !fromSel || !toSel) return;
  box.hidden = br.branches.length < 2;
  if (br.branches.length < 2) return;
  const prevFrom = fromSel.value;
  const prevTo = toSel.value;
  fromSel.replaceChildren();
  toSel.replaceChildren();
  br.branches.forEach((b, idx) => {
    const o1 = document.createElement("option");
    o1.value = b.branchId; o1.textContent = b.name;
    if (prevFrom ? b.branchId === prevFrom : idx === 0) o1.selected = true;
    fromSel.append(o1);
    const o2 = document.createElement("option");
    o2.value = b.branchId; o2.textContent = b.name;
    if (prevTo ? b.branchId === prevTo : idx === 1) o2.selected = true;
    toSel.append(o2);
  });
}

function tplName(id) {
  if (!window.NdalashiTemplates) return id;
  const tpl = window.NdalashiTemplates.templateById(id);
  return ctx && ctx.getLang() === "sw" ? tpl.sw : tpl.en;
}

function renderBranches() {
  const list = $("br-list");
  const t = ctx.t;
  const br = getBrand();
  const activeBranchId = window.NdalashiTeam ? window.NdalashiTeam.getConfig().branchId : "";
  list.replaceChildren();
  if (!br.branches.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noBranchesYet");
    list.append(p);
    return;
  }
  const statById = new Map(branchStats.map((s) => [s.branchId, s]));
  for (const b of br.branches) {
    const st = statById.get(b.branchId) || { todayKes: 0, todayCount: 0, royaltyDueKes: 0 };
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.branchCard = b.branchId;

    const top = document.createElement("div");
    top.className = "order-top";
    const nm = document.createElement("span");
    nm.textContent = b.town ? `${b.name} (${b.town})` : b.name;
    const pill = document.createElement("span");
    pill.className = b.ownership === "franchisee" ? "order-pill new" : "order-pill ok";
    pill.textContent = b.ownership === "franchisee"
      ? `${t("franchiseeBadge")} ${(b.royaltyBps / 100).toFixed(1)}%`
      : t("companyBadge");
    top.append(nm, pill);

    const meta = document.createElement("div");
    meta.className = "order-meta";
    const parts = [tplName(b.industry), `${t("todayLabel")}: ${kesFmt(st.todayKes)}`];
    if (b.branchId === activeBranchId) parts.push(t("activeBranchTag"));
    meta.textContent = parts.join(" · ");
    card.append(top, meta);

    const btns = document.createElement("div");
    btns.className = "order-btns";
    if (b.branchId !== activeBranchId) {
      const swBtn = document.createElement("button");
      swBtn.type = "button";
      swBtn.className = "nd-btn ghost sm";
      swBtn.dataset.branchSwitch = b.branchId;
      swBtn.textContent = t("switchBranchBtn");
      swBtn.addEventListener("click", () => {
        if (window.NdalashiTeam) {
          const ops = window.NdalashiTeam.getConfig();
          ops.branchId = b.branchId;
          ops.branchName = b.name;
          ops.industry = b.industry;
          try { localStorage.setItem("nd.opsConfig", JSON.stringify(ops)); } catch {}
        }
        ctx.onBranchSwitched(b, br.masterCatalog);
        $("brand-ok").textContent = `${t("branchActiveOk")}: ${b.name}`;
        $("brand-ok").hidden = false;
        renderPanel();
      });
      btns.append(swBtn);
    }
    if (b.ownership === "franchisee" && b.royaltyBps > 0) {
      const royBtn = document.createElement("button");
      royBtn.type = "button";
      royBtn.className = "nd-btn sm";
      royBtn.dataset.branchRoyalty = b.branchId;
      const due = st.royaltyDueKes > 0 ? st.royaltyDueKes : Math.max(10, Math.round((1000 * b.royaltyBps) / 10000));
      royBtn.textContent = `${t("invoiceRoyaltyBtn")} · ${kesFmt(due)}`;
      royBtn.addEventListener("click", async () => {
        $("brand-err").hidden = true;
        royBtn.disabled = true;
        try {
          const metaAuth = await ownerAuthMeta();
          const res = await ctx.postApi("brand/royalty-invoice", {
            tillId: metaAuth.tillId,
            sparkAddress: metaAuth.sparkAddress,
            hqLnName: metaAuth.hqLnName || br.hqLnName,
            branchId: b.branchId,
            grossKes: st.todayKes || 1000,
            royaltyBps: b.royaltyBps,
            royaltyKes: due,
          }, metaAuth.headers);
          if (res && res.royalty) {
            royalties = [res.royalty, ...royalties.filter((x) => x.id !== res.royalty.id)].slice(0, 50);
            saveJson("nd.brandRoyalties", royalties);
            $("brand-ok").textContent = `${t("royaltyInvoicedOk")}: ${kesFmt(res.royalty.royaltyKes)} (${Number(res.royalty.sats || 0).toLocaleString("en-US")} ${t("satsUnit")})`;
            $("brand-ok").hidden = false;
            renderPanel();
          }
        } catch (e) {
          $("brand-err").textContent = e && e.message ? e.message : t("tryAgain");
          $("brand-err").hidden = false;
        } finally {
          royBtn.disabled = false;
        }
      });
      btns.append(royBtn);
    }
    if (btns.childNodes.length) card.append(btns);
    list.append(card);
  }
}

function renderRoyalties() {
  const wrap = $("roy-wrap");
  const list = $("roy-list");
  const t = ctx.t;
  list.replaceChildren();
  wrap.hidden = royalties.length === 0;
  for (const r of royalties.slice(0, 10)) {
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.royCard = r.id;
    const top = document.createElement("div");
    top.className = "order-top";
    const nm = document.createElement("span");
    nm.textContent = `${r.branchName} · ${kesFmt(r.royaltyKes)}`;
    const pill = document.createElement("span");
    pill.className = r.status === "paid" ? "order-pill ok" : "order-pill new";
    pill.textContent = r.status === "paid" ? t("poPaid") : t("poInvoiced");
    top.append(nm, pill);
    const meta = document.createElement("div");
    meta.className = "order-meta";
    meta.textContent = `${(r.royaltyBps / 100).toFixed(1)}% · ${Number(r.sats || 0).toLocaleString("en-US")} ${t("satsUnit")} -> ${r.hqAddress || ""}`;
    card.append(top, meta);
    if (r.status === "invoiced" && r.invoicePr) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nd-btn sm";
      btn.dataset.royPay = r.id;
      btn.textContent = `${t("payRoyaltyBtn")} · ${kesFmt(r.royaltyKes)}`;
      btn.addEventListener("click", () => {
        if (window.NdalashiWallet) window.NdalashiWallet.open("send", r.invoicePr);
      });
      card.append(btn);
    }
    list.append(card);
  }
}

function renderTransfers() {
  const list = $("tr-list");
  const t = ctx.t;
  list.replaceChildren();
  if (!transfers.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noTransfersYet");
    list.append(p);
    return;
  }
  for (const tr of transfers.slice(0, 15)) {
    const row = document.createElement("div");
    row.className = "sale-row";
    row.dataset.trRow = tr.id;
    const top = document.createElement("div");
    top.className = "sale-row-top";
    const title = document.createElement("span");
    title.textContent = `${tr.qty} x ${tr.itemName}`;
    const route = document.createElement("span");
    route.className = "sale-row-sub";
    route.textContent = `${tr.fromBranchName} -> ${tr.toBranchName}`;
    top.append(title, route);
    row.append(top);
    list.append(row);
  }
}

function renderPanel() {
  const br = getBrand();
  $("brand-name").value = br.brandName || ctx.getShop().name || "";
  $("brand-royalty").value = br.royaltyBps ? String(br.royaltyBps / 100) : "";
  $("brand-price-lock").checked = br.allowPriceOverride !== false;
  $("brand-cat-meta").textContent = `${ctx.t("masterCatCount")}: ${br.masterCatalog.length}`;
  populateNewBranchIndustry();
  renderBranches();
  renderRoyalties();
  populateTransferSelects();
  renderTransfers();
}

async function saveBrandForm() {
  $("brand-err").hidden = true;
  $("brand-ok").hidden = true;
  const br = getBrand();
  br.brandName = $("brand-name").value.trim().slice(0, 60);
  const pct = Math.max(0, Math.min(50, Number(String($("brand-royalty").value || "").replace(/[^0-9.]/g, "")) || 0));
  br.royaltyBps = Math.round(pct * 100);
  br.allowPriceOverride = $("brand-price-lock").checked;
  br.hqLnName = cleanLnHandle(localStorage.getItem("ye-spark-lnname") || ctx.getShop().lightningAddress || br.hqLnName);
  saveBrandLocal();
  await syncBrandToServer();
  $("brand-ok").textContent = ctx.t("brandSavedOk");
  $("brand-ok").hidden = false;
  renderPanel();
}

async function syncShelfAsMaster() {
  $("brand-err").hidden = true;
  $("brand-ok").hidden = true;
  const br = getBrand();
  const shelf = ctx.getItems();
  br.masterCatalog = shelf.map((it) => ({
    id: it.id,
    name: it.name,
    price: it.price,
    code: it.code || "",
    reorderAt: it.reorderAt,
    reorderQty: it.reorderQty,
  }));
  saveBrandLocal();
  await syncBrandToServer();
  $("brand-ok").textContent = `${ctx.t("masterCatSynced")}: ${br.masterCatalog.length}`;
  $("brand-ok").hidden = false;
  renderPanel();
}

async function createBranch() {
  $("brand-err").hidden = true;
  $("brand-ok").hidden = true;
  const name = $("br-new-name").value.trim().slice(0, 60);
  const town = $("br-new-town").value.trim().slice(0, 60);
  const industry = $("br-new-industry").value || getBrand().industry || "retail";
  const ownership = $("br-new-ownership").value === "franchisee" ? "franchisee" : "company";
  if (!name) {
    $("brand-err").textContent = ctx.t("needBranchName");
    $("brand-err").hidden = false;
    return;
  }
  const br = getBrand();
  let created = null;
  try {
    const meta = await ownerAuthMeta();
    if (meta.headers["X-Ndalashi-Auth"]) {
      const res = await ctx.postApi("brand/branch", {
        tillId: meta.tillId,
        sparkAddress: meta.sparkAddress,
        name,
        town,
        industry,
        ownership,
        royaltyBps: ownership === "franchisee" ? br.royaltyBps : 0,
        allowPriceOverride: br.allowPriceOverride,
      }, meta.headers);
      if (res && res.branch) created = res.branch;
      if (res && res.brand) {
        brand = { ...br, ...res.brand };
        saveBrandLocal();
      }
    }
  } catch { /* offline fallback below */ }
  if (!created) {
    const tplBranch = window.NdalashiTemplates
      ? window.NdalashiTemplates.createBranchFromTemplate({ brandId: br.brandId, brandName: br.brandName, branchName: name, industry, ownership, royaltyBps: ownership === "franchisee" ? br.royaltyBps : 0, allowPriceOverride: br.allowPriceOverride })
      : { branchId: `loc_${Date.now().toString(36)}`, industry, ownership, royaltyBps: 0, allowPriceOverride: true };
    created = {
      branchId: tplBranch.branchId,
      name,
      town,
      industry: tplBranch.industry,
      ownership: tplBranch.ownership,
      royaltyBps: tplBranch.royaltyBps,
      allowPriceOverride: tplBranch.allowPriceOverride,
      active: true,
      createdAt: new Date().toISOString(),
    };
    br.branches.push(created);
    saveBrandLocal();
  }
  $("br-new-name").value = "";
  $("br-new-town").value = "";
  $("brand-ok").textContent = `${ctx.t("branchCreatedOk")}: ${created.name} (${tplName(created.industry)})`;
  $("brand-ok").hidden = false;
  renderPanel();
}

async function sendTransfer() {
  $("brand-err").hidden = true;
  $("brand-ok").hidden = true;
  const fromBranchId = $("tr-from").value;
  const toBranchId = $("tr-to").value;
  const itemName = $("tr-item").value.trim().slice(0, 60);
  const qty = Math.max(0, Math.floor(Number(String($("tr-qty").value || "").replace(/[^0-9]/g, "")) || 0));
  if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) {
    $("brand-err").textContent = ctx.t("badTransferBranches");
    $("brand-err").hidden = false;
    return;
  }
  if (!itemName || !(qty > 0)) {
    $("brand-err").textContent = ctx.t("badTransferItem");
    $("brand-err").hidden = false;
    return;
  }
  const br = getBrand();
  const nameOf = (id) => (br.branches.find((b) => b.branchId === id) || {}).name || id;
  let rec = null;
  try {
    const meta = await ownerAuthMeta();
    if (meta.headers["X-Ndalashi-Auth"]) {
      const res = await ctx.postApi("brand/transfer", {
        tillId: meta.tillId,
        sparkAddress: meta.sparkAddress,
        fromBranchId,
        toBranchId,
        itemName,
        qty,
      }, meta.headers);
      if (res && res.transfer) rec = res.transfer;
      if (res && Array.isArray(res.transfers)) transfers = res.transfers;
    }
  } catch { /* offline fallback below */ }
  if (!rec) {
    rec = {
      id: `tr_${Date.now().toString(36)}`,
      fromBranchId,
      fromBranchName: nameOf(fromBranchId),
      toBranchId,
      toBranchName: nameOf(toBranchId),
      itemName,
      qty,
      at: new Date().toISOString(),
    };
    transfers = [rec, ...transfers].slice(0, 100);
  }
  saveJson("nd.brandTransfers", transfers);
  const activeBid = window.NdalashiTeam ? window.NdalashiTeam.getConfig().branchId : "";
  if (activeBid === fromBranchId) ctx.applyTransferDelta(itemName, -qty);
  else if (activeBid === toBranchId) ctx.applyTransferDelta(itemName, qty);
  $("tr-item").value = "";
  $("tr-qty").value = "";
  $("brand-ok").textContent = `${ctx.t("transferOk")}: ${qty} x ${itemName}`;
  $("brand-ok").hidden = false;
  renderPanel();
}

function init(options) {
  ctx = options;
  getBrand();
  loadLocalLists();
  $("btn-brand-save").addEventListener("click", saveBrandForm);
  $("btn-brand-sync-cat").addEventListener("click", syncShelfAsMaster);
  $("btn-br-create").addEventListener("click", createBranch);
  $("btn-tr-send").addEventListener("click", sendTransfer);
}

return {
  init,
  getBrand,
  isPriceLocked,
  refreshSummary,
  renderPanel,
};
})();

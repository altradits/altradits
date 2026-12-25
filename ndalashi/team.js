/* Ndalashi Team, Role Permissions, Staff PIN Switcher & Owner Dashboard.
   Isolated from the receive-only counter POS (ndalashi/app.js) and Seller
   Wallet (ndalashi/wallet.js). DOM-only rendering, PBKDF2 + AES-GCM sealed
   staff badges (zero plaintext PINs stored), zero secrets in Staff mode. */
"use strict";
window.NdalashiTeam = (() => {
const $ = Till.$;
const kesFmt = Till.kesFmt;

let ctx = null;
let opsConfig = null;
let localEvents = [];
let remoteEvents = [];
let activeStaff = null; // null = owner / sole proprietor
let dashTab = "overview"; // overview | team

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

const STAFF_PBKDF2_ITERS = 100000;

function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const clean = String(hex || "").trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function randomHex(bytes) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bytesToHex(arr);
}

async function deriveBadgeKey(code, saltBytes, usage) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(code).trim()), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: saltBytes, iterations: STAFF_PBKDF2_ITERS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [usage]
  );
}

async function sealStaffBadge(code, empId) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBadgeKey(code, salt, "encrypt");
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(`nd-emp-ok:${empId}`));
  return { s: bytesToHex(salt), i: bytesToHex(iv), c: bytesToHex(new Uint8Array(ct)) };
}

async function openStaffBadge(code, empId, badge) {
  if (!badge || !badge.s || !badge.i || !badge.c) return false;
  try {
    const key = await deriveBadgeKey(code, hexToBytes(badge.s), "decrypt");
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: hexToBytes(badge.i) }, key, hexToBytes(badge.c));
    return new TextDecoder().decode(pt) === `nd-emp-ok:${empId}`;
  } catch {
    return false;
  }
}

function publicStaffView(emp) {
  if (!emp) return null;
  return {
    id: String(emp.id || ""),
    name: String(emp.name || ""),
    roleId: String(emp.roleId || ""),
    roleName: String(emp.roleName || "Staff"),
    rights: Array.isArray(emp.rights) ? emp.rights.slice() : [],
    paused: emp.paused === true,
  };
}

function getConfig() {
  if (!opsConfig) {
    const saved = loadJson("nd.opsConfig", null);
    const base = window.NdalashiTemplates
      ? window.NdalashiTemplates.createBranchFromTemplate({ industry: saved?.industry || "retail" })
      : { brandId: "br_local", branchId: "", brandName: "", branchName: "Main Branch", industry: "retail" };
    opsConfig = {
      brandId: saved?.brandId || base.brandId,
      branchId: saved?.branchId || `loc_${randomHex(12)}`,
      brandName: saved?.brandName || "",
      branchName: saved?.branchName || "Main Branch",
      industry: saved?.industry || "retail",
      roster: Array.isArray(saved?.roster) ? saved.roster : [],
    };
    saveJson("nd.opsConfig", opsConfig);
  }
  return opsConfig;
}

function saveConfig() {
  saveJson("nd.opsConfig", getConfig());
}

function loadLocalEvents() {
  const saved = loadJson("nd.opsEvents", []);
  localEvents = Array.isArray(saved) ? saved.slice(0, 200) : [];
}

function saveLocalEvents() {
  saveJson("nd.opsEvents", localEvents.slice(0, 200));
}

function getActiveStaff() {
  if (!activeStaff) return null;
  const fresh = getConfig().roster.find((e) => e.id === activeStaff.id);
  if (!fresh || fresh.paused) {
    activeStaff = null;
    try { sessionStorage.removeItem("nd.activeStaffId"); } catch {}
    return null;
  }
  activeStaff = publicStaffView(fresh);
  return activeStaff;
}

function setActiveStaff(emp) {
  const clean = publicStaffView(emp);
  activeStaff = clean;
  try {
    if (clean && clean.id) sessionStorage.setItem("nd.activeStaffId", clean.id);
    else sessionStorage.removeItem("nd.activeStaffId");
  } catch {}
}

function restoreSessionStaff() {
  try {
    const id = sessionStorage.getItem("nd.activeStaffId");
    if (!id) return;
    const found = getConfig().roster.find((e) => e.id === id && !e.paused);
    if (found) activeStaff = publicStaffView(found);
  } catch {}
}

function hasRoster() {
  return getConfig().roster.some((e) => !e.paused);
}

function mustPickStaff() {
  return ctx && ctx.isStaffMode() && hasRoster() && !getActiveStaff();
}

function hasRight(rightId) {
  const st = getActiveStaff();
  if (st) return window.NdalashiTemplates ? window.NdalashiTemplates.hasRight(st, rightId) : true;
  if (mustPickStaff()) return false;
  return true;
}

function actorMeta() {
  const st = getActiveStaff();
  if (st) return { staffId: st.id, staffName: st.name, roleName: st.roleName || "Staff" };
  return { staffId: "owner", staffName: ctx ? ctx.t("ownerLabel") : "Owner", roleName: ctx ? ctx.t("ownerLabel") : "Owner" };
}

function reportEvent(raw) {
  const cfg = getConfig();
  const actor = actorMeta();
  const ev = {
    id: String(raw.id || `ev_${Date.now().toString(36)}_${randomHex(3)}`),
    branchId: cfg.branchId,
    kind: raw.kind || "sale",
    staffId: raw.staffId || actor.staffId,
    staffName: raw.staffName || actor.staffName,
    roleName: raw.roleName || actor.roleName,
    kes: Math.max(0, Math.round(Number(raw.kes) || 0)),
    sats: Math.max(0, Math.floor(Number(raw.sats) || 0)),
    itemName: String(raw.itemName || "").slice(0, 60),
    stock: raw.stock === undefined ? null : Math.max(0, Math.floor(Number(raw.stock) || 0)),
    reorderAt: raw.reorderAt === undefined ? null : Math.max(0, Math.floor(Number(raw.reorderAt) || 0)),
    note: String(raw.note || "").slice(0, 120),
    at: raw.at || new Date().toISOString(),
  };
  localEvents.unshift(ev);
  localEvents = localEvents.slice(0, 200);
  saveLocalEvents();
  if (cfg.branchId && ctx && ctx.postApi) {
    ctx.postApi("ops/event", { branchId: cfg.branchId, event: ev }).catch(() => {});
  }
  return ev.id;
}

async function syncConfigToServer() {
  if (!ctx || ctx.isStaffMode()) return;
  try {
    const sp = await ctx.ensureWalletReadySilent();
    if (!sp) return;
    const shopKey = await ctx.getShopAuthKey(sp);
    const sparkAddress = typeof sp.sparkAddress === "function" ? await sp.sparkAddress() : "";
    const cfg = getConfig();
    const res = await ctx.postApi("ops/config", {
      tillId: ctx.getShop().tillId || "",
      sparkAddress,
      brandId: cfg.brandId,
      branchId: cfg.branchId,
      brandName: cfg.brandName || ctx.getShop().name || "",
      branchName: cfg.branchName || "Main Branch",
      industry: cfg.industry,
      roster: cfg.roster,
    }, { "X-Ndalashi-Auth": shopKey });
    if (res && res.config && res.config.branchId) {
      cfg.branchId = res.config.branchId;
      saveConfig();
    }
  } catch { /* non-blocking offline-first save */ }
}

async function refreshRosterFromServer() {
  const cfg = getConfig();
  if (!cfg.branchId || !ctx || !ctx.apiFetch) return;
  try {
    const res = await ctx.apiFetch(`ops/roster?branchId=${encodeURIComponent(cfg.branchId)}`);
    if (res && Array.isArray(res.roster)) {
      cfg.roster = res.roster;
      if (res.industry) cfg.industry = res.industry;
      if (res.branchName) cfg.branchName = res.branchName;
      saveConfig();
      getActiveStaff();
      ctx.onRoleChanged();
    }
  } catch { /* keep local roster when offline */ }
}

async function refreshDashboardRemote() {
  if (!ctx || ctx.isStaffMode()) return;
  try {
    const sp = await ctx.ensureWalletReadySilent();
    if (!sp) return;
    const shopKey = await ctx.getShopAuthKey(sp);
    const sparkAddress = typeof sp.sparkAddress === "function" ? await sp.sparkAddress() : "";
    const qs = ctx.getShop().tillId
      ? `tillId=${encodeURIComponent(ctx.getShop().tillId)}`
      : `sparkAddress=${encodeURIComponent(sparkAddress)}`;
    const res = await ctx.apiFetch(`ops/dashboard?${qs}`, {
      headers: { "X-Ndalashi-Auth": shopKey },
    });
    if (res && Array.isArray(res.events)) {
      remoteEvents = res.events;
      renderOverview();
    }
  } catch { /* offline fallback uses local data */ }
}

function setDashTab(tab) {
  dashTab = ["team", "restock", "branches"].includes(tab) ? tab : "overview";
  $("dash-panel-overview").hidden = dashTab !== "overview";
  $("dash-panel-restock").hidden = dashTab !== "restock";
  $("dash-panel-branches").hidden = dashTab !== "branches";
  $("dash-panel-team").hidden = dashTab !== "team";
  $("dash-tab-overview").classList.toggle("ghost", dashTab !== "overview");
  $("dash-tab-restock").classList.toggle("ghost", dashTab !== "restock");
  $("dash-tab-branches").classList.toggle("ghost", dashTab !== "branches");
  $("dash-tab-team").classList.toggle("ghost", dashTab !== "team");
}

function populateIndustrySelect() {
  const sel = $("dash-industry");
  if (!sel || !window.NdalashiTemplates) return;
  const cur = getConfig().industry;
  sel.replaceChildren();
  const isSw = ctx && ctx.getLang() === "sw";
  for (const tpl of window.NdalashiTemplates.TEMPLATES) {
    const opt = document.createElement("option");
    opt.value = tpl.id;
    opt.textContent = isSw ? tpl.sw : tpl.en;
    if (tpl.id === cur) opt.selected = true;
    sel.append(opt);
  }
}

function populateRoleSelect(industryId) {
  const sel = $("emp-role");
  if (!sel || !window.NdalashiTemplates) return;
  const roles = window.NdalashiTemplates.rolesForTemplate(industryId || getConfig().industry);
  const isSw = ctx && ctx.getLang() === "sw";
  sel.replaceChildren();
  for (const r of roles) {
    const opt = document.createElement("option");
    opt.value = r.id;
    opt.textContent = isSw ? r.sw : r.en;
    sel.append(opt);
  }
  const cust = document.createElement("option");
  cust.value = "custom";
  cust.textContent = ctx ? ctx.t("customRoleOpt") : "Custom role";
  sel.append(cust);
  applyRolePresetChecks();
}

function renderRightsCheckboxes() {
  const host = $("emp-rights");
  if (!host || !window.NdalashiTemplates) return;
  const isSw = ctx && ctx.getLang() === "sw";
  host.replaceChildren();
  for (const r of window.NdalashiTemplates.RIGHTS) {
    const lbl = document.createElement("label");
    lbl.className = "right-chk";
    const inp = document.createElement("input");
    inp.type = "checkbox";
    inp.value = r.id;
    inp.dataset.rightId = r.id;
    const span = document.createElement("span");
    span.textContent = isSw ? r.sw : r.en;
    lbl.append(inp, span);
    host.append(lbl);
  }
}

function applyRolePresetChecks() {
  const sel = $("emp-role");
  if (!sel || !window.NdalashiTemplates) return;
  const roles = window.NdalashiTemplates.rolesForTemplate($("dash-industry").value || getConfig().industry);
  const match = roles.find((r) => r.id === sel.value);
  if (!match) return;
  const set = new Set(match.rights);
  document.querySelectorAll('#emp-rights input[type="checkbox"]').forEach((box) => {
    box.checked = set.has(box.value);
  });
}

function selectedRights() {
  const out = [];
  document.querySelectorAll('#emp-rights input[type="checkbox"]').forEach((box) => {
    if (box.checked) out.push(box.value);
  });
  return window.NdalashiTemplates ? window.NdalashiTemplates.sanitizeRights(out) : out;
}

function renderTeamList() {
  const list = $("dash-team-list");
  const cfg = getConfig();
  const t = ctx.t;
  list.replaceChildren();
  if (!cfg.roster.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("soleOwnerNote");
    list.append(p);
    return;
  }
  const isSw = ctx.getLang() === "sw";
  const rightLabel = (id) => {
    const found = window.NdalashiTemplates && window.NdalashiTemplates.RIGHTS.find((r) => r.id === id);
    return found ? (isSw ? found.sw : found.en) : id;
  };
  for (const emp of cfg.roster) {
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.empId = emp.id;
    const top = document.createElement("div");
    top.className = "order-top";
    const title = document.createElement("span");
    title.textContent = `${emp.name} · ${emp.roleName}`;
    const pill = document.createElement("span");
    pill.className = emp.paused ? "order-pill bad" : "order-pill ok";
    pill.textContent = emp.paused ? t("pausedBadge") : t("activeBadge");
    top.append(title, pill);

    const meta = document.createElement("div");
    meta.className = "order-meta";
    meta.textContent = (emp.rights || []).map(rightLabel).join(" · ") || t("noRights");

    const btns = document.createElement("div");
    btns.className = "order-btns";
    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "nd-btn ghost sm";
    toggleBtn.dataset.empToggle = emp.id;
    toggleBtn.textContent = emp.paused ? t("resumeEmpBtn") : t("pauseEmpBtn");
    toggleBtn.addEventListener("click", () => {
      emp.paused = !emp.paused;
      saveConfig();
      getActiveStaff();
      renderTeamList();
      ctx.onRoleChanged();
      syncConfigToServer();
    });
    const rmBtn = document.createElement("button");
    rmBtn.type = "button";
    rmBtn.className = "nd-btn ghost rm sm";
    rmBtn.dataset.empRemove = emp.id;
    rmBtn.textContent = t("removeItem");
    rmBtn.addEventListener("click", () => {
      cfg.roster = cfg.roster.filter((x) => x.id !== emp.id);
      saveConfig();
      getActiveStaff();
      renderTeamList();
      ctx.onRoleChanged();
      syncConfigToServer();
    });
    btns.append(toggleBtn, rmBtn);
    card.append(top, meta, btns);
    list.append(card);
  }
}

function mergedEvents() {
  const seen = new Set();
  const all = [];
  for (const ev of [...remoteEvents, ...localEvents]) {
    if (!ev || !ev.id || seen.has(ev.id)) continue;
    seen.add(ev.id);
    all.push(ev);
  }
  all.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  return all;
}

function renderOverview() {
  const t = ctx.t;
  const sales = ctx.getSales();
  const items = ctx.getItems();
  const events = mergedEvents();
  const today = new Date().toISOString().slice(0, 10);

  // Merge today's local sales + remote-only sales events
  const seenSaleIds = new Set();
  let todayKes = 0;
  let todaySats = 0;
  let todayCount = 0;
  const empTotals = new Map();

  for (const s of sales) {
    if (!String(s.at || "").startsWith(today)) continue;
    const key = s.eventId || `${s.at}:${s.total}`;
    seenSaleIds.add(key);
    const k = Number(s.total) || 0;
    const sa = Number(s.sats) || 0;
    todayKes += k; todaySats += sa; todayCount += 1;
    const sid = s.staffId || "owner";
    const cur = empTotals.get(sid) || { name: s.staffName || t("ownerLabel"), role: s.roleName || t("ownerLabel"), kes: 0, sats: 0, count: 0 };
    cur.kes += k; cur.sats += sa; cur.count += 1;
    empTotals.set(sid, cur);
  }
  for (const ev of events) {
    if (ev.kind !== "sale" || !String(ev.at || "").startsWith(today)) continue;
    if (seenSaleIds.has(ev.id)) continue;
    seenSaleIds.add(ev.id);
    todayKes += ev.kes || 0; todaySats += ev.sats || 0; todayCount += 1;
    const sid = ev.staffId || "owner";
    const cur = empTotals.get(sid) || { name: ev.staffName || t("ownerLabel"), role: ev.roleName || t("ownerLabel"), kes: 0, sats: 0, count: 0 };
    cur.kes += ev.kes || 0; cur.sats += ev.sats || 0; cur.count += 1;
    empTotals.set(sid, cur);
  }

  $("dash-today-kes").textContent = kesFmt(todayKes);
  $("dash-today-meta").textContent = `${todayCount} · ${todaySats.toLocaleString("en-US")} ${t("satsUnit")}`;

  // Low-stock alarms from local StockBook
  const lowHost = $("dash-alarms-list");
  lowHost.replaceChildren();
  const lows = window.StockBook && typeof window.StockBook.lowItems === "function"
    ? window.StockBook.lowItems(items)
    : items.filter((it) => it.stock <= 2);
  if (!lows.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noLowAlarms");
    lowHost.append(p);
  } else {
    for (const it of lows) {
      const row = document.createElement("div");
      row.className = "sale-row";
      const top = document.createElement("div");
      top.className = "sale-row-top";
      const nm = document.createElement("span");
      nm.textContent = it.name;
      const badge = document.createElement("span");
      badge.className = it.stock <= 0 ? "order-pill bad" : "order-pill new";
      const lim = window.StockBook && window.StockBook.reorderLimit ? window.StockBook.reorderLimit(it) : 2;
      badge.textContent = it.stock <= 0 ? t("outStock") : `${t("stock")} ${it.stock} / ${lim}`;
      top.append(nm, badge);
      row.append(top);
      const linkedSup = it.supplierId && window.NdalashiRestock ? window.NdalashiRestock.supplierById(it.supplierId) : null;
      if (linkedSup) {
        const sub = document.createElement("div");
        sub.className = "sale-row-top";
        sub.style.marginTop = "4px";
        const supLbl = document.createElement("span");
        supLbl.className = "sale-row-sub";
        supLbl.textContent = `${linkedSup.name} · +${it.reorderQty || 10}`;
        const rBtn = document.createElement("button");
        rBtn.type = "button";
        rBtn.className = "nd-btn ghost sm";
        rBtn.dataset.alarmRestock = it.id;
        rBtn.textContent = t("restockNowBtn");
        rBtn.addEventListener("click", async () => {
          rBtn.disabled = true;
          try {
            await window.NdalashiRestock.sendRestockOrder(it, linkedSup, it.reorderQty || 10);
            setDashTab("restock");
          } finally {
            rBtn.disabled = false;
          }
        });
        sub.append(supLbl, rBtn);
        row.append(sub);
      }
      lowHost.append(row);
    }
  }

  // Sales by employee
  const empHost = $("dash-emp-sales");
  empHost.replaceChildren();
  const empList = [...empTotals.values()].sort((a, b) => b.kes - a.kes);
  if (!empList.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noSales");
    empHost.append(p);
  } else {
    for (const e of empList) {
      const row = document.createElement("div");
      row.className = "sale-row";
      const top = document.createElement("div");
      top.className = "sale-row-top";
      const who = document.createElement("span");
      who.textContent = `${e.name} (${e.role})`;
      const amt = document.createElement("span");
      amt.textContent = kesFmt(e.kes);
      top.append(who, amt);
      const sub = document.createElement("div");
      sub.className = "sale-row-sub";
      sub.textContent = `${e.count} · ${e.sats.toLocaleString("en-US")} ${t("satsUnit")}`;
      row.append(top, sub);
      empHost.append(row);
    }
  }

  // Recent activity feed
  const actHost = $("dash-activity-list");
  actHost.replaceChildren();
  const feed = events.slice(0, 20);
  if (!feed.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noActivityYet");
    actHost.append(p);
  } else {
    for (const ev of feed) {
      const row = document.createElement("div");
      row.className = "sale-row";
      const top = document.createElement("div");
      top.className = "sale-row-top";
      const left = document.createElement("span");
      left.textContent = ev.kind === "sale"
        ? `${kesFmt(ev.kes)} · ${ev.staffName}`
        : `${ev.itemName || ev.kind} · ${ev.staffName}`;
      const right = document.createElement("span");
      right.className = "sale-row-sub";
      right.textContent = ev.at ? new Date(ev.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
      top.append(left, right);
      if (ev.note) {
        const sub = document.createElement("div");
        sub.className = "sale-row-sub";
        sub.textContent = ev.note;
        row.append(top, sub);
      } else {
        row.append(top);
      }
      actHost.append(row);
    }
  }
}

async function openDashboard(initialTab) {
  if (ctx.isStaffMode() || getActiveStaff()) {
    ctx.openOwnerUnlock();
    return;
  }
  ctx.showView("dashboard");
  $("dash-team-err").hidden = true;
  $("dash-team-ok").hidden = true;
  const cfg = getConfig();
  populateIndustrySelect();
  $("dash-branch-name").value = cfg.branchName || "Main Branch";
  renderRightsCheckboxes();
  populateRoleSelect(cfg.industry);
  renderTeamList();
  renderOverview();
  if (window.NdalashiService) {
    window.NdalashiService.renderDashboardCard();
    window.NdalashiService.refreshTickets();
  }
  setDashTab(initialTab || "overview");
  refreshDashboardRemote();
}

function openStaffPin() {
  $("staff-pin-input").value = "";
  $("staff-pin-err").hidden = true;
  $("btn-staff-pin-back").hidden = mustPickStaff();
  $("btn-staff-pin-owner").textContent = ctx.isStaffMode() ? ctx.t("ownerWalletBtn") : ctx.t("ownerModeBtn");
  ctx.showView("staff-pin");
  $("staff-pin-input").focus();
  refreshRosterFromServer();
}

async function verifyStaffPin() {
  $("staff-pin-err").hidden = true;
  const code = $("staff-pin-input").value.trim();
  if (!/^[0-9]{4,6}$/.test(code)) {
    $("staff-pin-err").textContent = ctx.t("badStaffPin");
    $("staff-pin-err").hidden = false;
    return;
  }
  const emps = getConfig().roster;
  for (const emp of emps) {
    if (emp.paused) continue;
    const ok = await openStaffBadge(code, emp.id, emp.badge);
    if (ok) {
      setActiveStaff(emp);
      $("staff-pin-input").value = "";
      $("cat-ok").hidden = true;
      reportEvent({ kind: "shift", note: `${emp.name} (${emp.roleName})` });
      ctx.onRoleChanged();
      ctx.showView(ctx.firstAllowedTab());
      return;
    }
  }
  $("staff-pin-err").textContent = ctx.t("wrongStaffPin");
  $("staff-pin-err").hidden = false;
}

async function addEmployee() {
  $("dash-team-err").hidden = true;
  $("dash-team-ok").hidden = true;
  const name = $("emp-name").value.trim().slice(0, 60);
  const code = $("emp-pin").value.trim();
  const rights = selectedRights();
  if (!name) {
    $("dash-team-err").textContent = ctx.t("needEmpName");
    $("dash-team-err").hidden = false;
    return;
  }
  if (!/^[0-9]{4,6}$/.test(code)) {
    $("dash-team-err").textContent = ctx.t("badStaffPin");
    $("dash-team-err").hidden = false;
    return;
  }
  if (!rights.length) {
    $("dash-team-err").textContent = ctx.t("needEmpRight");
    $("dash-team-err").hidden = false;
    return;
  }
  const cfg = getConfig();
  const empId = `emp_${Date.now().toString(36)}_${randomHex(2)}`;
  const badge = await sealStaffBadge(code, empId);
  const roleId = $("emp-role").value || "custom";
  const roleOpt = $("emp-role").options[$("emp-role").selectedIndex];
  const roleName = roleOpt ? roleOpt.textContent : roleId;
  cfg.roster.push({
    id: empId,
    name,
    roleId,
    roleName,
    rights,
    badge,
    paused: false,
    createdAt: new Date().toISOString(),
  });
  saveConfig();
  $("emp-name").value = "";
  $("emp-pin").value = "";
  $("dash-team-ok").textContent = `${name} (${roleName})`;
  $("dash-team-ok").hidden = false;
  renderTeamList();
  ctx.onRoleChanged();
  await syncConfigToServer();
}

function init(options) {
  ctx = options;
  getConfig();
  loadLocalEvents();
  restoreSessionStaff();

  $("btn-owner-dash").addEventListener("click", () => openDashboard("overview"));
  $("btn-wallet-dash").addEventListener("click", () => openDashboard("overview"));
  $("btn-dash-back").addEventListener("click", () => ctx.showView(ctx.firstAllowedTab()));
  $("btn-dash-refresh").addEventListener("click", () => {
    renderOverview();
    refreshDashboardRemote();
    if (window.NdalashiRestock) window.NdalashiRestock.refreshOrders();
    if (window.NdalashiBrand) window.NdalashiBrand.refreshSummary();
    if (window.NdalashiSupply) window.NdalashiSupply.refreshBatches();
    if (window.NdalashiService) {
      window.NdalashiService.renderDashboardCard();
      window.NdalashiService.refreshTickets();
    }
  });
  $("dash-tab-overview").addEventListener("click", () => {
    setDashTab("overview");
    renderOverview();
    if (window.NdalashiService) window.NdalashiService.renderDashboardCard();
  });
  $("dash-tab-restock").addEventListener("click", () => {
    setDashTab("restock");
    if (window.NdalashiRestock) {
      window.NdalashiRestock.renderPanel();
      window.NdalashiRestock.refreshOrders();
    }
    if (window.NdalashiSupply) {
      window.NdalashiSupply.renderPanel();
      window.NdalashiSupply.refreshBatches();
    }
  });
  $("dash-tab-branches").addEventListener("click", () => {
    setDashTab("branches");
    if (window.NdalashiBrand) {
      window.NdalashiBrand.renderPanel();
      window.NdalashiBrand.refreshSummary();
    }
  });
  $("dash-tab-team").addEventListener("click", () => { setDashTab("team"); renderTeamList(); });
  $("dash-industry").addEventListener("change", () => {
    populateRoleSelect($("dash-industry").value);
  });
  $("emp-role").addEventListener("change", applyRolePresetChecks);
  $("btn-dash-save-setup").addEventListener("click", async () => {
    const cfg = getConfig();
    cfg.industry = $("dash-industry").value || "retail";
    cfg.branchName = $("dash-branch-name").value.trim().slice(0, 60) || "Main Branch";
    saveConfig();
    $("dash-team-ok").textContent = ctx.t("setupSavedOk");
    $("dash-team-ok").hidden = false;
    ctx.onRoleChanged();
    await syncConfigToServer();
  });
  $("btn-emp-add").addEventListener("click", addEmployee);
  $("btn-staff-switch").addEventListener("click", openStaffPin);
  $("btn-staff-pin-go").addEventListener("click", verifyStaffPin);
  $("staff-pin-input").addEventListener("keydown", (e) => { if (e.key === "Enter") verifyStaffPin(); });
  $("btn-staff-pin-back").addEventListener("click", () => {
    if (!mustPickStaff()) ctx.showView(ctx.firstAllowedTab());
  });
  $("btn-staff-pin-owner").addEventListener("click", () => {
    if (ctx.isStaffMode()) {
      ctx.openOwnerUnlock();
    } else {
      setActiveStaff(null);
      ctx.onRoleChanged();
      ctx.showView("catalogue");
    }
  });
}

return {
  init,
  getConfig,
  getActiveStaff,
  setActiveStaff,
  hasRoster,
  mustPickStaff,
  hasRight,
  actorMeta,
  reportEvent,
  openDashboard,
  openStaffPin,
  refreshRosterFromServer,
  syncConfigToServer,
};
})();

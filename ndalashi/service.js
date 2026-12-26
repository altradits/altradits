/* Ndalashi Phase 5: Service Industry POS Faces & Parts-to-Supplier Links
   (Salon / Spa, Garage / Workshop, Restaurant / QSR, Pharmacy / Chemist,
   Solo Service / Field Tech). Zero clutter on Retail or Supply-Chain shops.
   DOM-only rendering, zero innerHTML, zero em-dashes, non-custodial. */
"use strict";
window.NdalashiService = (() => {
const $ = Till.$;
const kesFmt = Till.kesFmt;

const SERVICE_FACES = new Set(["salon", "garage", "restaurant", "pharmacy", "solo_service", "ngo"]);
const TICKET_FACES = new Set(["garage", "restaurant", "solo_service", "ngo"]);
const SAFE_MAP_URL = /^https:\/\/(?:maps\.google\.com\/|www\.google\.com\/maps\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/)/i;

let ctx = null;
let tickets = [];
let activeTicketId = "";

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

function currentFace() {
  const ind = window.NdalashiTeam ? String(window.NdalashiTeam.getConfig().industry || "").toLowerCase() : "";
  return SERVICE_FACES.has(ind) ? ind : "";
}

function isServiceFace() {
  return Boolean(currentFace());
}

function faceLabel(face) {
  const t = ctx ? ctx.t : (k) => k;
  if (face === "salon") return t("faceSalonBadge");
  if (face === "garage") return t("faceGarageBadge");
  if (face === "restaurant") return t("faceRestaurantBadge");
  if (face === "pharmacy") return t("facePharmacyBadge");
  if (face === "solo_service") return t("faceFieldBadge");
  if (face === "ngo") return t("faceNgoBadge");
  return "";
}

function loadTicketsLocal() {
  const saved = loadJson("nd.svcTickets", []);
  tickets = Array.isArray(saved) ? saved.slice(0, 100) : [];
}

function saveTicketsLocal() {
  saveJson("nd.svcTickets", tickets.slice(0, 100));
}

function loadPrefs() {
  const p = loadJson("nd.svcPrefs", { commPct: 30 });
  return { commPct: Math.max(0, Math.min(100, Number(p?.commPct ?? 30) || 0)) };
}

function savePrefs(prefs) {
  saveJson("nd.svcPrefs", prefs);
}

async function authMeta() {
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

function populateStaffSelect() {
  const sel = $("svc-staff-select");
  if (!sel) return;
  const prev = sel.value;
  sel.replaceChildren();
  const ownerOpt = document.createElement("option");
  ownerOpt.value = ctx.t("ownerLabel");
  ownerOpt.textContent = ctx.t("ownerLabel");
  sel.append(ownerOpt);
  const cfg = window.NdalashiTeam ? window.NdalashiTeam.getConfig() : { roster: [] };
  for (const m of (cfg.roster || [])) {
    if (!m || m.paused) continue;
    const opt = document.createElement("option");
    opt.value = m.name;
    opt.textContent = m.roleName ? `${m.name} (${m.roleName})` : m.name;
    if (m.name === prev) opt.selected = true;
    sel.append(opt);
  }
  if (!prev) {
    const active = window.NdalashiTeam ? window.NdalashiTeam.getActiveStaff() : null;
    if (active && active.name) sel.value = active.name;
  }
}

function syncIndustryUi() {
  const face = currentFace();
  const isSupply = window.NdalashiSupply && window.NdalashiSupply.isSupplyTier();
  const pill = $("cat-tier-pill");
  if (pill && !isSupply) {
    pill.hidden = !face;
    pill.textContent = faceLabel(face);
  }

  const svcFields = $("item-svc-fields");
  if (svcFields) svcFields.hidden = !(face === "pharmacy" || face === "salon" || face === "solo_service" || face === "ngo");
  const pharmaBox = $("item-pharma-fields");
  if (pharmaBox) pharmaBox.hidden = face !== "pharmacy";
  const durWrap = $("item-dur-wrap");
  if (durWrap) durWrap.hidden = !(face === "salon" || face === "solo_service");
  const ngoWrap = $("item-ngo-wrap");
  if (ngoWrap) ngoWrap.hidden = face !== "ngo";

  renderBasketControls();
  renderTicketsList();
  renderDashboardCard();
}

function renderBasketControls() {
  const face = currentFace();
  const bar = $("svc-basket-bar");
  if (!bar) return;
  const showBar = face === "salon" || TICKET_FACES.has(face);
  const basketLines = ctx && typeof ctx.getBasketLines === "function" ? ctx.getBasketLines() : [];
  bar.hidden = !(showBar && basketLines.length > 0);
  if (bar.hidden) return;

  const t = ctx.t;
  const refLbl = $("svc-ref-label");
  const refIn = $("svc-ref-input");
  const noteWrap = $("svc-note-wrap");
  const noteLbl = $("svc-note-label");
  const noteIn = $("svc-note-input");
  const staffWrap = $("svc-staff-wrap");
  const staffLbl = $("svc-staff-label");
  const commWrap = $("svc-comm-wrap");
  const tktBtn = $("btn-svc-ticket");

  if (face === "salon") {
    refLbl.textContent = t("salonClientLabel");
    refIn.placeholder = t("salonClientPh");
    noteWrap.hidden = true;
    staffWrap.hidden = false;
    staffLbl.textContent = t("stylistLabel");
    commWrap.hidden = false;
    if (!$("svc-comm-pct").value) $("svc-comm-pct").value = String(loadPrefs().commPct);
    tktBtn.hidden = true;
  } else if (face === "garage") {
    refLbl.textContent = t("vehiclePlateLabel");
    refIn.placeholder = t("vehiclePlatePh");
    noteWrap.hidden = false;
    noteLbl.textContent = t("jobNoteLabel");
    noteIn.placeholder = t("jobNotePh");
    staffWrap.hidden = false;
    staffLbl.textContent = t("mechanicLabel");
    commWrap.hidden = true;
    tktBtn.hidden = false;
    tktBtn.textContent = t("saveJobCardBtn");
  } else if (face === "restaurant") {
    refLbl.textContent = t("tableQueueLabel");
    refIn.placeholder = t("tableQueuePh");
    noteWrap.hidden = false;
    noteLbl.textContent = t("modifiersLabel");
    noteIn.placeholder = t("modifiersPh");
    staffWrap.hidden = true;
    commWrap.hidden = true;
    tktBtn.hidden = false;
    tktBtn.textContent = t("sendKitchenBtn");
  } else if (face === "solo_service") {
    refLbl.textContent = t("fieldJobLabel");
    refIn.placeholder = t("fieldJobPh");
    noteWrap.hidden = false;
    noteLbl.textContent = t("fieldPinLabel");
    noteIn.placeholder = t("fieldPinPh");
    staffWrap.hidden = true;
    commWrap.hidden = true;
    tktBtn.hidden = false;
    tktBtn.textContent = t("saveFieldJobBtn");
  } else if (face === "ngo") {
    refLbl.textContent = t("projectCodeLabel");
    refIn.placeholder = "GRANT-2026-KSM";
    if (!refIn.value) {
      const items = ctx.getItems();
      const hitCode = basketLines
        .map((l) => (items.find((x) => x.id === l.id) || {}).projectCode)
        .find(Boolean);
      if (hitCode) refIn.value = hitCode;
    }
    noteWrap.hidden = false;
    noteLbl.textContent = t("ngoPurposeLabel");
    noteIn.placeholder = t("ngoPurposePh");
    staffWrap.hidden = false;
    staffLbl.textContent = t("fieldOfficerLabel");
    commWrap.hidden = true;
    tktBtn.hidden = false;
    tktBtn.textContent = t("saveDistributionBtn");
  }
  populateStaffSelect();
}

function nextTicketStep(face, status) {
  const t = ctx.t;
  if (face === "garage") {
    if (status === "quoted" || status === "open") return { status: "repairing", label: t("startRepairBtn") };
    if (status === "repairing") return { status: "ready", label: t("markReadyBtn") };
  } else if (face === "restaurant") {
    if (status === "open") return { status: "preparing", label: t("startPrepBtn") };
    if (status === "preparing") return { status: "ready", label: t("markReadyBtn") };
  } else if (face === "solo_service") {
    if (status === "open") return { status: "onsite", label: t("markOnsiteBtn") };
    if (status === "onsite") return { status: "completed", label: t("markDoneBtn") };
  } else if (face === "ngo") {
    if (status === "open") return { status: "onsite", label: t("markDispatchedBtn") };
    if (status === "onsite") return { status: "completed", label: t("markDistributedBtn") };
  }
  return null;
}

function statusPillMeta(status) {
  const t = ctx.t;
  if (status === "quoted") return { label: t("stQuoted"), cls: "order-pill" };
  if (status === "repairing") return { label: t("stRepairing"), cls: "order-pill new" };
  if (status === "preparing") return { label: t("stPreparing"), cls: "order-pill new" };
  if (status === "onsite") return { label: t("stOnsite"), cls: "order-pill new" };
  if (status === "ready") return { label: t("stReady"), cls: "order-pill ok" };
  if (status === "completed") return { label: t("stCompleted"), cls: "order-pill ok" };
  if (status === "paid") return { label: t("poPaid"), cls: "order-pill ok" };
  return { label: t("ordNew"), cls: "order-pill" };
}

async function persistTicket(tkt) {
  tickets = [tkt, ...tickets.filter((x) => x && x.id !== tkt.id)].slice(0, 100);
  saveTicketsLocal();
  try {
    const meta = await authMeta();
    if (meta.headers["X-Ndalashi-Auth"] || meta.branchId) {
      const res = await ctx.postApi("service/ticket", {
        tillId: meta.tillId,
        branchId: meta.branchId,
        sparkAddress: meta.sparkAddress,
        ...tkt,
      }, meta.headers);
      if (res && res.ticket) {
        tickets = [res.ticket, ...tickets.filter((x) => x && x.id !== res.ticket.id)].slice(0, 100);
        saveTicketsLocal();
      }
    }
  } catch { /* offline-first local ticket */ }
}

async function createTicketFromBasket() {
  const face = currentFace();
  if (!TICKET_FACES.has(face)) return;
  const msg = $("svc-bar-msg");
  msg.hidden = true;
  const ref = $("svc-ref-input").value.trim().slice(0, 60);
  if (!ref) {
    msg.textContent = ctx.t("needSvcRef");
    msg.hidden = false;
    return;
  }
  const lines = ctx.getBasketLines();
  if (!lines.length) return;
  const totalKes = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const rawNote = $("svc-note-input").value.trim();
  const isMapLink = face === "solo_service" && SAFE_MAP_URL.test(rawNote);
  const tkt = {
    id: `svc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    industry: face,
    ref,
    note: isMapLink ? "" : rawNote.slice(0, 180),
    pinUrl: isMapLink ? rawNote.slice(0, 240) : "",
    proofNote: "",
    assignedTo: (face === "garage" || face === "ngo") ? ($("svc-staff-select").value || "") : "",
    commissionPct: 0,
    commissionKes: 0,
    lines,
    totalKes,
    status: face === "garage" ? "quoted" : "open",
    createdAt: new Date().toISOString(),
  };
  await persistTicket(tkt);
  $("svc-ref-input").value = "";
  $("svc-note-input").value = "";
  activeTicketId = "";
  ctx.clearBasketSilent();
  renderBasketControls();
  renderTicketsList();
  renderDashboardCard();
}

function getOpenTickets() {
  const face = currentFace();
  if (!TICKET_FACES.has(face)) return [];
  return tickets.filter((t) => t && t.industry === face && t.status !== "paid" && t.status !== "cancelled");
}

function hasOpenTickets() {
  return getOpenTickets().length > 0;
}

function renderTicketsList() {
  const wrap = $("svc-tickets-wrap");
  const list = $("svc-tickets-list");
  if (!wrap || !list) return;
  const face = currentFace();
  const open = getOpenTickets();
  wrap.hidden = open.length === 0;
  list.replaceChildren();
  if (!open.length) return;

  const t = ctx.t;
  $("svc-tickets-title").textContent = face === "garage"
    ? t("garageJobsTitle")
    : face === "restaurant"
      ? t("kitchenTicketsTitle")
      : face === "ngo"
        ? t("ngoDistributionsTitle")
        : t("fieldJobsTitle");

  for (const tkt of open) {
    const card = document.createElement("div");
    card.className = "order-card";
    card.dataset.svcTicket = tkt.id;

    const top = document.createElement("div");
    top.className = "order-top";
    const title = document.createElement("span");
    title.textContent = `${tkt.ref} · ${kesFmt(tkt.totalKes)}`;
    const st = statusPillMeta(tkt.status);
    const pill = document.createElement("span");
    pill.className = st.cls;
    pill.textContent = st.label;
    top.append(title, pill);

    const meta = document.createElement("div");
    meta.className = "order-meta";
    const summary = (tkt.lines || []).map((l) => `${l.qty}x ${l.name}`).join(", ");
    const parts = [summary, tkt.assignedTo, tkt.note, tkt.proofNote].filter(Boolean);
    meta.textContent = parts.join(" · ");
    card.append(top, meta);

    if (tkt.pinUrl && SAFE_MAP_URL.test(tkt.pinUrl)) {
      const pinLink = document.createElement("a");
      pinLink.className = "nd-link";
      pinLink.href = tkt.pinUrl;
      pinLink.target = "_blank";
      pinLink.rel = "noopener noreferrer";
      pinLink.textContent = t("openMapPin");
      card.append(pinLink);
    }

    const next = nextTicketStep(face, tkt.status);
    let proofIn = null;
    if ((face === "solo_service" || face === "ngo") && tkt.status === "onsite") {
      proofIn = document.createElement("input");
      proofIn.setAttribute("autocomplete", "off");
      proofIn.maxLength = 140;
      proofIn.placeholder = t("proofNotePh");
      proofIn.dataset.svcProof = tkt.id;
      card.append(proofIn);
    }

    const btns = document.createElement("div");
    btns.className = "order-btns";
    if (next) {
      const adv = document.createElement("button");
      adv.type = "button";
      adv.className = "nd-btn ghost sm";
      adv.dataset.svcAdvance = tkt.id;
      adv.textContent = next.label;
      adv.addEventListener("click", async () => {
        const updated = {
          ...tkt,
          status: next.status,
          proofNote: proofIn ? proofIn.value.trim().slice(0, 140) : tkt.proofNote,
        };
        await persistTicket(updated);
        renderTicketsList();
        renderDashboardCard();
      });
      btns.append(adv);
    }
    const payBtn = document.createElement("button");
    payBtn.type = "button";
    payBtn.className = "nd-btn sm";
    payBtn.dataset.svcPay = tkt.id;
    payBtn.textContent = `${t("payTicketBtn")} · ${kesFmt(tkt.totalKes)}`;
    payBtn.addEventListener("click", () => {
      activeTicketId = tkt.id;
      ctx.loadTicketToCheckout(tkt);
    });
    btns.append(payBtn);
    card.append(btns);
    list.append(card);
  }
}

function captureCheckoutMeta(totalKes) {
  const face = currentFace();
  if (!face || face === "pharmacy") return null;
  const activeTkt = activeTicketId ? tickets.find((x) => x.id === activeTicketId) : null;
  const ref = activeTkt ? activeTkt.ref : ($("svc-ref-input").value.trim().slice(0, 60));
  const note = activeTkt ? activeTkt.note : ($("svc-note-input").value.trim().slice(0, 140));
  const assignedTo = activeTkt
    ? activeTkt.assignedTo
    : ((face === "salon" || face === "garage" || face === "ngo") ? ($("svc-staff-select").value || "") : "");
  let commissionPct = 0;
  let commissionKes = 0;
  if (face === "salon") {
    commissionPct = Math.max(0, Math.min(100, Number(String($("svc-comm-pct").value || "0").replace(/[^0-9.]/g, "")) || 0));
    savePrefs({ commPct: commissionPct });
    commissionKes = StockBook.calcCommission ? StockBook.calcCommission(totalKes, commissionPct) : Math.round((totalKes * commissionPct) / 100);
  }
  return {
    industry: face,
    ticketId: activeTkt ? activeTkt.id : "",
    ref,
    note,
    assignedTo,
    commissionPct,
    commissionKes,
  };
}

async function onSalePaid(saleRec) {
  const meta = saleRec && saleRec.serviceMeta;
  if (!meta) return;
  if (meta.ticketId) {
    const found = tickets.find((x) => x.id === meta.ticketId);
    if (found) await persistTicket({ ...found, status: "paid" });
    activeTicketId = "";
  }
  $("svc-ref-input").value = "";
  $("svc-note-input").value = "";
  if (window.NdalashiTeam && meta.industry === "salon" && meta.assignedTo) {
    window.NdalashiTeam.reportEvent({
      kind: "service",
      kes: saleRec.kes,
      note: `${meta.assignedTo} · ${meta.commissionPct}% (${kesFmt(meta.commissionKes)})`,
    });
  }
  renderTicketsList();
  renderDashboardCard();
}

function renderDashboardCard() {
  const card = $("svc-dash-card");
  const list = $("svc-dash-list");
  if (!card || !list) return;
  const face = currentFace();
  card.hidden = !face;
  list.replaceChildren();
  if (!face) return;

  const t = ctx.t;
  if (face === "pharmacy") {
    $("svc-dash-title").textContent = t("pharmaFefoTitle");
    const expiring = StockBook.expiringItems ? StockBook.expiringItems(ctx.getItems()) : [];
    if (!expiring.length) {
      const p = document.createElement("p");
      p.className = "nd-sub";
      p.textContent = t("noExpiryAlerts");
      list.append(p);
      return;
    }
    for (const it of expiring) {
      const st = StockBook.expiryState(it);
      const row = document.createElement("div");
      row.className = "order-card";
      row.dataset.fefoItem = it.id;
      const top = document.createElement("div");
      top.className = "order-top";
      const nm = document.createElement("span");
      nm.textContent = it.generic ? `${it.name} (${it.generic})` : it.name;
      const badge = document.createElement("span");
      badge.className = st === "expired" ? "order-pill bad" : "order-pill new";
      badge.textContent = st === "expired" ? `${t("expiredTag")} ${it.expiry}` : `${t("expSoonTag")} ${it.expiry}`;
      top.append(nm, badge);
      const meta = document.createElement("div");
      meta.className = "order-meta";
      meta.textContent = [it.batchNo, `${t("stock")} ${it.stock}`, it.controlled ? t("rxTag") : ""].filter(Boolean).join(" · ");
      row.append(top, meta);
      list.append(row);
    }
    return;
  }

  if (face === "salon") {
    $("svc-dash-title").textContent = t("salonCommTitle");
    const sales = ctx.getSales();
    const byStylist = new Map();
    for (const s of sales) {
      const m = s && s.serviceMeta;
      if (!m || m.industry !== "salon" || !m.assignedTo) continue;
      const cur = byStylist.get(m.assignedTo) || { name: m.assignedTo, count: 0, gross: 0, comm: 0 };
      cur.count += 1;
      cur.gross += Number(s.kes || s.total || 0);
      cur.comm += Number(m.commissionKes || 0);
      byStylist.set(m.assignedTo, cur);
    }
    if (!byStylist.size) {
      const p = document.createElement("p");
      p.className = "nd-sub";
      p.textContent = t("noCommYet");
      list.append(p);
      return;
    }
    for (const st of [...byStylist.values()].sort((a, b) => b.comm - a.comm)) {
      const row = document.createElement("div");
      row.className = "sale-row";
      row.dataset.commStylist = st.name;
      const top = document.createElement("div");
      top.className = "sale-row-top";
      const nm = document.createElement("span");
      nm.textContent = `${st.name} (${st.count})`;
      const val = document.createElement("span");
      val.textContent = `${t("commWord")} ${kesFmt(st.comm)}`;
      top.append(nm, val);
      const sub = document.createElement("div");
      sub.className = "sale-row-sub";
      sub.textContent = `${t("grossWord")} ${kesFmt(st.gross)}`;
      row.append(top, sub);
      list.append(row);
    }
    return;
  }

  if (face === "ngo") {
    $("svc-dash-title").textContent = t("ngoAuditTitle");
    const sales = ctx.getSales();
    const byProject = new Map();
    for (const s of sales) {
      const m = s && s.serviceMeta;
      if (!m || m.industry !== "ngo") continue;
      const code = m.ref || t("unassignedProject");
      const cur = byProject.get(code) || { code, count: 0, kes: 0, sats: 0 };
      cur.count += 1;
      cur.kes += Number(s.kes || s.total || 0);
      cur.sats += Number(s.sats || 0);
      byProject.set(code, cur);
    }
    if (!byProject.size) {
      const p = document.createElement("p");
      p.className = "nd-sub";
      p.textContent = t("noNgoAuditYet");
      list.append(p);
      return;
    }
    for (const g of [...byProject.values()].sort((a, b) => b.kes - a.kes)) {
      const row = document.createElement("div");
      row.className = "sale-row";
      row.dataset.ngoProject = g.code;
      const top = document.createElement("div");
      top.className = "sale-row-top";
      const nm = document.createElement("span");
      nm.textContent = `${g.code} (${g.count})`;
      const val = document.createElement("span");
      val.textContent = kesFmt(g.kes);
      top.append(nm, val);
      const sub = document.createElement("div");
      sub.className = "sale-row-sub";
      sub.textContent = `${Number(g.sats || 0).toLocaleString("en-US")} ${t("satsUnit")}`;
      row.append(top, sub);
      list.append(row);
    }
    return;
  }

  // Garage / Restaurant / Solo Service live ticket summary
  $("svc-dash-title").textContent = face === "garage"
    ? t("garageJobsTitle")
    : face === "restaurant"
      ? t("kitchenTicketsTitle")
      : t("fieldJobsTitle");
  const open = getOpenTickets();
  if (!open.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noOpenTickets");
    list.append(p);
    return;
  }
  for (const tkt of open.slice(0, 12)) {
    const row = document.createElement("div");
    row.className = "sale-row";
    const top = document.createElement("div");
    top.className = "sale-row-top";
    const nm = document.createElement("span");
    nm.textContent = `${tkt.ref} · ${statusPillMeta(tkt.status).label}`;
    const amt = document.createElement("span");
    amt.textContent = kesFmt(tkt.totalKes);
    top.append(nm, amt);
    row.append(top);
    list.append(row);
  }
}

async function refreshTickets() {
  if (!TICKET_FACES.has(currentFace())) return;
  try {
    const meta = await authMeta();
    if (!meta.headers["X-Ndalashi-Auth"] && !meta.branchId) return;
    const qs = new URLSearchParams();
    if (meta.tillId) qs.set("tillId", meta.tillId);
    if (meta.sparkAddress) qs.set("sparkAddress", meta.sparkAddress);
    if (meta.branchId) qs.set("branchId", meta.branchId);
    const res = await ctx.apiFetch(`service/tickets?${qs.toString()}`, { headers: meta.headers });
    if (res && Array.isArray(res.tickets)) {
      tickets = res.tickets;
      saveTicketsLocal();
      renderTicketsList();
      renderDashboardCard();
    }
  } catch { /* keep cached tickets offline */ }
}

function init(options) {
  ctx = options;
  loadTicketsLocal();
  $("btn-svc-ticket").addEventListener("click", createTicketFromBasket);
  syncIndustryUi();
}

return {
  init,
  currentFace,
  isServiceFace,
  hasOpenTickets,
  syncIndustryUi,
  renderBasketControls,
  renderTicketsList,
  renderDashboardCard,
  captureCheckoutMeta,
  onSalePaid,
  refreshTickets,
};
})();

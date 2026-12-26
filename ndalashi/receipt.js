/* Shared unique Confirmation Receipt renderer (Buyer & Seller):
   Renders the exact same Altradits-letterhead receipt card and printable PDF
   sheet on both POS-Seller (/ndalashi) and POS-Buyer (/ndalashi/shops, /orders).
   DOM-only rendering, zero innerHTML, bilingual EN/SW. */
"use strict";
window.NdalashiReceipt = (() => {
const kesFmt = Till.kesFmt;

const COPY = {
  en: {
    heading: "Payment Confirmation Receipt",
    paidStamp: "PAID · BITCOIN LIGHTNING",
    receiptNo: "Receipt No",
    verifyCode: "Verification code",
    shopLabel: "Shop",
    paidToLabel: "Paid to",
    paidFromLabel: "Paid from",
    dateLabel: "Date",
    fulfilLabel: "Fulfilment",
    pickup: "Pickup at shop",
    delivery: "Delivery",
    riderLabel: "Assigned delivery",
    itemCol: "Item",
    amtCol: "Amount",
    totalLabel: "Total paid",
    satsLabel: "Lightning amount",
    footer: "Unique confirmation receipt shared by buyer and seller. Verify code on collection or delivery.",
  },
  sw: {
    heading: "Risiti ya Uthibitisho wa Malipo",
    paidStamp: "IMELIPWA · BITCOIN LIGHTNING",
    receiptNo: "Nambari ya Risiti",
    verifyCode: "Msimbo wa uthibitisho",
    shopLabel: "Duka",
    paidToLabel: "Imelipwa kwa",
    paidFromLabel: "Imelipwa kutoka",
    dateLabel: "Tarehe",
    fulfilLabel: "Uwasilishaji",
    pickup: "Chukua dukani",
    delivery: "Uwasilishaji nyumbani",
    riderLabel: "Dereva aliyepangiwa",
    itemCol: "Bidhaa",
    amtCol: "Kiasi",
    totalLabel: "Jumla iliyolipwa",
    satsLabel: "Kiasi cha Lightning",
    footer: "Risiti ya kipekee kwa mnunuzi na muuzaji. Thibitisha msimbo wakati wa kuchukua au kupokea.",
  },
};

function txt(lang, key) {
  return (COPY[lang] && COPY[lang][key]) || COPY.en[key] || key;
}

function receiptNumber(order) {
  if (order.receiptNo) return order.receiptNo;
  const iso = order.paidAt || order.createdAt || new Date().toISOString();
  const d = String(iso).slice(2, 10).replace(/-/g, "");
  return `ALT-${d}-${order.pickupCode || String(order.id || "").slice(-6).toUpperCase()}`;
}

function formatAddr(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.length <= 32 || s.includes("@")) return s;
  return `${s.slice(0, 12)}...${s.slice(-8)}`;
}

function buildCard(order, opts = {}) {
  const lang = opts.lang === "sw" ? "sw" : "en";
  const shopName = opts.shopName || order.shopName || "Ndalashi Shop";
  const shopTown = opts.shopTown || order.shopTown || "";
  const recNo = receiptNumber(order);
  const whenRaw = order.paidAt || order.updatedAt || order.createdAt || "";
  const d = whenRaw ? new Date(whenRaw) : null;
  const whenStr = d && !Number.isNaN(d.getTime()) ? d.toLocaleString() : "";

  const card = document.createElement("article");
  card.className = "alt-receipt";
  card.dataset.receiptNo = recNo;

  const head = document.createElement("div");
  head.className = "alt-rc-head";
  const logo = document.createElement("img");
  logo.src = "/assets/logo.png";
  logo.alt = "Altradits";
  logo.className = "alt-rc-logo";
  logo.width = 325;
  logo.height = 119;
  const stamp = document.createElement("span");
  stamp.className = "alt-rc-stamp";
  stamp.textContent = txt(lang, "paidStamp");
  head.append(logo, stamp);

  const title = document.createElement("h3");
  title.className = "alt-rc-title";
  title.textContent = txt(lang, "heading");

  const codeBar = document.createElement("div");
  codeBar.className = "alt-rc-codes";
  const leftCode = document.createElement("div");
  const l1 = document.createElement("span"); l1.className = "alt-rc-lbl"; l1.textContent = txt(lang, "receiptNo");
  const v1 = document.createElement("strong"); v1.className = "alt-rc-val"; v1.textContent = recNo;
  leftCode.append(l1, v1);

  const rightCode = document.createElement("div");
  rightCode.style.textAlign = "right";
  const l2 = document.createElement("span"); l2.className = "alt-rc-lbl"; l2.textContent = txt(lang, "verifyCode");
  const v2 = document.createElement("strong"); v2.className = "alt-rc-code"; v2.textContent = order.pickupCode || "";
  rightCode.append(l2, v2);
  codeBar.append(leftCode, rightCode);

  const meta = document.createElement("div");
  meta.className = "alt-rc-meta";
  const addMeta = (label, value, title) => {
    if (!value) return;
    const row = document.createElement("div");
    row.className = "alt-rc-mline";
    const a = document.createElement("span"); a.textContent = label;
    const b = document.createElement("strong"); b.textContent = value;
    if (title && title !== value) b.title = title;
    row.append(a, b);
    meta.append(row);
  };
  addMeta(txt(lang, "shopLabel"), [shopName, shopTown].filter(Boolean).join(" · "));
  const paidToRaw = order.lightningAddress || order.sparkAddress || opts.shopAddress || "";
  if (paidToRaw) addMeta(txt(lang, "paidToLabel"), formatAddr(paidToRaw), paidToRaw);
  const paidFromRaw = order.payerAddress || "";
  if (paidFromRaw) addMeta(txt(lang, "paidFromLabel"), formatAddr(paidFromRaw), paidFromRaw);
  addMeta(txt(lang, "dateLabel"), whenStr);
  addMeta(txt(lang, "fulfilLabel"), order.fulfilment === "delivery" ? txt(lang, "delivery") : txt(lang, "pickup"));
  if (order.riderName) {
    addMeta(txt(lang, "riderLabel"), [order.riderName, order.riderPhone].filter(Boolean).join(" · "));
  }

  const table = document.createElement("table");
  table.className = "alt-rc-table";
  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  const th1 = document.createElement("th"); th1.textContent = txt(lang, "itemCol");
  const th2 = document.createElement("th"); th2.textContent = txt(lang, "amtCol"); th2.style.textAlign = "right";
  hr.append(th1, th2);
  thead.append(hr);
  const tbody = document.createElement("tbody");
  for (const it of order.items || []) {
    const tr = document.createElement("tr");
    const td1 = document.createElement("td"); td1.textContent = `${it.qty} x ${it.name}`;
    const td2 = document.createElement("td"); td2.textContent = kesFmt((Number(it.price) || 0) * (Number(it.qty) || 0)); td2.style.textAlign = "right";
    tr.append(td1, td2);
    tbody.append(tr);
  }
  table.append(thead, tbody);

  const totals = document.createElement("div");
  totals.className = "alt-rc-totals";
  const totRow = document.createElement("div");
  totRow.className = "alt-rc-trow main";
  const tl = document.createElement("span"); tl.textContent = txt(lang, "totalLabel");
  const tv = document.createElement("span"); tv.textContent = kesFmt(order.totalKes || 0);
  totRow.append(tl, tv);
  totals.append(totRow);
  if (Number(order.sats) > 0) {
    const satRow = document.createElement("div");
    satRow.className = "alt-rc-trow";
    const sl = document.createElement("span"); sl.textContent = txt(lang, "satsLabel");
    const sv = document.createElement("span"); sv.textContent = `${Number(order.sats).toLocaleString("en-US")} sats`;
    satRow.append(sl, sv);
    totals.append(satRow);
  }

  const foot = document.createElement("p");
  foot.className = "alt-rc-foot";
  foot.textContent = `${txt(lang, "footer")} · altradits.com`;

  card.append(head, title, codeBar, meta, table, totals, foot);
  return card;
}

function printReceipt(order, hostId, opts = {}) {
  const host = document.getElementById(hostId);
  if (!host || !order) return;
  host.replaceChildren(buildCard(order, opts));
  window.print();
}

return { buildCard, printReceipt, receiptNumber };
})();

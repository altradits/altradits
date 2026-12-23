/* Ndalashi till: any person with an M-Pesa number. The number opens the
till, the amount makes the invoice, the paid screen confirms the M-Pesa
landing. Then a new invoice, same number, as often as needed. The face
pack: its words and its flow on the shared till core
(/assets/till-core.js). Talks only to this site's own API. */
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
    openTill: "Open till",
    notOpen: "Ndalashi isn't open yet.",
    amount: "Amount",
    changeNumber: "New number",
    honest: "Ndalashi holds no money. Our payout partner converts sats to M-Pesa for a 1% fee.",
    between: "Between", and: "and", receive: "Receives",
    newAmount: "New amount",
    paidRecv: "Received", failedPay: "Payment failed. Try a new amount.",
    afterPayNote: "After paying, the M-Pesa message confirms it.",
  },
  sw: {
    tagline: "Nambari yako ndiyo till.",
    phone: "Nambari ya M-Pesa",
    openTill: "Fungua till",
    notOpen: "Ndalashi haijafunguliwa bado.",
    amount: "Kiasi",
    changeNumber: "Nambari mpya",
    honest: "Ndalashi haishiki pesa. Mshirika wetu wa malipo hubadilisha sats kuwa M-Pesa kwa asilimia 1.",
    between: "Kati ya", and: "na", receive: "Atapokea",
    newAmount: "Kiasi kipya",
    paidRecv: "Imepokelewa", failedPay: "Malipo yameshindikana. Jaribu kiasi kipya.",
    afterPayNote: "Baada ya kulipa, ujumbe wa M-Pesa ndio uthibitisho.",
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

const VIEWS = ["view-number", "view-amount", "view-invoice", "view-paid"];
function show(id) {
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

function stopPoll() {
  if (payCtl) payCtl.stop();
  payCtl = null;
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

function toAmount() {
  stopPoll();
  $("till-number").textContent = phone;
  $("limits").textContent = `${t("between")} ${kesFmt(terms.kesMin)} ${t("and")} ${kesFmt(terms.kesMax)}.`;
  show("view-amount");
  refreshReceive();
}

async function openTill(number) {
  hideErr("num-err");
  $("btn-open").disabled = true;
  try {
    const q = await get(`quote?phone=${encodeURIComponent(number)}`);
    if (!(q.kesMax >= q.kesMin) || !(q.kesMin > 0)) throw new Error(t("tryLater"));
    phone = number;
    terms = { kesMin: q.kesMin, kesMax: q.kesMax };
    localStorage.setItem("nd.number", phone);
    $("amount").value = "";
    toAmount();
  } catch (e) {
    const el = $("num-err");
    el.textContent = swErr(e.message || t("tryAgain"));
    el.hidden = false;
  }
  $("btn-open").disabled = false;
}

function toNumber() {
  stopPoll();
  terms = null;
  localStorage.removeItem("nd.number");
  phone = "";
  $("phone").value = "";
  hideErr("num-err");
  show("view-number");
  $("phone").focus();
}

function showPaid(d) {
  lastPaid = d;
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

async function boot() {
  const applyLang = () => {
    Till.applyBase(lang, t);
    Till.paintPressed($("lang-en"), $("lang-sw"), lang);
    $("loading").textContent = t("loading");
    if (!$("fatal").hidden && fatalKey) fatal(t(fatalKey), fatalKey);
    if (terms) {
      $("limits").textContent = `${t("between")} ${kesFmt(terms.kesMin)} ${t("and")} ${kesFmt(terms.kesMax)}.`;
      refreshReceive();
    }
    if (!$("view-paid").hidden && lastPaid) showPaid(lastPaid);
  };
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "nd.lang", (l) => { lang = l; applyLang(); });
  Till.keepFocusedVisible();
  applyLang();

  try {
    const h = await get("health");
    if (!h.on) {
      fatal(t("notOpen"), "notOpen");
      return;
    }
  } catch (e) {
    fatal(e.message || t("tryLater"), null);
    return;
  }
  $("loading").hidden = true;

  // A remembered number reopens its till; anything else starts at the number.
  if (phone) {
    try {
      const q = await get(`quote?phone=${encodeURIComponent(phone)}`);
      if (!(q.kesMax >= q.kesMin) || !(q.kesMin > 0)) throw new Error("bad terms");
      terms = { kesMin: q.kesMin, kesMax: q.kesMax };
      toAmount();
    } catch {
      toNumber();
    }
  } else {
    show("view-number");
  }

  $("btn-open").addEventListener("click", () => openTill($("phone").value.trim()));
  $("phone").addEventListener("keydown", (e) => { if (e.key === "Enter") openTill($("phone").value.trim()); });
  $("link-change").addEventListener("click", toNumber);
  $("amount").addEventListener("input", refreshReceive);
  $("amount").addEventListener("keydown", (e) => { if (e.key === "Enter" && !$("btn-pay").disabled) $("btn-pay").click(); });

  $("btn-pay").addEventListener("click", async () => {
    const kes = kesOfInput();
    if (kes == null || kes < terms.kesMin || kes > terms.kesMax) return;
    $("btn-pay").disabled = true;
    hideErr("pay-err");
    try {
      const inv = await post("invoice", { phone, amount: kes });
      const pr = String(inv.pr || "").toUpperCase();
      if (!pr) throw new Error(t("tryAgain"));
      stopPoll();
      payCtl = Till.showInvoice({ pr, url: String((inv.successAction && inv.successAction.url) || inv.hash || ""),
        t, get, onPaid: showPaid,
        els: { pay: $("view-amount"), inv: $("view-invoice"), qr: $("inv-qr"), open: $("btn-open-wallet"),
          wait: $("wait-text"), copied: $("copied"), err: $("inv-err"), copy: $("btn-copy"), waitWrap: $("inv-wait") } });
    } catch (e) {
      const el = $("pay-err");
      el.textContent = swErr(e.message || t("tryAgain"));
      el.hidden = false;
      $("btn-pay").disabled = false;
    }
  });

  $("link-amount").addEventListener("click", toAmount);
  $("link-paid-new").addEventListener("click", () => {
    stopPoll();
    $("amount").value = "";
    hideErr("pay-err");
    toAmount();
    $("amount").focus();
  });
  $("link-paid-number").addEventListener("click", toNumber);
}

boot();

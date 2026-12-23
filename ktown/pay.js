/* kTown pay page: any customer with a Lightning wallet. Amount in KES (or the
payer's currency), the exact shillings the merchant receives, the invoice,
then the paid confirmation. The shop face pack: its words and its flow on
the shared till core (/assets/till-core.js). Talks only to this site's
own API. */
"use strict";
const $ = Till.$;
const hideErr = Till.hideErr;
const toTop = Till.scrollTop;
const kesFmt = Till.kesFmt;
const kesApprox = Till.kesApprox;

// The shop pack's own lines, over the core's shared pay words.
const FACE_STR = {
  en: {
    amount: "Amount",
    honest: "kTown holds no money. Our payout partner converts sats to M-Pesa for a 1% fee.",
    between: "Between", and: "and", receive: "Merchant receives",
    newAmount: "New amount",
    paidRecv: "Merchant received", failedPay: "Payment failed. Try a new amount.",
    afterPayNote: "After paying, the merchant's M-Pesa message confirms it.",
  },
  sw: {
    amount: "Kiasi",
    honest: "kTown haishiki pesa. Mshirika wetu wa malipo hubadilisha sats kuwa M-Pesa kwa asilimia 1.",
    between: "Kati ya", and: "na", receive: "Muuzaji atapokea",
    newAmount: "Kiasi kipya",
    paidRecv: "Muuzaji alipokea", failedPay: "Malipo yameshindikana. Jaribu kiasi kipya.",
    afterPayNote: "Baada ya kulipa, ujumbe wa M-Pesa wa muuzaji ndio uthibitisho.",
  },
};
const STR = Till.mergeStr(Till.PAY_STR, FACE_STR);
let lang = localStorage.getItem("kt.paylang") || "en";
let fatalKey = null; // the fatal message's i18n key, when it has one
const t = Till.makeT(STR, () => lang);

const id = (location.pathname.match(/\/k\/([A-Za-z0-9_-]{1,80})/) || [])[1] || "";
let terms = null; // { shop, mpesa, verified, kesMin, kesMax, mult }
let rates = null;
let payCtl = null; // the core's invoice handle ({ hash, stop }), while showing one
let payHash = null;

async function get(path) {
  let r;
  try {
    r = await fetch("/api/ktown/" + path, { headers: { Accept: "application/json" } });
  } catch {
    throw new Error(t("noConn"));
  }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.status === "ERROR" || d.success === false) {
    const said = d && (d.reason || d.error);
    throw Object.assign(new Error(said || t("tryAgain")), { status: r.status, said: typeof said === "string" ? said : "" });
  }
  return d;
}

function fatal(msg, key) {
  $("loading").hidden = true;
  const el = $("fatal");
  el.textContent = msg;
  el.hidden = false;
  fatalKey = key || null;
}

function kesOfInput() {
  // "1,000" is a thousand, "10,50" is ten and a half: a comma beside a dot,
  // or with three digits after it, groups thousands; otherwise it is decimal.
  let v = $("amount").value.replace(/\s/g, "");
  v = v.includes(".") || /,\d{3}([^0-9]|$)/.test(v) ? v.replace(/,/g, "") : v.replace(/,/g, ".");
  const val = Number(v.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(val) || val <= 0) return null;
  const cur = $("pay-currency").value;
  if (cur === "KES" || !rates || !rates[cur]) return Math.round(val);
  return Math.round(val / rates[cur]);
}

function refreshReceive() {
  hideErr("pay-err");
  const kes = kesOfInput();
  const btn = $("btn-pay");
  if (terms && terms.satsMode) {
    const raw = Number(String($("amount").value).replace(/[^0-9]/g, ""));
    if (!Number.isInteger(raw) || raw <= 0) { $("receive").textContent = ""; btn.disabled = true; return; }
    $("receive").textContent = `${t("receive")} ${raw.toLocaleString("en-US")} ${t("satsUnit")}`;
    const ok = raw >= terms.satsMin && raw <= terms.satsMax;
    btn.disabled = !ok;
    if (!ok) {
      const el = $("pay-err");
      el.textContent = `${t("between")} ${terms.satsMin} ${t("and")} ${terms.satsMax} ${t("satsUnit")}.`;
      el.hidden = false;
    }
    return;
  }
  // Before paying, the payer sees only what the merchant will receive: no
  // sats figure, no fee line. The breakdown shows after the payment lands.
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

// The invoice view and its receipt poll live in the core (showInvoice);
// this face passes its words, its fetch and its paid screen.
function stopPoll() {
  if (payCtl) payCtl.stop();
  payCtl = null;
}

function setLine(id, text) {
  $(id).textContent = text || "";
  $(id).parentElement.hidden = !text;
}

function showPaid(d) {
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

function showSent(d) {
  $("view-invoice").hidden = true;
  $("view-paid").hidden = false;
  $("paid-title").textContent = `✓ ${t("sent")}`;
  $("paid-code").textContent = "";
  setLine("paid-sub", d.sats != null ? `${t("youPaid")} ${Number(d.sats).toLocaleString("en-US")} ${t("satsUnit")}` : "");
  setLine("paid-fee", "");
  setLine("paid-sats", d.address ? String(d.address) : "");
  toTop();
}

async function boot() {
  const applyLang = () => {
    Till.applyBase(lang, t);
    Till.paintPressed($("lang-en"), $("lang-sw"), lang);
    $("loading").textContent = t("loading");
    if (!$("fatal").hidden && fatalKey) fatal(t(fatalKey), fatalKey);
    if (terms) {
      const mark = $("pay-mark");
      mark.textContent = terms.verified ? "✓ " + t("confirmed") : t("notConfirmed");
      mark.className = "mark " + (terms.verified ? "ok" : "no");
      $("limits").textContent = terms.satsMode ? `${t("between")} ${terms.satsMin} ${t("and")} ${terms.satsMax} ${t("satsUnit")}.` : `${t("between")} ${kesFmt(terms.kesMin)} ${t("and")} ${kesFmt(terms.kesMax)}.`;
      refreshReceive();
    }
  };
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "kt.paylang", (l) => { lang = l; applyLang(); });

  Till.keepFocusedVisible();
  get("help").then((d) => {
    if (d && typeof d.help === "string" && d.help) {
      $("help-pay-contact").textContent = d.help;
      $("help-pay").hidden = false;
    }
  }).catch(() => { /* no help contact set, or offline: nothing shows */ });

  if (!id) {
    fatal(t("unknownQr"), "unknownQr");
    applyLang();
    return;
  }
  applyLang();
  let pay;
  try {
    pay = await get(`lnurlp/${encodeURIComponent(id)}`);
  } catch (e) {
    // Only a 404 means the QR is unknown. Anything else (Tando down, too many
    // requests, no connection) says what the server said, or to try again soon.
    fatal(e.status === 404 ? t("unknownQr") : e.said || (e.status ? t("tryLater") : e.message || t("tryLater")), e.status === 404 ? "unknownQr" : (!e.said && (e.status || !e.message)) ? "tryLater" : null);
    return;
  }
  try {
    const meta = JSON.parse(pay.metadata || "[]");
    const plain = (meta.find((m) => m[0] === "text/plain") || [])[1] || "";
    const cut = plain.indexOf("\n"); // names never hold a newline (oneLine), so this split is exact
    const mpesa = cut < 0 ? "" : plain.slice(0, cut);
    const shop = cut < 0 ? "" : plain.slice(cut + 1);
    if (pay.currency) {
      terms = {
        shop: shop || "", mpesa: mpesa || "", verified: pay.verified === true,
        kesMin: pay.currency.minSendable, kesMax: pay.currency.maxSendable, mult: pay.currency.multiplier,
      };
      if (!terms.shop || !(terms.kesMax >= terms.kesMin) || !(terms.mult > 0)) throw new Error("bad terms");
    } else {
      // A sats-settling shop: the amount is sats, straight to its Lightning
      // address. No M-Pesa name, no currency choice, no KES limits.
      terms = {
        shop: shop || "", mpesa: "", verified: pay.verified === true, satsMode: true,
        satsMin: Math.ceil((pay.minSendable || 0) / 1000), satsMax: Math.floor((pay.maxSendable || 0) / 1000),
      };
      if (!terms.shop || !(terms.satsMax >= terms.satsMin) || !(terms.satsMax >= 1)) throw new Error("bad terms");
      const cf = $("pay-currency").closest(".field");
      if (cf) cf.hidden = true;
    }
  } catch {
    fatal(t("tryLater"), "tryLater"); // a garbled answer is not an unknown QR
    return;
  }
  document.title = `${terms.shop} · Pay`;
  $("pay-shop").textContent = terms.shop;
  $("pay-mpesa").textContent = terms.mpesa;
  if (terms.satsMode) $("pay-mpesa").parentElement.hidden = true;
  applyLang();
  try {
    rates = (await get("rates")).rates;
  } catch {
    rates = null;
    $("pay-currency").value = "KES";
    $("pay-currency").disabled = true;
  }
  $("loading").hidden = true;
  $("view-pay").hidden = false;

  $("amount").addEventListener("input", refreshReceive);
  $("pay-currency").addEventListener("change", refreshReceive);
  refreshReceive();

  $("btn-pay").addEventListener("click", async () => {
    const satsMode = terms.satsMode === true;
    const kes = satsMode ? null : kesOfInput();
    const sats = satsMode ? Number(String($("amount").value).replace(/[^0-9]/g, "")) : null;
    if (satsMode ? (!Number.isInteger(sats) || sats < terms.satsMin || sats > terms.satsMax) : (kes == null || kes < terms.kesMin || kes > terms.kesMax)) return;
    $("btn-pay").disabled = true;
    hideErr("pay-err");
    try {
      const inv = await get(satsMode ? `lnurlp/${encodeURIComponent(id)}/cb?amount=${sats * 1000}` : `lnurlp/${encodeURIComponent(id)}/cb?amount=${kes}&currency=KES`);
      const pr = String(inv.pr || "").toUpperCase();
      if (!pr) throw new Error(t("tryAgain"));
      stopPoll();
      payCtl = Till.showInvoice({ pr, paymentHash: String(inv.paymentHash || inv.hash || ""), onSent: showSent, url: String((inv.successAction && inv.successAction.url) || ""),
        t, get, onPaid: showPaid,
        els: { pay: $("view-pay"), inv: $("view-invoice"), qr: $("inv-qr"), open: $("btn-open"),
          wait: $("wait-text"), copied: $("copied"), err: $("inv-err"), copy: $("btn-copy"), waitWrap: $("inv-wait") } });
      payHash = payCtl.hash;
    } catch (e) {
      const el = $("pay-err");
      el.textContent = e.message || t("tryAgain");
      el.hidden = false;
      $("btn-pay").disabled = false;
    }
  });

  $("link-amount").addEventListener("click", () => {
    stopPoll();
    $("view-invoice").hidden = true;
    $("view-pay").hidden = false;
    refreshReceive();
    toTop();
  });
  $("link-paid-new").addEventListener("click", () => {
    stopPoll();
    payHash = "";
    $("amount").value = "";
    hideErr("pay-err");
    $("view-paid").hidden = true;
    $("view-pay").hidden = false;
    refreshReceive();
    toTop();
    $("amount").focus();
  });
}

boot();

/* kTown merchant app: the QR screen and Settings. The shop face pack: its
words and its flow on the shared till core (/assets/till-core.js).
Everything rendered comes through textContent; innerHTML is only the QR
library's SVG and the core's static icons (no scripts, no handlers).
Talks only to this site's own API. */
"use strict";
const $ = Till.$;
const hideErr = Till.hideErr;
const setBusy = Till.setBusy;
const money = Till.money;
const fmtDate = (iso) => Till.fmtDate(iso, lang);

// The shop pack's own lines, over the core's shared app words.
const FACE_STR = {
  en: {
    honest: "kTown holds no money. Our payout partner converts sats to M-Pesa for a 1% fee.",
    tillTitle: "Till subscription",
    tillNone: "Not active. One month costs",
    tillActive: "Active until",
    tillPay: "Pay for a month",
    tillWaiting: "Waiting for payment. Pay the invoice, then this updates by itself.",
    tillPaid: "Paid. The till is active for a month.",
    shop: "Shop name",
    forgotPin: "Forgot your PIN? Ask kTown help to reset it.",
  },
  sw: {
    honest: "kTown haishiki pesa. Mshirika wetu wa malipo hubadilisha sats kuwa M-Pesa kwa asilimia 1.",
    tillTitle: "Usajili wa duka",
    tillNone: "Hujasajiliwa. Mwezi mmoja ni",
    tillActive: "Inaendelea hadi",
    tillPay: "Lipa mwezi mmoja",
    tillWaiting: "Inasubiri malipo. Lipa ankara, kisha hii itajisasisha.",
    tillPaid: "Imelipwa. Duka linaendelea kwa mwezi mmoja.",
    shop: "Jina la duka",
    forgotPin: "Umesahau PIN? Omba msaada wa kTown uiweke upya.",
  },
};
const STR = Till.mergeStr(Till.APP_STR, FACE_STR);
let lang = "en";
const t = Till.makeT(STR, () => lang);

// The shop pack's own server lines, over the core's shared ones.
const SW_ERR = { ...Till.SW_ERR_SHARED,
  "kTown is full for now.": "kTown imejaa kwa sasa.",
  "That number is already registered. Log in on the shop phone.": "Nambari hii imeshasajiliwa. Ingia kwenye simu ya duka.",
  "Sign in again on the shop phone.": "Ingia tena kwenye simu ya duka.",
};
const swErr = Till.makeSwErr(SW_ERR, () => lang);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/ktown/sw.js").then((reg) => {
  // Background updates: check every minute, on focus, and on return to the
  // tab. The till never reloads itself mid-trade; a ready update applies on
  // the next load instead of interrupting a sale.
  const check = () => { reg.update().catch(() => {}); };
  setInterval(check, 60_000);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
}).catch(() => {});

let merchant = null;
let rates = null;

async function api(path, { method = "GET", body = null, auth = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = "Bearer " + (localStorage.getItem("kt.session") || "");
  let r;
  try {
    r = await fetch("/api/ktown/" + path, { method, headers, body: body ? JSON.stringify(body) : null });
  } catch {
    throw new Error(t("noConn"));
  }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.success === false) {
    const e = new Error((d && d.error) || t("tryAgain"));
    e.status = r.status;
    throw e;
  }
  return d;
}

function showErr(id, e) {
  const el = $(id);
  el.textContent = e && e.message ? swErr(e.message) : t("tryAgain");
  el.hidden = false;
}
function showOk(id) {
  const el = $(id);
  el.textContent = t("saved");
  el.hidden = false;
}

function showScreen(which) {
  if (!merchant) which = "settings";
  // No account, no code: the QR tab hides until register or log in puts a
  // merchant in place, so it never sits there doing nothing.
  $("tab-qr").hidden = !merchant;
  $("screen-qr").hidden = which !== "qr";
  $("screen-settings").hidden = which !== "settings";
  $("tab-qr").hidden = !merchant;
  document.querySelector(".tabs").hidden = !merchant;
  $("tab-qr").setAttribute("aria-selected", String(which === "qr"));
  $("tab-settings").setAttribute("aria-selected", String(which === "settings"));
  const main = document.querySelector("main");
  if (main) main.scrollTop = 0;
}

function renderQR() {
  if (!merchant) return;
  $("qr-shop").textContent = merchant.shop;
  $("qr-mpesa").textContent = merchant.mpesaName;
  const mark = $("qr-mark");
  mark.textContent = merchant.verified ? "✓ " + t("confirmed") : t("notConfirmed");
  mark.className = "mark " + (merchant.verified ? "ok" : "no");
  $("qr-secure").hidden = merchant.claimed;
  if (!merchant.claimed) $("qr-secure").textContent = t("secureNote");
  $("qr").setAttribute("aria-label", "QR: " + merchant.shop);
  $("qr").innerHTML = Till.framedQr(`${merchant.payUrl}?lightning=${merchant.lnurl}`);
}

function renderSettings() {
  if (!merchant) return;
  if (document.activeElement !== $("s-shop")) $("s-shop").value = merchant.shop;
  if (document.activeElement !== $("s-mpesa")) $("s-mpesa").value = merchant.mpesaName;
  $("s-currency").value = merchant.currency;
  $("s-lang").value = merchant.lang;
  $("s-settle").value = merchant.settle === "sats" ? "sats" : "mpesa";
  $("s-lnwrap").hidden = merchant.settle !== "sats";
  if (document.activeElement !== $("s-lnaddr")) $("s-lnaddr").value = merchant.lnaddr || "";
  $("verify-hint").textContent = merchant.verified ? "✓ " + t("confirmed") : t("verifyHint");
  const till = merchant.till || {};
  $("till-status").textContent = till.active
    ? `${t("tillActive")} ${fmtDate(till.until)}.`
    : `${t("tillNone")} KSh ${Number(till.feeKes || 1500).toLocaleString("en-US")}.`;
}

function renderHistory(entries) {
  const ul = $("history-list");
  ul.innerHTML = "";
  $("hist-empty").hidden = entries.length > 0;
  if (!entries.length) $("hist-empty").textContent = t("histEmpty");
  for (const e of entries.slice(0, 50)) {
    const li = document.createElement("li");
    const left = document.createElement("div");
    const amt = document.createElement("div");
    amt.className = "amt";
    const kes = e.status === "completed" && e.kesReceived != null ? e.kesReceived : e.kesExpected;
    let line = e.status === "sent" ? `${Number(e.sats || 0).toLocaleString("en-US")} ${t("satsUnit")}` : money(kes, "KES");
    if (e.status !== "sent" && merchant.currency !== "KES" && rates && rates[merchant.currency])
      line += `  ≈ ${money(Math.round(kes * rates[merchant.currency] * 100) / 100, merchant.currency)}`;
    amt.textContent = line;
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = e.status === "sent" ? [e.address || "", fmtDate(e.at)].filter(Boolean).join(" · ") : e.mpesaCode ? `${e.mpesaCode} · ${fmtDate(e.confirmedAt || e.at)}` : fmtDate(e.at);
    left.append(amt, sub);
    // What landed and why: the fee the payer covered, quoted vs received
    // when they differ, or the wallet's own conversion that absorbed the fee.
    if (e.status === "completed" && e.kesReceived != null) {
      const det = document.createElement("div");
      det.className = "sub";
      if (e.mode === "msat") {
        det.textContent = t("histWallet");
      } else if (e.kesReceived < e.kesExpected) {
        det.textContent = `${t("quotedWord")} ${money(e.kesExpected, "KES")}, ${t("landedWord")} ${money(e.kesReceived, "KES")}`;
        det.className = "sub short";
      } else if (e.feeKes != null) {
        det.textContent = `${t("payerFee")} ${money(e.feeKes, "KES")} ${t("pctNote")}`;
      }
      if (det.textContent) left.append(det);
    }
    const st = document.createElement("div");
    st.className = "st " + ((e.status === "completed" || e.status === "sent") ? "done" : e.status === "failed" ? "fail" : "wait");
    st.textContent = e.status === "completed" ? t("received") : e.status === "sent" ? t("sent") : e.status === "failed" ? t("failed") : t("waiting");
    li.append(left, st);
    ul.append(li);
  }
}

async function loadHistory() {
  try {
    const d = await api("history", { auth: true });
    localStorage.setItem("kt.history", JSON.stringify(d.entries));
    if (merchant.currency !== "KES") {
      try {
        const r = await api("rates");
        rates = r.rates;
      } catch { rates = null; }
    } else rates = null;
    renderHistory(d.entries);
    pending.checkPending();
  } catch {
    try {
      renderHistory(JSON.parse(localStorage.getItem("kt.history") || "[]"));
    } catch { renderHistory([]); }
  }
}

// Pending payments ask the server while the app is open and on screen;
// the loop lives in the core, this face passes its stores and screens.
const pending = Till.startPendingWatch({
  historyKey: "kt.history", sessionKey: "kt.session", merchantKey: "kt.merchant",
  getMerchant: () => merchant,
  takeMerchant: (m) => { merchant = m; },
  check: () => api("check", { method: "POST", auth: true }),
  onEntries: renderHistory,
  renderAll: () => { renderQR(); renderSettings(); },
  onAuthDead: signOut,
});

function setMerchant(m) {
  merchant = m;
  if (m) {
    localStorage.setItem("kt.merchant", JSON.stringify(m));
    lang = m.lang || "en";
    $("signed-out").hidden = true;
    $("signed-in").hidden = false;
  } else {
    localStorage.removeItem("kt.merchant");
    localStorage.removeItem("kt.history");
    $("signed-out").hidden = false;
    $("signed-in").hidden = true;
  }
  applyLang();
  document.body.classList.toggle("signed-out", !m);
  if (m) {
    renderQR();
    renderSettings();
    loadHistory();
  }
  showScreen(m ? "qr" : "settings");
}

function applyLang() {
  Till.applyBase(lang, t);
  $("lang-toggle").hidden = Boolean(merchant);
  Till.paintPressed($("lang-en"), $("lang-sw"), lang);
  if (merchant) {
    renderQR();
    renderSettings();
    try {
      renderHistory(JSON.parse(localStorage.getItem("kt.history") || "[]"));
    } catch { /* history loads separately */ }
  }
}

async function boot() {
  lang = localStorage.getItem("kt.lang") || "en";
  $("tab-qr").addEventListener("click", () => showScreen("qr"));
  $("tab-settings").addEventListener("click", () => showScreen("settings"));
  Till.wirePrint({
    toQr: () => showScreen("qr"),
    sheet: $("print-sheet"), cardBtn: $("btn-print-card"), sheetBtn: $("btn-print-sheet"),
    getMerchant: () => merchant,
    makeCard: (m) => Till.buildCard({ shop: m.shop, fine: "Tunapokea Bitcoin · Any Lightning wallet · Shop gets M-Pesa", qrEl: $("qr") }),
  });
  $("btn-png").addEventListener("click", savePng);
  $("link-login").addEventListener("click", () => {
    $("f-login").hidden = false;
    $("link-login").hidden = true;
    $("f-login").scrollIntoView({ block: "nearest" });
  });
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "kt.lang", (l) => { lang = l; applyLang(); });

  $("f-register").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    hideErr("reg-err");
    if (!$("r-agree").checked) {
      showErr("reg-err", { message: t("agreeFirst") });
      return;
    }
    setBusy($("btn-register"), true);
    try {
      const q = new URLSearchParams(location.search);
      const d = await api("register", { method: "POST", body: {
        phone: $("r-phone").value, shop: $("r-shop").value, mpesaName: $("r-mpesa").value, settle: $("r-settle").value, lnaddr: $("r-lnaddr").value, pin: $("r-pin").value, agree: true, lang,
        ref: q.get("ref") || undefined, utm_source: q.get("utm_source") || undefined, utm_medium: q.get("utm_medium") || undefined, utm_campaign: q.get("utm_campaign") || undefined,
      } });
      localStorage.setItem("kt.session", d.session);
      setMerchant(d.merchant);
    } catch (e) { showErr("reg-err", e); }
    setBusy($("btn-register"), false);
  });

  $("f-login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    hideErr("login-err");
    $("forgot-pin").hidden = true;
    setBusy($("btn-login"), true);
    try {
      const d = await api("login", { method: "POST", body: { phone: $("l-phone").value, pin: $("l-pin").value } });
      localStorage.setItem("kt.session", d.session);
      setMerchant(d.merchant);
    } catch (e) {
      showErr("login-err", e);
      // Under the error: how to get a forgotten PIN reset, with the help contact when set.
      $("forgot-contact").textContent = localStorage.getItem("kt.help") || "";
      $("forgot-pin").hidden = false;
    }
    setBusy($("btn-login"), false);
  });

  $("f-names").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    hideErr("set-err");
    $("set-ok").hidden = true;
    setBusy($("btn-save"), true);
    try {
      const d = await api("settings", { method: "POST", auth: true,
        body: { shop: $("s-shop").value, mpesaName: $("s-mpesa").value, settle: $("s-settle").value, lnaddr: $("s-lnaddr").value } });
      setMerchant(d.merchant);
      showOk("set-ok");
    } catch (e) {
      if (e.status === 401) return signOut();
      showErr("set-err", e);
    }
    setBusy($("btn-save"), false);
  });

  const savePref = async (patch) => {
    try {
      const d = await api("settings", { method: "POST", auth: true, body: patch });
      setMerchant(d.merchant);
    } catch (e) {
      if (e.status === 401) return signOut();
      $("offline-note").hidden = false;
      renderSettings();
    }
  };
  $("s-currency").addEventListener("change", () => savePref({ currency: $("s-currency").value }));
  $("s-lang").addEventListener("change", () => savePref({ lang: $("s-lang").value }));
  $("s-settle").addEventListener("change", () => { $("s-lnwrap").hidden = $("s-settle").value !== "sats"; savePref({ settle: $("s-settle").value, lnaddr: $("s-lnaddr").value }); });
  $("r-settle").addEventListener("change", () => { $("r-lnwrap").hidden = $("r-settle").value !== "sats"; });

  $("f-pin").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    hideErr("pin-err");
    $("pin-ok").hidden = true;
    setBusy($("btn-pin"), true);
    try {
      await api("pin", { method: "POST", auth: true, body: { pin: $("p-new").value } });
      $("p-new").value = "";
      showOk("pin-ok");
    } catch (e) {
      if (e.status === 401) return signOut();
      showErr("pin-err", e);
    }
    setBusy($("btn-pin"), false);
  });

let tillPoll = null;
async function pollTill(hash, expiresAt) {
  clearTimeout(tillPoll);
  const until = expiresAt ? Date.parse(expiresAt) : Date.now() + 50 * 60e3;
  const step = async () => {
    if (Date.now() > until) { $("till-qr").hidden = true; return; }
    try {
      const d = await api("subscribe/check", { method: "POST", auth: true, body: { hash } });
      if (d.merchant) merchant = d.merchant;
      if (d.paid) {
        $("till-qr").hidden = true;
        const ok = $("till-ok"); ok.hidden = false; ok.textContent = t("tillPaid");
        renderSettings();
        return;
      }
    } catch { /* keep waiting while the screen is open */ }
    tillPoll = setTimeout(step, 4000);
  };
  step();
}

$("btn-till").addEventListener("click", async () => {
  hideErr("till-err");
  $("till-ok").hidden = true;
  try {
    const d = await api("subscribe", { method: "POST", auth: true });
    const box = $("till-qr");
    box.hidden = false;
    box.innerHTML = Till.framedQr(d.bolt11);
    $("till-status").textContent = t("tillWaiting");
    pollTill(d.hash, d.expiresAt);
  } catch (e) { showErr("till-err", e); }
});

  $("btn-signout").addEventListener("click", async () => {
    try {
      await api("lock", { method: "POST", auth: true });
    } catch { /* the local session ends either way */ }
    signOut();
  });

  window.addEventListener("online", () => refresh());
  window.addEventListener("offline", () => { $("offline-note").hidden = false; });

  Till.keepFocusedVisible();
  loadHelp();
  applyLang();
  if (!localStorage.getItem("kt.session")) {
    document.body.classList.add("signed-out");
    showScreen("settings");
    return;
  }
  if (!navigator.onLine) return bootOffline();
  try {
    const d = await api("me", { auth: true });
    setMerchant(d.merchant);
  } catch (e) {
    if (e.status === 401) return signOut();
    bootOffline(); // the network failed, not the session: run on saved data
  }
}

// No internet, no SIM: the QR and the card render locally from the saved
// account, history comes from its cache. Payments still land, because the
// customer's wallet and the M-Pesa SMS do the work.
function bootOffline() {
  try {
    const m = JSON.parse(localStorage.getItem("kt.merchant") || "null");
    if (!m) return signOut();
    setMerchant(m);
    $("offline-note").hidden = false;
  } catch {
    signOut();
  }
}

async function refresh() {
  $("offline-note").hidden = true;
  if (!localStorage.getItem("kt.session")) return;
  try {
    const d = await api("me", { auth: true });
    setMerchant(d.merchant);
  } catch {
    $("offline-note").hidden = false;
  }
}

// The pilot help contact (KTOWN_HELP), as plain text, cached for offline
// days. Nothing shows when Stanley has not set one.
async function loadHelp() {
  try {
    const d = await api("help");
    const contact = d && typeof d.help === "string" && d.help ? d.help : null;
    if (contact) {
      localStorage.setItem("kt.help", contact);
      showHelp(contact);
    } else {
      localStorage.removeItem("kt.help"); // Stanley removed it: forget it everywhere
    }
  } catch {
    showHelp(localStorage.getItem("kt.help")); // offline: the last known contact, if any
  }
}
function showHelp(contact) {
  if (!contact) return;
  $("help-app-contact").textContent = contact;
  $("help-app").hidden = false;
}

async function signOut() {
  localStorage.removeItem("kt.session");
  lang = localStorage.getItem("kt.lang") || "en";
  // Keep the merchant's words, forget the account.
  setMerchant(null);
  showScreen("settings");
}

// The printed card and the PNG file live in the core; this face passes
// its shop name and its error line.
async function savePng() {
  const svg = $("qr").querySelector(".tq > svg");
  $("qr-err").hidden = true;
  if (!svg || !merchant) return;
  Till.savePng({ svg, slug: Till.slugShop(merchant.shop, "ktown-qr"),
    errEl: $("qr-err"), btn: $("btn-png"), failText: t("pngFail") });
}

boot();

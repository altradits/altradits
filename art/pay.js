/* Mchoro buyer page: pick a work, pay its exact ticket, get a first-sale
receipt. M-Pesa sellers settle shillings through Tando; sats sellers
receive straight to their own address and the page says what it proved.
The studio face pack: its words and its flow on the shared till core
(/assets/till-core.js). Talks only to this site's own API. */
"use strict";
const $ = Till.$;
const hideErr = Till.hideErr;
const toTop = Till.scrollTop;
const kesFmt = Till.kesFmt;
const kesApprox = Till.kesApprox;

// The studio pack's own lines, over the core's shared pay words.
const FACE_STR = {
  en: {
    works: "Works",
    honest: "Mchoro holds no money. M-Pesa sales convert sats for a 1% rail fee. Sats sales go straight to the artist.",
    receive: "Artist receives", artistGets: "goes to the artist in full",
    pickOther: "Pick another work",
    paidRecv: "Artist received", failedPay: "Payment failed. Pick another work.",
    afterPayNote: "After paying, the artist's M-Pesa message confirms it.",
    noWorks: "This studio has no works yet. Ask the artist.",
    moreArtists: "More artists",
    rateDown: "The sats price is unavailable. Try again in a minute.",
    sentTitle: "Sent to the artist", sentSub: "Confirm receipt with them directly.",
    keptLine: "Direct sale: about KSh kept with the artist instead of a typical gallery cut.",
    fulfilIs: "Delivery",
    satsApprox: "about",
    ask: "Ask the artist", askTitle: "Ask the artist",
    askHint: "No account, no number. Your question travels sealed; only the artist opens it.",
    question: "Question", send: "Send", backToWorks: "Back to works",
    youAsked: "You asked", artistSaid: "The artist answered", sentQ: "Sent. Answers arrive on this phone.",
    noNpub: "This artist cannot take questions yet.",
  },
  sw: {
    works: "Kazi",
    honest: "Mchoro haishiki pesa. Mauzo ya M-Pesa hubadilisha sats kwa ada ya asilimia 1. Mauzo ya sats huenda moja kwa moja kwa msanii.",
    receive: "Msanii atapokea", artistGets: "huenda kwa msanii kikamilifu",
    pickOther: "Chagua kazi nyingine",
    paidRecv: "Msanii alipokea", failedPay: "Malipo yameshindikana. Chagua kazi nyingine.",
    afterPayNote: "Baada ya kulipa, ujumbe wa M-Pesa wa msanii ndio uthibitisho.",
    noWorks: "Studio hii haina kazi bado. Muulize msanii.",
    moreArtists: "Wasanii wengine",
    rateDown: "Bei ya sats haipatikani. Jaribu tena baada ya dakika moja.",
    sentTitle: "Imetumwa kwa msanii", sentSub: "Thibitisha kupokea moja kwa moja.",
    keptLine: "Mauzo ya moja kwa moja: takriban KSh zimebaki kwa msanii badala ya kata ya kawaida ya gallery.",
    fulfilIs: "Upokeaji",
    satsApprox: "takriban",
    ask: "Muulize msanii", askTitle: "Muulize msanii",
    askHint: "Hakuna akaunti, hakuna nambari. Swali lako husafiri limefungwa; msanii pekee hulifungua.",
    question: "Swali", send: "Tuma", backToWorks: "Rudi kwenye kazi",
    youAsked: "Uliuliza", artistSaid: "Msanii alijibu", sentQ: "Imetumwa. Majibu hufika kwenye simu hii.",
    noNpub: "Msanii huyu hawezi kupokea maswali bado.",
  },
};
const STR = Till.mergeStr(Till.PAY_STR, FACE_STR);
let lang = localStorage.getItem("art.paylang") || "en";
let fatalKey = null; // the fatal message's i18n key, when it has one
const t = Till.makeT(STR, () => lang);

const id = (location.pathname.match(/\/a\/([A-Za-z0-9_-]{1,80})/) || [])[1] || "";
let studio = null; // { shop, bio, works, settle, verified }
let picked = null; // the chosen work, or null for an open amount
let rates = null;
let payCtl = null; // the core's invoice handle ({ hash, stop }), while showing one
let payHash = null;

async function get(path) {
  let r;
  try {
    r = await fetch("/api/art/" + path, { headers: { Accept: "application/json" } });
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

function refreshPicked() {
  hideErr("pay-err");
  const btn = $("btn-pay");
  // Before paying, the buyer sees only what the artist will receive: no
  // sats figure, no fee line. The breakdown shows after the payment lands.
  if (!picked) {
    $("receive").textContent = "";
    btn.disabled = true;
    return;
  }
  $("receive").textContent = `${t("receive")} ${kesFmt(picked.kes)}`;
  if (studio.settle === "sats" && !(rates && Number(rates.btcKes) > 0)) {
    btn.disabled = true;
    const el = $("pay-err");
    el.textContent = t("rateDown");
    el.hidden = false;
    return;
  }
  btn.disabled = false;
}

// The invoice view and its receipt poll live in the core (showInvoice);
// this face passes its words, its fetch and its paid and sent screens.
function stopPoll() {
  if (payCtl) payCtl.stop();
  payCtl = null;
}

function setLine(id, text) {
  $(id).textContent = text || "";
  $(id).parentElement.hidden = !text;
}

function keptText(keptKes) {
  if (keptKes == null || keptKes <= 0) return "";
  // The typical gallery half, labeled typical: never stated as this sale's fact.
  return t("keptLine").replace("KSh", kesFmt(keptKes));
}

function showPaid(d) {
  $("view-invoice").hidden = true;
  $("view-paid").hidden = false;
  $("paid-title").textContent = `✓ ${t("paid")}`;
  $("paid-code").textContent = d.mpesaCode || "";
  setLine("paid-work", picked ? picked.title : "");
  setLine("paid-fulfil", picked ? `${t("fulfilIs")}: ${picked.fulfil}` : "");
  setLine("paid-sub", d.kes != null ? `${t("paidRecv")} ${kesFmt(d.kes)}` : "");
  setLine("paid-fee", d.kes != null && d.feeKes != null
    ? `${t("tandoFee")} ${t("about")} ${kesApprox(d.feeKes)} ${t("pctNote")}` : "");
  setLine("paid-sats", d.kes != null && d.feeKes != null && d.sats != null
    ? `${t("youPaid")} ${Number(d.sats).toLocaleString("en-US")} ${t("satsUnit")} (${t("about")} ${kesApprox(d.kes + d.feeKes)})` : "");
  setLine("paid-kept", keptText(d.keptKes));
  toTop();
}

function showSent(d) {
  $("view-invoice").hidden = true;
  $("view-sent").hidden = false;
  $("sent-title").textContent = `✓ ${t("sentTitle")}`;
  setLine("sent-work", picked ? picked.title : "");
  setLine("sent-fulfil", picked ? `${t("fulfilIs")}: ${picked.fulfil}` : "");
  setLine("sent-sub", `${t("sentSub")} ${d.address || ""}`.trim());
  setLine("sent-sats", d.sats != null ? `${t("youPaid")} ${Number(d.sats).toLocaleString("en-US")} ${t("satsUnit")}` : "");
  toTop();
}

// Buyer questions: asked sealed over Nostr, answered by the artist. The
// buyer's own words stay in a log on this phone; answers arrive over the
// relays. Same phone, same thread.
const LOG_KEY = "artdm_log_v1";
function threadLog() {
  try { return JSON.parse(localStorage.getItem(LOG_KEY) || "{}"); } catch { return {}; }
}
function logQuestion(studioId, text) {
  const log = threadLog();
  const mine = log[studioId] || [];
  mine.push({ text, at: Math.floor(Date.now() / 1000) });
  log[studioId] = mine.slice(-50);
  try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch { /* this phone keeps no log */ }
}
function sellerPubkey() {
  try {
    const d = window.NostrArt.nip19.decode(String((studio && studio.npub) || "").trim());
    return d.type === "npub" ? d.data : "";
  } catch { return ""; }
}
function bubble(who, text, at) {
  const card = document.createElement("div");
  card.className = "card";
  const w = document.createElement("p");
  w.className = "hint";
  let when = "";
  try { when = new Date(Number(at) * 1000).toLocaleString(); } catch { /* no date */ }
  w.textContent = when ? `${who} · ${when}` : who;
  const p = document.createElement("p");
  p.textContent = text;
  card.append(w, p);
  return card;
}
async function renderThread() {
  const box = $("ask-thread");
  box.innerHTML = "";
  const mine = (threadLog()[id] || []).map((q) => ({ who: t("youAsked"), text: q.text, at: q.at }));
  let answers = [];
  if (window.ArtDm && studio && studio.npub) {
    try {
      const from = sellerPubkey();
      answers = (await window.ArtDm.readReplies())
        .filter((r) => !from || r.from === from)
        .map((r) => ({ who: t("artistSaid"), text: r.text, at: r.at }));
    } catch { /* answers wait for the next visit */ }
  }
  const all = mine.concat(answers).sort((a, b) => a.at - b.at).slice(-50);
  for (const m of all) box.append(bubble(m.who, m.text, m.at));
}
function openAsk() {
  $("view-pay").hidden = true;
  $("view-ask").hidden = false;
  $("ask-shop").textContent = studio.shop;
  $("ask-ok").hidden = true;
  hideErr("ask-err");
  renderThread();
  toTop();
}

function renderWorks() {
  const box = $("works-list");
  box.innerHTML = "";
  for (const w of studio.works) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn ghost work" + (picked && picked.title === w.title ? " picked" : "");
    b.setAttribute("aria-pressed", String(Boolean(picked && picked.title === w.title)));
    const name = document.createElement("div");
    name.textContent = w.title;
    const price = document.createElement("div");
    price.className = "sub";
    price.textContent = `${kesFmt(w.kes)} · ${w.fulfil}`;
    b.append(name, price);
    if (w.id && w.img) {
      const pic = document.createElement("img");
      pic.src = `/api/art/img/${encodeURIComponent(id)}/${encodeURIComponent(w.id)}`;
      pic.alt = "";
      pic.loading = "lazy";
      b.append(pic);
    }
    b.addEventListener("click", () => {
      picked = w;
      renderWorks();
      refreshPicked();
    });
    box.append(b);
  }
}

async function boot() {
  const applyLang = () => {
    Till.applyBase(lang, t);
    Till.paintPressed($("lang-en"), $("lang-sw"), lang);
    $("loading").textContent = t("loading");
    if (!$("fatal").hidden && fatalKey) fatal(t(fatalKey), fatalKey);
  };
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "art.paylang", (l) => { lang = l; applyLang(); if (studio) renderWorks(); refreshPicked(); });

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
  try {
    studio = await get(`works/${encodeURIComponent(id)}`);
  } catch (e) {
    fatal(e.status === 404 ? t("unknownQr") : e.said || (e.status ? t("tryLater") : e.message || t("tryLater")), e.status === 404 ? "unknownQr" : (!e.said && (e.status || !e.message)) ? "tryLater" : null);
    return;
  }
  document.title = `${studio.shop} · Mchoro`;
  $("pay-shop").textContent = studio.shop;
  $("pay-mpesa").textContent = studio.bio || "";
  if (!studio.works.length) {
    fatal(t("noWorks"), "noWorks");
    return;
  }
  try {
    rates = await get("rates");
  } catch {
    rates = null;
  }
  $("loading").hidden = true;
  $("view-pay").hidden = false;
  renderWorks();
  refreshPicked();
  // Questions need the artist's address and the message library: without
  // either, the page never offers to ask.
  $("btn-ask-open").hidden = !studio.npub || !window.ArtDm;
  $("btn-ask-open").addEventListener("click", openAsk);
  $("link-ask-back").addEventListener("click", () => {
    $("view-ask").hidden = true;
    $("view-pay").hidden = false;
    toTop();
  });
  $("btn-ask-send").addEventListener("click", async () => {
    hideErr("ask-err");
    $("ask-ok").hidden = true;
    $("btn-ask-send").disabled = true;
    try {
      const text = $("ask-text").value;
      await window.ArtDm.sendQuestion(studio.npub, text);
      logQuestion(id, String(text).replace(/\s+/g, " ").trim());
      $("ask-text").value = "";
      $("ask-ok").textContent = t("sentQ");
      $("ask-ok").hidden = false;
      renderThread();
    } catch (e) {
      $("ask-err").textContent = (e && e.message) || t("tryAgain");
      $("ask-err").hidden = false;
    }
    $("btn-ask-send").disabled = false;
  });

  $("btn-pay").addEventListener("click", async () => {
    if (!picked) return;
    $("btn-pay").disabled = true;
    hideErr("pay-err");
    try {
      const inv = studio.settle === "sats"
        ? await get(`lnurlp/${encodeURIComponent(id)}/cb?amount=${satsForTicket(picked)}&work=${encodeURIComponent(picked.title)}`)
        : await get(`lnurlp/${encodeURIComponent(id)}/cb?amount=${picked.kes}&currency=KES&work=${encodeURIComponent(picked.title)}`);
      const pr = String(inv.pr || "").toUpperCase();
      if (!pr) throw new Error(t("tryAgain"));
      stopPoll();
      payCtl = Till.showInvoice({ pr, url: String((inv.successAction && inv.successAction.url) || ""),
        t, get, onPaid: showPaid, onSent: showSent,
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
    refreshPicked();
    toTop();
  });
  $("link-paid-new").addEventListener("click", () => {
    stopPoll();
    payHash = "";
    picked = null;
    hideErr("pay-err");
    $("view-paid").hidden = true;
    $("view-sent").hidden = true;
    $("view-pay").hidden = false;
    renderWorks();
    refreshPicked();
    toTop();
  });
  $("link-sent-new").addEventListener("click", () => {
    stopPoll();
    payHash = "";
    picked = null;
    hideErr("pay-err");
    $("view-sent").hidden = true;
    $("view-pay").hidden = false;
    renderWorks();
    refreshPicked();
    toTop();
  });
}

// Sats for a KES ticket on sats-settle sellers, from the display rate. The
// invoice carries exact sats; the KES figure stays an estimate on screen.
function satsForTicket(work) {
  const px = rates && rates.btcKes ? Number(rates.btcKes) : NaN;
  if (!Number.isFinite(px) || px <= 0) throw new Error(t("tryAgain"));
  return Math.max(1, Math.round((work.kes / px) * 100000000));
}

boot();

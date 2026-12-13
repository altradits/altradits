/* Mchoro studio app: the QR screen and Settings. Same till engine as kTown,
an artist face: bio, priced works, settle choice, savings kept. Everything
rendered comes through textContent; innerHTML is only the QR library's SVG
and the static icons below (no scripts, no handlers). Talks only to this
site's own API. */
"use strict";
const $ = (id) => document.getElementById(id);
// The Bitcoin QR code template: a level H code in ink inside an orange
// frame, with the Altradits logo centred on it on a white card (40% of the
// code's width, about a sixth of its height). Level H keeps 30% for repairs;
// the logo covers under 7% of the code. The printed card's top carries the
// Bitcoin mark (public domain) and "bitcoin".
const LOGO = "/assets/logo.png";
const BTC_MARK = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="#F7931A"/><g transform="rotate(14 32 32)" fill="#fff"><path d="M22 14h4v6h-4zM30 14h4v6h-4zM22 44h4v6h-4zM30 44h4v6h-4z"/><path d="M18 19h17.5c6 0 9.5 3 9.5 7.6 0 3.2-1.8 5.2-4.4 6 3.4.7 5.6 3 5.6 6.8 0 5-3.8 8.6-10.2 8.6H18v-5h3.5V24H18zm9.5 5v7h7c2.4 0 3.8-1.3 3.8-3.5S36.9 24 34.5 24zm0 12v7.3h7.8c2.7 0 4.2-1.4 4.2-3.7s-1.5-3.6-4.2-3.6z"/></g></svg>';
const PHONE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2.5"/><path d="M11 18h2"/><path d="M9 7h2v2H9zM13 7h2v2h-2zM9 11h2v2H9z"/></svg>';
const INK = "#1d1d1f";

const STR = {
  en: {
    qr: "QR", settings: "Settings", printCard: "Print card", printSheet: "Print sheet", savePng: "Save PNG",
    honest: "Mchoro holds no money. M-Pesa sales convert sats for a 1% rail fee. Sats sales go straight to you.",
    register: "Register", phone: "M-Pesa number", shop: "Artist name",
    mpesaName: "M-Pesa name (as M-Pesa shows it)", pin: "6-digit PIN",
    bio: "Bio line", works: "Works", worksHint: "Up to 5 priced works. Each needs a title, a KES price, and one line saying how the buyer gets it.",
    workTitle: "Title", workPrice: "Price (KES)", workKind: "Kind", workFulfil: "Buyer gets it by",
    addWork: "Add work", removeWork: "Remove",
    settle: "How buyers pay you", settleMpesa: "M-Pesa (1% rail fee)", settleSats: "Sats to my own wallet (no fee)",
    lnaddr: "Your Lightning address", lnaddrHint: "Free at Blink, WoS or Alby. No ID needed.",
    savings: "Kept", savingsLine: "direct sales kept you extra to date, versus a typical gallery half",
    billing: "Till fee", billPay: "Pay", billClaim: "I sent it", billHash: "Payment hash (from your wallet)",
    billWalletNote: "Node offline: send the exact sats to the address shown, then paste the hash.",
    copyBill: "Copy invoice", billNone: "No fees due.", billPaid: "Paid", billPending: "Pending check",
    billReceipt: "Receipt", billOverdue: "Overdue", billCredit: "credit",
    agree1: "I agree to the", agree2: "terms", agreeFirst: "Tick 'I agree' to the terms first.",
    helpIs: "Help", helpLink: "Questions and answers",
    registerBtn: "Register this number", havePin: "Already registered? Log in",
    login: "Log in", loginBtn: "Log in", names: "Names", save: "Save",
    prefs: "Display", currency: "Currency", language: "Language",
    newPin: "New PIN", setPin: "Set PIN", history: "History", signout: "Sign out",
    confirmed: "Confirmed M-Pesa name", notConfirmed: "M-Pesa name not yet confirmed",
    secureNote: "The first payment secures this number.",
    verifyHint: "Type it exactly as M-Pesa shows it. The first payment confirms it.",
    saved: "Saved.", histEmpty: "No payments yet.",
    received: "Received", waiting: "Waiting", failed: "Failed", sent: "Sent",
    sentTo: "Sent to", confirmWith: "Confirm receipt with the buyer directly.",
    payerFee: "Payer covered", pctNote: "(1%)",
    quotedWord: "Quoted", landedWord: "received",
    histWallet: "Paid from a wallet in sats. The payout partner's 1% came out of the shillings.",
    noConn: "No connection. Try again.",
    tryAgain: "Something went wrong. Try again.",
    offlineNote: "Offline. Showing saved data.",
    pngFail: "PNG failed. Try again.",
    forgotPin: "Forgot your PIN? Ask art help to reset it.",
    messages: "Messages", msgHint: "Buyer questions, newest first. Buyers stay nameless: answer here, never ask for their number.",
    msgEmpty: "No questions yet.", reply: "Reply", answer: "Answer", send: "Send", back: "Back", sent: "Sent.",
    answering: "Answering", msgKeys: "Message address",
    msgKeysHint: "Buyer questions arrive at this address. New address ends old threads: use it when strangers bother you.",
    newAddress: "New address",
  },
  sw: {
    qr: "QR", settings: "Mipangilio", printCard: "Chapisha kadi", printSheet: "Chapisha karatasi", savePng: "Hifadhi PNG",
    honest: "Mchoro haishiki pesa. Mauzo ya M-Pesa hubadilisha sats kwa ada ya asilimia 1. Mauzo ya sats huenda moja kwa moja kwako.",
    register: "Jisajili", phone: "Nambari ya M-Pesa", shop: "Jina la msanii",
    mpesaName: "Jina la M-Pesa (kama M-Pesa)", pin: "PIN ya tarakimu 6",
    bio: "Sentensi ya wasifu", works: "Kazi", worksHint: "Hadi kazi 5 zenye bei. Kila moja inahitaji kichwa, bei ya KES, na mstari mmoja wa jinsi mnunuzi ataipata.",
    workTitle: "Kichwa", workPrice: "Bei (KES)", workKind: "Aina", workFulfil: "Mnunuzi ataipata kwa",
    addWork: "Ongeza kazi", removeWork: "Ondoa",
    settle: "Wanunuzi wakulipe vipi", settleMpesa: "M-Pesa (ada ya asilimia 1)", settleSats: "Sats kwenye pochi yangu (bila ada)",
    lnaddr: "Anwani yako ya Lightning", lnaddrHint: "Bure kwa Blink, WoS au Alby. Hakuna kitambulisho kinachohitajika.",
    savings: "Umebakiwa", savingsLine: "mauzo ya moja kwa moja yamekupunza ziada hadi sasa, dhidi ya nusu ya kawaida ya gallery",
    billing: "Ada ya till", billPay: "Lipa", billClaim: "Nimetuma", billHash: "Hash ya malipo (kutoka pochi yako)",
    billWalletNote: "Nodi haipatikani: tuma sats kamili kwa anwani iliyoonyeshwa, kisha bandika hash.",
    copyBill: "Nakili ankara", billNone: "Hakuna ada.", billPaid: "Imelipwa", billPending: "Inasubiri ukaguzi",
    billReceipt: "Risiti", billOverdue: "Imechelewa", billCredit: "akiba",
    agree1: "Nakubali", agree2: "masharti", agreeFirst: "Weka tiki 'Nakubali' masharti kwanza.",
    helpIs: "Msaada", helpLink: "Maswali na majibu",
    registerBtn: "Sajili nambari hii", havePin: "Umeshajisajili? Ingia",
    login: "Ingia", loginBtn: "Ingia", names: "Majina", save: "Hifadhi",
    prefs: "Muonekano", currency: "Sarafu", language: "Lugha",
    newPin: "PIN mpya", setPin: "Weka PIN", history: "Historia", signout: "Toka",
    confirmed: "Jina la M-Pesa limethibitishwa", notConfirmed: "Jina la M-Pesa halijathibitishwa",
    secureNote: "Malipo ya kwanza yatailinda nambari hii.",
    verifyHint: "Andika kama M-Pesa inavyoonyesha. Malipo ya kwanza yatalithibitisha.",
    saved: "Imehifadhiwa.", histEmpty: "Hakuna malipo bado.",
    received: "Imepokelewa", waiting: "Inasubiri", failed: "Imeshindikana", sent: "Imetumwa",
    sentTo: "Imetumwa kwa", confirmWith: "Thibitisha kupokea moja kwa moja.",
    payerFee: "Mlipaji alilipa", pctNote: "(asilimia 1)",
    quotedWord: "Bei", landedWord: "zimefika",
    histWallet: "Imelipwa kutoka pochi kwa sats. Asilimia 1 ya mshirika wa malipo ilitoka kwenye shilingi.",
    noConn: "Hakuna mtandao. Jaribu tena.",
    tryAgain: "Kuna tatizo. Jaribu tena.",
    offlineNote: "Nje ya mtandao. Inaonyesha data iliyohifadhiwa.",
    pngFail: "PNG imeshindikana. Jaribu tena.",
    forgotPin: "Umesahau PIN? Omba msaada wa sanaa uiweke upya.",
    messages: "Ujumbe", msgHint: "Maswali ya wanunuzi, mapya kwanza. Wanunuzi hawajulikani: jibu hapa, usiombe nambari yao.",
    msgEmpty: "Hakuna maswali bado.", reply: "Jibu", answer: "Jibu", send: "Tuma", back: "Rudi", sent: "Imetumwa.",
    answering: "Unamjibu", msgKeys: "Anwani ya ujumbe",
    msgKeysHint: "Maswali ya wanunuzi hufika kwenye anwani hii. Anwani mpya humaliza mazungumzo ya zamani: itumie wageni wakikusumbua.",
    newAddress: "Anwani mpya",
  },
};
let lang = "en";
const t = (k) => (STR[lang] && STR[lang][k]) || STR.en[k] || k;

// The server answers in English. The common lines are shown in Kiswahili
// when the app is in Kiswahili; anything else stays as the server said it.
const SW_ERR = {
  "Wrong number or PIN.": "Nambari au PIN si sahihi.",
  "Wrong PIN. Try again in 15 minutes.": "PIN si sahihi. Jaribu tena baada ya dakika 15.",
  "Enter an M-Pesa number, like 07XX XXX XXX.": "Weka nambari ya M-Pesa, kama 07XX XXX XXX.",
  "Studios are full for now.": "Studio zimejaa kwa sasa.",
  "The payout service isn't reachable right now. Try again in a minute.": "Huduma ya malipo haipatikani kwa sasa. Jaribu tena baada ya dakika moja.",
  "That number is already registered. Log in on the studio phone.": "Nambari hii imeshasajiliwa. Ingia kwenye simu ya studio.",
  "That number isn't set up for M-Pesa delivery.": "Nambari hii haijawekwa kupokea M-Pesa.",
  "Choose a 6-digit PIN.": "Chagua PIN ya tarakimu 6.",
  "Too many attempts. Try again in an hour.": "Majaribio yamezidi. Jaribu tena baada ya saa moja.",
  "Sign in again on the studio phone.": "Ingia tena kwenye simu ya studio.",
};
function swErr(msg) {
  if (lang !== "sw") return msg;
  if (SW_ERR[msg]) return SW_ERR[msg];
  const wait = /^Too many wrong PINs\. Try again in (\d+) minutes\.$/.exec(msg);
  return wait ? `PIN zisizo sahihi zimezidi. Jaribu tena baada ya dakika ${wait[1]}.` : msg;
}
const SYM = { KES: "KSh ", USD: "$", EUR: "€", UGX: "USh ", TZS: "TSh " };
const money = (n, code) => `${SYM[code] || `${code} `}${Number(n).toLocaleString("en-US")}`;
const KINDS = ["music", "film", "art", "photo", "fashion", "words", "craft", "stage", "other"];

let merchant = null;
let rates = null;

async function api(path, { method = "GET", body = null, auth = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = "Bearer " + (localStorage.getItem("art.session") || "");
  let r;
  try {
    r = await fetch("/api/art/" + path, { method, headers, body: body ? JSON.stringify(body) : null });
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
const hideErr = (id) => { $(id).hidden = true; };
function showOk(id) {
  const el = $(id);
  el.textContent = t("saved");
  el.hidden = false;
}

const shortNpub = (n) => (typeof n === "string" && n.length > 16 ? `${n.slice(0, 10)}…${n.slice(-4)}` : n || "?");
const whenOf = (at) => {
  try { return new Date(Number(at) * 1000).toLocaleString(); } catch { return ""; }
};

function renderNpub() {
  if (!merchant) return;
  $("npub-line").textContent = merchant.npub || "";
}

async function loadInbox() {
  if (!merchant) return;
  hideErr("msg-err");
  $("f-reply").hidden = true;
  $("msg-list").hidden = false;
  const box = $("msg-list");
  box.innerHTML = "";
  let messages;
  try {
    messages = (await api("dm/inbox", { auth: true })).messages || [];
  } catch (e) {
    if (e.status === 401) return signOut();
    showErr("msg-err", e);
    return;
  }
  if (!messages.length) {
    const p = document.createElement("p");
    p.className = "receive";
    p.textContent = t("msgEmpty");
    box.append(p);
    return;
  }
  for (const m of messages) {
    const card = document.createElement("div");
    card.className = "card";
    const who = document.createElement("p");
    who.className = "hint";
    who.textContent = `${shortNpub(m.npub)} · ${whenOf(m.at)}`;
    const text = document.createElement("p");
    text.textContent = m.text;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn ghost";
    btn.textContent = t("reply");
    btn.addEventListener("click", () => {
      $("msg-to").value = m.npub;
      $("reply-to").textContent = `${t("answering")} ${shortNpub(m.npub)}`;
      $("msg-text").value = "";
      hideErr("reply-err");
      $("reply-ok").hidden = true;
      box.hidden = true;
      $("f-reply").hidden = false;
      $("msg-text").focus();
    });
    card.append(who, text, btn);
    box.append(card);
  }
}

function showScreen(which) {
  if (!merchant) which = "settings";
  $("screen-qr").hidden = which !== "qr";
  $("screen-messages").hidden = which !== "messages";
  $("screen-settings").hidden = which !== "settings";
  $("tab-qr").hidden = !merchant;
  $("tab-messages").hidden = !merchant;
  document.querySelector(".tabs").hidden = !merchant;
  $("tab-qr").setAttribute("aria-selected", String(which === "qr"));
  $("tab-messages").setAttribute("aria-selected", String(which === "messages"));
  $("tab-settings").setAttribute("aria-selected", String(which === "settings"));
  if (which === "messages") loadInbox();
  const main = document.querySelector("main");
  if (main) main.scrollTop = 0;
}

// The code in ink on white, with the logo centred on it on a white card.
function framedQr(text) {
  const qr = qrcode(0, "H");
  qr.addData(text);
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true }).replace('fill="black"', `fill="${INK}"`);
  return `<div class="tq">${svg}<div class="tq-mid"><img src="${LOGO}" alt="" width="325" height="119"></div></div>`;
}

function drawQR(text) {
  $("qr").innerHTML = framedQr(text);
}

function renderQR() {
  if (!merchant) return;
  $("qr-shop").textContent = merchant.shop;
  $("qr-mpesa").textContent = merchant.bio || merchant.mpesaName;
  const mark = $("qr-mark");
  // Sats-only sellers never touch M-Pesa: the name mark would lie, so hide it.
  mark.hidden = merchant.settle === "sats";
  mark.textContent = merchant.verified ? "✓ " + t("confirmed") : t("notConfirmed");
  mark.className = "mark " + (merchant.verified ? "ok" : "no");
  $("qr-secure").hidden = merchant.claimed;
  if (!merchant.claimed) $("qr-secure").textContent = t("secureNote");
  $("qr").setAttribute("aria-label", "QR: " + merchant.shop);
  drawQR(`${merchant.payUrl}?lightning=${merchant.lnurl}`);
}

function renderSettings() {
  if (!merchant) return;
  renderNpub();
  if (document.activeElement !== $("s-shop")) $("s-shop").value = merchant.shop;
  if (document.activeElement !== $("s-mpesa")) $("s-mpesa").value = merchant.mpesaName;
  if (document.activeElement !== $("s-bio")) $("s-bio").value = merchant.bio || "";
  $("s-currency").value = merchant.currency;
  $("s-lang").value = merchant.lang;
  $("verify-hint").textContent = merchant.verified ? "✓ " + t("confirmed") : t("verifyHint");
  const settle = $("s-settle");
  if (settle) settle.value = merchant.settle || "mpesa";
  if (document.activeElement !== $("s-lnaddr")) $("s-lnaddr").value = merchant.lnaddr || "";
  renderWorksEditor();
}

function fmtDate(iso) {
  return new Date(iso).toLocaleString(lang === "sw" ? "sw-KE" : "en-KE", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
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
    if (e.mode === "direct") {
      amt.textContent = `${Number(e.sats).toLocaleString("en-US")} sats → ${e.address || ""}`;
    } else {
      const kes = e.status === "completed" && e.kesReceived != null ? e.kesReceived : e.kesExpected;
      let line = money(kes, "KES");
      if (merchant.currency !== "KES" && rates && rates[merchant.currency])
        line += `  ≈ ${money(Math.round(kes * rates[merchant.currency] * 100) / 100, merchant.currency)}`;
      amt.textContent = line;
    }
    const sub = document.createElement("div");
    sub.className = "sub";
    const bits = [];
    if (e.work) bits.push(e.work);
    bits.push(e.mpesaCode ? `${e.mpesaCode} · ${fmtDate(e.confirmedAt || e.at)}` : fmtDate(e.at));
    sub.textContent = bits.join(" · ");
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
    if (e.mode === "direct") {
      const det = document.createElement("div");
      det.className = "sub";
      det.textContent = `${t("sentTo")} ${e.address || ""}. ${t("confirmWith")}`;
      left.append(det);
    }
    const st = document.createElement("div");
    st.className = "st " + (e.status === "completed" ? "done" : e.status === "failed" ? "fail" : e.status === "sent" ? "sent" : "wait");
    st.textContent = e.status === "completed" ? t("received") : e.status === "failed" ? t("failed") : e.status === "sent" ? t("sent") : t("waiting");
    li.append(left, st);
    ul.append(li);
  }
}

async function loadHistory() {
  try {
    const d = await api("history", { auth: true });
    localStorage.setItem("art.history", JSON.stringify(d.entries));
    if (merchant.currency !== "KES") {
      try {
        const r = await api("rates");
        rates = r.rates;
      } catch { rates = null; }
    } else rates = null;
    renderHistory(d.entries);
    checkPending();
  } catch {
    try {
      renderHistory(JSON.parse(localStorage.getItem("art.history") || "[]"));
    } catch { renderHistory([]); }
  }
}

async function loadSavings() {
  try {
    const d = await api("savings", { auth: true });
    localStorage.setItem("art.savings", JSON.stringify(d));
    renderSavings(d);
  } catch {
    try {
      renderSavings(JSON.parse(localStorage.getItem("art.savings") || "null"));
    } catch { renderSavings(null); }
  }
}

function renderSavings(d) {
  const el = $("savings-line");
  if (!d || !d.sales) {
    el.textContent = "";
    return;
  }
  el.textContent = `${d.sales} · ${money(d.keptKes, "KES")} ${t("savingsLine")}`;
}

let billDues = [];
let billBolt11 = "";
let billPoll = null;

function renderBills(data) {
  const box = $("bill-list");
  box.innerHTML = "";
  billDues = (data && data.dues) || [];
  const banner = $("bill-banner");
  if (data && data.status && !data.status.ok) {
    banner.textContent = data.status.reason;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
  if (!billDues.length) {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = t("billNone");
    box.append(p);
  }
  for (const d of billDues) {
    const row = document.createElement("div");
    row.className = "bill-row";
    const left = document.createElement("div");
    const state = d.status === "paid" ? t("billPaid") : d.claim && d.claim.status === "open" ? t("billPending") : t("billOverdue");
    left.textContent = `${d.month} · ${money(d.kesFee, "KES")} · ${state}${d.receiptNo ? ` · ${t("billReceipt")} ${d.receiptNo}` : ""}`;
    row.append(left);
    if (d.status !== "paid") {
      const pay = document.createElement("button");
      pay.type = "button";
      pay.className = "btn small";
      pay.textContent = t("billPay");
      pay.addEventListener("click", () => payBill(d.month));
      row.append(pay);
    }
    box.append(row);
  }
  if (data && data.creditKes > 0) {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = `${money(data.creditKes, "KES")} ${t("billCredit")}`;
    box.append(p);
  }
}

async function loadBills() {
  try {
    renderBills(await api("bill", { auth: true }));
  } catch { /* billing loads with the next refresh */ }
}

function stopBillPoll() {
  if (billPoll) clearInterval(billPoll);
  billPoll = null;
}

async function payBill(month) {
  hideErr("bill-err");
  $("bill-ok").hidden = true;
  $("bill-qr").hidden = true;
  $("bill-addr").hidden = true;
  try {
    const d = await api("bill/pay", { method: "POST", auth: true, body: { month } });
    const due = d.due || {};
    if (!due.bolt11) throw new Error(t("tryAgain"));
    billBolt11 = String(due.bolt11).toUpperCase();
    drawQR($("bill-qr"), billBolt11);
    $("bill-qr").hidden = false;
    stopBillPoll();
    let n = 0;
    billPoll = setInterval(async () => {
      if (++n > 100) {
        stopBillPoll();
        return;
      }
      try {
        const s = await api(`bill/check?month=${encodeURIComponent(month)}`, { auth: true });
        if (s.due && s.due.status === "paid") {
          stopBillPoll();
          $("bill-ok").textContent = `${t("billPaid")} · ${t("billReceipt")} ${s.due.receiptNo || ""}`.trim();
          $("bill-ok").hidden = false;
          loadBills();
        }
      } catch { /* keep waiting through blips */ }
    }, 3000);
  } catch (e) {
    if (e.status === 503) {
      // Node offline: show the wallet address path instead of failing.
      try {
        const a = await api("bill/address", { auth: true });
        $("bill-addr").textContent = a.address || "";
        $("bill-addr").hidden = false;
      } catch { /* address endpoint failed too; the error below says enough */ }
    }
    showErr("bill-err", e);
  }
}

async function claimBill() {
  hideErr("bill-err");
  $("bill-ok").hidden = true;
  const open = billDues.find((d) => d.status !== "paid");
  if (!open) return;
  try {
    await api("bill/claim", { method: "POST", auth: true, body: { month: open.month, hash: $("bill-claim-hash").value } });
    $("bill-claim-hash").value = "";
    $("bill-ok").textContent = t("billPending");
    $("bill-ok").hidden = false;
    loadBills();
  } catch (e) {
    showErr("bill-err", e);
  }
}

// A buyer who scans the printed QR straight from a wallet never opens the
// pay page, so nothing else asks Tando whether that payment landed. While the
// app is open and on screen, it asks for this artist's own newest pending
// payments (the server picks them, at most 5) and History updates in place.
const CHECK_EVERY = 20e3;
const RECENT_MS = 3 * 864e5; // the server only asks about the last three days
let checking = false;
function hasPending() {
  try {
    return JSON.parse(localStorage.getItem("art.history") || "[]")
      .some((e) => e && e.status === "pending" && Date.now() - Date.parse(e.at) < RECENT_MS);
  } catch { return false; }
}
async function checkPending() {
  if (checking || !merchant || !localStorage.getItem("art.session")) return;
  if (document.visibilityState !== "visible" || !navigator.onLine || !hasPending()) return;
  checking = true;
  try {
    const d = await api("check", { method: "POST", auth: true });
    localStorage.setItem("art.history", JSON.stringify(d.entries));
    renderHistory(d.entries);
    if (d.merchant && (d.merchant.verified !== merchant.verified || d.merchant.claimed !== merchant.claimed)) {
      merchant = d.merchant;
      localStorage.setItem("art.merchant", JSON.stringify(merchant));
      renderQR();
      renderSettings();
    }
  } catch (e) {
    if (e.status === 401) signOut();
  } finally {
    checking = false;
  }
}
setInterval(checkPending, CHECK_EVERY);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkPending(); });

function setMerchant(m) {
  merchant = m;
  if (m) {
    localStorage.setItem("art.merchant", JSON.stringify(m));
    lang = m.lang || "en";
    $("signed-out").hidden = true;
    $("signed-in").hidden = false;
  } else {
    localStorage.removeItem("art.merchant");
    localStorage.removeItem("art.history");
    localStorage.removeItem("art.savings");
    $("signed-out").hidden = false;
    $("signed-in").hidden = true;
  }
  applyLang();
  document.body.classList.toggle("signed-out", !m);
  if (m) {
    renderQR();
    renderSettings();
    loadHistory();
    loadSavings();
    loadBills();
  }
  showScreen(m ? "qr" : "settings");
}

function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $("lang-toggle").hidden = Boolean(merchant);
  $("lang-en").setAttribute("aria-pressed", String(lang === "en"));
  $("lang-sw").setAttribute("aria-pressed", String(lang === "sw"));
  if (merchant) {
    renderQR();
    renderSettings();
    try {
      renderHistory(JSON.parse(localStorage.getItem("art.history") || "[]"));
    } catch { /* history loads separately */ }
    try {
      renderSavings(JSON.parse(localStorage.getItem("art.savings") || "null"));
    } catch { /* savings loads separately */ }
  }
}

function setBusy(btn, busy) {
  btn.disabled = busy;
}

// The works editor: up to 5 rows of title, price, kind and fulfil line,
// saved together through settings. Drafts live only in the form.
function renderWorksEditor() {
  const box = $("works-list");
  const drafts = Array.isArray(merchant.works) && merchant.works.length ? merchant.works : [{}];
  box.innerHTML = "";
  drafts.slice(0, 5).forEach((w) => {
    const row = document.createElement("div");
    row.className = "work-row";
    const title = document.createElement("input");
    title.value = w.title || "";
    title.maxLength = 80;
    title.placeholder = t("workTitle");
    title.setAttribute("aria-label", t("workTitle"));
    const kes = document.createElement("input");
    kes.value = w.kes || "";
    kes.inputMode = "numeric";
    kes.placeholder = t("workPrice");
    kes.setAttribute("aria-label", t("workPrice"));
    const kind = document.createElement("select");
    kind.setAttribute("aria-label", t("workKind"));
    for (const k of KINDS) {
      const o = document.createElement("option");
      o.value = k;
      o.textContent = k;
      kind.append(o);
    }
    kind.value = KINDS.includes(w.kind) ? w.kind : "other";
    const fulfil = document.createElement("input");
    fulfil.value = w.fulfil || "";
    fulfil.maxLength = 140;
    fulfil.placeholder = t("workFulfil");
    fulfil.setAttribute("aria-label", t("workFulfil"));
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn small ghost";
    del.textContent = t("removeWork");
    del.addEventListener("click", () => { row.remove(); });
    row.append(title, kes, kind, fulfil, del);
    box.append(row);
  });
  $("btn-work-add").disabled = box.children.length >= 5;
}

function collectWorks() {
  const rows = [...$("works-list").children];
  const works = [];
  for (const row of rows) {
    const [title, kes, kind, fulfil] = [row.children[0].value, row.children[1].value, row.children[2].value, row.children[3].value];
    if (!title.trim() && !String(kes).trim() && !fulfil.trim()) continue;
    works.push({ title: title.trim(), kes: Number(String(kes).replace(/[^0-9]/g, "")), kind, fulfil: fulfil.trim() });
  }
  return works;
}

async function boot() {
  lang = localStorage.getItem("art.lang") || "en";
  $("tab-qr").addEventListener("click", () => showScreen("qr"));
  $("tab-messages").addEventListener("click", () => showScreen("messages"));
  $("tab-settings").addEventListener("click", () => showScreen("settings"));
  $("btn-print-card").addEventListener("click", () => {
    showScreen("qr");
    buildSheet(1);
    document.body.dataset.print = "a6";
    setTimeout(() => window.print(), 50);
  });
  $("btn-print-sheet").addEventListener("click", () => {
    showScreen("qr");
    buildSheet(4);
    document.body.dataset.print = "a4";
    setTimeout(() => window.print(), 50);
  });
  window.addEventListener("afterprint", () => {
    delete document.body.dataset.print;
    const sheet = $("print-sheet");
    sheet.innerHTML = "";
    sheet.hidden = true;
  });
  $("btn-png").addEventListener("click", savePng);
  $("link-login").addEventListener("click", () => {
    $("f-login").hidden = false;
    $("link-login").hidden = true;
    $("f-login").scrollIntoView({ block: "nearest" });
  });
  const setLang = (l) => {
    lang = l;
    localStorage.setItem("art.lang", l);
    applyLang();
  };
  $("lang-en").addEventListener("click", () => setLang("en"));
  $("lang-sw").addEventListener("click", () => setLang("sw"));

  $("f-register").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    hideErr("reg-err");
    if (!$("r-agree").checked) {
      showErr("reg-err", { message: t("agreeFirst") });
      return;
    }
    setBusy($("btn-register"), true);
    try {
      const d = await api("register", { method: "POST", body: {
        phone: $("r-phone").value, shop: $("r-shop").value, mpesaName: $("r-mpesa").value, pin: $("r-pin").value, agree: true, lang,
        bio: $("r-bio").value, settle: $("r-settle").value, lnaddr: $("r-lnaddr").value,
      } });
      localStorage.setItem("art.session", d.session);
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
      localStorage.setItem("art.session", d.session);
      setMerchant(d.merchant);
    } catch (e) {
      showErr("login-err", e);
      // Under the error: how to get a forgotten PIN reset, with the help contact when set.
      $("forgot-contact").textContent = localStorage.getItem("art.help") || "";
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
        body: { shop: $("s-shop").value, mpesaName: $("s-mpesa").value, bio: $("s-bio").value } });
      setMerchant(d.merchant);
      showOk("set-ok");
    } catch (e) {
      if (e.status === 401) return signOut();
      showErr("set-err", e);
    }
    setBusy($("btn-save"), false);
  });

  $("btn-work-add").addEventListener("click", () => {
    if (!merchant) return;
    merchant = { ...merchant, works: [...(merchant.works || []), {}].slice(0, 5) };
    renderWorksEditor();
  });
  $("f-works").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    hideErr("works-err");
    $("works-ok").hidden = true;
    setBusy($("btn-works"), true);
    try {
      const d = await api("settings", { method: "POST", auth: true, body: { works: collectWorks() } });
      setMerchant(d.merchant);
      showOk("works-ok");
    } catch (e) {
      if (e.status === 401) return signOut();
      showErr("works-err", e);
    }
    setBusy($("btn-works"), false);
  });

  $("f-settle").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    hideErr("settle-err");
    $("settle-ok").hidden = true;
    setBusy($("btn-settle"), true);
    try {
      const d = await api("settings", { method: "POST", auth: true,
        body: { settle: $("s-settle").value, lnaddr: $("s-lnaddr").value } });
      setMerchant(d.merchant);
      showOk("settle-ok");
    } catch (e) {
      if (e.status === 401) return signOut();
      showErr("settle-err", e);
    }
    setBusy($("btn-settle"), false);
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

  $("btn-signout").addEventListener("click", async () => {
    try {
      await api("lock", { method: "POST", auth: true });
    } catch { /* the local session ends either way */ }
    signOut();
  });

  $("btn-rotate").addEventListener("click", async () => {
    hideErr("rotate-err");
    $("rotate-ok").hidden = true;
    setBusy($("btn-rotate"), true);
    try {
      const d = await api("dm/rotate", { method: "POST", auth: true, body: {} });
      merchant.npub = d.npub;
      renderNpub();
      showOk("rotate-ok");
    } catch (e) {
      if (e.status === 401) return signOut();
      showErr("rotate-err", e);
    }
    setBusy($("btn-rotate"), false);
  });

  $("f-reply").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    hideErr("reply-err");
    $("reply-ok").hidden = true;
    setBusy($("btn-reply"), true);
    try {
      await api("dm/reply", { method: "POST", auth: true, body: { to: $("msg-to").value, text: $("msg-text").value } });
      $("msg-text").value = "";
      $("reply-ok").textContent = t("sent");
      $("reply-ok").hidden = false;
    } catch (e) {
      if (e.status === 401) return signOut();
      showErr("reply-err", e);
    }
    setBusy($("btn-reply"), false);
  });
  $("btn-reply-back").addEventListener("click", () => {
    $("f-reply").hidden = true;
    $("msg-list").hidden = false;
  });

  $("btn-bill-claim").addEventListener("click", claimBill);
  $("btn-bill-copy").addEventListener("click", async () => {
    if (!billBolt11) return;
    try {
      await navigator.clipboard.writeText(billBolt11);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = billBolt11;
      document.body.append(ta);
      ta.select();
      try { document.execCommand("copy"); } catch { /* older webview */ }
      ta.remove();
    }
  });

  window.addEventListener("online", () => refresh());
  window.addEventListener("offline", () => { $("offline-note").hidden = false; });

  // With the keyboard open the content area scrolls, never the page: keep
  // the focused field (and the submit below it) in view.
  document.addEventListener("focusin", (ev) => {
    const el = ev.target;
    if (el && el.matches && el.matches("input,select")) el.scrollIntoView({ block: "nearest" });
  });
  loadHelp();
  applyLang();
  if (!localStorage.getItem("art.session")) {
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
// buyer's wallet and the M-Pesa SMS do the work.
function bootOffline() {
  try {
    const m = JSON.parse(localStorage.getItem("art.merchant") || "null");
    if (!m) return signOut();
    setMerchant(m);
    $("offline-note").hidden = false;
  } catch {
    signOut();
  }
}

async function refresh() {
  $("offline-note").hidden = true;
  if (!localStorage.getItem("art.session")) return;
  try {
    const d = await api("me", { auth: true });
    setMerchant(d.merchant);
  } catch {
    $("offline-note").hidden = false;
  }
}

// The pilot help contact (ART_HELP), as plain text, cached for offline
// days. Nothing shows when Stanley has not set one.
async function loadHelp() {
  try {
    const d = await api("help");
    const contact = d && typeof d.help === "string" && d.help ? d.help : null;
    if (contact) {
      localStorage.setItem("art.help", contact);
      showHelp(contact);
    } else {
      localStorage.removeItem("art.help"); // Stanley removed it: forget it everywhere
    }
  } catch {
    showHelp(localStorage.getItem("art.help")); // offline: the last known contact, if any
  }
}
function showHelp(contact) {
  if (!contact) return;
  $("help-app-contact").textContent = contact;
  $("help-app").hidden = false;
}

async function signOut() {
  localStorage.removeItem("art.session");
  lang = localStorage.getItem("art.lang") || "en";
  // Keep the artist's words, forget the account.
  setMerchant(null);
  showScreen("settings");
}

// The printed card: a small Bitcoin QR code template. The Bitcoin mark and
// "bitcoin", the artist, the framed code with the logo in the middle, and
// an orange SCAN TO PAY band ending in www.altradits.com.
function buildCard() {
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const card = el("section", "tcard");
  card.append(el("div", "burst"));
  const top = el("div", "ttop");
  const brand = el("div", "tbrand");
  brand.innerHTML = BTC_MARK;
  brand.append(el("span", "word", "bitcoin"));
  top.append(brand, el("p", "acc", "Accepted here"), el("p", "tshop", merchant.shop));
  const frame = el("div", "frame");
  const q = $("qr").querySelector(".tq");
  if (q) frame.append(q.cloneNode(true));
  const band = el("div", "band");
  const scan = el("div", "scan");
  scan.innerHTML = PHONE_ICON;
  scan.append("Scan to pay");
  band.append(scan, el("div", "fine", "Any Lightning wallet · Artist gets M-Pesa or sats"),
    el("div", "site", "www.altradits.com"));
  card.append(top, frame, band);
  return card;
}

function buildSheet(count) {
  const sheet = $("print-sheet");
  sheet.innerHTML = "";
  if (!merchant) return;
  for (let i = 0; i < count; i++) sheet.append(buildCard());
  sheet.hidden = false;
}

// The framed code as a PNG file, rendered locally: no network, nothing
// uploaded. The same template as the screen: orange frame, the code in ink,
// the logo on a white card in the middle, a wide white margin for print.
const PNG = { S: 2048, F: 1760, B: 40, P: 90 }; // canvas, frame, frame line, inner white
function pngSvg(qrSvg) {
  const { S, F, B, P } = PNG;
  const o = (S - F) / 2, Q = F - 2 * B - 2 * P, qx = o + B + P;
  const nest = (svg, x, y, w) => svg.replace("<svg ", `<svg x="${x}" y="${y}" width="${w}" height="${w}" `);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">`
    + `<rect width="${S}" height="${S}" fill="#fff"/>`
    + `<rect x="${o - 44}" y="${o - 44}" width="${F + 88}" height="${F + 88}" rx="${120 + 44}" fill="none" stroke="#F7931A" stroke-opacity=".35" stroke-width="16"/>`
    + `<rect x="${o + B / 2}" y="${o + B / 2}" width="${F - B}" height="${F - B}" rx="100" fill="#fff" stroke="#F7931A" stroke-width="${B}"/>`
    + nest(qrSvg, qx, qx, Q)
    + "</svg>";
}
const loadImg = (src) => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = rej;
  img.src = src;
});

async function savePng() {
  const svg = $("qr").querySelector(".tq > svg");
  const err = $("qr-err");
  err.hidden = true;
  if (!svg || !merchant) return;
  const btn = $("btn-png");
  btn.disabled = true;
  try {
    const { S, F, B, P } = PNG;
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(pngSvg(new XMLSerializer().serializeToString(svg)));
    const [img, logo] = await Promise.all([loadImg(url), loadImg(LOGO)]);
    const cv = document.createElement("canvas");
    cv.width = S;
    cv.height = S;
    const cx = cv.getContext("2d");
    cx.fillStyle = "#fff";
    cx.fillRect(0, 0, S, S);
    cx.drawImage(img, 0, 0, S, S);
    // The logo card: 40% of the code wide, the logo's height plus padding.
    const Q = F - 2 * B - 2 * P, W = Math.round(Q * 0.4), px = Math.round(Q * 0.02), py = Math.round(Q * 0.016);
    const lw = W - 2 * px, lh = Math.round(lw * logo.naturalHeight / logo.naturalWidth), H = lh + 2 * py;
    const x = (S - W) / 2, y = (S - H) / 2;
    cx.fillStyle = "#fff";
    cx.beginPath();
    if (cx.roundRect) cx.roundRect(x, y, W, H, 24);
    else cx.rect(x, y, W, H);
    cx.fill();
    cx.drawImage(logo, x + px, y + py, lw, lh);
    const blob = await new Promise((res) => cv.toBlob(res, "image/png"));
    if (!blob) throw new Error("png");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const slug = merchant.shop.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "art-qr";
    a.download = `${slug}-qr.png`;
    document.body.append(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  } catch {
    err.textContent = t("pngFail");
    err.hidden = false;
  }
  btn.disabled = false;
}

boot();

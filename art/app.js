/* Mchoro studio app: the QR screen and Settings. Same till engine as kTown,
an artist face: bio, priced works, settle choice, savings kept. The studio
face pack: its words and its flow on the shared till core
(/assets/till-core.js). Everything rendered comes through textContent;
innerHTML is only the QR library's SVG and the core's static icons (no
scripts, no handlers). Talks only to this site's own API. */
"use strict";
const $ = Till.$;
const hideErr = Till.hideErr;
const setBusy = Till.setBusy;
const money = Till.money;
const fmtDate = (iso) => Till.fmtDate(iso, lang);

// The studio pack's own lines, over the core's shared app words.
const FACE_STR = {
  en: {
    honest: "Mchoro holds no money. M-Pesa sales convert sats for a 1% rail fee. Sats sales go straight to you.",
    shop: "Artist name",
    bio: "Bio line",
    works: "Works",
    worksHint: "Up to 5 priced works. Each needs a title, a KES price, and one line saying how the buyer gets it.",
    workTitle: "Title",
    workPrice: "Price (KES)",
    workKind: "Kind",
    workFulfil: "Buyer gets it by",
    addWork: "Add work",
    removeWork: "Remove",
    photo: "Photo",
    photoHint: "Photos: PNG, JPEG or WebP, under 2 MB. Location data is stripped.",
    upload: "Upload",
    photoSaved: "Photo saved.",
    photoAfterSave: "Save the work first, then add its photo.",
    mpesaLater: "Optional now. Add it in Settings and the first payment confirms it.",
    settle: "How buyers pay you",
    settleMpesa: "M-Pesa (1% rail fee)",
    settleSats: "Sats to my own wallet (no fee)",
    lnaddr: "Your Lightning address",
    lnaddrHint: "Free at Blink, WoS or Alby. No ID needed.",
    savings: "Kept",
    savingsLine: "direct sales kept you extra to date, versus a typical gallery half",
    billing: "Till fee",
    billPay: "Pay",
    billClaim: "I sent it",
    billHash: "Payment hash (from your wallet)",
    billWalletNote: "Node offline: send the exact sats to the address shown, then paste the hash.",
    copyBill: "Copy invoice",
    billNone: "No fees due.",
    billPaid: "Paid",
    billPending: "Pending check",
    billReceipt: "Receipt",
    billOverdue: "Overdue",
    billCredit: "credit",
    sent: "Sent.",
    sentTo: "Sent to",
    confirmWith: "Confirm receipt with the buyer directly.",
    forgotPin: "Forgot your PIN? Ask art help to reset it.",
    messages: "Messages",
    msgHint: "Buyer questions, newest first. Buyers stay nameless: answer here, never ask for their number.",
    msgEmpty: "No questions yet.",
    reply: "Reply",
    answer: "Answer",
    send: "Send",
    back: "Back",
    answering: "Answering",
    msgKeys: "Message address",
    msgKeysHint: "Buyer questions arrive at this address. New address ends old threads: use it when strangers bother you.",
    newAddress: "New address",
    buyerPage: "Buyer page",
    addFirstWork: "Add your first work",
    copy: "Copy",
    copied: "Copied.",
  },
  sw: {
    honest: "Mchoro haishiki pesa. Mauzo ya M-Pesa hubadilisha sats kwa ada ya asilimia 1. Mauzo ya sats huenda moja kwa moja kwako.",
    shop: "Jina la msanii",
    bio: "Sentensi ya wasifu",
    works: "Kazi",
    worksHint: "Hadi kazi 5 zenye bei. Kila moja inahitaji kichwa, bei ya KES, na mstari mmoja wa jinsi mnunuzi ataipata.",
    workTitle: "Kichwa",
    workPrice: "Bei (KES)",
    workKind: "Aina",
    workFulfil: "Mnunuzi ataipata kwa",
    addWork: "Ongeza kazi",
    removeWork: "Ondoa",
    photo: "Picha",
    photoHint: "Picha: PNG, JPEG au WebP, chini ya MB 2. Data ya mahali huondolewa.",
    upload: "Pakia",
    photoSaved: "Picha imehifadhiwa.",
    photoAfterSave: "Hifadhi kazi kwanza, kisha weka picha yake.",
    mpesaLater: "Si lazima sasa. Iongeze kwenye Mipangilio na malipo ya kwanza yataithibitisha.",
    settle: "Wanunuzi wakulipe vipi",
    settleMpesa: "M-Pesa (ada ya asilimia 1)",
    settleSats: "Sats kwenye pochi yangu (bila ada)",
    lnaddr: "Anwani yako ya Lightning",
    lnaddrHint: "Bure kwa Blink, WoS au Alby. Hakuna kitambulisho kinachohitajika.",
    savings: "Umebakiwa",
    savingsLine: "mauzo ya moja kwa moja yamekupunza ziada hadi sasa, dhidi ya nusu ya kawaida ya gallery",
    billing: "Ada ya till",
    billPay: "Lipa",
    billClaim: "Nimetuma",
    billHash: "Hash ya malipo (kutoka pochi yako)",
    billWalletNote: "Nodi haipatikani: tuma sats kamili kwa anwani iliyoonyeshwa, kisha bandika hash.",
    copyBill: "Nakili ankara",
    billNone: "Hakuna ada.",
    billPaid: "Imelipwa",
    billPending: "Inasubiri ukaguzi",
    billReceipt: "Risiti",
    billOverdue: "Imechelewa",
    billCredit: "akiba",
    sent: "Imetumwa.",
    sentTo: "Imetumwa kwa",
    confirmWith: "Thibitisha kupokea moja kwa moja.",
    forgotPin: "Umesahau PIN? Omba msaada wa sanaa uiweke upya.",
    messages: "Ujumbe",
    msgHint: "Maswali ya wanunuzi, mapya kwanza. Wanunuzi hawajulikani: jibu hapa, usiombe nambari yao.",
    msgEmpty: "Hakuna maswali bado.",
    reply: "Jibu",
    answer: "Jibu",
    send: "Tuma",
    back: "Rudi",
    answering: "Unamjibu",
    msgKeys: "Anwani ya ujumbe",
    msgKeysHint: "Maswali ya wanunuzi hufika kwenye anwani hii. Anwani mpya humaliza mazungumzo ya zamani: itumie wageni wakikusumbua.",
    newAddress: "Anwani mpya",
    buyerPage: "Ukurasa wa mnunuzi",
    addFirstWork: "Weka kazi yako ya kwanza",
    copy: "Nakili",
    copied: "Imenakiliwa.",
  },
};
const STR = Till.mergeStr(Till.APP_STR, FACE_STR);
let lang = "en";
const t = Till.makeT(STR, () => lang);

// The studio pack's own server lines, over the core's shared ones.
const SW_ERR = { ...Till.SW_ERR_SHARED,
  "Studios are full for now.": "Studio zimejaa kwa sasa.",
  "That number is already registered. Log in on the studio phone.": "Nambari hii imeshasajiliwa. Ingia kwenye simu ya studio.",
  "Sign in again on the studio phone.": "Ingia tena kwenye simu ya studio.",
};
const swErr = Till.makeSwErr(SW_ERR, () => lang);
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
  $("screen-works").hidden = which !== "works";
  $("screen-messages").hidden = which !== "messages";
  $("screen-settings").hidden = which !== "settings";
  $("tab-qr").hidden = !merchant;
  $("tab-works").hidden = !merchant;
  $("tab-messages").hidden = !merchant;
  document.querySelector(".tabs").hidden = !merchant;
  $("tab-qr").setAttribute("aria-selected", String(which === "qr"));
  $("tab-works").setAttribute("aria-selected", String(which === "works"));
  $("tab-messages").setAttribute("aria-selected", String(which === "messages"));
  $("tab-settings").setAttribute("aria-selected", String(which === "settings"));
  if (which === "messages") loadInbox();
  const main = document.querySelector("main");
  if (main) main.scrollTop = 0;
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
  $("qr").innerHTML = Till.framedQr(`${merchant.payUrl}?lightning=${merchant.lnurl}`);
  $("qr-buyer").href = merchant.payUrl;
  $("qr-buyer").textContent = merchant.payUrl;
  $("qr-no-works").hidden = Array.isArray(merchant.works) && merchant.works.length > 0;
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
    pending.checkPending();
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
    $("bill-qr").innerHTML = Till.framedQr(billBolt11);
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

// Pending payments ask the server while the app is open and on screen;
// the loop lives in the core, this face passes its stores and screens.
const pending = Till.startPendingWatch({
  historyKey: "art.history", sessionKey: "art.session", merchantKey: "art.merchant",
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
  Till.applyBase(lang, t);
  $("lang-toggle").hidden = Boolean(merchant);
  Till.paintPressed($("lang-en"), $("lang-sw"), lang);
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

// The works editor: up to 5 rows of title, price, kind and fulfil line,
// saved together through settings. Drafts live only in the form.
function renderWorksEditor() {
  const box = $("works-list");
  const drafts = Array.isArray(merchant.works) && merchant.works.length ? merchant.works : [{}];
  box.innerHTML = "";
  drafts.slice(0, 5).forEach((w) => {
    const row = document.createElement("div");
    row.className = "work-row";
    if (w.id) row.dataset.id = w.id;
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
    // One photo per saved work: preview what buyers see, else a picker.
    const photo = document.createElement("div");
    photo.className = "work-photo";
    if (w.id && w.img) {
      const prev = document.createElement("img");
      prev.src = `/api/art/img/${merchant.id}/${w.id}`;
      prev.alt = "";
      prev.loading = "lazy";
      photo.append(prev);
    }
    if (w.id) {
      const pick = document.createElement("input");
      pick.type = "file";
      pick.accept = "image/png,image/jpeg,image/webp";
      pick.setAttribute("aria-label", t("photo"));
      const up = document.createElement("button");
      up.type = "button";
      up.className = "btn small ghost";
      up.textContent = t("upload");
      up.addEventListener("click", () => uploadPhoto(w.id, pick, up));
      photo.append(pick, up);
    } else {
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = t("photoAfterSave");
      photo.append(hint);
    }
    row.append(photo);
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
    const w = { title: title.trim(), kes: Number(String(kes).replace(/[^0-9]/g, "")), kind, fulfil: fulfil.trim() };
    if (row.dataset.id) w.id = row.dataset.id;
    works.push(w);
  }
  return works;
}

async function uploadPhoto(workId, pick, btn) {
  hideErr("works-err");
  const file = pick.files && pick.files[0];
  if (!file) return;
  btn.disabled = true;
  try {
    const data = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result || "").replace(/^data:image\/\w+;base64,/, ""));
      r.onerror = () => rej(new Error("read"));
      r.readAsDataURL(file);
    });
    await api("img", { method: "POST", auth: true, body: { work: workId, data } });
    const d = await api("me", { auth: true });
    setMerchant(d.merchant);
    renderWorksEditor();
    $("works-ok").textContent = t("photoSaved");
    $("works-ok").hidden = false;
  } catch (e) {
    if (e.status === 401) return signOut();
    showErr("works-err", e);
  }
  btn.disabled = false;
}

async function boot() {
  lang = localStorage.getItem("art.lang") || "en";
  $("tab-qr").addEventListener("click", () => showScreen("qr"));
  $("tab-works").addEventListener("click", () => showScreen("works"));
  $("tab-messages").addEventListener("click", () => showScreen("messages"));
  $("tab-settings").addEventListener("click", () => showScreen("settings"));
  Till.wirePrint({
    toQr: () => showScreen("qr"),
    sheet: $("print-sheet"), cardBtn: $("btn-print-card"), sheetBtn: $("btn-print-sheet"),
    getMerchant: () => merchant,
    makeCard: (m) => Till.buildCard({ shop: m.shop, fine: "Any Lightning wallet · Artist gets M-Pesa or sats", qrEl: $("qr") }),
  });
  $("btn-png").addEventListener("click", savePng);
  $("btn-buyer-copy").addEventListener("click", async () => {
    await Till.copyText(merchant.payUrl);
    const b = $("btn-buyer-copy");
    b.textContent = t("copied");
    setTimeout(() => { b.textContent = t("copy"); }, 2000);
  });
  $("btn-goto-works").addEventListener("click", () => showScreen("works"));
  $("link-login").addEventListener("click", () => {
    $("f-login").hidden = false;
    $("link-login").hidden = true;
    $("f-login").scrollIntoView({ block: "nearest" });
  });
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "art.lang", (l) => { lang = l; applyLang(); });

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
    await Till.copyText(billBolt11);
  });

  window.addEventListener("online", () => refresh());
  window.addEventListener("offline", () => { $("offline-note").hidden = false; });

  Till.keepFocusedVisible();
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

// The printed card and the PNG file live in the core; this face passes
// its shop name and its error line.
async function savePng() {
  const svg = $("qr").querySelector(".tq > svg");
  $("qr-err").hidden = true;
  if (!svg || !merchant) return;
  Till.savePng({ svg, slug: Till.slugShop(merchant.shop, "art-qr"),
    errEl: $("qr-err"), btn: $("btn-png"), failText: t("pngFail") });
}

boot();

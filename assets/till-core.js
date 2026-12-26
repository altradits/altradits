/* The till frontend core: the QR, polling, wording, print and PNG logic
behind the kTown app. The app keeps its own pack (its words, its screens,
its flows) and calls in here for the shared parts. Classic script, no
modules: it sets window.Till. It takes its elements as arguments and never
queries the page, so the app's ids stay checked against its own page. It
never fetches: the app passes its own calls in. */
"use strict";
window.Till = (() => {
const $ = (id) => document.getElementById(id);
function hideErr(id) { $(id).hidden = true; }
function setBusy(btn, busy) { btn.disabled = busy; }

// The content area scrolls, never the page: a new view starts at the top.
function scrollTop() {
  const main = document.querySelector("main");
  if (main) main.scrollTop = 0;
}

// With the keyboard open the content area scrolls, never the page: track the
// real visual viewport (height + offsetTop on iOS/Android), collapse bottom
// nav/background lists while typing in forms, and re-scroll the focused field
// after the soft keyboard finishes animating.
function keepFocusedVisible() {
  const isEditable = (el) => Boolean(
    el && el.matches && el.matches("input,textarea,select")
    && !/^(checkbox|radio|button|submit|reset|file|hidden)$/i.test(el.type || "")
  );
  const bringIntoView = (el) => {
    try { el.scrollIntoView({ block: "nearest" }); } catch {}
  };
  const syncKb = () => {
    const vv = window.visualViewport;
    const h = vv ? vv.height : window.innerHeight;
    const top = vv ? vv.offsetTop : 0;
    const root = document.documentElement;
    if (h > 0) root.style.setProperty("--nd-vvh", `${Math.round(h)}px`);
    root.style.setProperty("--nd-vvt", `${Math.max(0, Math.round(top))}px`);
    const active = document.activeElement;
    const editing = isEditable(active);
    root.classList.toggle("nd-kb", editing);
    root.classList.toggle("nd-kb-form", editing && Boolean(active.closest(".item-form")));
  };
  let blurTimer = null;
  document.addEventListener("focusin", (ev) => {
    const el = ev.target;
    if (!isEditable(el)) return;
    if (blurTimer) { clearTimeout(blurTimer); blurTimer = null; }
    syncKb();
    bringIntoView(el);
    setTimeout(() => { if (document.activeElement === el) { syncKb(); bringIntoView(el); } }, 180);
    setTimeout(() => { if (document.activeElement === el) { syncKb(); bringIntoView(el); } }, 380);
  });
  document.addEventListener("focusout", () => {
    if (blurTimer) clearTimeout(blurTimer);
    // Short delay prevents form jump when tapping a submit button or next input.
    blurTimer = setTimeout(() => { blurTimer = null; syncKb(); }, 120);
  });
  if (window.visualViewport) {
    const onVv = () => {
      syncKb();
      if (isEditable(document.activeElement)) bringIntoView(document.activeElement);
    };
    window.visualViewport.addEventListener("resize", onVv);
    window.visualViewport.addEventListener("scroll", onVv);
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    try { document.execCommand("copy"); } catch { /* older webview */ }
    ta.remove();
  }
}

const kesFmt = (n) => `KSh ${Number(n).toLocaleString("en-US")}`;
// An about figure with at most two decimals, zeros trimmed: 20.2, not 20.20.
const kesApprox = (n) => `KSh ${Number(Number(n).toFixed(2)).toLocaleString("en-US")}`;
const SYM = { KES: "KSh ", USD: "$", EUR: "€", UGX: "USh ", TZS: "TSh " };
const money = (n, code) => `${SYM[code] || `${code} `}${Number(n).toLocaleString("en-US")}`;
function fmtDate(iso, lang) {
  return new Date(iso).toLocaleString(lang === "sw" ? "sw-KE" : "en-KE", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
}
function slugShop(shop, fallback) {
  return shop.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || fallback;
}

// Word lists: the lines the till says the same way everywhere. The app
// merges its own pack over these; the app wins per key.
const PAY_STR = {
  en: {
    loading: "Loading…", pay: "Pay",
    helpIs: "Help", learnAsk: "New to Bitcoin?", learnLink: "Learn more", newPayment: "New payment",
    scanWith: "Scan with your wallet",
    copy: "Copy", copied: "Copied.", openWallet: "Open in wallet",
    waitingPay: "Waiting for payment…", stillWaiting: "Still waiting.",
    checkAgain: "Check again",
    paid: "Paid",
    sent: "Sent", settle: "Settlement", settleMpesa: "M-Pesa", settleSats: "Sats to my wallet", lnaddr: "Lightning address",
    tandoFee: "Conversion fee", about: "about", pctNote: "(1%)",
    youPaid: "You paid", satsUnit: "sats",
    unknownQr: "This QR code is unknown.",
    tryLater: "Try again in a minute.",
    confirmed: "Confirmed M-Pesa name", notConfirmed: "M-Pesa name not yet confirmed",
    noConn: "No connection. Try again.", tryAgain: "Something went wrong. Try again.",
  },
  sw: {
    loading: "Inapakia…", pay: "Lipa",
    helpIs: "Msaada", learnAsk: "Mpya kwa Bitcoin?", learnLink: "Jifunze zaidi", newPayment: "Malipo mapya",
    scanWith: "Skani na pochi yako",
    copy: "Nakili", copied: "Imenakiliwa.", openWallet: "Fungua kwenye pochi",
    waitingPay: "Inasubiri malipo…", stillWaiting: "Bado inasubiri.",
    checkAgain: "Angalia tena",
    paid: "Imelipwa",
    sent: "Imetumwa", settle: "Malipo", settleMpesa: "M-Pesa", settleSats: "Sats kwenye pochi yangu", lnaddr: "Anwani ya Lightning",
    tandoFee: "Ada ya kubadilisha", about: "takriban", pctNote: "(asilimia 1)",
    youPaid: "Umelipa", satsUnit: "sats",
    unknownQr: "Msimbo huu haujulikani.",
    tryLater: "Jaribu tena baada ya dakika moja.",
    confirmed: "Jina la M-Pesa limethibitishwa", notConfirmed: "Jina la M-Pesa halijathibitishwa",
    noConn: "Hakuna mtandao. Jaribu tena.", tryAgain: "Kuna tatizo. Jaribu tena.",
  },
};
const APP_STR = {
  en: {
    qr: "QR", settings: "Settings", printCard: "Print card", printSheet: "Print sheet", savePng: "Save PNG",
    register: "Register", phone: "M-Pesa number",
    mpesaName: "M-Pesa name (as M-Pesa shows it)", pin: "6-digit PIN",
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
    received: "Received", waiting: "Waiting", failed: "Failed",
    payerFee: "Payer covered", pctNote: "(1%)",
    quotedWord: "Quoted", landedWord: "received",
    histWallet: "Paid from a wallet in sats. The payout partner's 1% came out of the shillings.",
    noConn: "No connection. Try again.",
    tryAgain: "Something went wrong. Try again.",
    offlineNote: "Offline. Showing saved data.",
    pngFail: "PNG failed. Try again.",
  },
  sw: {
    qr: "QR", settings: "Mipangilio", printCard: "Chapisha kadi", printSheet: "Chapisha karatasi", savePng: "Hifadhi PNG",
    register: "Jisajili", phone: "Nambari ya M-Pesa",
    mpesaName: "Jina la M-Pesa (kama M-Pesa)", pin: "PIN ya tarakimu 6",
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
    received: "Imepokelewa", waiting: "Inasubiri", failed: "Imeshindikana",
    payerFee: "Mlipaji alilipa", pctNote: "(asilimia 1)",
    quotedWord: "Bei", landedWord: "zimefika",
    histWallet: "Imelipwa kutoka pochi kwa sats. Asilimia 1 ya mshirika wa malipo ilitoka kwenye shilingi.",
    noConn: "Hakuna mtandao. Jaribu tena.",
    tryAgain: "Kuna tatizo. Jaribu tena.",
    offlineNote: "Nje ya mtandao. Inaonyesha data iliyohifadhiwa.",
    pngFail: "PNG imeshindikana. Jaribu tena.",
  },
};
function mergeStr(shared, face) {
  return { en: { ...shared.en, ...face.en }, sw: { ...shared.sw, ...face.sw } };
}
function makeT(STR, getLang) {
  return (k) => { const lang = getLang(); return (STR[lang] && STR[lang][k]) || STR.en[k] || k; };
}
function applyBase(lang, t) {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
}
function paintPressed(enBtn, swBtn, lang) {
  enBtn.setAttribute("aria-pressed", String(lang === "en"));
  swBtn.setAttribute("aria-pressed", String(lang === "sw"));
}
function wireLangButtons(enBtn, swBtn, key, onSwitch) {
  enBtn.addEventListener("click", () => { localStorage.setItem(key, "en"); onSwitch("en"); });
  swBtn.addEventListener("click", () => { localStorage.setItem(key, "sw"); onSwitch("sw"); });
}

// The server answers in English. The common lines are shown in Kiswahili
// when the app is in Kiswahili; anything else stays as the server said it.
const SW_ERR_SHARED = {
  "Wrong number or PIN.": "Nambari au PIN si sahihi.",
  "Wrong PIN. Try again in 15 minutes.": "PIN si sahihi. Jaribu tena baada ya dakika 15.",
  "Enter an M-Pesa number, like 07XX XXX XXX.": "Weka nambari ya M-Pesa, kama 07XX XXX XXX.",
  "The payout service isn't reachable right now. Try again in a minute.": "Huduma ya malipo haipatikani kwa sasa. Jaribu tena baada ya dakika moja.",
  "That number isn't set up for M-Pesa delivery.": "Nambari hii haijawekwa kupokea M-Pesa.",
  "Choose a 6-digit PIN.": "Chagua PIN ya tarakimu 6.",
  "Too many attempts. Try again in an hour.": "Majaribio yamezidi. Jaribu tena baada ya saa moja.",
};
function makeSwErr(map, getLang) {
  return (msg) => {
    if (getLang() !== "sw") return msg;
    if (map[msg]) return map[msg];
    const wait = /^Too many wrong PINs\. Try again in (\d+) minutes\.$/.exec(msg);
    return wait ? `PIN zisizo sahihi zimezidi. Jaribu tena baada ya dakika ${wait[1]}.` : msg;
  };
}

// The Bitcoin QR code template: a level H code in ink inside an orange
// frame, with the Altradits logo centred on it on a white card (40% of the
// code's width, about a sixth of its height). Level H keeps 30% for repairs;
// the logo covers under 7% of the code.
const LOGO = "/assets/logo.png";
const INK = "#1d1d1f";
function qrSvg(text) {
  const qr = qrcode(0, "H");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true }).replace('fill="black"', `fill="${INK}"`);
}
// The code in ink on white, with the logo centred on it on a white card.
function framedQr(text) {
  return `<div class="tq">${qrSvg(text)}<div class="tq-mid"><img src="${LOGO}" alt="" width="325" height="119"></div></div>`;
}

// The invoice view and its receipt poll. o: { pr, url, t, get, els, onPaid,
// onSent }. els: { pay, inv, qr, open, wait, copied, err, copy, waitWrap }.
// onSent is for sellers who settle outside us; without it there is no sent
// state. Returns { hash, stop }.
// The payment hash inside a BOLT11 invoice (tag "p"), read locally so the
// shop's ding and receipt poll work when the invoice response carried no
// hash field. Bech32 checksum verified; anything malformed returns null.
function bolt11Hash(pr) {
  try {
    const str = String(pr || "").toLowerCase();
    const sep = str.lastIndexOf("1");
    if (sep < 1) return null;
    const hrp = str.slice(0, sep);
    if (!/^ln(bc|tb|bcrt)/.test(hrp)) return null;
    const charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
    const data = [];
    for (const ch of str.slice(sep + 1)) { const v = charset.indexOf(ch); if (v < 0) return null; data.push(v); }
    const hrpExpand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
    let polymod = 1;
    for (const v of hrpExpand.concat(data)) {
      const top = polymod >> 25;
      polymod = ((polymod & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) if ((top >> i) & 1) polymod ^= [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3][i];
    }
    if (polymod !== 1) return null;
    const words = data.slice(0, -6);
    if (words.length < 7 + 3) return null;
    let i = 7; // skip the 35-bit timestamp
    while (i + 2 < words.length) {
      const tag = words[i];
      const len = (words[i + 1] << 5) | words[i + 2];
      i += 3;
      if (i + len > words.length) return null;
      if (tag === 1) {
        if (len !== 52) return null;
        let acc = 0, bits = 0; const out = [];
        for (const v of words.slice(i, i + len)) {
          acc = (acc << 5) | v; bits += 5;
          while (bits >= 8) { bits -= 8; out.push(((acc >> bits) & 255).toString(16).padStart(2, "0")); }
        }
        return out.length === 32 ? out.join("") : null;
      }
      i += len;
    }
    return null;
  } catch { return null; }
}

function showInvoice(o) {
  o.els.pay.hidden = true;
  o.els.inv.hidden = false;
  o.els.qr.innerHTML = framedQr(o.pr);
  o.els.open.href = "lightning:" + o.pr;
  o.els.wait.textContent = o.t("waitingPay");
  o.els.copied.hidden = true;
  o.els.err.hidden = true;
  scrollTop();
  const seg = (String(o.url || "").split("/").pop() || "").toLowerCase();
  const h = (/^[0-9a-fA-F]{64}$/.test(o.paymentHash || "") ? String(o.paymentHash)
    : /^[0-9a-f]{64}$/.test(seg) ? seg : bolt11Hash(o.pr) || "").toLowerCase();
  const ok = /^[0-9a-f]{64}$/.test(h);
  let stop = () => {};
  if (ok) {
    stop = startReceiptPoll({ get: o.get, hash: h, t: o.t,
      els: { err: o.els.err, wait: o.els.wait, waitWrap: o.els.waitWrap },
      onPaid: o.onPaid, onSent: o.onSent }).stop;
  } else {
    o.els.wait.textContent = o.t("afterPayNote");
  }
  o.els.copy.onclick = async () => {
    await copyText(o.pr);
    o.els.copied.textContent = o.t("copied");
    o.els.copied.hidden = false;
  };
  return { hash: ok ? h : null, stop };
}

function startReceiptPoll(o) {
  let count = 0;
  let timer = null;
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  async function once() {
    count++;
    try {
      const d = await o.get(`receipt/${o.hash}`);
      if (d.paid) {
        stop();
        o.onPaid(d);
        return true;
      }
      if (o.onSent && d.status === "sent") {
        // Sats-direct sales settle outside us: terminal at once, stated as sent.
        stop();
        o.onSent(d);
        return true;
      }
      if (d.status === "failed") {
        stop();
        o.els.err.textContent = o.t("failedPay");
        o.els.err.hidden = false;
        return true;
      }
    } catch {
      /* keep waiting through blips */
    }
    if (count >= 100) {
      stop();
      o.els.wait.textContent = o.t("stillWaiting");
      const again = document.createElement("button");
      again.type = "button";
      again.className = "link";
      again.textContent = o.t("checkAgain");
      again.addEventListener("click", () => {
        again.remove();
        count = 0;
        o.els.wait.textContent = o.t("waitingPay");
        timer = setInterval(once, 3000);
      });
      o.els.waitWrap.append(again);
      return true;
    }
    return false;
  }
  timer = setInterval(once, 3000);
  return { stop };
}

// A soft ding and a buzz when money lands, so the shopkeeper need not watch
// the screen. Sound may need one earlier tap before browsers allow it; the
// buzz and the history update carry the moment either way.
function ding() {
  try { navigator.vibrate?.(180); } catch {}
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = ding.ctx || (ding.ctx = new Ctx());
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = "sine"; osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.4);
  } catch {}
}

// Pending payments on the merchant app. A customer who scans the printed QR
// straight from a wallet never opens the pay page, so nothing else asks
// whether that payment landed. While the app is open and on screen, it asks
// for the merchant's own newest pending payments (the server picks them, at
// most 5) and History updates in place. o: { historyKey, sessionKey,
// merchantKey, getMerchant, takeMerchant, check, onEntries, renderAll,
// onAuthDead }. Returns { checkPending } for refreshes after a load.
const CHECK_EVERY = 5e3; // while a payment is pending, ask again in seconds; idle ticks no-op below
const RECENT_MS = 3 * 864e5; // the server only asks about the last three days
function startPendingWatch(o) {
  function hasPending() {
    try {
      return JSON.parse(localStorage.getItem(o.historyKey) || "[]")
        .some((e) => e && e.status === "pending" && Date.now() - Date.parse(e.at) < RECENT_MS);
    } catch { return false; }
  }
  let checking = false;
  async function checkPending() {
    if (checking || !o.getMerchant() || !localStorage.getItem(o.sessionKey)) return;
    if (document.visibilityState !== "visible" || !navigator.onLine || !hasPending()) return;
    checking = true;
    try {
      const before = new Map();
      try { for (const e of JSON.parse(localStorage.getItem(o.historyKey) || "[]")) if (e?.id) before.set(e.id, e.status); } catch {}
      const d = await o.check();
      const landed = (d.entries || []).some((e) => e?.id && e.status === "completed" && before.get(e.id) === "pending");
      localStorage.setItem(o.historyKey, JSON.stringify(d.entries));
      o.onEntries(d.entries);
      if (landed) ding();
      const m = o.getMerchant();
      if (d.merchant && (d.merchant.verified !== m.verified || d.merchant.claimed !== m.claimed)) {
        o.takeMerchant(d.merchant);
        localStorage.setItem(o.merchantKey, JSON.stringify(d.merchant));
        o.renderAll();
      }
    } catch (e) {
      if (e.status === 401) o.onAuthDead();
    } finally {
      checking = false;
    }
  }
  setInterval(checkPending, CHECK_EVERY);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkPending(); });
  return { checkPending };
}

// The printed card: a small Bitcoin QR code template. The Bitcoin mark
// (public domain) and "bitcoin", ACCEPTED HERE, the shop, the framed code
// with the logo in the middle, and an orange SCAN TO PAY band ending in
// www.altradits.com. One card prints on A6; the A4 sheet holds four (A6 is
// a quarter of A4), cut along the dashed guides. Built on demand, removed
// after printing.
const BTC_MARK = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="#F7931A"/><g transform="rotate(14 32 32)" fill="#fff"><path d="M22 14h4v6h-4zM30 14h4v6h-4zM22 44h4v6h-4zM30 44h4v6h-4z"/><path d="M18 19h17.5c6 0 9.5 3 9.5 7.6 0 3.2-1.8 5.2-4.4 6 3.4.7 5.6 3 5.6 6.8 0 5-3.8 8.6-10.2 8.6H18v-5h3.5V24H18zm9.5 5v7h7c2.4 0 3.8-1.3 3.8-3.5S36.9 24 34.5 24zm0 12v7.3h7.8c2.7 0 4.2-1.4 4.2-3.7s-1.5-3.6-4.2-3.6z"/></g></svg>';
const PHONE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2.5"/><path d="M11 18h2"/><path d="M9 7h2v2H9zM13 7h2v2h-2zM9 11h2v2H9z"/></svg>';
function buildCard(o) {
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
  top.append(brand, el("p", "acc", "Accepted here"), el("p", "tshop", o.shop));
  const frame = el("div", "frame");
  const q = o.qrEl.querySelector(".tq");
  if (q) frame.append(q.cloneNode(true));
  const band = el("div", "band");
  const scan = el("div", "scan");
  scan.innerHTML = PHONE_ICON;
  scan.append("Scan to pay");
  band.append(scan, el("div", "fine", o.fine),
    el("div", "site", "www.altradits.com"));
  card.append(top, frame, band);
  return card;
}

function buildSheet(sheetEl, count, makeCard) {
  sheetEl.innerHTML = "";
  if (!makeCard) return;
  for (let i = 0; i < count; i++) sheetEl.append(makeCard());
  sheetEl.hidden = false;
}

function wirePrint(o) {
  o.cardBtn.addEventListener("click", () => {
    o.toQr();
    const m = o.getMerchant();
    buildSheet(o.sheet, 1, m ? () => o.makeCard(m) : null);
    document.body.dataset.print = "a6";
    setTimeout(() => window.print(), 50);
  });
  o.sheetBtn.addEventListener("click", () => {
    o.toQr();
    const m = o.getMerchant();
    buildSheet(o.sheet, 4, m ? () => o.makeCard(m) : null);
    document.body.dataset.print = "a4";
    setTimeout(() => window.print(), 50);
  });
  window.addEventListener("afterprint", () => {
    delete document.body.dataset.print;
    o.sheet.innerHTML = "";
    o.sheet.hidden = true;
  });
}

// The framed code as a PNG file, rendered locally: no network, nothing
// uploaded. The same template as the screen: orange frame, the code in ink,
// the logo on a white card in the middle, a wide white margin for print.
const PNG = { S: 2048, F: 1760, B: 40, P: 90 }; // canvas, frame, frame line, inner white
function pngSvg(qrSvgText) {
  const { S, F, B, P } = PNG;
  const o = (S - F) / 2, Q = F - 2 * B - 2 * P, qx = o + B + P;
  const nest = (svg, x, y, w) => svg.replace("<svg ", `<svg x="${x}" y="${y}" width="${w}" height="${w}" `);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">`
    + `<rect width="${S}" height="${S}" fill="#fff"/>`
    + `<rect x="${o - 44}" y="${o - 44}" width="${F + 88}" height="${F + 88}" rx="${120 + 44}" fill="none" stroke="#F7931A" stroke-opacity=".35" stroke-width="16"/>`
    + `<rect x="${o + B / 2}" y="${o + B / 2}" width="${F - B}" height="${F - B}" rx="100" fill="#fff" stroke="#F7931A" stroke-width="${B}"/>`
    + nest(qrSvgText, qx, qx, Q)
    + "</svg>";
}
const loadImg = (src) => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = rej;
  img.src = src;
});

async function savePng(o) {
  o.errEl.hidden = true;
  if (!o.svg) return;
  o.btn.disabled = true;
  try {
    const { S, F, B, P } = PNG;
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(pngSvg(new XMLSerializer().serializeToString(o.svg)));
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
    a.download = `${o.slug}-qr.png`;
    document.body.append(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  } catch {
    o.errEl.textContent = o.failText;
    o.errEl.hidden = false;
  }
  o.btn.disabled = false;
}

return { $, hideErr, setBusy, scrollTop, keepFocusedVisible, copyText,
  kesFmt, kesApprox, money, fmtDate, slugShop,
  PAY_STR, APP_STR, SW_ERR_SHARED, mergeStr, makeT, applyBase, paintPressed, wireLangButtons, makeSwErr,
  framedQr, bolt11Hash, showInvoice, ding, startPendingWatch, buildCard, wirePrint, savePng };
})();

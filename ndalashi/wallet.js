/* Ndalashi Simple Seller Wallet: Receive, Send, History + CSV/PDF download.
   Separated from the receive-only POS controller (ndalashi/app.js) so
   sending lives exclusively behind explicit two-step review and confirm.
   DOM-only rendering, Bitcoin Lightning only, bilingual EN/SW. */
"use strict";
window.NdalashiWallet = (() => {
const $ = Till.$;
const kesFmt = Till.kesFmt;

let ctx = null;
let walletMode = "history"; // receive | send | history
let walletHistory = [];
let walletRecvText = "";
let walletSendDraft = null;
let lastKesRate = 0;
let lastBalanceSats = 0;
let autoQuoteTimer = null;
let quoting = false;

function loadRecentRecipients() {
  try {
    const raw = JSON.parse(localStorage.getItem("nd.walletRecent") || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && x.length <= 120).slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentRecipient(addr) {
  const clean = String(addr || "").trim();
  if (!clean || /^lnbc/i.test(clean)) return;
  const next = [clean, ...loadRecentRecipients().filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
  try { localStorage.setItem("nd.walletRecent", JSON.stringify(next)); } catch {}
  renderRecentRecipients();
}

function renderRecentRecipients() {
  const wrap = $("w-recent-wrap");
  const list = $("w-recent-list");
  const recents = loadRecentRecipients();
  list.replaceChildren();
  wrap.hidden = !recents.length;
  for (const addr of recents) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "send-chip";
    b.textContent = addr.length > 26 && !addr.includes("@") ? `${addr.slice(0, 10)}...${addr.slice(-6)}` : addr;
    b.title = addr;
    b.dataset.recentTo = addr;
    b.addEventListener("click", () => {
      $("w-send-to").value = addr;
      $("w-send-to").dispatchEvent(new Event("input"));
      $("w-send-sats").focus();
    });
    list.append(b);
  }
}

function updatePayBtnLabel() {
  if (!ctx) return;
  const btn = $("w-send-review");
  if (!btn || quoting) return;
  const sats = Math.floor(Number(String($("w-send-sats").value || "").replace(/[^0-9]/g, "")) || 0);
  btn.textContent = sats > 0 ? `${ctx.t("reviewSend")} · ${sats.toLocaleString("en-US")} ${ctx.t("satsUnit")}` : ctx.t("reviewSend");
}

function updateSendKesPreview() {
  const el = $("w-send-kes");
  const sats = Math.floor(Number(String($("w-send-sats").value || "").replace(/[^0-9]/g, "")) || 0);
  updatePayBtnLabel();
  if (!(sats > 0) || !(lastKesRate > 0)) {
    el.hidden = true;
    return;
  }
  const approxKes = Math.round((sats / 1e8) * lastKesRate);
  el.textContent = `≈ ${kesFmt(approxKes)}`;
  el.hidden = false;
}

function isFullBolt11(raw) {
  const clean = String(raw || "").trim().replace(/^lightning:/i, "");
  return /^lnbc\d+[munp]?1[0-9a-z]{20,}$/i.test(clean);
}

function bolt11Sats(raw) {
  const m = String(raw || "").trim().toLowerCase().replace(/^lightning:/, "").match(/^lnbc(\d+)([munp])?1/);
  if (!m) return 0;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || !(num > 0)) return 0;
  const mult = { m: 1e5, u: 1e2, n: 0.1, p: 1e-4 }[m[2]] || 1e8;
  return Math.round(num * mult);
}

function setWalletMode(mode) {
  walletMode = mode;
  $("w-panel-receive").hidden = mode !== "receive";
  $("w-panel-send").hidden = mode !== "send";
  $("w-panel-history").hidden = mode !== "history";
  $("w-btn-receive").classList.toggle("ghost", mode !== "receive");
  $("w-btn-send").classList.toggle("ghost", mode !== "send");
  $("w-btn-history").classList.toggle("ghost", mode !== "history");
}

function renderHistory() {
  const t = ctx.t;
  const list = $("w-history-list");
  list.replaceChildren();
  const has = walletHistory.length > 0;
  $("w-exp-csv").hidden = !has;
  $("w-exp-pdf").hidden = !has;
  if (!has) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noWalletTx");
    list.append(p);
    return;
  }
  for (const tx of walletHistory) {
    const row = document.createElement("div");
    row.className = "sale-row";
    const isOut = Number(tx.amount_sat) < 0 || tx.kind === "SEND" || tx.kind === "EXIT";
    const absSats = Math.abs(Number(tx.amount_sat) || 0);
    const top = document.createElement("div");
    top.className = "sale-row-top";
    const amt = document.createElement("span");
    amt.className = isOut ? "tx-amt-out" : "tx-amt-in";
    amt.textContent = `${isOut ? "-" : "+"}${absSats.toLocaleString("en-US")} ${t("satsUnit")}`;
    const kind = document.createElement("span");
    kind.className = "sale-row-sub";
    kind.textContent = isOut ? t("txSent") : t("txReceived");
    top.append(amt, kind);

    const sub = document.createElement("div");
    sub.className = "sale-row-sub";
    const d = tx.created_at_unix ? new Date(Number(tx.created_at_unix) * 1000) : null;
    const when = d && !Number.isNaN(d.getTime()) ? d.toLocaleString() : "";
    const fee = Number(tx.fee_sat) > 0 ? `${t("feeWord")} ${tx.fee_sat} ${t("satsUnit")}` : "";
    sub.textContent = [when, fee, tx.note || ""].filter(Boolean).join(" · ");
    row.append(top, sub);
    list.append(row);
  }
}

async function refreshData() {
  if (ctx.isStaffMode && ctx.isStaffMode()) return;
  const t = ctx.t;
  $("w-err").hidden = true;
  try {
    const sp = await ctx.ensureWalletReady({ box: "w-pin-box", inp: "w-pin", go: "w-pin-go" }, $("w-err"));
    if (!sp) return;
    const [bal, addr, itemsTx] = await Promise.all([
      typeof sp.balanceSats === "function" ? sp.balanceSats().catch(() => 0) : 0,
      ctx.ensureShopLightningAddress(sp, ctx.getShop().name),
      typeof sp.activityItems === "function" ? sp.activityItems().catch(() => []) : [],
    ]);
    lastBalanceSats = Number(bal || 0);
    $("w-bal-sats").textContent = `${lastBalanceSats.toLocaleString("en-US")} ${t("satsUnit")}`;
    $("w-send-avail").textContent = `${t("availLabel")}: ${lastBalanceSats.toLocaleString("en-US")} ${t("satsUnit")}`;
    if (!lastKesRate) {
      ctx.postApi("wallet-quote", { amount: 100 }).then((q) => {
        if (q && q.rate > 0) {
          lastKesRate = Number(q.rate);
          const approxKes = Math.round((lastBalanceSats / 1e8) * lastKesRate);
          $("w-bal-kes").textContent = `≈ ${kesFmt(approxKes)}`;
          updateSendKesPreview();
        }
      }).catch(() => {});
    } else {
      const approxKes = Math.round((lastBalanceSats / 1e8) * lastKesRate);
      $("w-bal-kes").textContent = `≈ ${kesFmt(approxKes)}`;
      updateSendKesPreview();
    }
    const fallbackAddr = !addr && typeof sp.sparkAddress === "function" ? await sp.sparkAddress().catch(() => "") : "";
    const receiveTarget = addr || fallbackAddr;
    if (receiveTarget) {
      walletRecvText = receiveTarget;
      $("w-addr-btn").textContent = receiveTarget;
      $("w-addr-btn").hidden = false;
      ctx.renderQrInto($("w-recv-qr"), receiveTarget);
    }
    walletHistory = Array.isArray(itemsTx) ? itemsTx : [];
    renderHistory();
  } catch (e) {
    $("w-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("w-err").hidden = false;
  }
}

async function open(initialMode, prefillDest) {
  if (ctx.isStaffMode && ctx.isStaffMode()) {
    if (ctx.openOwnerUnlock) ctx.openOwnerUnlock();
    return;
  }
  ctx.showView("wallet");
  $("w-addr-copied").hidden = true;
  $("w-hide-box").hidden = true;
  $("w-recv-ok").hidden = true;
  $("w-recv-err").hidden = true;
  $("w-send-ok").hidden = true;
  $("w-send-err").hidden = true;
  $("w-send-preview").hidden = true;
  $("w-send-review").hidden = false;
  walletSendDraft = null;
  if (autoQuoteTimer) { clearTimeout(autoQuoteTimer); autoQuoteTimer = null; }
  renderRecentRecipients();
  updatePayBtnLabel();
  const mode = initialMode === "send" || initialMode === "receive" ? initialMode : "history";
  setWalletMode(mode);
  await refreshData();
  if (mode === "send" && prefillDest) {
    $("w-send-to").value = String(prefillDest).trim();
    const autoSats = bolt11Sats($("w-send-to").value);
    if (autoSats > 0) $("w-send-sats").value = String(autoSats);
    updateSendKesPreview();
    await reviewSend();
  } else if (mode === "send") {
    $("w-send-to").focus();
  }
}

async function makeReceiveInvoice() {
  const t = ctx.t;
  $("w-recv-ok").hidden = true;
  $("w-recv-err").hidden = true;
  const sats = Math.floor(Number(String($("w-recv-sats").value || "").replace(/[^0-9]/g, "")) || 0);
  if (!(sats > 0)) {
    $("w-recv-err").textContent = t("needSats");
    $("w-recv-err").hidden = false;
    return;
  }
  try {
    const sp = await ctx.ensureWalletReady({ box: "w-pin-box", inp: "w-pin", go: "w-pin-go" }, $("w-recv-err"));
    if (!sp) return;
    const inv = await sp.createInvoice(sats);
    if (!inv || !inv.invoice) throw new Error(t("tryAgain"));
    walletRecvText = inv.invoice;
    ctx.renderQrInto($("w-recv-qr"), inv.invoice);
    $("w-recv-ok").textContent = `${t("invoiceReady")} (${sats.toLocaleString("en-US")} ${t("satsUnit")})`;
    $("w-recv-ok").hidden = false;
  } catch (e) {
    $("w-recv-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("w-recv-err").hidden = false;
  }
}

async function resolveExternalLnAddress(to, sats) {
  const r = await fetch("/api/yebente/address/invoice", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ to, sats }),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || !d.invoice) throw new Error((d && d.error) || ctx.t("tryAgain"));
  return d.invoice;
}

async function reviewSend() {
  if ((ctx.isStaffMode && ctx.isStaffMode()) || quoting) return;
  if (autoQuoteTimer) { clearTimeout(autoQuoteTimer); autoQuoteTimer = null; }
  const t = ctx.t;
  $("w-send-ok").hidden = true;
  $("w-send-err").hidden = true;
  const raw = $("w-send-to").value.trim().replace(/^lightning:/i, "");
  if (!raw) {
    $("w-send-err").textContent = t("needDest");
    $("w-send-err").hidden = false;
    return;
  }
  const enteredSats = Math.floor(Number(String($("w-send-sats").value || "").replace(/[^0-9]/g, "")) || 0);
  const btn = $("w-send-review");
  quoting = true;
  btn.disabled = true;
  btn.textContent = t("checkingFee");
  try {
    const sp = await ctx.ensureWalletReady({ box: "w-pin-box", inp: "w-pin", go: "w-pin-go" }, $("w-send-err"));
    if (!sp) return;
    if (/^spark1[0-9a-z]+$/i.test(raw)) {
      if (!(enteredSats > 0)) throw new Error(t("needSats"));
      sp.rememberSparkAmount(raw, enteredSats);
      const prev = await sp.previewSparkTransfer(raw);
      walletSendDraft = { kind: "spark", target: raw, sats: prev.amount_sat, fee: prev.fee_sat };
    } else if (/^lnbc/i.test(raw)) {
      const invSats = bolt11Sats(raw) || enteredSats;
      if (!(invSats > 0)) throw new Error(t("needSats"));
      const prev = await sp.previewLightning(raw, invSats);
      walletSendDraft = { kind: "ln", invoice: raw, sats: prev.amount_sat, fee: prev.fee_sat };
    } else if (/^[a-z0-9][a-z0-9._-]{1,60}@[a-z0-9.-]+$/i.test(raw)) {
      if (!(enteredSats > 0)) throw new Error(t("needSats"));
      const host = raw.split("@")[1].toLowerCase();
      const pr = (host === "altradits.com" || host === location.hostname) && typeof sp.resolveLightningAddress === "function"
        ? await sp.resolveLightningAddress(raw, enteredSats)
        : await resolveExternalLnAddress(raw, enteredSats);
      const prev = await sp.previewLightning(pr, enteredSats);
      walletSendDraft = { kind: "ln", invoice: pr, sats: prev.amount_sat, fee: prev.fee_sat };
    } else {
      throw new Error(t("needDest"));
    }
    $("w-send-summary").textContent = `${walletSendDraft.sats.toLocaleString("en-US")} ${t("satsUnit")} · ${t("feeWord")} <= ${walletSendDraft.fee} ${t("satsUnit")}`;
    $("w-send-preview").hidden = false;
    $("w-send-review").hidden = true;
  } catch (e) {
    $("w-send-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("w-send-err").hidden = false;
  } finally {
    quoting = false;
    btn.disabled = false;
    updatePayBtnLabel();
  }
}

async function confirmSend() {
  if ((ctx.isStaffMode && ctx.isStaffMode()) || !walletSendDraft) return;
  const t = ctx.t;
  $("w-send-err").hidden = true;
  const btn = $("w-send-confirm");
  btn.disabled = true;
  btn.textContent = t("sending");
  try {
    const sp = await ctx.ensureWalletReady({ box: "w-pin-box", inp: "w-pin", go: "w-pin-go" }, $("w-send-err"));
    if (!sp) return;
    if (walletSendDraft.kind === "spark") await sp.sendSparkTransfer(walletSendDraft.target);
    else await sp.payLightning(walletSendDraft.invoice);
    const sentTo = $("w-send-to").value.trim().replace(/^lightning:/i, "");
    saveRecentRecipient(sentTo);
    walletSendDraft = null;
    $("w-send-to").value = "";
    $("w-send-sats").value = "";
    updateSendKesPreview();
    $("w-send-preview").hidden = true;
    $("w-send-review").hidden = false;
    $("w-send-ok").textContent = t("sentOk");
    $("w-send-ok").hidden = false;
    await refreshData();
  } catch (e) {
    $("w-send-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("w-send-err").hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = t("confirmSend");
  }
}

function downloadCsv() {
  if (!walletHistory.length) return;
  const head = "date,time,type,amount_sats,fee_sats,status,note";
  const rows = walletHistory.map((tx) => {
    const d = tx.created_at_unix ? new Date(Number(tx.created_at_unix) * 1000) : null;
    const { date, time } = d && !Number.isNaN(d.getTime()) ? ctx.localDateTime(d) : { date: "", time: "" };
    const isOut = Number(tx.amount_sat) < 0 || tx.kind === "SEND" || tx.kind === "EXIT";
    return [date, time, isOut ? "sent" : "received", Math.abs(Number(tx.amount_sat) || 0), Number(tx.fee_sat) || 0, tx.status || "", tx.note || ""].map(ctx.csvCell).join(",");
  });
  const blob = new Blob([[head, ...rows].join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `ndalashi-wallet-${ctx.localDateTime(new Date()).date}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function printHistory() {
  if (!walletHistory.length) return;
  const sheet = $("sales-print");
  sheet.replaceChildren();
  const h = document.createElement("h1");
  h.textContent = "Ndalashi - Wallet History";
  const shop = ctx.getShop();
  const balP = document.createElement("p");
  balP.textContent = `Balance: ${$("w-bal-sats").textContent}${shop.lightningAddress ? ` · ${shop.lightningAddress}` : ""}`;
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const label of ["Date", "Time", "Type", "Sats", "Fee (sats)", "Status"]) {
    const th = document.createElement("th");
    th.textContent = label;
    hr.append(th);
  }
  thead.append(hr);
  const tbody = document.createElement("tbody");
  for (const tx of walletHistory) {
    const d = tx.created_at_unix ? new Date(Number(tx.created_at_unix) * 1000) : null;
    const { date, time } = d && !Number.isNaN(d.getTime()) ? ctx.localDateTime(d) : { date: "", time: "" };
    const isOut = Number(tx.amount_sat) < 0 || tx.kind === "SEND" || tx.kind === "EXIT";
    const tr = document.createElement("tr");
    for (const val of [date, time, isOut ? "Sent" : "Received", `${isOut ? "-" : "+"}${Math.abs(Number(tx.amount_sat) || 0)}`, String(Number(tx.fee_sat) || 0), tx.status || ""]) {
      const td = document.createElement("td");
      td.textContent = val;
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  sheet.append(h, balP, table);
  window.print();
}

function init(options) {
  ctx = options;
  $("btn-sales-wallet").addEventListener("click", () => open("history"));
  $("btn-wallet-back").addEventListener("click", () => ctx.showView(ctx.getActiveTab()));
  $("btn-wallet-words").addEventListener("click", ctx.openRecoveryBackup);
  $("btn-wallet-hide").addEventListener("click", () => {
    $("w-hide-box").hidden = !$("w-hide-box").hidden;
  });
  $("btn-wallet-hide-cancel").addEventListener("click", () => { $("w-hide-box").hidden = true; });
  $("btn-wallet-hide-confirm").addEventListener("click", async () => {
    $("w-hide-box").hidden = true;
    if (ctx.hideWalletForStaff) await ctx.hideWalletForStaff($("w-err"));
  });
  $("w-btn-receive").addEventListener("click", () => setWalletMode("receive"));
  $("w-btn-send").addEventListener("click", () => { setWalletMode("send"); renderRecentRecipients(); updateSendKesPreview(); });
  $("w-btn-history").addEventListener("click", () => { setWalletMode("history"); refreshData(); });
  $("w-refresh").addEventListener("click", refreshData);
  $("w-send-paste").addEventListener("click", async () => {
    $("w-send-err").hidden = true;
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error(ctx.t("pasteFail"));
      const txt = String(await navigator.clipboard.readText() || "").trim();
      if (!txt) throw new Error(ctx.t("pasteFail"));
      $("w-send-to").value = txt;
      $("w-send-to").dispatchEvent(new Event("input"));
    } catch {
      $("w-send-err").textContent = ctx.t("pasteFail");
      $("w-send-err").hidden = false;
      $("w-send-to").focus();
    }
  });
  $("w-send-max").addEventListener("click", () => {
    const dest = $("w-send-to").value.trim();
    const isSpark = /^spark1[0-9a-z]+$/i.test(dest);
    const feeReserve = isSpark ? 0 : Math.max(2, Math.ceil(lastBalanceSats / 100));
    const maxSend = Math.max(0, lastBalanceSats - feeReserve);
    $("w-send-sats").value = maxSend > 0 ? String(maxSend) : "";
    $("w-send-preview").hidden = true;
    $("w-send-review").hidden = false;
    walletSendDraft = null;
    updateSendKesPreview();
  });
  $("w-send-sats").addEventListener("input", () => {
    $("w-send-preview").hidden = true;
    $("w-send-review").hidden = false;
    walletSendDraft = null;
    updateSendKesPreview();
  });
  $("w-addr-btn").addEventListener("click", async () => {
    const addr = $("w-addr-btn").textContent;
    if (!addr) return;
    await Till.copyText(addr);
    $("w-addr-copied").textContent = ctx.t("copied");
    $("w-addr-copied").hidden = false;
  });
  $("w-recv-make").addEventListener("click", makeReceiveInvoice);
  $("w-recv-copy").addEventListener("click", async () => {
    if (!walletRecvText) return;
    await Till.copyText(walletRecvText);
    $("w-recv-ok").textContent = ctx.t("copied");
    $("w-recv-ok").hidden = false;
  });
  $("w-send-to").addEventListener("input", () => {
    const val = $("w-send-to").value;
    const autoSats = bolt11Sats(val);
    if (autoSats > 0) $("w-send-sats").value = String(autoSats);
    updateSendKesPreview();
    $("w-send-preview").hidden = true;
    $("w-send-review").hidden = false;
    walletSendDraft = null;
    if (autoQuoteTimer) { clearTimeout(autoQuoteTimer); autoQuoteTimer = null; }
    // Pasting a complete BOLT11 invoice auto-quotes the fee (read-only) so the
    // user lands directly on Confirm send without an extra tap.
    if (isFullBolt11(val) && autoSats > 0) {
      autoQuoteTimer = setTimeout(() => { autoQuoteTimer = null; reviewSend(); }, 120);
    }
  });
  $("w-send-review").addEventListener("click", reviewSend);
  $("w-send-confirm").addEventListener("click", confirmSend);
  $("w-send-cancel").addEventListener("click", () => {
    walletSendDraft = null;
    $("w-send-preview").hidden = true;
    $("w-send-review").hidden = false;
  });
  $("w-exp-csv").addEventListener("click", downloadCsv);
  $("w-exp-pdf").addEventListener("click", printHistory);
}

return { init, open, renderHistory };
})();

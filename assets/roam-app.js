/* Roam tool (roam.html): the usable checker behind the story. The
   corridor list loads live from GET /api/yebente/rails. Quotes come from
   the signed-in wallet endpoints (lib/roam.js): every working rail for
   the currency, ranked health first then cheapest, down rails named.
   Quoting moves no money and creates no obligation. With no Ye₿ente
   session the quote call answers 401 and the tool says so plainly.
   Classic script, no imports. Pure helpers on window.RoamApp for tests;
   DOM wiring runs only in a browser. */
"use strict";
window.RoamApp = (() => {
  const fmt = (n) => {
    const v = Number(n);
    return Number.isFinite(v) ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(n ?? "");
  };

  // One rail quote as two short lines, from the server's own fields only.
  function quoteLines(q, dir) {
    const main = `${q.name || "Rail"} · ${q.partner || ""}`;
    if (!q.ok) return [main, q.error || "Not answering right now."];
    if (dir === "on") {
      const fee = Number(q.feeLocal) > 0 ? ` · fee ${fmt(q.feeLocal)} ${q.currency}` : "";
      return [main, `₿ ${fmt(q.sats)}${fee} · spend ${fmt(q.spendLocal)} ${q.currency}`];
    }
    const fee = Number(q.feeSats) > 0 ? ` · fee ₿ ${fmt(q.feeSats)}` : "";
    return [main, `₿ ${fmt(q.sats)}${fee} · delivers ${fmt(q.deliverLocal)} ${q.currency}`];
  }

  if (typeof document === "undefined") return { fmt, quoteLines };

  const $ = (id) => document.getElementById(id);
  const els = {
    dirOff: $("rmDirOff"), dirOn: $("rmDirOn"), currency: $("rmCurrency"),
    amount: $("rmAmount"), phoneWrap: $("rmPhoneWrap"), phone: $("rmPhone"),
    check: $("rmCheck"), quotes: $("rmQuotes"), state: $("rmState"),
    signin: $("rmSignin"), corridors: $("rmCorridors"),
    help: $("rmHelp"), helpCard: $("rmHelpCard"), helpCountry: $("rmHelpCountry"), helpBody: $("rmHelpBody"),
    satsBig: $("rmSatsBig"), curTag: $("rmCurTag"), dial: $("rmDial"),
    preview: $("rmRailPreview"), previewText: $("rmRailPreviewText"), railStatus: $("rmRailStatus"),
  };
  let mode = "off"; // off: sats out to a phone · on: local money in to sats

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  // The wallet session this site already holds for the signed-in user:
  // the Ye₿ente app keeps its bearer token in this origin's storage
  // (session yw_session, legacy altradits_yw_token). Roam rides that
  // same session for quotes and for paying, so nobody signs in twice
  // or leaves the page to finish a journey.
  const walletToken = () => {
    try { return sessionStorage.getItem("yw_session") || localStorage.getItem("altradits_yw_token") || ""; } catch { return ""; }
  };
  const walletGet = (path) => {
    const token = walletToken();
    return fetch(path, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }, credentials: "include" });
  };
  const walletFetch = (path, body) => {
    const token = walletToken();
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      credentials: "include",
      body: JSON.stringify(body),
    });
  };
  const setMode = (m) => {
    mode = m;
    els.dirOff.setAttribute("aria-pressed", String(m === "off"));
    els.dirOn.setAttribute("aria-pressed", String(m === "on"));
    els.state.textContent = "";
    els.signin.hidden = true;
  };
  els.dirOff.addEventListener("click", () => setMode("off"));
  els.dirOn.addEventListener("click", () => setMode("on"));

  function renderQuotes(data) {
    els.quotes.replaceChildren();
    els.signin.hidden = true;
    const quotes = Array.isArray(data.quotes) ? data.quotes : [];
    const best = quotes.find((q) => q.ok && !q.down && q.railId === data.bestRailId) || quotes.find((q) => q.ok && !q.down);
    if (best) {
      const feeAmt = mode === "on" ? Number(best.feeLocal) : Number(best.feeSats || 0);
      const railName = best.name || "Rail";
      els.previewText.textContent = `Best rail: ${railName} · ${fmt(feeAmt)} ${mode === "on" ? (best.currency || data.currency || "") : "sats"} fee`;
      els.preview.replaceChildren();
      const dot = mk("span", "rm-dot");
      dot.setAttribute("aria-hidden", "true");
      els.preview.append(dot, mk("span", null, els.previewText.textContent), mk("span", "rm-badge", "Instant"));
    } else {
      els.previewText.textContent = "No working rail right now";
    }
    if (!quotes.length) {
      els.state.textContent = `No rail is on for ${data.currency || els.currency.value} yet.`;
      return;
    }
    els.state.textContent = "";
    for (const q of quotes) {
      const [main, detail] = quoteLines(q, mode);
      const art = mk("article", "rm-item");
      const head = mk("p", "rm-itemhead");
      head.append(mk("span", null, main));
      if (q.railId && q.railId === data.bestRailId) head.append(mk("span", "rm-chip", "Best"));
      if (q.down) head.append(mk("span", "rm-chip", "Not answering"));
      art.append(head, mk("p", "rm-detail", detail));
      if (q.ok && !q.down && mode === "off" && q.invoice && !walletToken()) {
        const act = mk("div", "rm-act");
        const copyBtn = mk("button", "rm-btn", "Copy invoice");
        copyBtn.type = "button";
        const actState = mk("p", "rm-muted");
        actState.setAttribute("aria-live", "polite");
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(q.invoice);
            actState.textContent = "Invoice copied. Pay it from Your keys or any wallet.";
          } catch {
            actState.textContent = `Copy this invoice: ${q.invoice}`;
          }
        });
        act.append(copyBtn, actState);
        art.append(act);
      } else if (q.ok && !q.down) {
        const act = mk("div", "rm-act");
        const goBtn = mk("button", "rm-btn primary", mode === "off" ? "Pay here" : "Buy here");
        goBtn.type = "button";
        const expUnix = Number(q.expiresUnix || 0);
        if (expUnix && expUnix * 1000 < Date.now()) goBtn.disabled = true;
        const pinRow = mk("div", "rm-pinrow");
        pinRow.hidden = true;
        const pin = mk("input");
        pin.type = "password";
        pin.inputMode = "numeric";
        pin.autocomplete = "off";
        pin.maxLength = 10;
        pin.placeholder = "Wallet PIN";
        pin.setAttribute("aria-label", "Wallet PIN");
        const confirmBtn = mk("button", "rm-btn primary", mode === "off" ? "Pay" : "Buy");
        confirmBtn.type = "button";
        const cancelBtn = mk("button", "rm-btn", "Cancel");
        cancelBtn.type = "button";
        const actState = mk("p", "rm-muted");
        actState.setAttribute("aria-live", "polite");
        pinRow.append(pin, confirmBtn, cancelBtn);
        act.append(goBtn, pinRow, actState);
        const attemptPay = async (qq) => {
          if (qq.invoice) {
            const r = await walletFetch("/api/yebente/wallet/send", { to: qq.invoice, pin: pin.value, maxSats: qq.sats });
            const data = await r.json().catch(() => ({}));
            if (!r.ok || data.success === false) throw Object.assign(new Error(data.error || "That did not go through. Try again."), { refused: true });
            return { kind: "partner", hash: qq.hash || "" };
          }
          const r = await walletFetch("/api/yebente/wallet/mobile", { phone: qq.phone, kes: qq.deliverLocal, pin: pin.value });
          const data = await r.json().catch(() => ({}));
          if (!r.ok || data.success === false) throw Object.assign(new Error(data.error || "That did not go through. Try again."), { refused: true });
          return { kind: "mobile", id: data.id || "" };
        };
        const sleepMs = (ms) => new Promise((res) => setTimeout(res, ms));
        const pollPay = async (started) => {
          const path = started.kind === "mobile" && started.id ? `/api/yebente/wallet/mobile/${started.id}`
            : started.kind === "partner" && started.hash ? `/api/yebente/wallet/payment/${started.hash}` : null;
          if (!path) { actState.textContent = `Paid. Watch for the M-Pesa message to ${q.phone}.`; return; }
          for (let i = 0; i < 20; i++) {
            await sleepMs(3000);
            try {
              const rr = await walletGet(path);
              const d = await rr.json().catch(() => ({}));
              const receipt = d.mpesaReceiptNumber || d.receipt || null;
              const state = String(d.status || d.state || "").toLowerCase();
              if (receipt) { actState.textContent = `Paid. M-Pesa receipt ${receipt}.`; return; }
              if (state === "completed" || state === "paid") {
                actState.textContent = started.kind === "partner"
                  ? `Paid. Watch for the M-Pesa message to ${q.phone}.`
                  : "Paid. The M-Pesa message confirms it.";
                return;
              }
              if (state === "failed") { actState.textContent = "That payment failed. No money was taken for it."; return; }
            } catch { /* keep watching */ }
          }
          actState.textContent = "Paid. Watch for the M-Pesa message; it will also appear in your wallet activity.";
        };
        const pollBuy = async (code) => {
          for (let i = 0; i < 20; i++) {
            await sleepMs(3000);
            try {
              const rr = await walletGet(`/api/yebente/wallet/buy/bitika/${encodeURIComponent(code)}`);
              const d = await rr.json().catch(() => ({}));
              if (d.state === "processing_payment") actState.textContent = "Payment confirmed. Funds are on their way.";
              if (d.message && (d.state === "fulfilled" || d.state === "failed" || d.state === "payment_failed" || !d.inProgress)) {
                actState.textContent = d.message;
                return;
              }
            } catch { /* keep watching */ }
          }
        };
        const runPay = async () => {
          confirmBtn.disabled = true;
          cancelBtn.disabled = true;
          goBtn.disabled = true;
          try {
            if (mode === "on") {
              const r = await walletFetch("/api/yebente/wallet/buy/bitika", { kes: q.spendLocal, phone: els.phone.value.trim() });
              const data = await r.json().catch(() => ({}));
              if (!r.ok || data.success === false) throw new Error(data.error || "That did not go through. Try again.");
              pinRow.hidden = true;
              actState.textContent = "Confirm the M-Pesa prompt on your phone. Sats land in your wallet after you pay.";
              if (data.code) void pollBuy(data.code);
              return;
            }
            // Rescue before money moves only: a refusal from the server
            // (or a wrong PIN, which stops at once) may fall through to
            // the next working rail with the same amount, phone and PIN.
            // A network failure is ambiguous and never retries.
            const candidates = [q, ...quotes.filter((x) => x !== q && x.ok && !x.down)];
            let started = null;
            let lastMsg = "";
            for (const qq of candidates.slice(0, 3)) {
              try { started = await attemptPay(qq); break; } catch (e) {
                lastMsg = String(e?.message || e);
                if (!e?.refused || /pin/i.test(lastMsg)) throw e;
              }
            }
            if (!started) throw new Error(lastMsg || "That did not go through. Try again.");
            pin.value = "";
            pinRow.hidden = true;
            actState.textContent = "Paid. Checking the receipt...";
            void pollPay(started);
          } catch (e) {
            pin.value = "";
            actState.textContent = String(e?.message || e) + (e && !e.refused && mode === "off" ? " Check your wallet activity before trying again." : "");
            confirmBtn.disabled = false;
            cancelBtn.disabled = false;
            goBtn.disabled = false;
          }
        };
        goBtn.addEventListener("click", () => {
          if (expUnix && expUnix * 1000 < Date.now()) { actState.textContent = "This quote has expired. Check quotes again for a fresh one."; return; }
          if (mode === "on") {
            if (!els.phone.value.trim()) { actState.textContent = "Enter the phone number for the M-Pesa prompt."; return; }
            runPay();
          } else {
            pinRow.hidden = false;
            goBtn.hidden = true;
            pin.focus();
          }
        });
        cancelBtn.addEventListener("click", () => { pinRow.hidden = true; goBtn.hidden = false; pin.value = ""; actState.textContent = ""; });
        confirmBtn.addEventListener("click", () => {
          if (!/^\d{4,10}$/.test(pin.value)) { actState.textContent = "Enter your wallet PIN."; return; }
          runPay();
        });
        art.append(act);
      }
      els.quotes.append(art);
    }
  }

  // Offline Help card: pay-by-hand steps and USSD lines from the manual
  // rails registry, fetched once and kept for when data runs out.
  let manualRails = null;
  function renderHelp() {
    els.helpBody.replaceChildren();
    if (!manualRails) return;
    for (const r of manualRails.filter((x) => x.country === els.helpCountry.value)) {
      const art = mk("article", "rm-item");
      art.append(mk("p", "rm-itemhead", `${r.network} \u00b7 ${r.currency}`));
      const steps = mk("ol");
      for (const line of [...(r.payer || []), ...(r.payee || [])]) steps.append(mk("li", null, line));
      art.append(steps);
      if (r.ussd) art.append(mk("p", "rm-detail", `USSD: ${r.ussd}`));
      if (r.example) art.append(mk("p", "rm-detail", `Example number: ${r.example}`));
      els.helpBody.append(art);
    }
  }
  async function loadManual() {
    if (manualRails) return manualRails;
    const r = await fetch("/api/yebente/manual-rails", { credentials: "include" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !Array.isArray(d.rails) || !d.rails.length) throw new Error("not loaded");
    manualRails = d.rails;
    const countries = [...new Set(manualRails.map((x) => x.country))];
    els.helpCountry.replaceChildren(...countries.map((c) => {
      const o = mk("option", null, c);
      o.value = c;
      return o;
    }));
    if (countries.includes("Tanzania")) els.helpCountry.value = "Tanzania";
    renderHelp();
    return manualRails;
  }
  els.help.addEventListener("click", async () => {
    els.helpCard.hidden = !els.helpCard.hidden;
    if (els.helpCard.hidden) return;
    try { await loadManual(); } catch {
      if (!manualRails) els.helpBody.replaceChildren(mk("p", "rm-muted", "Help is not loaded. Reconnect and tap Help again."));
    }
  });
  els.helpCountry.addEventListener("change", renderHelp);

  // Client-side pre-flight: phone shape and rail min/max before any
  // partner call, so a doomed quote is never fired. Limits come from the
  // rails list (lib/rails.js); unknown rails fall back to no check.
  let liveRails = [];
  const railLimits = (cur) => {
    const r = liveRails.find((x) => x.currency === cur && !x.direct) || liveRails.find((x) => x.currency === cur);
    if (!r) return { min: 0, max: 0 };
    return { min: Number(r.minLocal) || 0, max: Number(r.maxLocal) || 0 };
  };
  const phoneOk = (raw, cur) => {
    let d = String(raw || "").replace(/\D/g, "");
    if (!d) return false;
    if (d.startsWith("0")) d = "254" + d.slice(1);
    else if (!d.startsWith("254")) d = "254" + d;
    const sub = d.slice(3);
    if (sub.length !== 9) return false;
    return cur === "KES" ? /^(7|11|14)/.test(sub) : true;
  };
  const preflight = () => {
    const v = Number(els.amount.value);
    const cur = els.currency.value;
    const { min, max } = railLimits(cur);
    if (Number.isFinite(v) && v > 0 && min && v < min) return `Minimum cash-out is ${fmt(min)} ${cur}.`;
    if (Number.isFinite(v) && v > 0 && max && v > max) return `Maximum cash-out is ${fmt(max)} ${cur}.`;
    if (mode === "off" && els.phone.value.trim() && !phoneOk(els.phone.value, cur)) return "That number does not fit this rail.";
    return "";
  };

  const refreshSatsBig = () => {
    els.curTag.textContent = els.currency.value;
    const v = Number(els.amount.value);
    const rate = { KES: 170, UGX: 35, ETB: 1.9, TZS: 0.17, NGN: 6, ZAR: 55 }[els.currency.value] || 170;
    els.satsBig.textContent = Number.isFinite(v) && v > 0 ? `₿ ${fmt(Math.round(v * rate))}` : "";
  };
  els.amount.addEventListener("input", refreshSatsBig);
  els.currency.addEventListener("change", refreshSatsBig);
  refreshSatsBig();

  const runCheck = async () => {
    els.check.disabled = true;
    els.check.textContent = "Checking…";
    els.state.textContent = "";
    els.signin.hidden = true;
    try {
      const bad = preflight();
      if (bad) { els.state.textContent = bad; return; }
      const amountLocal = Math.round(Number(els.amount.value));
      if (!Number.isFinite(amountLocal) || amountLocal <= 0) throw new Error("Enter an amount.");
      const body = { currency: els.currency.value, amountLocal };
      if (mode === "off") {
        if (!els.phone.value.trim()) throw new Error("Enter the phone number.");
        body.phone = els.phone.value.trim();
      }
      const r = await walletFetch(`/api/yebente/wallet/roam/${mode}-quote`, body);
      const data = await r.json().catch(() => ({}));
      if (r.status === 401) {
        els.state.textContent = "Sign in to Ye₿ente first, then check again.";
        els.signin.hidden = false;
        return;
      }
      if (!r.ok || data.success === false) throw new Error(data.error || "Roam could not quote that right now.");
      renderQuotes(data);
    } catch (e) {
      const msg = String(e?.message || e);
      els.state.textContent = msg;
      // User-fixable problems need an edit, not a retry; partner and
      // network trouble gets a Try again that replays the same check.
      const fixable = /minimum cash-out|maximum cash-out|does not fit this rail|enter (the )?phone|enter an amount/i.test(msg);
      if (!fixable) {
        const retry = mk("button", "rm-btn", "Try again");
        retry.type = "button";
        retry.addEventListener("click", runCheck);
        els.state.after(retry);
      }
    } finally {
      els.check.disabled = false;
      els.check.textContent = "Check quotes";
    }
  };
  els.check.addEventListener("click", runCheck);

  (async () => {
    // Live corridors: which currencies have a switched-on rail right now.
    try {
      const r = await fetch("/api/yebente/rails", { credentials: "include" });
      const data = await r.json();
      const rails = Array.isArray(data.rails) ? data.rails : [];
      if (!rails.length) return;
      liveRails = rails;
      const keep = els.currency.value;
      const curs = [...new Set(rails.map((x) => x.currency).filter(Boolean))];
      els.currency.replaceChildren(...curs.map((c) => {
        const o = mk("option", null, c);
        o.value = c;
        return o;
      }));
      if (curs.includes(keep)) els.currency.value = keep;
      els.corridors.replaceChildren();
      for (const x of rails) {
        const chip = mk("span", "rm-chip", `${x.country || ""} · ${x.currency || ""} · ${x.name || ""}${x.down ? " · not answering" : ""}`);
        els.corridors.append(chip);
      }
      els.corridors.hidden = false;
      const firstRail = rails.find((x) => !x.down) || rails[0];
      if (firstRail) els.railStatus.textContent = `${firstRail.currency || els.currency.value} · ${firstRail.name || "Rail"}`;
    } catch { /* static currency options stay usable */ }
  })();

  return { fmt, quoteLines };
})();

// Vuka live application: real KES <-> sats trades over Safaricom Daraja
// and LND. Zero mock data, zero hardcoded rates, zero simulated settlement.
// Responds dynamically to screen size, orientation, soft keyboard, and
// installed standalone / window-controls-overlay geometry.
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var SATS_PER_BTC = 100000000;
  var BPS = 10000;
  var STORAGE_KEY = "vuka_orders_v1";

  var state = {
    direction: "onramp",        // "onramp" | "offramp_phone" | "offramp_till" | "offramp_paybill"
    offrampKind: "offramp_phone",
    offrampUnit: "kes",         // "kes" (target KES to recipient) | "sats" (exact sats to spend)
    mobileTab: "trade",         // "trade" | "activity" | "status"
    sideTab: "order",           // "order" | "activity" | "status"
    health: null,
    activeOrder: null,
    activeToken: "",
    orders: loadStoredOrders(),
    pollTimer: null,
    countdownTimer: null,
    healthTimer: null,
    deferredInstall: null,
    busy: false,
  };

  // ----------------------------------------------------------- responsive viewport & PWA geometry
  var root = document.documentElement;
  var standaloneMq = window.matchMedia ? window.matchMedia("(display-mode: standalone)") : null;
  var wideMq = window.matchMedia ? window.matchMedia("(min-width: 768px)") : null;

  function isStandalone() {
    return Boolean((standaloneMq && standaloneMq.matches) || window.navigator.standalone === true);
  }
  function isWide() {
    return Boolean(wideMq ? wideMq.matches : window.innerWidth >= 768);
  }

  function syncViewport() {
    var vv = window.visualViewport;
    var vvh = vv ? Math.round(vv.height) : window.innerHeight;
    var vvw = vv ? Math.round(vv.width) : window.innerWidth;
    var vvt = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
    root.style.setProperty("--vvh", vvh + "px");
    root.style.setProperty("--vvw", vvw + "px");
    root.style.setProperty("--vvt", vvt + "px");

    var kbOpen = Boolean(vv && window.innerHeight - vv.height > 120);
    root.classList.toggle("vk-kb", kbOpen);
    root.classList.toggle("vk-short", vvh < 560 && !kbOpen);
    root.classList.toggle("vk-wide", isWide());
    root.classList.toggle("vk-standalone", isStandalone());
    applyPaneVisibility();
    updateInstallVisibility();
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncViewport);
    window.visualViewport.addEventListener("scroll", syncViewport);
  }
  window.addEventListener("resize", syncViewport);
  window.addEventListener("orientationchange", syncViewport);
  if (standaloneMq && standaloneMq.addEventListener) standaloneMq.addEventListener("change", syncViewport);
  if (wideMq && wideMq.addEventListener) wideMq.addEventListener("change", syncViewport);

  // Keep focused input visible when soft keyboard opens on mobile.
  document.addEventListener("focusin", function (ev) {
    if (ev.target && (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA")) {
      setTimeout(function () {
        if (ev.target && typeof ev.target.scrollIntoView === "function") {
          ev.target.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      }, 120);
    }
  });

  // ----------------------------------------------------------- PWA install & service worker
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      // Background updates: check every minute, on focus, and on return to
      // the tab. A ready update applies on the next load, never mid-flow.
      navigator.serviceWorker.register("/vuka/sw.js").then(function (reg) {
        var check = function () { reg.update().catch(function () {}); };
        setInterval(check, 60_000);
        window.addEventListener("focus", check);
        document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
      }).catch(function () {});
    });
  }

  function isIosSafari() {
    var ua = navigator.userAgent || "";
    return /iP(hone|ad|od)/i.test(ua) && /WebKit/i.test(ua) && !/CriOS|FxiOS|OPiOS/i.test(ua);
  }

  function updateInstallVisibility() {
    var btn = $("btn-install");
    if (!btn) return;
    if (isStandalone()) {
      btn.hidden = true;
      return;
    }
    btn.hidden = !(state.deferredInstall || isIosSafari());
  }

  window.addEventListener("beforeinstallprompt", function (ev) {
    ev.preventDefault();
    state.deferredInstall = ev;
    updateInstallVisibility();
  });

  window.addEventListener("appinstalled", function () {
    state.deferredInstall = null;
    syncViewport();
  });

  function closeIosModal() {
    var modal = $("ios-install-modal");
    if (modal.hidden) return;
    modal.hidden = true;
    var opener = $("btn-install");
    if (opener && !opener.hidden) opener.focus();
  }

  $("btn-install").addEventListener("click", function () {
    if (state.deferredInstall) {
      state.deferredInstall.prompt();
      state.deferredInstall.userChoice.then(function () {
        state.deferredInstall = null;
        updateInstallVisibility();
      });
    } else if (isIosSafari()) {
      $("ios-install-modal").hidden = false;
      $("btn-close-ios").focus();
    }
  });

  $("btn-close-ios").addEventListener("click", closeIosModal);
  $("ios-install-modal").addEventListener("click", function (ev) {
    if (ev.target === $("ios-install-modal")) closeIosModal();
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") closeIosModal();
  });

  function syncOnline() {
    $("offline-banner").hidden = navigator.onLine !== false;
  }
  window.addEventListener("online", function () { syncOnline(); fetchHealth(); });
  window.addEventListener("offline", syncOnline);

  // ----------------------------------------------------------- pane switching (mobile vs desktop)
  function applyPaneVisibility() {
    var wide = isWide();
    var pTrade = $("pane-trade");
    var pOrder = $("pane-order");
    var pAct = $("pane-activity");
    var pStat = $("pane-status");

    if (wide) {
      pTrade.hidden = false;
      pOrder.hidden = state.sideTab !== "order";
      pAct.hidden = state.sideTab !== "activity";
      pStat.hidden = state.sideTab !== "status";
    } else {
      // On mobile: if an active order is open while on the Trade tab, show it right above/below or allow switching.
      pTrade.hidden = state.mobileTab !== "trade";
      pOrder.hidden = !(state.mobileTab === "trade" && state.activeOrder);
      pAct.hidden = state.mobileTab !== "activity";
      pStat.hidden = state.mobileTab !== "status";
    }

    document.querySelectorAll(".vk-tab").forEach(function (b) {
      b.setAttribute("aria-selected", b.getAttribute("data-tab") === state.mobileTab ? "true" : "false");
    });
    document.querySelectorAll(".vk-side-tab").forEach(function (b) {
      b.setAttribute("aria-selected", b.getAttribute("data-side") === state.sideTab ? "true" : "false");
    });
  }

  document.querySelectorAll(".vk-tab").forEach(function (b) {
    b.addEventListener("click", function () {
      state.mobileTab = b.getAttribute("data-tab");
      if (state.mobileTab === "status") fetchHealth();
      applyPaneVisibility();
    });
  });

  document.querySelectorAll(".vk-side-tab").forEach(function (b) {
    b.addEventListener("click", function () {
      state.sideTab = b.getAttribute("data-side");
      if (state.sideTab === "status") fetchHealth();
      applyPaneVisibility();
    });
  });

  // ----------------------------------------------------------- formatting & integer math (mirrors server)
  function groupInt(n) {
    return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function parseWhole(raw) {
    var s = String(raw || "").replace(/[,\s_]/g, "");
    if (!/^\d+$/.test(s)) return null;
    var n = Number(s);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }

  function normalizePhone(raw) {
    var s = String(raw || "").replace(/[\s+()-]/g, "");
    if (/^0[71]\d{8}$/.test(s)) return "254" + s.slice(1);
    if (/^[71]\d{8}$/.test(s)) return "254" + s;
    if (/^254[71]\d{8}$/.test(s)) return s;
    return null;
  }

  function onrampPreview(kesWhole, rateCents, spreadBps, feeBps) {
    var kesCents = BigInt(kesWhole) * 100n;
    var satsMid = Number((kesCents * BigInt(SATS_PER_BTC)) / BigInt(rateCents));
    var afterSpread = Math.floor((satsMid * (BPS - spreadBps)) / BPS);
    var net = Math.floor((afterSpread * (BPS - feeBps)) / BPS);
    return { netSats: net, feeSats: afterSpread - net };
  }

  function offrampPreview(sats, rateCents, spreadBps, feeBps) {
    var kesMid = Number((BigInt(sats) * BigInt(rateCents)) / BigInt(SATS_PER_BTC));
    var afterSpread = Math.floor((kesMid * (BPS - spreadBps)) / BPS);
    var netRaw = Math.floor((afterSpread * (BPS - feeBps)) / BPS);
    var wholeNet = Math.floor(netRaw / 100) * 100;
    return { netKes: Math.round(wholeNet / 100), feeKesCents: afterSpread - wholeNet };
  }

  function offrampSatsForKesPreview(targetKes, rateCents, spreadBps, feeBps) {
    var target = BigInt(targetKes) * 100n;
    var rc = BigInt(rateCents);
    var denom = rc * BigInt(BPS - spreadBps) * BigInt(BPS - feeBps);
    var numer = target * BigInt(SATS_PER_BTC) * BigInt(BPS) * BigInt(BPS);
    var sats = Number((numer + denom - 1n) / denom);
    if (sats < 1000) sats = 1000;
    for (var i = 0; i < 16; i++) {
      var chk = offrampPreview(sats, rateCents, spreadBps, feeBps);
      if (chk.netKes >= targetKes) return { sats: sats, netKes: targetKes };
      sats++;
    }
    return { sats: sats, netKes: targetKes };
  }

  // ----------------------------------------------------------- live health & rate
  function fetchHealth() {
    return fetch("/api/vuka/health", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (h) {
        if (!h || !h.ok) return;
        state.health = h;
        renderHealth();
        updateQuotePreview();
      })
      .catch(function () {
        $("rate-text").textContent = "Rate offline";
        $("rail-dot").className = "vk-dot err";
      });
  }

  function currentRailInfo() {
    if (!state.health || !state.health.rails) return null;
    return state.health.rails[state.direction] || null;
  }

  function renderHealth() {
    var h = state.health;
    if (!h) return;
    if (h.rate_kes_per_btc) {
      $("rate-text").textContent = "BTC · KES " + groupInt(h.rate_kes_per_btc);
      $("st-rate").textContent = "KES " + groupInt(h.rate_kes_per_btc) + " / BTC";
      $("st-rate").className = "ok";
    } else {
      $("rate-text").textContent = "Rate unavailable";
      $("st-rate").textContent = "Unavailable";
      $("st-rate").className = "err";
    }

    var dot = $("rail-dot");
    var rail = currentRailInfo();
    if (rail && rail.live) dot.className = "vk-dot live";
    else if (h.live) dot.className = "vk-dot warn";
    else dot.className = "vk-dot err";

    var alertEl = $("rail-alert");
    if (rail && !rail.live && rail.reason) {
      alertEl.textContent = rail.reason;
      alertEl.hidden = false;
    } else {
      alertEl.hidden = true;
    }

    var r = h.rails || {};
    var mp = r.mpesa || {};
    var ln = r.lnd || {};
    $("st-stk").textContent = mp.stk_ready ? "Live" : "Not configured";
    $("st-stk").className = mp.stk_ready ? "ok" : "warn";
    $("st-b2c").textContent = mp.b2c_ready ? (mp.float_ready ? "Live" : "Low float") : "Not configured";
    $("st-b2c").className = mp.b2c_ready && mp.float_ready ? "ok" : "warn";
    $("st-lnd").textContent = ln.connected ? (ln.can_pay ? "Connected (send + receive)" : "Connected (receive only)") : "Offline";
    $("st-lnd").className = ln.connected ? "ok" : "err";

    if (h.limits) {
      $("st-limits").textContent = "KES " + groupInt(h.limits.min_kes) + " to " + groupInt(h.limits.max_kes);
    }
    var sp = ((h.spread_bps || 50) / 100).toFixed(2);
    var fp = ((h.fee_bps || 100) / 100).toFixed(2);
    $("st-fees").textContent = sp + "% spread, " + fp + "% fee";
    updateLimitLabel();
  }

  function updateLimitLabel() {
    var lim = (state.health && state.health.limits) || { min_kes: 15, max_kes: 50000, min_sats: 1000, max_sats: 250000000 };
    if (state.direction === "onramp" || state.offrampUnit === "kes") {
      $("amount-limit").textContent = "KES " + groupInt(lim.min_kes) + " to " + groupInt(lim.max_kes);
    } else {
      $("amount-limit").textContent = groupInt(lim.min_sats) + " to " + groupInt(lim.max_sats) + " sats";
    }
  }

  // ----------------------------------------------------------- trade form UI
  function renderPresets() {
    var box = $("amount-presets");
    box.textContent = "";
    var useKes = state.direction === "onramp" || state.offrampUnit === "kes";
    var vals = useKes ? [100, 500, 1000, 5000] : [5000, 10000, 50000, 100000];
    var suffix = useKes ? "KES " : "";
    var tail = useKes ? "" : " sats";
    vals.forEach(function (v) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vk-preset";
      btn.textContent = suffix + groupInt(v) + tail;
      btn.addEventListener("click", function () {
        $("amount").value = String(v);
        clearFieldErr("amount", "amount-err");
        updateQuotePreview();
      });
      box.appendChild(btn);
    });
  }

  function setDirection(dir) {
    state.direction = dir;
    if (dir !== "onramp") state.offrampKind = dir;

    var isBuy = dir === "onramp";
    var useKes = isBuy || state.offrampUnit === "kes";
    $("dir-buy").setAttribute("aria-selected", isBuy ? "true" : "false");
    $("dir-send").setAttribute("aria-selected", !isBuy ? "true" : "false");
    $("offramp-kinds").hidden = isBuy;
    $("btn-unit-toggle").hidden = isBuy;
    $("btn-unit-toggle").textContent = state.offrampUnit === "kes" ? "Enter sats" : "Enter KES";

    document.querySelectorAll("#offramp-kinds .vk-chip").forEach(function (c) {
      c.setAttribute("aria-pressed", c.getAttribute("data-kind") === state.offrampKind ? "true" : "false");
    });

    $("amount-label").textContent = isBuy ? "Amount to pay (KES)" : (useKes ? "Amount to send (KES)" : "Amount to send (sats)");
    $("amount-unit").textContent = useKes ? "KES" : "sats";
    $("amount").placeholder = useKes ? "1000" : "10000";
    $("field-dest").hidden = !isBuy;
    $("field-phone").hidden = !(isBuy || dir === "offramp_phone");
    $("field-till").hidden = dir !== "offramp_till";
    $("field-paybill").hidden = dir !== "offramp_paybill";

    if (isBuy) {
      $("phone-label").textContent = "M-Pesa phone to pay from";
      $("phone-hint").textContent = "Receives the Safaricom M-Pesa STK prompt on your phone.";
      $("btn-submit").textContent = "Buy sats with M-Pesa";
      $("quote-out-label").textContent = "You receive";
    } else if (dir === "offramp_phone") {
      $("phone-label").textContent = "M-Pesa phone to receive KES";
      $("phone-hint").textContent = "Shillings land directly on this M-Pesa number once you pay the invoice.";
      $("btn-submit").textContent = "Get Lightning invoice";
      $("quote-out-label").textContent = useKes ? "You pay" : "Recipient receives";
    } else if (dir === "offramp_till") {
      $("btn-submit").textContent = "Get Lightning invoice";
      $("quote-out-label").textContent = useKes ? "You pay" : "Till receives";
    } else {
      $("btn-submit").textContent = "Get Lightning invoice";
      $("quote-out-label").textContent = useKes ? "You pay" : "Paybill receives";
    }

    clearAllFieldErrors();
    setFormStatus("", "");
    renderPresets();
    updateLimitLabel();
    renderHealth();
    updateQuotePreview();
  }

  $("btn-unit-toggle").addEventListener("click", function () {
    state.offrampUnit = state.offrampUnit === "kes" ? "sats" : "kes";
    $("amount").value = "";
    setDirection(state.direction);
  });

  $("dir-buy").addEventListener("click", function () { setDirection("onramp"); });
  $("dir-send").addEventListener("click", function () { setDirection(state.offrampKind); });
  document.querySelectorAll("#offramp-kinds .vk-chip").forEach(function (c) {
    c.addEventListener("click", function () { setDirection(c.getAttribute("data-kind")); });
  });

  $("amount").addEventListener("input", function () {
    clearFieldErr("amount", "amount-err");
    updateQuotePreview();
  });

  $("btn-paste-dest").addEventListener("click", function () {
    if (!navigator.clipboard || !navigator.clipboard.readText) return;
    navigator.clipboard.readText().then(function (txt) {
      if (txt) {
        $("dest").value = txt.trim();
        clearFieldErr("dest", "dest-err");
      }
    }).catch(function () {});
  });

  function updateQuotePreview() {
    var h = state.health;
    var valEl = $("quote-out-value");
    var metaEl = $("quote-meta");
    var n = parseWhole($("amount").value);
    if (!h || !h.rate_cents_per_btc) {
      valEl.textContent = "Waiting for live rate...";
      metaEl.textContent = "Quotes use live BTC/KES market rates.";
      return;
    }
    var sp = h.spread_bps || 50;
    var fp = h.fee_bps || 100;
    var ttl = h.quote_ttl_seconds || 60;
    if (!n) {
      valEl.textContent = "Enter an amount";
      metaEl.textContent = (sp / 100).toFixed(2) + "% spread · " + (fp / 100).toFixed(2) + "% fee · " + ttl + "s lock";
      return;
    }
    if (state.direction === "onramp") {
      var m = onrampPreview(n, h.rate_cents_per_btc, sp, fp);
      valEl.textContent = groupInt(m.netSats) + " sats";
      metaEl.textContent = "Includes " + groupInt(m.feeSats) + " sats fee (1.00%) · locked for " + ttl + "s on submit";
    } else if (state.offrampUnit === "kes") {
      var k = offrampSatsForKesPreview(n, h.rate_cents_per_btc, sp, fp);
      valEl.textContent = groupInt(k.sats) + " sats";
      metaEl.textContent = "Recipient gets exact KES " + groupInt(n) + " after spread and 1.00% fee · locked for " + ttl + "s";
    } else {
      var o = offrampPreview(n, h.rate_cents_per_btc, sp, fp);
      valEl.textContent = "KES " + groupInt(o.netKes);
      metaEl.textContent = "Net whole shillings after spread and 1.00% fee · locked for " + ttl + "s on submit";
    }
  }

  function markFieldErr(inputId, errId, msg) {
    var inp = $(inputId);
    var err = $(errId);
    if (inp) { inp.setAttribute("aria-invalid", "true"); inp.focus(); }
    if (err) { err.textContent = msg; err.className = "vk-ferr on"; }
  }
  function clearFieldErr(inputId, errId) {
    var inp = $(inputId);
    var err = $(errId);
    if (inp) inp.removeAttribute("aria-invalid");
    if (err) { err.textContent = ""; err.className = "vk-ferr"; }
  }
  function clearAllFieldErrors() {
    clearFieldErr("amount", "amount-err");
    clearFieldErr("dest", "dest-err");
    clearFieldErr("phone", "phone-err");
    clearFieldErr("till", "till-err");
    clearFieldErr("paybill", "paybill-err");
    clearFieldErr("account-ref", "account-err");
  }
  function setFormStatus(msg, kind) {
    var el = $("form-status");
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.hidden = false;
    el.textContent = msg;
    el.className = "vk-form-status" + (kind ? " " + kind : "");
  }

  // ----------------------------------------------------------- API requests
  function newIdemKey() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }

  function apiPost(path, body) {
    return fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": newIdemKey(),
      },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        return { status: r.status, body: j };
      });
    });
  }

  function apiGetOrder(orderId, token) {
    return fetch("/api/vuka/orders/" + encodeURIComponent(orderId), {
      headers: { "X-Order-Token": token },
      cache: "no-store",
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        return { status: r.status, body: j };
      });
    });
  }

  // ----------------------------------------------------------- submit live trade
  $("trade-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (state.busy) return;
    clearAllFieldErrors();
    setFormStatus("", "");

    var lim = (state.health && state.health.limits) || { min_kes: 15, max_kes: 50000, min_sats: 1000, max_sats: 250000000 };
    var amt = parseWhole($("amount").value);
    var useKes = state.direction === "onramp" || state.offrampUnit === "kes";
    if (!amt) {
      markFieldErr("amount", "amount-err", useKes ? "Enter whole Kenyan shillings." : "Enter a whole number of sats.");
      return;
    }

    var quoteBody = { direction: state.direction };
    var orderBody = { quote_id: "" };

    if (state.direction === "onramp") {
      if (amt < lim.min_kes || amt > lim.max_kes) {
        markFieldErr("amount", "amount-err", "Buy between KES " + groupInt(lim.min_kes) + " and KES " + groupInt(lim.max_kes) + ".");
        return;
      }
      var dest = $("dest").value.trim().replace(/^lightning:/i, "");
      if (!dest) {
        markFieldErr("dest", "dest-err", "Enter your Lightning address or BOLT11 invoice.");
        return;
      }
      var isBolt11 = /^lnbc/i.test(dest);
      if (!isBolt11 && dest.indexOf("@") < 1) {
        markFieldErr("dest", "dest-err", "Enter a Lightning address (name@wallet.com) or mainnet invoice (lnbc...).");
        return;
      }
      var phone = normalizePhone($("phone").value);
      if (!phone) {
        markFieldErr("phone", "phone-err", "Enter a valid Kenyan M-Pesa number like 07XX XXX XXX.");
        return;
      }
      quoteBody.kes_amount_cents = amt * 100;
      orderBody.phone_number = phone;
      if (isBolt11) orderBody.bolt11_invoice = dest;
      else orderBody.lightning_address = dest;
    } else {
      if (state.offrampUnit === "kes") {
        if (amt < lim.min_kes || amt > lim.max_kes) {
          markFieldErr("amount", "amount-err", "Send between KES " + groupInt(lim.min_kes) + " and KES " + groupInt(lim.max_kes) + ".");
          return;
        }
        quoteBody.kes_amount_cents = amt * 100;
      } else {
        if (amt < lim.min_sats || amt > lim.max_sats) {
          markFieldErr("amount", "amount-err", "Send between " + groupInt(lim.min_sats) + " and " + groupInt(lim.max_sats) + " sats.");
          return;
        }
        quoteBody.sats_amount = amt;
      }
      if (state.direction === "offramp_phone") {
        var rPhone = normalizePhone($("phone").value);
        if (!rPhone) {
          markFieldErr("phone", "phone-err", "Enter a valid Kenyan M-Pesa number like 07XX XXX XXX.");
          return;
        }
        orderBody.phone_number = rPhone;
      } else if (state.direction === "offramp_till") {
        var till = $("till").value.replace(/[\s-]/g, "");
        if (!/^\d{4,10}$/.test(till)) {
          markFieldErr("till", "till-err", "Enter a 4 to 10 digit Buy Goods Till number.");
          return;
        }
        orderBody.till_number = till;
      } else {
        var pb = $("paybill").value.replace(/[\s-]/g, "");
        var acc = $("account-ref").value.trim();
        if (!/^\d{4,10}$/.test(pb)) {
          markFieldErr("paybill", "paybill-err", "Enter a 4 to 10 digit Paybill number.");
          return;
        }
        if (!acc || acc.length > 12) {
          markFieldErr("account-ref", "account-err", "Enter an account reference (1 to 12 characters).");
          return;
        }
        orderBody.paybill_number = pb;
        orderBody.account_ref = acc;
      }
    }

    state.busy = true;
    $("btn-submit").disabled = true;
    setFormStatus("Locking live quote...", "");

    apiPost("/api/vuka/quotes", quoteBody).then(function (qr) {
      if (qr.status !== 201 || !qr.body.id) {
        var qe = (qr.body && qr.body.error) || {};
        setFormStatus(qe.message || "Could not lock quote. Try again.", "err");
        return null;
      }
      orderBody.quote_id = qr.body.id;
      setFormStatus(state.direction === "onramp" ? "Quote locked. Sending M-Pesa prompt..." : "Quote locked. Creating Lightning hold invoice...", "");
      return apiPost("/api/vuka/orders", orderBody);
    }).then(function (or) {
      if (!or) return;
      if (or.status !== 201 || !or.body.id) {
        var oe = (or.body && or.body.error) || {};
        setFormStatus(oe.message || "Could not start order. Try again.", "err");
        return;
      }
      var token = or.body.order_token || "";
      var order = Object.assign({}, or.body);
      delete order.order_token;
      setFormStatus("", "");
      saveOrder(order, token);
      openOrder(order, token);
    }).catch(function () {
      setFormStatus("Could not reach Vuka. Check your connection and try again.", "err");
    }).finally(function () {
      state.busy = false;
      $("btn-submit").disabled = false;
    });
  });

  // ----------------------------------------------------------- local order persistence & polling
  function loadStoredOrders() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function persistOrders() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.orders.slice(0, 30)));
    } catch (e) {}
  }

  function saveOrder(order, token) {
    var existingIdx = state.orders.findIndex(function (x) { return x.id === order.id; });
    var rec = {
      id: order.id,
      token: token || (existingIdx >= 0 ? state.orders[existingIdx].token : ""),
      order: order,
    };
    if (existingIdx >= 0) state.orders[existingIdx] = rec;
    else state.orders.unshift(rec);
    persistOrders();
    renderActivity();
  }

  function isTerminal(st) {
    return ["settled", "failed", "refunded", "expired"].indexOf(st) >= 0;
  }

  function openOrder(order, token) {
    state.activeOrder = order;
    state.activeToken = token || "";
    state.sideTab = "order";
    if (!isWide()) state.mobileTab = "trade";
    renderOrder();
    applyPaneVisibility();
    if (!isTerminal(order.state) && state.activeToken) {
      startPolling(order.id, state.activeToken);
    } else {
      stopPolling();
    }
    if (!isWide()) {
      setTimeout(function () {
        var el = $("order-active");
        if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  }

  function stopPolling() {
    if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
    if (state.countdownTimer) { clearInterval(state.countdownTimer); state.countdownTimer = null; }
  }

  function startPolling(orderId, token) {
    stopPolling();
    var tick = function () {
      apiGetOrder(orderId, token).then(function (res) {
        if (res.status !== 200 || !res.body || !res.body.id) return;
        state.activeOrder = res.body;
        saveOrder(res.body, token);
        renderOrder();
        if (isTerminal(res.body.state)) stopPolling();
      }).catch(function () {});
    };
    state.pollTimer = setInterval(tick, 2500);
    state.countdownTimer = setInterval(updateCountdown, 1000);
  }

  function updateCountdown() {
    var el = $("ord-countdown");
    var o = state.activeOrder;
    if (!o || !o.expires_at || o.state !== "pending_payment") { el.textContent = ""; return; }
    var left = Math.max(0, Math.floor((Date.parse(o.expires_at) - Date.now()) / 1000));
    var mins = Math.floor(left / 60);
    var secs = left % 60;
    el.textContent = left > 0 ? "Expires in " + mins + ":" + String(secs).padStart(2, "0") : "Invoice expired";
  }

  function safeRenderQr(svgText) {
    var box = $("ord-qr");
    box.textContent = "";
    if (!svgText || svgText.indexOf("<svg") !== 0) return;
    try {
      var doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
      var svg = doc.documentElement;
      if (svg && svg.nodeName.toLowerCase() === "svg" && !svg.querySelector("script,foreignObject")) {
        box.appendChild(document.importNode(svg, true));
      }
    } catch (e) {}
  }

  function stateLabel(st) {
    var map = {
      quoted: "Quoted",
      pending_payment: "Waiting",
      funded: "Funded",
      settling: "Settling",
      settled: "Settled",
      refunding: "Refunding",
      refunded: "Refunded",
      failed: "Failed",
      expired: "Expired",
    };
    return map[st] || st;
  }

  function stateMessage(o) {
    var kes = groupInt(Math.round((o.kes_amount_cents || 0) / 100));
    var sats = groupInt(o.sats_amount || 0);
    switch (o.state) {
      case "pending_payment":
        return o.direction === "onramp"
          ? "Check your phone and enter your M-Pesa PIN to pay KES " + kes + "."
          : "Pay the Lightning invoice below (" + sats + " sats) to send KES " + kes + " to M-Pesa.";
      case "funded":
        return o.direction === "onramp"
          ? "M-Pesa received. Routing " + sats + " sats to your Lightning wallet..."
          : "Lightning payment locked. Disbursing KES " + kes + " to M-Pesa...";
      case "settling":
        return o.direction === "onramp"
          ? "Sending " + sats + " sats over Lightning..."
          : "Confirming M-Pesa payout of KES " + kes + "...";
      case "settled":
        return o.direction === "onramp"
          ? "Settled. " + sats + " sats delivered to your wallet."
          : "Settled. KES " + kes + " delivered to M-Pesa.";
      case "refunding":
        return "Payout did not complete. Refunding your payment automatically...";
      case "refunded":
        return o.direction === "onramp"
          ? "Lightning payout failed. Your KES " + kes + " was refunded to M-Pesa."
          : "M-Pesa payout failed. Your " + sats + " sats hold was cancelled and returned.";
      case "expired":
        return o.failure_reason || "Payment window expired before funds arrived.";
      case "failed":
        return o.failure_reason || "This order did not complete.";
      default:
        return "Processing...";
    }
  }

  function renderOrder() {
    var o = state.activeOrder;
    if (!o) {
      $("order-empty").hidden = false;
      $("order-active").hidden = true;
      return;
    }
    $("order-empty").hidden = true;
    $("order-active").hidden = false;

    var kes = groupInt(Math.round((o.kes_amount_cents || 0) / 100));
    var sats = groupInt(o.sats_amount || 0);
    $("ord-title").textContent = o.direction === "onramp"
      ? "KES " + kes + " to " + sats + " sats"
      : sats + " sats to KES " + kes;

    var pill = $("ord-state-pill");
    pill.textContent = stateLabel(o.state);
    pill.className = "vk-state-pill" + (o.state === "settled" ? " ok" : (o.state === "failed" || o.state === "expired" ? " err" : (o.state === "refunded" || o.state === "refunding" ? " warn" : "")));

    var msg = $("ord-msg");
    msg.textContent = stateMessage(o);
    msg.className = "vk-ord-msg" + (o.state === "settled" ? " ok" : (o.state === "failed" || o.state === "expired" ? " err" : ""));

    // Stepper progress
    var orderRank = { quoted: 0, pending_payment: 1, funded: 2, settling: 2, settled: 3, refunding: 2, refunded: 3, failed: 1, expired: 1 };
    var rank = orderRank[o.state] || 0;
    var failed = o.state === "failed" || o.state === "expired";
    document.querySelectorAll("#ord-steps li").forEach(function (li, idx) {
      li.className = "";
      if (o.state === "settled") li.className = "done";
      else if (failed && idx === rank) li.className = "fail";
      else if (idx < rank) li.className = "done";
      else if (idx === rank) li.className = "active";
    });

    // Off-ramp hold invoice QR
    var invWrap = $("ord-invoice-wrap");
    if (o.direction !== "onramp" && o.payment_request && o.state === "pending_payment") {
      invWrap.hidden = false;
      $("ord-bolt11").textContent = o.payment_request;
      $("ord-wallet-link").href = "lightning:" + o.payment_request;
      safeRenderQr(o.qr_svg || "");
      updateCountdown();
    } else {
      invWrap.hidden = true;
    }

    // Summary rows
    var dl = $("ord-summary");
    dl.textContent = "";
    var rows = [
      ["Direction", o.direction === "onramp" ? "Buy sats (M-Pesa -> Lightning)" : "Send to M-Pesa (" + o.direction.replace("offramp_", "") + ")"],
      ["KES amount", "KES " + kes],
      ["Sats amount", sats + " sats"],
      ["Fee (1.00%)", o.direction === "onramp" ? groupInt(o.fee_sats || 0) + " sats" : "KES " + ((o.fee_kes_cents || 0) / 100).toFixed(2)],
    ];
    if (o.btc_kes_rate) rows.push(["Locked rate", "KES " + groupInt(Math.round(Number(o.btc_kes_rate))) + " / BTC"]);
    if (o.phone_masked) rows.push(["M-Pesa phone", o.phone_masked]);
    if (o.till_number) rows.push(["Buy Goods Till", o.till_number]);
    if (o.paybill_number) rows.push(["Paybill", o.paybill_number + (o.account_ref ? " (" + o.account_ref + ")" : "")]);
    if (o.lightning_address) rows.push(["Lightning address", o.lightning_address]);
    if (o.daraja_transaction_id) rows.push(["M-Pesa receipt", o.daraja_transaction_id]);
    if (o.lnd_payment_hash) rows.push(["Lightning hash", o.lnd_payment_hash.slice(0, 16) + "..."]);

    rows.forEach(function (pair) {
      var wrap = document.createElement("div");
      var dt = document.createElement("dt");
      dt.textContent = pair[0];
      var dd = document.createElement("dd");
      dd.textContent = pair[1];
      wrap.appendChild(dt);
      wrap.appendChild(dd);
      dl.appendChild(wrap);
    });
    $("ord-ref").textContent = "Order ID: " + o.id;
  }

  $("btn-copy-inv").addEventListener("click", function () {
    if (!state.activeOrder || !state.activeOrder.payment_request) return;
    navigator.clipboard.writeText(state.activeOrder.payment_request).then(function () {
      var b = $("btn-copy-inv");
      b.textContent = "Copied";
      setTimeout(function () { b.textContent = "Copy invoice"; }, 1800);
    }).catch(function () {});
  });

  $("btn-new-trade").addEventListener("click", function () {
    stopPolling();
    state.activeOrder = null;
    state.activeToken = "";
    renderOrder();
    applyPaneVisibility();
    $("amount").focus();
  });

  // ----------------------------------------------------------- activity list
  function renderActivity() {
    var list = $("activity-list");
    var empty = $("activity-empty");
    var count = $("activity-count");
    list.textContent = "";
    if (!state.orders.length) {
      empty.hidden = false;
      count.hidden = true;
      return;
    }
    empty.hidden = true;
    count.textContent = String(state.orders.length);
    count.hidden = false;

    state.orders.forEach(function (item) {
      var o = item.order || {};
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vk-act-item";
      var kes = groupInt(Math.round((o.kes_amount_cents || 0) / 100));
      var sats = groupInt(o.sats_amount || 0);

      var main = document.createElement("span");
      main.className = "vk-act-main";
      var title = document.createElement("span");
      title.className = "vk-act-title";
      title.textContent = o.direction === "onramp"
        ? "Buy " + sats + " sats (KES " + kes + ")"
        : "Send KES " + kes + " (" + sats + " sats)";
      var sub = document.createElement("span");
      sub.className = "vk-act-sub";
      sub.textContent = (o.daraja_transaction_id ? o.daraja_transaction_id + " · " : "") + (o.created_at ? new Date(o.created_at).toLocaleString() : o.id);
      main.appendChild(title);
      main.appendChild(sub);

      var pill = document.createElement("span");
      pill.className = "vk-state-pill" + (o.state === "settled" ? " ok" : (o.state === "failed" || o.state === "expired" ? " err" : ""));
      pill.textContent = stateLabel(o.state || "pending_payment");

      btn.appendChild(main);
      btn.appendChild(pill);
      btn.addEventListener("click", function () {
        openOrder(item.order, item.token);
      });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  $("btn-refresh-orders").addEventListener("click", function () {
    state.orders.slice(0, 5).forEach(function (item) {
      if (!item.token || isTerminal(item.order && item.order.state)) return;
      apiGetOrder(item.id, item.token).then(function (res) {
        if (res.status === 200 && res.body && res.body.id) {
          saveOrder(res.body, item.token);
          if (state.activeOrder && state.activeOrder.id === res.body.id) {
            state.activeOrder = res.body;
            renderOrder();
          }
        }
      }).catch(function () {});
    });
  });

  $("btn-refresh-health").addEventListener("click", fetchHealth);
  $("rate-pill").addEventListener("click", fetchHealth);

  window.addEventListener("pagehide", function () {
    stopPolling();
    if (state.healthTimer) clearInterval(state.healthTimer);
  });

  // Boot
  syncOnline();
  setDirection("onramp");
  renderActivity();
  syncViewport();
  fetchHealth();
  state.healthTimer = setInterval(fetchHealth, 45000);

  // Resume the latest open order automatically if the user returns to the installed app.
  var latestOpen = state.orders.find(function (x) { return x.token && x.order && !isTerminal(x.order.state); });
  if (latestOpen) openOrder(latestOpen.order, latestOpen.token);
})();

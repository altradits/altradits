// Vuka demo wallet: exactly 5 controls (amount, wallet address, phone,
// Buy button, Send button) plus a status line. No money math on the
// client: amounts are parsed as integers and the locked quote returned
// by the server is what gets displayed.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var amountEl = $("amount"), walletEl = $("wallet"), phoneEl = $("phone");
  var buyBtn = $("btn-buy"), sendBtn = $("btn-send");
  var statusEl = $("status"), reqidEl = $("reqid");
  var invoiceBox = $("invoice-box"), invoiceText = $("invoice-text");
  var mode = "buy"; // armed direction; buttons set it on focus/click
  var demoKey = "";
  var pollTimer = null;

  fetch("/healthz")
    .then(function (r) { return r.json(); })
    .then(function (h) {
      if (h && h.demo_api_key) demoKey = h.demo_api_key;
      if (h && !h.sandbox) $("mode-badge").textContent = "Live API";
    })
    .catch(function () { /* status line will report reachability on submit */ });

  function setMode(m) {
    mode = m;
    if (m === "buy") {
      $("amount-unit").textContent = "KES";
      $("amount-hint").textContent = "Whole shillings, KES 15 to 50,000. You pay by M-Pesa PIN.";
      $("wallet-label").textContent = "Lightning address or invoice, where sats go";
      walletEl.disabled = false;
      $("phone-label").textContent = "M-Pesa phone to pay from";
      $("phone-hint").textContent = "The phone that receives the M-Pesa prompt.";
    } else {
      $("amount-unit").textContent = "sats";
      $("amount-hint").textContent = "Sats you send from your wallet. KES received is locked by the quote.";
      $("wallet-label").textContent = "Lightning address (not needed to send sats to M-Pesa)";
      walletEl.disabled = true;
      $("phone-label").textContent = "M-Pesa phone to receive KES";
      $("phone-hint").textContent = "The phone KES lands on after your sats are received.";
    }
  }
  buyBtn.addEventListener("focus", function () { setMode("buy"); });
  sendBtn.addEventListener("focus", function () { setMode("send"); });
  buyBtn.addEventListener("click", function () { setMode("buy"); });
  sendBtn.addEventListener("click", function () { setMode("send"); });

  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.className = "status" + (kind ? " " + kind : "");
  }
  function fieldError(id, msg) {
    var el = $(id);
    el.textContent = msg || "";
    el.className = "ferr" + (msg ? " on" : "");
  }
  function markInvalid(input, errId, msg) {
    input.setAttribute("aria-invalid", "true");
    fieldError(errId, msg);
    input.focus();
    return false;
  }
  function clearInvalid(input, errId) {
    input.removeAttribute("aria-invalid");
    fieldError(errId, "");
  }
  function groupInt(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function normalizePhone(raw) {
    var s = raw.replace(/[\s+]/g, "");
    if (/^07\d{8}$/.test(s)) return "254" + s.slice(1);
    if (/^7\d{8}$/.test(s)) return "254" + s;
    if (/^254[71]\d{8}$/.test(s)) return s;
    return null;
  }
  function parseWholeInt(raw) {
    var s = raw.replace(/[\s,]/g, "");
    if (!/^\d+$/.test(s)) return null;
    var n = Number(s);
    return Number.isSafeInteger(n) ? n : null;
  }

  var codeText = {
    user_cancelled: "You cancelled on your phone.",
    stk_timeout: "M-Pesa prompt timed out. Try again.",
    insufficient_funds: "Insufficient funds on that phone.",
    quote_expired: "Quote expired. Get a fresh quote.",
    liquidity_unavailable: "Unavailable right now. Try again later.",
    invalid_bolt11: "That address or invoice was refused.",
    amount_mismatch: "Amount did not match the locked quote.",
    daraja_unavailable: "M-Pesa is unavailable right now.",
    lnd_unavailable: "Lightning node is unavailable right now."
  };

  function api(path, body) {
    return fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": demoKey,
        "Idempotency-Key": (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random()
      },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        return { status: r.status, body: j };
      });
    });
  }
  function apiGet(path) {
    return fetch(path, { headers: { "X-API-Key": demoKey } })
      .then(function (r) { return r.json().catch(function () { return {}; }); });
  }
  function showError(res) {
    var e = (res.body && res.body.error) || {};
    if (e.request_id) reqidEl.textContent = "Reference: " + e.request_id;
    setStatus(codeText[e.code] || e.message || "Something went wrong. Try again.", "err");
  }

  function stateText(o) {
    var kes = groupInt(Math.round(o.kes_amount_cents / 100));
    switch (o.state) {
      case "pending_payment":
        return o.direction === "onramp"
          ? "Quote locked. Check your phone and enter your M-Pesa PIN…"
          : "Quote locked. Pay the invoice below from your wallet to continue.";
      case "funded": return "Money received. Sending…";
      case "settling": return "Almost there…";
      case "settled":
        return o.direction === "onramp"
          ? "Done. Sent " + groupInt(o.sats_amount) + " sats."
          : "Done. KES " + kes + " sent to " + o.phone_number + ".";
      case "failed": return codeText[o.failure_code] || "This payment failed.";
      case "refunded": return "This payment was refunded in full.";
      case "expired": return "This payment expired. Start again.";
      default: return "Working… (" + o.state + ")";
    }
  }

  function poll(orderId) {
    if (pollTimer) clearInterval(pollTimer);
    var deadline = Date.now() + 120000;
    pollTimer = setInterval(function () {
      apiGet("/v1/orders/" + orderId).then(function (o) {
        if (!o || !o.id) return;
        if (o.payment_request && o.state === "pending_payment") {
          invoiceBox.hidden = false;
          invoiceText.textContent = o.payment_request;
        }
        var terminal = ["settled", "failed", "refunded", "expired"].indexOf(o.state) >= 0;
        setStatus(stateText(o), o.state === "settled" ? "ok" : (o.state === "failed" ? "err" : ""));
        if (terminal) {
          clearInterval(pollTimer);
          pollTimer = null;
          buyBtn.disabled = false; sendBtn.disabled = false;
        } else if (Date.now() > deadline) {
          clearInterval(pollTimer);
          pollTimer = null;
          setStatus("Still working. Reopen with order " + orderId + ".");
          buyBtn.disabled = false; sendBtn.disabled = false;
        }
      }).catch(function () { /* keep polling */ });
    }, 2000);
  }

  document.getElementById("ramp-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    clearInvalid(amountEl, "amount-err");
    clearInvalid(walletEl, "wallet-err");
    clearInvalid(phoneEl, "phone-err");
    invoiceBox.hidden = true;
    reqidEl.textContent = "";

    var phone = normalizePhone(phoneEl.value);
    if (!phone) { markInvalid(phoneEl, "phone-err", "Enter a Kenya phone like 0712345678."); return; }
    var amount = parseWholeInt(amountEl.value);
    if (amount === null) { markInvalid(amountEl, "amount-err", mode === "buy" ? "Enter whole shillings." : "Enter whole sats."); return; }

    buyBtn.disabled = true; sendBtn.disabled = true;
    setStatus("Getting your quote…");

    var quoteBody, orderBody;
    if (mode === "buy") {
      if (amount < 15 || amount > 50000) {
        buyBtn.disabled = false; sendBtn.disabled = false;
        markInvalid(amountEl, "amount-err", "KES 15 to 50,000 per payment."); return;
      }
      var dest = walletEl.value.trim();
      if (!dest) {
        buyBtn.disabled = false; sendBtn.disabled = false;
        markInvalid(walletEl, "wallet-err", "Enter your Lightning address or invoice."); return;
      }
      var isBolt11 = dest.toLowerCase().indexOf("lnbc") === 0;
      if (!isBolt11 && dest.indexOf("@") < 1) {
        buyBtn.disabled = false; sendBtn.disabled = false;
        markInvalid(walletEl, "wallet-err", "That does not look like an address or invoice."); return;
      }
      quoteBody = { direction: "onramp", kes_amount_cents: amount * 100 };
      orderBody = isBolt11
        ? { quote_id: "", phone_number: phone, bolt11_invoice: dest }
        : { quote_id: "", phone_number: phone, lightning_address: dest };
    } else {
      if (amount < 1000) {
        buyBtn.disabled = false; sendBtn.disabled = false;
        markInvalid(amountEl, "amount-err", "Minimum 1,000 sats."); return;
      }
      quoteBody = { direction: "offramp_phone", sats_amount: amount };
      orderBody = { quote_id: "", phone_number: phone };
    }

    api("/v1/quotes", quoteBody).then(function (qr) {
      if (qr.status !== 201) { showError(qr); buyBtn.disabled = false; sendBtn.disabled = false; return null; }
      orderBody.quote_id = qr.body.id;
      var feeNote = mode === "buy"
        ? groupInt(qr.body.sats_amount) + " sats after fee"
        : "KES " + groupInt(Math.round(qr.body.kes_amount_cents / 100)) + " after fee";
      setStatus("Quote locked: " + feeNote + ". Starting payment…");
      return api("/v1/orders", orderBody);
    }).then(function (or) {
      if (!or) return;
      if (or.status !== 201) { showError(or); buyBtn.disabled = false; sendBtn.disabled = false; return; }
      var o = or.body;
      if (o.payment_request) {
        invoiceBox.hidden = false;
        invoiceText.textContent = o.payment_request;
      }
      setStatus(stateText(o));
      poll(o.id);
    }).catch(function () {
      setStatus("Could not reach the ramp. Try again.", "err");
      buyBtn.disabled = false; sendBtn.disabled = false;
    });
  });

  window.addEventListener("pagehide", function () {
    if (pollTimer) clearInterval(pollTimer);
  });
  setMode("buy");
})();

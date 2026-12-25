/* Same-device Ndalashi checkout handoff for Your Keys (Spark wallet).
   Reads #pay=<bolt11>&order=<orderId> from the URL hash, scrubs the hash
   immediately, waits until the wallet is unlocked, opens the Send screen
   with the invoice pre-filled, and returns to /ndalashi/orders?order=<id>
   once the user explicitly reviews and completes payment. Never auto-pays. */
(function () {
  "use strict";

  var BOLT11_RE = /^ln(bc|tb|tbs)[0-9a-z]{20,1500}$/i;
  var ORDER_ID_RE = /^[A-Za-z0-9_-]{4,60}$/;

  var pending = null;
  var activeOrder = null;
  var applied = false;
  var pollTimer = null;

  function setBusyNote(msg) {
    var existing = document.getElementById("yeCheckoutBusy");
    if (!msg) {
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      return;
    }
    if (!existing) {
      var host = document.querySelector("main.wallet") || document.body;
      if (!host) return;
      existing = document.createElement("p");
      existing.id = "yeCheckoutBusy";
      existing.className = "mini-status";
      existing.setAttribute("role", "status");
      existing.setAttribute("aria-live", "polite");
      host.insertBefore(existing, host.firstChild);
    }
    existing.textContent = msg;
  }

  function parseHash() {
    var raw = String(location.hash || "").replace(/^#/, "");
    if (!raw || raw.indexOf("pay=") < 0) return null;
    var params = new URLSearchParams(raw);
    var inv = String(params.get("pay") || "").trim().replace(/^lightning:/i, "");
    var oid = String(params.get("order") || "").trim();
    if (!BOLT11_RE.test(inv)) return null;
    return { invoice: inv, orderId: ORDER_ID_RE.test(oid) ? oid : "" };
  }

  function scrubHash() {
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) { /* history API unavailable */ }
  }

  function watchCompletion() {
    var resEl = document.getElementById("sendResult");
    if (!resEl || resEl.dataset.yeCheckoutWatch) return;
    resEl.dataset.yeCheckoutWatch = "1";
    var checkDone = function () {
      if (!activeOrder || !activeOrder.orderId || resEl.hidden) return;
      var txt = String(resEl.textContent || "").trim();
      if (!/^Paid\b/i.test(txt)) return;
      var invEl = document.getElementById("sendInv");
      var curInv = String((invEl && invEl.value) || "").trim().replace(/^lightning:/i, "").toLowerCase();
      if (curInv && curInv !== activeOrder.invoice.toLowerCase()) return;
      var oid = activeOrder.orderId;
      activeOrder = null;
      setTimeout(function () {
        location.assign("/ndalashi/orders?order=" + encodeURIComponent(oid));
      }, 700);
    };
    var mo = new MutationObserver(checkDone);
    mo.observe(resEl, { attributes: true, childList: true, characterData: true, subtree: true });
  }

  function tryApply() {
    if (!pending || applied) return false;
    var home = document.getElementById("screen-home");
    var sendBtn = document.getElementById("sendBtn");
    var invEl = document.getElementById("sendInv");
    if (!home || !sendBtn || !invEl) return false;
    if (home.classList.contains("prelogin") || sendBtn.disabled) return false;

    applied = true;
    setBusyNote("");
    activeOrder = { invoice: pending.invoice, orderId: pending.orderId };
    var invoice = pending.invoice;
    pending = null;
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }

    sendBtn.click();
    var onchain = document.getElementById("sendModeOnchain");
    var segLn = document.getElementById("sendSegLn");
    if (onchain && onchain.checked && segLn) segLn.click();

    invEl.value = invoice;
    invEl.dispatchEvent(new Event("input", { bubbles: true }));
    watchCompletion();

    // Skip the redundant Review tap: trigger read-only fee preview so the user
    // lands directly on the single final Confirm & Pay button. Never auto-confirms.
    var payBtn = document.getElementById("sendPay");
    if (payBtn && !payBtn.disabled) {
      payBtn.click();
    }
    return true;
  }

  function armFromHash() {
    var parsed = parseHash();
    if (!parsed) return;
    pending = parsed;
    applied = false;
    scrubHash();
    setBusyNote("Preparing payment...");
    if (tryApply()) return;
    if (pollTimer) clearInterval(pollTimer);
    var tries = 0;
    pollTimer = setInterval(function () {
      tries += 1;
      if (tryApply() || tries > 600) {
        if (tries > 600) setBusyNote("");
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }, 150);
  }

  window.addEventListener("hashchange", armFromHash);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", armFromHash);
  } else {
    armFromHash();
  }
})();

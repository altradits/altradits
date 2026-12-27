if (window.top !== window.self) { document.documentElement.innerHTML = ""; throw new Error("Not shown inside a frame."); }
addEventListener("scroll", () => { document.body.classList.toggle("scrolled", scrollY > 24); }, { passive: true });
document.body.classList.toggle("scrolled", scrollY > 24);

(() => {
  const $ = (id) => document.getElementById(id);
  const fmtSats = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} sats`;
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const currentMonth = () => new Date().toISOString().slice(0, 7);
  const addDaysIso = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const addYearsIso = (years) => {
    const d = new Date();
    d.setUTCFullYear(d.getUTCFullYear() + years);
    return d.toISOString().slice(0, 10);
  };

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, String(v));
    }
    for (const c of Array.isArray(children) ? children : [children]) {
      if (c === null || c === undefined) continue;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function setMsg(id, text, kind = "") {
    const node = $(id);
    if (!node) return;
    node.textContent = text || "";
    node.className = `msg${kind ? ` ${kind}` : ""}`;
  }

  function pillClass(status) {
    if (["active", "paid", "held", "refunded", "approved_rent_free", "rent_free_deposit"].includes(status)) return "pill good";
    if (["pending", "notice_given", "unpaid", "due", "refund_pending", "approved_refund", "applied_last_month"].includes(status)) return "pill warn";
    if (["rejected", "declined", "expired"].includes(status)) return "pill err";
    return "pill";
  }

  function niceStatus(status) {
    const map = {
      active: "Active",
      pending: "Pending approval",
      notice_given: "Notice given",
      ended: "Ended",
      rejected: "Declined",
      paid: "Paid",
      due: "Due",
      upcoming: "Upcoming",
      unpaid: "Unpaid",
      held: "Held",
      waived: "None",
      applied_last_month: "Applied to final month",
      rent_free_deposit: "Rent-free (deposit)",
      refund_pending: "Refund pending",
      approved_rent_free: "Approved: rent-free month",
      approved_refund: "Approved: refund pending",
      refunded: "Refunded",
      declined: "Declined",
      expired: "Expired",
    };
    return map[status] || String(status || "");
  }

  // Storage keys
  const TENANT_KEY = "altradits.rent.token";
  const CACHE_KEY = "altradits.rent.stmt";
  const ADMIN_KEY = "altra.admin";

  let tenantToken = "";
  let adminToken = "";
  let tenantData = null;
  let activePay = null;
  let payPollTimer = null;
  let landlordStmtTenantId = null;

  try { tenantToken = localStorage.getItem(TENANT_KEY) || ""; } catch {}
  try { adminToken = sessionStorage.getItem(ADMIN_KEY) || ""; } catch {}

  async function api(path, { method = "GET", body, auth = "" } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth) headers.Authorization = `Bearer ${auth}`;
    const res = await fetch(`/api/rent/${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { error: text || `Error ${res.status}` }; }
    if (!res.ok) {
      const e = new Error(data.error || `Error ${res.status}`);
      e.status = res.status;
      e.data = data;
      throw e;
    }
    return data;
  }

  // Service worker + install prompt + offline indicator
  if ("serviceWorker" in navigator) {
    // Background updates: check every minute, on focus, and on return to
    // the tab. A ready update applies on the next load; the open form is
    // never reloaded from under the tenant.
    navigator.serviceWorker.register("/rent/sw.js", { scope: "/rent/" }).then((reg) => {
      const check = () => { reg.update().catch(() => {}); };
      setInterval(check, 60_000);
      window.addEventListener("focus", check);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    }).catch(() => {});
  }
  let deferredInstall = null;
  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    deferredInstall = ev;
    $("installBtn").hidden = false;
  });
  $("installBtn").addEventListener("click", async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null;
    $("installBtn").hidden = true;
  });
  function syncOnline() {
    $("offlineBanner").hidden = navigator.onLine !== false;
  }
  window.addEventListener("online", syncOnline);
  window.addEventListener("offline", syncOnline);
  syncOnline();

  // Mode switching on signed-out screen
  function showAuthTab(which) {
    $("tabSignin").setAttribute("aria-selected", String(which === "signin"));
    $("tabSignup").setAttribute("aria-selected", String(which === "signup"));
    $("tabLandlord").setAttribute("aria-selected", String(which === "landlord"));
    $("panelSignin").hidden = which !== "signin";
    $("panelSignup").hidden = which !== "signup";
    $("panelLandlordAuth").hidden = which !== "landlord";
  }
  $("tabSignin").addEventListener("click", () => showAuthTab("signin"));
  $("tabSignup").addEventListener("click", () => showAuthTab("signup"));
  $("tabLandlord").addEventListener("click", () => showAuthTab("landlord"));

  function showView(which) {
    $("viewAuth").hidden = which !== "auth";
    $("viewTenant").hidden = which !== "tenant";
    $("viewLandlord").hidden = which !== "landlord";
  }

  // Default dates for signup and add-tenant forms
  $("suStart").value = todayIso();
  $("suEnd").value = addYearsIso(1);
  $("atStart").value = todayIso();
  $("atEnd").value = addYearsIso(1);
  $("payMonth").value = currentMonth();
  $("llMonth").value = currentMonth();

  // Live payment options preview during sign-up based on rent sats
  let optTimer = null;
  async function previewSignupOptions() {
    const raw = Number($("suRent").value);
    if (!Number.isSafeInteger(raw) || raw < 1) {
      $("suRailBox").hidden = true;
      return;
    }
    if (!$("suDeposit").dataset.touched) $("suDeposit").value = String(raw);
    try {
      const opts = await api(`options?sats=${raw}`);
      const list = $("suRailList");
      clear(list);
      $("suRailTitle").textContent = `Payment options for ${fmtSats(opts.sats)} / month`;
      list.appendChild(el("li", { text: `Lightning: ${opts.lightning.available ? "Available" : "Unavailable"} (${opts.lightning.reason})` }));
      list.appendChild(el("li", { text: `On-chain Bitcoin: ${opts.onchain.available ? "Available" : "Unavailable"} (${opts.onchain.reason})` }));
      if (opts.recommended) {
        list.appendChild(el("li", { text: `Recommended: ${opts.recommended === "lightning" ? "Bitcoin Lightning" : "On-chain Bitcoin"}` }));
      }
      $("suRailBox").hidden = false;
    } catch {
      $("suRailBox").hidden = true;
    }
  }
  $("suRent").addEventListener("input", () => {
    clearTimeout(optTimer);
    optTimer = setTimeout(previewSignupOptions, 220);
  });
  $("suDeposit").addEventListener("input", () => { $("suDeposit").dataset.touched = "1"; });

  // Tenant sign-up submit
  let signupConfirmTypo = false;
  $("formSignup").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    setMsg("signupMsg", "Submitting sign-up...");
    $("btnSignup").disabled = true;
    try {
      const res = await api("signup", {
        method: "POST",
        body: {
          name: $("suName").value,
          email: $("suEmail").value,
          unit: $("suUnit").value,
          rentSats: Number($("suRent").value),
          dueDay: Number($("suDue").value || 1),
          depositSats: $("suDeposit").value === "" ? Number($("suRent").value) : Number($("suDeposit").value),
          leaseStart: $("suStart").value,
          leaseEnd: $("suEnd").value,
          confirmTypo: signupConfirmTypo,
        },
      });
      signupConfirmTypo = false;
      const railLabel = res.paymentOptions?.recommended === "lightning" ? "Lightning or On-chain Bitcoin" : res.paymentOptions?.recommended === "onchain" ? "On-chain Bitcoin" : "Bitcoin";
      setMsg("signupMsg", `Sign-up received for ${res.tenant.unit} (${fmtSats(res.tenant.rentSats)}/month via ${railLabel}). Altradits will approve your lease shortly. You can sign in now with your email code to check status.`, "good");
      $("inEmail").value = res.tenant.email;
    } catch (err) {
      if (err.data?.typoHint) {
        signupConfirmTypo = true;
        setMsg("signupMsg", `${err.message} Press Submit sign-up again if your email is spelled as intended.`, "err");
      } else {
        setMsg("signupMsg", err.message, "err");
      }
    } finally {
      $("btnSignup").disabled = false;
    }
  });

  // Tenant email-code sign-in
  $("formCode").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    setMsg("codeMsg", "Sending code...");
    $("btnSendCode").disabled = true;
    try {
      const r = await api("auth/code", { method: "POST", body: { email: $("inEmail").value } });
      setMsg("codeMsg", r.message, "good");
      $("formVerify").hidden = false;
      $("inCode").focus();
    } catch (err) {
      setMsg("codeMsg", err.message, "err");
    } finally {
      $("btnSendCode").disabled = false;
    }
  });

  $("btnResend").addEventListener("click", () => { $("formCode").requestSubmit(); });

  $("formVerify").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    setMsg("verifyMsg", "Checking code...");
    $("btnVerify").disabled = true;
    try {
      const r = await api("auth/verify", { method: "POST", body: { email: $("inEmail").value, code: $("inCode").value } });
      tenantToken = r.token;
      try { localStorage.setItem(TENANT_KEY, tenantToken); } catch {}
      $("inCode").value = "";
      setMsg("verifyMsg", "");
      await loadTenant();
    } catch (err) {
      setMsg("verifyMsg", err.message, "err");
    } finally {
      $("btnVerify").disabled = false;
    }
  });

  // Render statement table + KPIs (reused by both Tenant and Landlord views)
  function renderStatementInto(stmt, { kpiHost, bodyHost, subHost }) {
    const t = stmt.tenant;
    const tot = stmt.totals;
    if (subHost) subHost.textContent = `${t.name} · ${t.unit} · Lease ${t.leaseStart} to ${t.leaseEnd} · Generated ${String(stmt.generatedAt).slice(0, 10)}`;
    clear(kpiHost);
    const items = [
      ["Total paid", fmtSats(tot.totalPaidSats)],
      ["Balance due", fmtSats(tot.balanceDueSats)],
      ["Deposit held", fmtSats(tot.depositHeldSats)],
      ["Months paid", `${tot.monthsPaid}${tot.monthsRentFree ? ` (+${tot.monthsRentFree} rent-free)` : ""}`],
    ];
    for (const [label, val] of items) {
      kpiHost.appendChild(el("div", { class: "kpi" }, [el("small", { text: label }), el("strong", { text: val })]));
    }
    clear(bodyHost);
    if (!stmt.entries.length) {
      bodyHost.appendChild(el("tr", {}, el("td", { colspan: "7", text: "No entries yet." })));
      return;
    }
    for (const e of stmt.entries) {
      const rcptCell = e.receipt && e.receiptUrl
        ? el("a", { href: e.receiptUrl, target: "_blank", rel: "noopener", text: e.receipt })
        : el("span", { text: e.reference || "-" });
      bodyHost.appendChild(el("tr", {}, [
        el("td", { text: e.date || "-" }),
        el("td", { text: e.period }),
        el("td", { text: e.description }),
        el("td", { class: "num", text: fmtSats(e.sats) }),
        el("td", { text: e.rail || "-" }),
        el("td", {}, el("span", { class: pillClass(e.status), text: niceStatus(e.status) })),
        el("td", {}, rcptCell),
      ]));
    }
  }

  function renderTenantDashboard(data) {
    tenantData = data;
    const t = data.tenant;
    const opts = data.paymentOptions;
    showView("tenant");

    $("tHeading").textContent = `${t.unit} · ${t.name}`;
    $("tMeta").textContent = `${fmtSats(t.rentSats)} / month (due day ${t.dueDay}) · Lease ${t.leaseStart} to ${t.leaseEnd} · Deposit: ${fmtSats(t.depositSats)} (${niceStatus(t.depositStatus)})`;
    $("tStatusPill").className = pillClass(t.status);
    $("tStatusPill").textContent = niceStatus(t.status);

    $("tPendingNote").hidden = t.status !== "pending";
    const canTransact = t.status === "active" || t.status === "notice_given";
    $("cardPay").hidden = !canTransact;
    $("cardExit").hidden = !canTransact && !t.exitRequest;

    // Pay section
    if (canTransact && opts) {
      $("payRentDisplay").textContent = fmtSats(t.rentSats);
      const railParts = [];
      if (opts.lightning.available) railParts.push("Lightning (instant)");
      if (opts.onchain.available) railParts.push(`On-chain Bitcoin (${opts.onchain.confirmations} conf${opts.onchain.confirmations === 1 ? "" : "s"})`);
      $("payRailHint").textContent = railParts.length
        ? `Available for ${fmtSats(t.rentSats)}: ${railParts.join(" or ")}. Receipt emailed from Altradits on confirmation.`
        : "Bitcoin payment rails are currently offline. Please check back shortly.";

      // Deposit payment buttons if deposit is still unpaid
      const depUnpaid = t.depositSats > 0 && t.depositStatus === "unpaid";
      $("depositDueBox").hidden = !depUnpaid;
      if (depUnpaid) {
        $("depositDueAmt").textContent = fmtSats(t.depositSats);
        const depBtns = $("depositPayBtns");
        clear(depBtns);
        if (opts.lightning.available) {
          depBtns.appendChild(el("button", { type: "button", class: "btn sm", text: "Pay deposit (Lightning)", onclick: () => startPayment("deposit", "lightning") }));
        }
        if (opts.onchain.available) {
          depBtns.appendChild(el("button", { type: "button", class: "btn ghost sm", text: "Pay deposit (On-chain)", onclick: () => startPayment("deposit", "onchain") }));
        }
      }

      // Monthly rent buttons based on rent amount & capacity
      const rentBtns = $("rentPayBtns");
      clear(rentBtns);
      if (opts.lightning.available) {
        rentBtns.appendChild(el("button", {
          type: "button",
          class: opts.recommended === "lightning" ? "btn" : "btn ghost",
          text: `Pay rent over Lightning (${fmtSats(t.rentSats)})`,
          onclick: () => startPayment("rent", "lightning"),
        }));
      }
      if (opts.onchain.available) {
        rentBtns.appendChild(el("button", {
          type: "button",
          class: opts.recommended === "onchain" ? "btn" : "btn ghost",
          text: `Pay rent on-chain (${fmtSats(t.rentSats)})`,
          onclick: () => startPayment("rent", "onchain"),
        }));
      }
      if (!opts.lightning.available && opts.onchain.available) {
        setMsg("payMsg", opts.lightning.reason);
      } else {
        setMsg("payMsg", "");
      }
    }

    // Statement
    renderStatementInto(data, { kpiHost: $("stKpis"), bodyHost: $("stBody"), subHost: $("stSub") });

    // Exit request section
    const ex = t.exitRequest;
    const minExit = addDaysIso(30);
    $("exDate").min = minExit;
    $("exDate").max = t.leaseEnd;
    if (!$("exDate").value) $("exDate").value = minExit <= t.leaseEnd ? minExit : t.leaseEnd;
    $("exDateHint").textContent = `Earliest exit date (1 month notice): ${minExit}. Contract ends: ${t.leaseEnd}.`;

    const hasActiveExit = ex && ["pending", "approved_rent_free", "approved_refund", "refunded"].includes(ex.status);
    $("formExit").hidden = Boolean(hasActiveExit) || !canTransact;
    $("exitStatusBox").hidden = !ex;
    if (ex) {
      const box = $("exitStatusBox");
      clear(box);
      const lines = [
        `Status: ${niceStatus(ex.status)}`,
        `Planned exit date: ${ex.exitDate} (${ex.noticeDays} days notice)`,
        `Requested option: ${ex.preference === "rent_free_month" ? "Stay final month rent-free (use 1-month deposit)" : "Refund 1-month deposit in sats"}`,
      ];
      if (ex.rentFreeMonth) lines.push(`Rent-free final month: ${ex.rentFreeMonth} (1-month security deposit applied)`);
      if (ex.refundDestination) lines.push(`Refund address: ${ex.refundDestination}`);
      if (ex.refundProof) lines.push(`Refund sent (${fmtSats(ex.refundSats)}): ${ex.refundProof}`);
      if (ex.landlordNote) lines.push(`Note from Altradits: ${ex.landlordNote}`);
      const card = el("div", { class: ex.status === "declined" ? "banner err" : ex.status === "pending" ? "banner" : "banner good" },
        lines.map((l) => el("div", { text: l })),
      );
      box.appendChild(card);
    }
  }

  $("exPref").addEventListener("change", () => {
    $("exDestWrap").hidden = $("exPref").value !== "refund_deposit";
  });

  async function loadTenant() {
    if (!tenantToken) { showView("auth"); return; }
    try {
      const data = await api("me", { auth: tenantToken });
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch {}
      renderTenantDashboard(data);
    } catch (err) {
      if (err.status === 401) {
        tenantToken = "";
        try { localStorage.removeItem(TENANT_KEY); } catch {}
        showView("auth");
        return;
      }
      // Offline fallback: render cached statement if available
      try {
        const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
        if (cached?.tenant) { renderTenantDashboard(cached); return; }
      } catch {}
      showView("auth");
    }
  }

  // Payment creation + polling
  function stopPayPoll() {
    if (payPollTimer) { clearInterval(payPollTimer); payPollTimer = null; }
  }

  function showActivePay(pay) {
    activePay = pay;
    $("activePayBox").hidden = false;
    const isLn = pay.rail === "lightning";
    $("apTitle").textContent = `${pay.kind === "deposit" ? "1-month security deposit" : `Rent for ${pay.month}`} · ${fmtSats(pay.sats)}`;
    $("apSub").textContent = isLn
      ? "Scan with any Bitcoin Lightning wallet. Confirmation is instant."
      : `Send exactly ${fmtSats(pay.sats)} on-chain. Confirms after ${pay.minConfirmations || 1} confirmation${(pay.minConfirmations || 1) === 1 ? "" : "s"}.`;
    if (pay.qr) {
      $("apQr").src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pay.qr)}`;
      $("apQr").hidden = false;
    } else {
      $("apQr").hidden = true;
    }
    const copyStr = isLn ? pay.bolt11 : pay.address;
    $("apString").textContent = copyStr || "";
    $("apOpenWallet").href = isLn ? `lightning:${pay.bolt11}` : (pay.bitcoinUri || `bitcoin:${pay.address}`);

    if (pay.status === "paid") {
      stopPayPoll();
      setMsg("apStatus", `Paid! Receipt ${pay.receipt} emailed from Altradits.`, "good");
      if (pay.receiptUrl) {
        $("apReceiptLink").href = pay.receiptUrl;
        $("apReceiptWrap").hidden = false;
      }
      loadTenant();
    } else if (pay.status === "expired") {
      stopPayPoll();
      setMsg("apStatus", "This payment request expired. Start a fresh one.", "err");
      $("apReceiptWrap").hidden = true;
    } else if (pay.unconfirmedSats > 0) {
      setMsg("apStatus", `Detected ${fmtSats(pay.unconfirmedSats)} in mempool. Waiting for confirmation...`);
      $("apReceiptWrap").hidden = true;
    } else {
      setMsg("apStatus", "Waiting for payment...");
      $("apReceiptWrap").hidden = true;
    }
  }

  async function startPayment(kind, rail) {
    stopPayPoll();
    setMsg("payMsg", "Creating Bitcoin payment request...");
    try {
      const pay = await api("pay", {
        method: "POST",
        auth: tenantToken,
        body: { kind, month: $("payMonth").value || currentMonth(), rail },
      });
      setMsg("payMsg", "");
      showActivePay(pay);
      payPollTimer = setInterval(pollActivePay, 3500);
    } catch (err) {
      setMsg("payMsg", err.message, "err");
    }
  }

  async function pollActivePay() {
    if (!activePay || activePay.status !== "pending") { stopPayPoll(); return; }
    try {
      const next = await api(`pay?id=${encodeURIComponent(activePay.id)}`, { auth: tenantToken });
      showActivePay(next);
    } catch { /* retry next tick */ }
  }

  $("apCopy").addEventListener("click", async () => {
    const text = $("apString").textContent;
    if (!text) return;
    try { await navigator.clipboard.writeText(text); setMsg("apStatus", "Copied to clipboard.", "good"); }
    catch { setMsg("apStatus", "Select and copy the text above."); }
  });
  $("apCheck").addEventListener("click", pollActivePay);
  $("apClose").addEventListener("click", () => { stopPayPoll(); $("activePayBox").hidden = true; activePay = null; });

  // Tenant CSV download & print
  async function downloadCsv(auth, tenantId = "") {
    const url = tenantId ? `/api/rent/statement.csv?tenantId=${encodeURIComponent(tenantId)}` : "/api/rent/statement.csv";
    const res = await fetch(url, { headers: { Authorization: `Bearer ${auth}` } });
    if (!res.ok) throw new Error("Could not download CSV.");
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `altradits-rent-statement${tenantId ? `-${tenantId}` : ""}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  $("btnTenantCsv").addEventListener("click", () => { downloadCsv(tenantToken).catch((e) => setMsg("payMsg", e.message, "err")); });
  $("btnTenantPrint").addEventListener("click", () => window.print());
  $("btnTenantRefresh").addEventListener("click", loadTenant);
  $("btnTenantLogout").addEventListener("click", async () => {
    stopPayPoll();
    await api("auth/logout", { method: "POST", auth: tenantToken }).catch(() => {});
    tenantToken = "";
    try { localStorage.removeItem(TENANT_KEY); localStorage.removeItem(CACHE_KEY); } catch {}
    showView("auth");
  });

  // Early exit form
  $("formExit").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    setMsg("exitMsg", "Submitting exit request...");
    $("btnExitSubmit").disabled = true;
    try {
      await api("exit", {
        method: "POST",
        auth: tenantToken,
        body: {
          exitDate: $("exDate").value,
          preference: $("exPref").value,
          refundDestination: $("exDest").value,
          reason: $("exReason").value,
        },
      });
      setMsg("exitMsg", "Exit request submitted. Altradits has been notified.", "good");
      await loadTenant();
    } catch (err) {
      setMsg("exitMsg", err.message, "err");
    } finally {
      $("btnExitSubmit").disabled = false;
    }
  });

  // ----------------------------------------------------------- Landlord view
  $("formLandlordAuth").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    setMsg("llAuthMsg", "");
    adminToken = $("llToken").value.trim();
    if (!adminToken) { setMsg("llAuthMsg", "Enter your admin token.", "err"); return; }
    try {
      await loadLandlord();
      try { sessionStorage.setItem(ADMIN_KEY, adminToken); } catch {}
      $("llToken").value = "";
    } catch (err) {
      adminToken = "";
      setMsg("llAuthMsg", err.message || "Invalid admin token.", "err");
    }
  });

  async function pullLandlordStatement(tenantId) {
    landlordStmtTenantId = tenantId;
    const stmt = await api(`admin/statement?tenantId=${encodeURIComponent(tenantId)}`, { auth: adminToken });
    $("llStmtTitle").textContent = `Statement: ${stmt.tenant.name} (${stmt.tenant.unit})`;
    renderStatementInto(stmt, { kpiHost: $("llStmtKpis"), bodyHost: $("llStmtBody"), subHost: $("llStmtSub") });
    $("llStmtCard").hidden = false;
    $("llStmtCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function loadLandlord() {
    const month = $("llMonth").value || currentMonth();
    const [ov, settings] = await Promise.all([
      api(`admin/overview?month=${encodeURIComponent(month)}`, { auth: adminToken }),
      api("admin/settings", { auth: adminToken }),
    ]);
    showView("landlord");

    $("llNodeInfo").textContent = ov.node.lndOnline
      ? `LND connected · Inbound capacity: ${ov.node.inboundSats !== null ? fmtSats(ov.node.inboundSats) : "unknown"} · On-chain pool: ${ov.node.onchainPoolCount}`
      : `LND offline · On-chain pool: ${ov.node.onchainPoolCount}`;
    $("setFallbackAddr").value = settings.onchainAddress || "";

    const kpis = $("llKpis");
    clear(kpis);
    for (const [label, val] of [
      [`Paid (${ov.month})`, `${ov.totals.paidCount} (${fmtSats(ov.totals.monthCollectedSats)})`],
      [`Unpaid (${ov.month})`, `${ov.totals.unpaidCount} (${fmtSats(ov.totals.monthOutstandingSats)})`],
      ["All-time collected", fmtSats(ov.totals.allTimeCollectedSats)],
      ["Pending / Exits", `${ov.totals.pendingSignups} sign-ups · ${ov.totals.openExits} exits`],
    ]) {
      kpis.appendChild(el("div", { class: "kpi" }, [el("small", { text: label }), el("strong", { text: val })]));
    }

    // Pending sign-ups
    $("llPendingCard").hidden = ov.pendingSignups.length === 0;
    const pendBody = $("llPendingBody");
    clear(pendBody);
    for (const p of ov.pendingSignups) {
      pendBody.appendChild(el("tr", {}, [
        el("td", { text: `${p.name} (${p.email})` }),
        el("td", { text: p.unit }),
        el("td", { class: "num", text: fmtSats(p.rentSats) }),
        el("td", { text: `${p.leaseStart} to ${p.leaseEnd}` }),
        el("td", {}, el("div", { class: "row" }, [
          el("button", { type: "button", class: "btn sm", text: "Approve", onclick: () => approveSignup(p.id, true, false) }),
          el("button", { type: "button", class: "btn navy sm", text: "Approve + deposit held", onclick: () => approveSignup(p.id, true, true) }),
          el("button", { type: "button", class: "btn danger sm", text: "Reject", onclick: () => approveSignup(p.id, false, false) }),
        ])),
      ]));
    }

    // Exit requests
    $("llExitCard").hidden = ov.exitRequests.length === 0;
    const exList = $("llExitList");
    clear(exList);
    for (const item of ov.exitRequests) {
      const ex = item.exitRequest;
      const box = el("div", { class: "rail-preview" });
      box.appendChild(el("strong", { text: `${item.name} (${item.unit}) · Exit ${ex.exitDate} (${ex.noticeDays} days notice)` }));
      box.appendChild(el("div", { class: "hint", text: `Deposit: ${fmtSats(item.depositSats)} (${niceStatus(item.depositStatus)}) · Preference: ${ex.preference === "rent_free_month" ? "Stay final month rent-free" : "Refund deposit in sats"}${ex.refundDestination ? ` · To: ${ex.refundDestination}` : ""}` }));
      if (ex.reason) box.appendChild(el("div", { class: "hint", text: `Tenant note: ${ex.reason}` }));

      if (ex.status === "pending") {
        const actions = el("div", { class: "row", style: "margin-top:.65rem" }, [
          el("button", { type: "button", class: "btn sm", text: `Approve: stay ${ex.exitDate.slice(0, 7)} rent-free`, onclick: () => decideExit(item.tenantId, "rent_free_month", ex.exitDate.slice(0, 7)) }),
          el("button", { type: "button", class: "btn navy sm", text: "Approve: refund deposit", onclick: () => decideExit(item.tenantId, "refund_deposit") }),
          el("button", { type: "button", class: "btn danger sm", text: "Decline", onclick: () => decideExit(item.tenantId, "decline") }),
        ]);
        box.appendChild(actions);
      } else if (ex.status === "approved_refund") {
        const proofIn = el("input", { placeholder: "Bitcoin txid or Lightning payment hash", style: "max-width:22rem" });
        const sendBtn = el("button", {
          type: "button",
          class: "btn navy sm",
          text: `Mark ${fmtSats(item.depositSats)} refunded`,
          onclick: async () => {
            await api("admin/refund-done", { method: "POST", auth: adminToken, body: { tenantId: item.tenantId, proof: proofIn.value } });
            await loadLandlord();
          },
        });
        box.appendChild(el("div", { class: "row", style: "margin-top:.65rem" }, [proofIn, sendBtn]));
      }
      exList.appendChild(box);
    }

    // Paid list
    const paidBody = $("llPaidBody");
    clear(paidBody);
    if (!ov.paid.length) paidBody.appendChild(el("tr", {}, el("td", { colspan: "5", text: "No rent payments yet for this month." })));
    for (const p of ov.paid) {
      paidBody.appendChild(el("tr", {}, [
        el("td", { text: p.name }),
        el("td", { text: p.unit }),
        el("td", { class: "num", text: fmtSats(p.sats) }),
        el("td", {}, el("a", { href: p.receiptUrl, target: "_blank", rel: "noopener", text: p.receipt })),
        el("td", {}, el("button", { type: "button", class: "btn ghost sm", text: "Statement", onclick: () => pullLandlordStatement(p.tenantId) })),
      ]));
    }

    // Unpaid / Rent-free list
    const unpBody = $("llUnpaidBody");
    clear(unpBody);
    if (!ov.unpaid.length && !ov.rentFree.length) unpBody.appendChild(el("tr", {}, el("td", { colspan: "5", text: "Everyone is paid for this month." })));
    for (const u of ov.unpaid) {
      unpBody.appendChild(el("tr", {}, [
        el("td", { text: u.name }),
        el("td", { text: u.unit }),
        el("td", { class: "num", text: fmtSats(u.rentSats) }),
        el("td", {}, el("span", { class: "pill warn", text: `Due day ${u.dueDay}` })),
        el("td", {}, el("button", { type: "button", class: "btn ghost sm", text: "Statement", onclick: () => pullLandlordStatement(u.tenantId) })),
      ]));
    }
    for (const rf of ov.rentFree) {
      unpBody.appendChild(el("tr", {}, [
        el("td", { text: rf.name }),
        el("td", { text: rf.unit }),
        el("td", { class: "num", text: "0 sats" }),
        el("td", {}, el("span", { class: "pill good", text: "Rent-free (deposit)" })),
        el("td", {}, el("button", { type: "button", class: "btn ghost sm", text: "Statement", onclick: () => pullLandlordStatement(rf.tenantId) })),
      ]));
    }

    // All tenants table
    const tBody = $("llTenantsBody");
    clear(tBody);
    if (!ov.tenants.length) tBody.appendChild(el("tr", {}, el("td", { colspan: "6", text: "No tenants yet." })));
    for (const t of ov.tenants) {
      const btns = [
        el("button", { type: "button", class: "btn ghost sm", text: "Statement", onclick: () => pullLandlordStatement(t.id) }),
      ];
      if (t.depositStatus === "unpaid" && t.depositSats > 0 && t.status === "active") {
        btns.push(el("button", { type: "button", class: "btn ghost sm", text: "Mark deposit held", onclick: () => markDepositHeld(t.id) }));
      }
      if (t.status === "active" || t.status === "notice_given") {
        btns.push(el("button", { type: "button", class: "btn danger sm", text: "End lease", onclick: () => endTenantLease(t.id) }));
      }
      tBody.appendChild(el("tr", {}, [
        el("td", { text: `${t.name} (${t.email})` }),
        el("td", { text: t.unit }),
        el("td", { class: "num", text: fmtSats(t.rentSats) }),
        el("td", { text: `${fmtSats(t.depositSats)} (${niceStatus(t.depositStatus)})` }),
        el("td", {}, el("span", { class: pillClass(t.status), text: niceStatus(t.status) })),
        el("td", {}, el("div", { class: "row" }, btns)),
      ]));
    }
  }

  async function approveSignup(tenantId, approve, depositHeld) {
    await api("admin/approve", { method: "POST", auth: adminToken, body: { tenantId, approve, depositHeld } });
    await loadLandlord();
  }
  async function decideExit(tenantId, decision, rentFreeMonth) {
    await api("admin/exit-decide", { method: "POST", auth: adminToken, body: { tenantId, decision, rentFreeMonth } });
    await loadLandlord();
  }
  async function markDepositHeld(tenantId) {
    await api("admin/deposit-held", { method: "POST", auth: adminToken, body: { tenantId } });
    await loadLandlord();
  }
  async function endTenantLease(tenantId) {
    await api("admin/end-lease", { method: "POST", auth: adminToken, body: { tenantId } });
    await loadLandlord();
  }

  $("btnLlRefresh").addEventListener("click", loadLandlord);
  $("llMonth").addEventListener("change", loadLandlord);
  $("btnLlLogout").addEventListener("click", () => {
    adminToken = "";
    try { sessionStorage.removeItem(ADMIN_KEY); } catch {}
    showView("auth");
  });
  $("btnLlStmtCsv").addEventListener("click", () => { if (landlordStmtTenantId) downloadCsv(adminToken, landlordStmtTenantId); });
  $("btnLlStmtPrint").addEventListener("click", () => window.print());
  $("btnLlStmtClose").addEventListener("click", () => { $("llStmtCard").hidden = true; landlordStmtTenantId = null; });
  $("btnToggleAddTenant").addEventListener("click", () => { $("formAddTenant").hidden = !$("formAddTenant").hidden; });

  $("formAddTenant").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    setMsg("atMsg", "Creating tenant...");
    try {
      await api("admin/tenant", {
        method: "POST",
        auth: adminToken,
        body: {
          name: $("atName").value,
          email: $("atEmail").value,
          unit: $("atUnit").value,
          rentSats: Number($("atRent").value),
          dueDay: Number($("atDue").value || 1),
          depositSats: $("atDeposit").value === "" ? Number($("atRent").value) : Number($("atDeposit").value),
          leaseStart: $("atStart").value,
          leaseEnd: $("atEnd").value,
          depositHeld: $("atDepHeld").checked,
        },
      });
      setMsg("atMsg", "Tenant added and welcome email sent.", "good");
      $("formAddTenant").reset();
      $("atStart").value = todayIso();
      $("atEnd").value = addYearsIso(1);
      await loadLandlord();
    } catch (err) {
      setMsg("atMsg", err.message, "err");
    }
  });

  $("formRentSettings").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    setMsg("setMsg", "Saving...");
    try {
      const poolLines = $("setPoolAddrs").value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const r = await api("admin/settings", {
        method: "POST",
        auth: adminToken,
        body: { onchainAddress: $("setFallbackAddr").value.trim(), addPoolAddresses: poolLines },
      });
      $("setPoolAddrs").value = "";
      setMsg("setMsg", `Saved. Pool now has ${r.settings.addressPool.length} unused addresses.`, "good");
      await loadLandlord();
    } catch (err) {
      setMsg("setMsg", err.message, "err");
    }
  });

  // Boot
  if (tenantToken) loadTenant();
  else if (location.hash === "#landlord" && adminToken) loadLandlord().catch(() => { showView("auth"); showAuthTab("landlord"); });
  else if (location.hash === "#signup") { showView("auth"); showAuthTab("signup"); }
  else if (location.hash === "#landlord") { showView("auth"); showAuthTab("landlord"); }
  else showView("auth");
})();

// Admin Rent tab module: landlord ledger, pending sign-ups, exit requests,
// and on-demand tenant statements inside /admin#rent.
import { $, esc, issue, toast } from "./admin.js";

const fmtSats = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} sats`;
const curMonth = () => new Date().toISOString().slice(0, 7);

function adminToken() {
  try { return sessionStorage.getItem("altra.admin") || ""; } catch { return ""; }
}

async function rentApi(path, { method = "GET", body } = {}) {
  const tok = adminToken();
  const res = await fetch(`/api/rent/${path}`, {
    method,
    headers: {
      ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Rent API ${res.status}`);
  return data;
}

async function showStatement(tenantId) {
  const box = $("#rentStmtBox");
  if (!box) return;
  try {
    const stmt = await rentApi(`admin/statement?tenantId=${encodeURIComponent(tenantId)}`);
    const t = stmt.tenant;
    const rows = stmt.entries.map((e) =>
      `<tr><td>${esc(e.date)}</td><td>${esc(e.period)}</td><td>${esc(e.description)}</td><td>${esc(fmtSats(e.sats))}</td><td>${esc(e.rail || "-")}</td><td>${esc(e.status)}</td><td>${e.receipt && e.receiptUrl ? `<a href="${esc(e.receiptUrl)}" target="_blank" rel="noopener">${esc(e.receipt)}</a>` : esc(e.reference || "-")}</td></tr>`
    ).join("");
    box.hidden = false;
    box.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center">`
      + `<h3 class="sub" style="margin:0">Statement: ${esc(t.name)} (${esc(t.unit)})</h3>`
      + `<div class="row"><button type="button" class="btn" id="rentStmtCsv">Download CSV</button><button type="button" class="btn" id="rentStmtClose">Close</button></div></div>`
      + `<p class="sm muted">Lease ${esc(t.leaseStart)} to ${esc(t.leaseEnd)} · Rent ${esc(fmtSats(t.rentSats))} · Deposit ${esc(fmtSats(t.depositSats))} (${esc(t.depositStatus)}) · Total paid ${esc(fmtSats(stmt.totals.totalPaidSats))} · Balance due ${esc(fmtSats(stmt.totals.balanceDueSats))}</p>`
      + `<table><thead><tr><th>Date</th><th>Period</th><th>Description</th><th>Amount</th><th>Rail</th><th>Status</th><th>Receipt</th></tr></thead><tbody>${rows || '<tr><td colspan="7">No entries yet.</td></tr>'}</tbody></table>`;
    $("#rentStmtClose").addEventListener("click", () => { box.hidden = true; });
    $("#rentStmtCsv").addEventListener("click", async () => {
      const r = await fetch(`/api/rent/statement.csv?tenantId=${encodeURIComponent(tenantId)}`, { headers: { Authorization: `Bearer ${adminToken()}` } });
      if (!r.ok) { toast("Could not download CSV", true); return; }
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `altradits-rent-${t.unit.replace(/[^a-z0-9_-]+/gi, "-")}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
  } catch (err) {
    toast(err.message, true);
  }
}

export async function loadRent() {
  const monthInput = $("#rentMonth");
  if (!monthInput) return;
  if (!monthInput.value) monthInput.value = curMonth();
  try {
    const ov = await rentApi(`admin/overview?month=${encodeURIComponent(monthInput.value)}`);
    const tot = ov.totals;
    $("#rentSummaryCount").textContent = `${tot.activeTenants} active · ${tot.paidCount} paid`;
    $("#rentKpis").innerHTML = [
      ["Paid", `${tot.paidCount} (${fmtSats(tot.monthCollectedSats)})`],
      ["Unpaid", `${tot.unpaidCount} (${fmtSats(tot.monthOutstandingSats)})`],
      ["All-time collected", fmtSats(tot.allTimeCollectedSats)],
      ["Pending / Exits", `${tot.pendingSignups} sign-ups · ${tot.openExits} exits`],
    ].map(([l, v]) => `<div class="kpi"><small>${esc(l)}</small><div>${esc(v)}</div></div>`).join("");
    $("#rentNodeLine").textContent = ov.node.lndOnline
      ? `LND online · Inbound capacity: ${ov.node.inboundSats !== null ? fmtSats(ov.node.inboundSats) : "unknown"} · On-chain pool: ${ov.node.onchainPoolCount}`
      : `LND offline · On-chain pool: ${ov.node.onchainPoolCount}`;

    if (tot.pendingSignups > 0 || tot.openExits > 0) {
      issue("rent", "warn", `Rent: ${tot.pendingSignups} pending sign-up${tot.pendingSignups === 1 ? "" : "s"}, ${tot.openExits} open exit request${tot.openExits === 1 ? "" : "s"}`, "rent:hRent");
    } else {
      issue("rent", null);
    }

    $("#rentPendingBox").innerHTML = ov.pendingSignups.length
      ? `<h3 class="sub">Pending sign-ups</h3><table><thead><tr><th>Tenant</th><th>Unit</th><th>Rent</th><th>Lease</th><th>Action</th></tr></thead><tbody>${ov.pendingSignups.map((p) =>
        `<tr><td>${esc(p.name)}<br><span class="sm muted">${esc(p.email)}</span></td><td>${esc(p.unit)}</td><td>${esc(fmtSats(p.rentSats))}</td><td>${esc(p.leaseStart)} to ${esc(p.leaseEnd)}</td>`
        + `<td class="row"><button type="button" class="btn primary" data-rent-app="${esc(p.id)}" data-dep="0">Approve</button><button type="button" class="btn" data-rent-app="${esc(p.id)}" data-dep="1">Approve + deposit held</button><button type="button" class="btn" data-rent-rej="${esc(p.id)}">Reject</button></td></tr>`
      ).join("")}</tbody></table>` : "";

    $("#rentExitBox").innerHTML = ov.exitRequests.length
      ? `<h3 class="sub">Exit requests &amp; deposit refunds</h3><table><thead><tr><th>Tenant</th><th>Exit date</th><th>Deposit</th><th>Preference</th><th>Action</th></tr></thead><tbody>${ov.exitRequests.map((x) => {
        const ex = x.exitRequest;
        const act = ex.status === "pending"
          ? `<button type="button" class="btn primary" data-rent-exit="${esc(x.tenantId)}" data-dec="rent_free_month" data-m="${esc(ex.exitDate.slice(0, 7))}">Rent-free ${esc(ex.exitDate.slice(0, 7))}</button> <button type="button" class="btn" data-rent-exit="${esc(x.tenantId)}" data-dec="refund_deposit">Approve refund</button> <button type="button" class="btn" data-rent-exit="${esc(x.tenantId)}" data-dec="decline">Decline</button>`
          : `<input type="text" placeholder="Txid / hash" data-rent-proof="${esc(x.tenantId)}" style="max-width:12rem"> <button type="button" class="btn primary" data-rent-refund="${esc(x.tenantId)}">Mark refunded</button>`;
        return `<tr><td>${esc(x.name)} (${esc(x.unit)})</td><td>${esc(ex.exitDate)} (${esc(ex.noticeDays)}d)</td><td>${esc(fmtSats(x.depositSats))} (${esc(x.depositStatus)})</td><td>${esc(ex.preference)}${ex.refundDestination ? `<br><span class="sm muted">${esc(ex.refundDestination)}</span>` : ""}</td><td>${act}</td></tr>`;
      }).join("")}</tbody></table>` : "";

    $("#rentPaidBox").innerHTML = ov.paid.length
      ? `<table><thead><tr><th>Tenant</th><th>Unit</th><th>Sats</th><th>Rail</th><th>Date</th><th>Receipt</th><th></th></tr></thead><tbody>${ov.paid.map((p) =>
        `<tr><td>${esc(p.name)}</td><td>${esc(p.unit)}</td><td>${esc(fmtSats(p.sats))}</td><td>${esc(p.rail)}</td><td>${esc(String(p.paidAt).slice(0, 10))}</td><td><a href="${esc(p.receiptUrl)}" target="_blank" rel="noopener">${esc(p.receipt)}</a></td><td><button type="button" class="btn" data-rent-stmt="${esc(p.tenantId)}">Statement</button></td></tr>`
      ).join("")}</tbody></table>`
      : '<p class="sm muted">No rent payments confirmed for this month yet.</p>';

    $("#rentUnpaidBox").innerHTML = (ov.unpaid.length || ov.rentFree.length)
      ? `<table><thead><tr><th>Tenant</th><th>Unit</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>`
        + ov.unpaid.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.unit)}</td><td>${esc(fmtSats(u.rentSats))}</td><td>Due day ${esc(u.dueDay)}</td><td><button type="button" class="btn" data-rent-stmt="${esc(u.tenantId)}">Statement</button></td></tr>`).join("")
        + ov.rentFree.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.unit)}</td><td>0 sats</td><td>Rent-free (1-month deposit)</td><td><button type="button" class="btn" data-rent-stmt="${esc(r.tenantId)}">Statement</button></td></tr>`).join("")
        + `</tbody></table>`
      : '<p class="sm muted">No unpaid tenants for this month.</p>';

    $("#rentTenantsBox").innerHTML = ov.tenants.length
      ? `<table><thead><tr><th>Tenant</th><th>Unit</th><th>Monthly rent</th><th>Deposit</th><th>Status</th><th></th></tr></thead><tbody>${ov.tenants.map((t) =>
        `<tr><td>${esc(t.name)}<br><span class="sm muted">${esc(t.email)}</span></td><td>${esc(t.unit)}</td><td>${esc(fmtSats(t.rentSats))}</td><td>${esc(fmtSats(t.depositSats))} (${esc(t.depositStatus)})</td><td>${esc(t.status)}</td><td><button type="button" class="btn" data-rent-stmt="${esc(t.id)}">Statement</button></td></tr>`
      ).join("")}</tbody></table>`
      : '<p class="sm muted">No tenants registered yet. Share /rent/ or add a tenant in the Rent PWA.</p>';
  } catch (err) {
    $("#rentPaidBox").innerHTML = `<p class="sm err">${esc(err.message)}</p>`;
  }
}

const pane = document.querySelector('[data-pane="rent"]');
if (pane) {
  $("#rentReload")?.addEventListener("click", loadRent);
  $("#rentMonth")?.addEventListener("change", loadRent);
  pane.addEventListener("click", async (ev) => {
    const btn = ev.target.closest("button");
    if (!btn) return;
    try {
      if (btn.dataset.rentStmt) { await showStatement(btn.dataset.rentStmt); return; }
      if (btn.dataset.rentApp) {
        await rentApi("admin/approve", { method: "POST", body: { tenantId: btn.dataset.rentApp, approve: true, depositHeld: btn.dataset.dep === "1" } });
        toast("Tenant approved");
        await loadRent();
      } else if (btn.dataset.rentRej) {
        await rentApi("admin/approve", { method: "POST", body: { tenantId: btn.dataset.rentRej, approve: false } });
        toast("Sign-up declined");
        await loadRent();
      } else if (btn.dataset.rentExit) {
        await rentApi("admin/exit-decide", { method: "POST", body: { tenantId: btn.dataset.rentExit, decision: btn.dataset.dec, rentFreeMonth: btn.dataset.m } });
        toast("Exit decision saved");
        await loadRent();
      } else if (btn.dataset.rentRefund) {
        const proof = pane.querySelector(`input[data-rent-proof="${btn.dataset.rentRefund}"]`)?.value || "";
        await rentApi("admin/refund-done", { method: "POST", body: { tenantId: btn.dataset.rentRefund, proof } });
        toast("Deposit refund recorded");
        await loadRent();
      }
    } catch (err) {
      toast(err.message, true);
    }
  });
}

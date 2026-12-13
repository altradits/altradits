// Studio till-fee claims: the wallet-fallback queue, plus a dues overview. A
// separate module so the dashboard monolith stops growing; shares admin.js
// helpers by import. Open claims surface in the cockpit until confirmed or
// rejected.
import { $, esc, api, issue, toast } from "./admin.js";

let CLAIMS = [];
let DUES = [];

function shortHash(h) {
  const s = String(h || "");
  return s ? `${s.slice(0, 10)}…${s.slice(-6)}` : "no hash pasted";
}

function dueState(d) {
  if (d.status === "paid") return d.method ? `Paid, ${d.method}` : "Paid";
  if (d.claimStatus === "open") return "Waiting on review";
  return "Unpaid";
}

function renderBilling() {
  const open = CLAIMS;
  $("billCount").textContent = open.length ? `${open.length} waiting` : "";
  const claimsHtml = open.length ? `<table><thead><tr><th>Studio</th><th>Month</th><th>KES</th><th>Hash</th><th>Claimed</th><th></th></tr></thead><tbody>${open.map((c, i) =>
    `<tr><td>${esc(c.shop || c.merchantId)}</td><td>${esc(c.month)}</td><td>${esc(String(c.kesFee))}</td>`
    + `<td title="${esc(c.claim.hash || "")}"><code>${esc(shortHash(c.claim.hash))}</code></td>`
    + `<td>${esc(String(c.claim.at || "").slice(0, 10))}</td>`
    + `<td><button type="button" class="btn" data-confirm="${i}">Confirm</button> `
    + `<input data-reason="${i}" placeholder="Reason to reject" autocomplete="off" style="max-width:12rem"> `
    + `<button type="button" class="btn" data-reject="${i}">Reject</button></td></tr>`).join("")}</tbody></table>`
    : '<p class="sm muted">No open claims. Node-paid fees never reach this list.</p>';
  const dues = DUES;
  const unpaid = dues.filter((d) => d.status !== "paid");
  const waitingKes = unpaid.reduce((n, d) => n + (Number(d.kesFee) || 0), 0);
  const duesHtml = `<h3 class="sub">Recent dues${dues.length ? ` <span class="muted sm">${unpaid.length} unpaid, KSh ${waitingKes.toLocaleString("en-US")} waiting</span>` : ""}</h3>`
    + (dues.length ? `<table><thead><tr><th>Studio</th><th>Month</th><th>KES</th><th>Status</th><th>Receipt</th></tr></thead><tbody>${dues.map((d) =>
      `<tr><td>${esc(d.shop || d.merchantId)}</td><td>${esc(d.month)}</td><td>${esc(String(d.kesFee))}</td>`
      + `<td>${esc(dueState(d))}</td><td>${esc(d.receiptNo || "none yet")}</td></tr>`).join("")}</tbody></table>`
      : '<p class="sm muted">No dues in the recent window. Quiet months raise no fee.</p>');
  $("billBody").innerHTML = claimsHtml + duesHtml;
  issue("billing", open.length ? "warn" : null,
    open.length ? `${open.length} till-fee wallet claim${open.length === 1 ? "" : "s"} waiting for review.` : "",
    "money:hBilling");
}

export async function loadBilling() {
  try {
    const d = await api("?view=artbilling");
    CLAIMS = Array.isArray(d.claims) ? d.claims : [];
    DUES = Array.isArray(d.dues) ? d.dues : [];
    renderBilling();
  } catch (err) {
    $("billBody").innerHTML = `<p class="sm muted">${esc(err.message)}</p>`;
  }
}

document.querySelector("#billingPanel").addEventListener("click", async (e) => {
  const cf = e.target.closest("[data-confirm]");
  const rj = e.target.closest("[data-reject]");
  if (!cf && !rj) return;
  const i = Number((cf || rj).dataset.confirm ?? (rj && rj.dataset.reject));
  const c = CLAIMS[i];
  if (!c) return;
  try {
    if (cf) {
      await api("", { action: "art_claim_confirm", id: c.merchantId, month: c.month });
      toast(`Receipt ${c.month} confirmed.`);
    } else {
      const input = document.querySelector(`[data-reason="${i}"]`);
      const reason = input ? input.value.trim() : "";
      if (!reason) {
        toast("Give a reason first.", true);
        return;
      }
      await api("", { action: "art_claim_reject", id: c.merchantId, month: c.month, reason });
      toast(`Claim for ${c.month} rejected.`);
    }
    await loadBilling();
  } catch (err) {
    toast(err.message, true);
  }
});

document.querySelector("#billRefresh").addEventListener("click", () => loadBilling());

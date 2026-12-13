// The admin page's script: Stanley's node dashboard, built to learn from. Every
// reading says what it means and what good looks like ("Explain everything").
// Kept out of the HTML so the page's Content Security Policy allows only our own script files.
if (window.top !== window.self) { document.documentElement.innerHTML = ""; throw new Error("Not shown inside a frame."); } // no clickjacking
addEventListener("scroll",()=>{document.body.classList.toggle("scrolled",scrollY>24)},{passive:true});document.body.classList.toggle("scrolled",scrollY>24); // nav shadow on scroll
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const satsF = (n) => (n === null || n === undefined ? "–" : `${num(n)} sats`);
const ago = (iso) => { const m = (Date.now() - Date.parse(iso)) / 6e4; return m < 60 ? `${Math.round(m)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
// One reading: label, value, state ("good", "warn" or none) and what it means.
const kpi = (label, v, state, why) => `<div class="kpi${state ? ` ${state}` : ""}"><small>${esc(label)}</small><div>${esc(v)}</div>${why ? `<span class="why">${esc(why)}</span>` : ""}</div>`;
// Shillings beside sats, at the rate the dashboard last read (BTC price × USD/KES).
let KES_PER_BTC = null;
let FRESH = false, oldestAt = null, anyStale = false, staleTimer = null; // data freshness (#519)
let OVERVIEW = null, lastUtxos = null;
const CK = {}; // the cockpit's data, filled in as each part loads (#519)
const ksh = (sats) => (KES_PER_BTC && sats !== null && sats !== undefined ? `KSh ${Math.round((Number(sats) / 1e8) * KES_PER_BTC).toLocaleString("en-US")}` : "");
const satsKsh = (sats) => `${satsF(sats)}${ksh(sats) ? ` (${ksh(sats)})` : ""}`;
const judge = (ok) => (ok === null || ok === undefined ? "" : ok ? "good" : "warn");
let token = "";
try { token = sessionStorage.getItem("altra.admin") || ""; } catch {}
let njiaLoaded = false, NJIA = null; // Njia Earn tab: loaded lazily, refreshed with the rest

// "Explain everything": on by default, remembered on this device.
try { if (localStorage.getItem("altra.explain") === "off") { $("#explain").checked = false; document.body.classList.add("quiet"); } } catch {}
$("#explain").addEventListener("change", (e) => {
  document.body.classList.toggle("quiet", !e.target.checked);
  try { localStorage.setItem("altra.explain", e.target.checked ? "on" : "off"); } catch {}
});

// Tabs: one area at a time, remembered in the address (#node, #channels…).
const TABS = [...document.querySelectorAll("[data-tab]")].map((b) => b.dataset.tab);
function tab(name) {
  if (!TABS.includes(name)) name = "overview";
  if (name === "earn" && !njiaLoaded && token) loadNjia(false); // first open reads the node
  document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  document.querySelectorAll("[data-pane]").forEach((p) => p.classList.toggle("on", p.dataset.pane === name));
  if (location.hash.slice(1) !== name) history.replaceState(null, "", `#${name}`);
}
document.querySelector(".tabs").addEventListener("click", (e) => { const t = e.target.closest("[data-tab]")?.dataset.tab; if (t) { tab(t); window.scrollTo(0, 0); } });
// In-page anchors (the studio's Calendar and Editor links) scroll without
// switching panes; unknown hashes still fall back to the overview.
function tabFromHash() {
  const h = location.hash.slice(1);
  if (TABS.includes(h)) { tab(h); return; }
  const el = h && document.getElementById(h);
  if (el) {
    const pane = el.closest("[data-pane]");
    if (pane && !pane.classList.contains("on")) tab(pane.dataset.pane);
    el.scrollIntoView();
    return;
  }
  tab(h);
}
window.addEventListener("hashchange", tabFromHash);
// "On this page": jump links at the top of every tab with 4 or more panels.
document.querySelectorAll("[data-pane]").forEach((pane) => {
  const heads = [...pane.querySelectorAll("section.panel > h2[id]")];
  if (heads.length < 4) return;
  const nav = document.createElement("nav");
  nav.className = "onpage"; nav.setAttribute("aria-label", "On this page");
  nav.innerHTML = "<b>On this page:</b>" + heads.map((h) => `<a href="#${esc(h.id)}">${esc((h.firstChild?.textContent || h.textContent).trim())}</a>`).join("");
  pane.prepend(nav);
});
tabFromHash();

// What needs attention, from every part of the dashboard: { key: { level, text, go: "tab:sectionId" } }.
const ISSUES = {};
function issue(key, level, text, go) { if (level) ISSUES[key] = { level, text, go }; else delete ISSUES[key]; renderAlerts(); }
function renderAlerts() {
  const list = Object.values(ISSUES).sort((a, b) => (a.level === "crit" ? 0 : 1) - (b.level === "crit" ? 0 : 1));
  $("#health").textContent = list.length ? `${list.length} thing${list.length === 1 ? "" : "s"} need${list.length === 1 ? "s" : ""} you ▾` : "All good";
  $("#health").classList.toggle("bad", list.length > 0);
  renderCockpit();
  $("#alertList").innerHTML = list.length ? list.map((x) => `<li><a href="#${esc(x.go.split(":")[0])}" data-go="${esc(x.go)}"><span class="lv ${x.level}">${x.level === "crit" ? "Act now" : "Soon"}</span><br>${esc(x.text)}</a></li>`).join("") : '<li class="sm muted">Nothing needs you right now.</li>';
}
function go(target) {
  const [t, id, extra] = target.split(":");
  // The tab that actually holds the panel: panels can move between tabs without breaking a link.
  tab(document.getElementById(id || "")?.closest("[data-pane]")?.dataset.pane || t);
  // A "What needs you" item can link straight to a filtered list, e.g. security:hSec:sev=high.
  if (t === "security" && extra && extra.startsWith("sev=")) setSecFilter(extra.slice(4), "all");
  const el = id && document.getElementById(id);
  if (el) { const box = el.closest(".panel") || el; box.scrollIntoView({ block: "start" }); window.scrollBy(0, -70); box.classList.add("flash"); setTimeout(() => box.classList.remove("flash"), 2500); }
}
$("#health").addEventListener("click", () => { const open = $("#alerts").hidden; $("#alerts").hidden = !open; $("#health").setAttribute("aria-expanded", String(open)); });
$("#alertList").addEventListener("click", (e) => { const a = e.target.closest("[data-go]"); if (!a) return; e.preventDefault(); $("#alerts").hidden = true; $("#health").setAttribute("aria-expanded", "false"); go(a.dataset.go); });
document.addEventListener("click", (e) => { if (!$("#alerts").hidden && !e.target.closest("#alerts, #health")) { $("#alerts").hidden = true; $("#health").setAttribute("aria-expanded", "false"); } });

let toastTimer;
function toast(text, fail = false, ms = 2600) {
  const el = $("#toast");
  el.textContent = text; el.className = fail ? "fail" : ""; el.hidden = false;
  clearTimeout(toastTimer); if (ms) toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}
// "Updated 14:02:11" under a KPI group, so stale numbers never pass as fresh.
function stamp(id) { const el = $(id); if (el) el.textContent = `Updated ${new Date().toLocaleTimeString()}`; }

// Full-width banner when the node can't be read: stale numbers must shout.
function nodeBannerHtml(err) {
  return `<p style="margin:0"><b>The node can't be read${err ? `: ${esc(err)}` : ""}.</b> Balances below may be stale or missing. Wake the Mac, make sure LND is running, then press Refresh.</p>`;
}
// end nodeBannerHtml

// Recent alerts and reports Stan emailed: subject, when, and whether it went out.
function stanHistoryHtml(alerts) {
  if (!alerts || !alerts.length) return '<p class="muted sm">No alerts or reports emailed yet.</p>';
  return `<table><thead><tr><th>When</th><th>Subject</th><th>Status</th></tr></thead><tbody>${alerts.map((a) =>
    `<tr><td>${esc(ago(a.at))}</td><td>${esc(a.subject)}</td><td${/^(bounced|failed)/.test(a.status || "") ? ' class="err"' : ""}>${/^sent/.test(a.status || "") ? "Sent" : esc(a.status || "–")}</td></tr>`).join("")}</tbody></table>`;
}
// end stanHistoryHtml

// Is the off-machine copy of channel.backup fresh? Compares the marked copy
// against today's channel set: any open or close since then makes it stale.
function backupHtml(B) {
  if (!B || (!B.markedAt && B.nodeRead === false)) return '<p class="muted sm">Unknown: the node could not be read, and no copy was ever marked.</p>';
  if (!B.markedAt) return '<p class="sm">No copy marked yet. Copy the file, then press <i>I copied the backup</i> so the dashboard can watch it.</p>';
  const head = B.nodeRead === false
    ? `<p class="sm">Last copy ${esc(ago(B.markedAt))}. The node could not be read just now, so freshness is unknown.</p>`
    : B.stale
      ? `<p class="sm"><b class="err">Stale.</b> Last copy ${esc(ago(B.markedAt))}, but the channels changed since: `
        + `${B.opened.length ? `${B.opened.length} opened` : ""}${B.opened.length && B.closed.length ? ", " : ""}${B.closed.length ? `${B.closed.length} closed` : ""}. Copy again.</p>`
      : `<p class="sm">Fresh. Last copy ${esc(ago(B.markedAt))} covers all ${num(B.current)} open channel${B.current === 1 ? "" : "s"}.</p>`;
  const det = (B.opened.length || B.closed.length) && B.nodeRead !== false
    ? `<p class="sm muted">${B.opened.map((p) => `opened <code>${esc(p)}</code>`).join(", ")}${B.opened.length && B.closed.length ? "; " : ""}${B.closed.map((p) => `closed <code>${esc(p)}</code>`).join(", ")}</p>` : "";
  return head + det;
}
// end backupHtml

// Channels whose peer is offline right now: flagged inactive, or absent from the peer list.
function offlineChannels(channels, peers) {
  const on = new Set((peers || []).map((p) => p.pubkey).filter(Boolean));
  return (channels || []).filter((c) => c.active === false || (c.pubkey && !on.has(c.pubkey)));
}
// end offlineChannels

// Routing fees earned per day, oldest first: one bar per day.
function trendHtml(trend) {
  if (!trend || !trend.length) return '<p class="muted sm">No routing history: the node could not be read.</p>';
  const max = Math.max(1, ...trend.map((d) => d.fees));
  const bars = trend.map((d) => `<div style="flex:1;min-width:2px;background:${d.fees ? "var(--btc)" : "var(--line)"};height:${Math.max(3, Math.round((d.fees / max) * 100))}%" title="${esc(d.day)}: ${esc(num(d.fees))} sats (${d.count})"></div>`).join("");
  const total = trend.reduce((t, d) => t + d.fees, 0);
  return `<div style="display:flex;align-items:flex-end;gap:2px;height:90px" role="img" aria-label="Routing fees per day, ${esc(num(total))} sats total">${bars}</div>`
    + `<p class="sm muted">${esc(num(total))} sats over ${trend.length} day${trend.length === 1 ? "" : "s"}. Hover a bar for its day.</p>`;
}
// end trendHtml
async function api(path, body) {
  if (!body && FRESH) path += (path.includes("?") ? "&" : "?") + "fresh=1";
  try {
    const res = await fetch("/api/admin" + path, { method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    const data = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
    if (res.status === 401) { showLogin(data.error); throw new Error(data.error); }
    if (!res.ok) throw new Error(data.error || "Request failed");
    if (!body && data && data._at) { const t = Date.parse(data._at); if (!oldestAt || t < oldestAt) oldestAt = t; if (data._stale) anyStale = true; }
    return data;
  } catch (err) {
    throw new Error(err.message === "Failed to fetch" ? "No connection to the server. Check your internet and try again." : err.message);
  }
}
function showLogin(msg) { $("#app").hidden = true; $("#login").hidden = false; $("#loginErr").textContent = msg || ""; $("#tok").focus(); }
// When signed in already, show the login card with a loading note until the first data arrives.
if (token) { $("#login").hidden = false; }
$("#login").addEventListener("submit", (e) => {
  e.preventDefault(); token = $("#tok").value.trim();
  try { sessionStorage.setItem("altra.admin", token); } catch {}
  load();
});
$("#logout").addEventListener("click", () => {
  try { sessionStorage.removeItem("altra.admin"); } catch {}
  token = ""; showLogin("Signed out on this device.");
});
// Refresh: the button spins and is disabled until every part has reloaded, then says when.
$("#refresh").addEventListener("click", async () => {
  const b = $("#refresh");
  if (b.classList.contains("busy")) return;
  b.classList.add("busy"); b.disabled = true; b.setAttribute("aria-busy", "true"); b.lastChild.textContent = "Refreshing…";
  const t0 = Date.now();
  FRESH = true; // Refresh asks the server for fresh data, not its recent copy
  try { await load(); if (njiaLoaded) await loadNjia(true); } finally {
    FRESH = false; // Refresh re-reads the Earn tab
    await new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - t0)))); // long enough to see it worked
    b.classList.remove("busy"); b.disabled = false; b.removeAttribute("aria-busy"); b.lastChild.textContent = "Refresh";
    toast(`Updated ${new Date().toLocaleTimeString()}`);
  }
});

// Today's checklist: what an operator checks daily. true = fine, false = act, null = only Stanley can check.
function renderChecklist(D, L) {
  const N = D.node && !D.node.error ? D.node : null, Y = D.yebente && !D.yebente.error ? D.yebente : null, chain = D.details?.onchain;
  const B = D.backup, bkOk = !B || !B.markedAt ? null : B.nodeRead === false ? null : !B.stale;
  const bkWhy = !B || !B.markedAt ? "Copy channel.backup to a safe place, then press “I copied the backup” so the dashboard can watch it."
    : B.nodeRead === false ? `Last copy ${ago(B.markedAt)}; freshness unknown until the node can be read.`
    : B.stale ? `Last copy ${ago(B.markedAt)}, but channels changed since. Copy again or new channels are unrecoverable.`
    : `Last copy ${ago(B.markedAt)} covers all ${B.current} open channel${B.current === 1 ? "" : "s"}.`;
  const chainNeed = chain ? Math.max(0, 10_000 - (Number(chain.confirmed) || 0)) : null;
  const items = [
    [N ? N.synced && (N.behind ?? 0) <= 2 : false, "Node in step with the chain", N ? `Block ${num(N.blockHeight)}, ${N.behind ?? "?"} behind the tip.` : "The website can't read the node."],
    [N ? N.activeChannels > 0 : false, "At least one channel active", N ? `${N.activeChannels} active. With none, Lightning payments can't move.` : "Unknown until the node can be read."],
    [Y ? Y.covered : null, "Node can pay every Ye₿ente wallet", Y ? `Owed ${satsF(Y.owedSats)}; can send ${satsF(D.liquidity.outboundSats)}.` : "Wallets are off, or the balance can't be read."],
    [chain ? chain.confirmed >= 10_000 : null, "Some sats on-chain for emergencies", chain
      ? (chain.confirmed >= 10_000 ? `${satsF(chain.confirmed)} on-chain. Enough to pay fees if a channel ever closes by force.`
        : `${satsF(chain.confirmed)} on-chain. Send about ${satsF(chainNeed)} so the wallet holds 10,000+ for fees if a channel ever closes by force. How: open Money, then On-chain wallet, then Fund it: make an address on the Mac, paste it, press Show QR code.`)
      : "Needs the read-only key to check."],
    [D.stan ? Date.now() - Date.parse(D.stan.at) < 36 * 3600e3 : null, "Stan's report arrived", D.stan ? `Last one ${ago(D.stan.at)}.` : "The first goes out tomorrow morning."],
    [bkOk, "Channel backup copy is fresh", bkWhy],
    [null, "24 recovery words safe on paper", "Never typed into a website or a phone. Only the node's own setup asks for them."],
  ];
  const where = ["node:hNode", "channels:hChan", "channels:hPower", "node:hChain", "overview:hStan", "node:hBackup"];
  items.slice(0, 6).forEach(([ok, title, why], i) => issue(`check${i}`, ok === false ? (i < 3 || i === 5 ? "crit" : "warn") : null, `${title}: ${why}`, where[i]));
  $("#checklist").innerHTML = items.map(([ok, title, why]) => `<li><span class="m ${ok === null ? "u" : ok ? "y" : "n"}" aria-label="${ok === null ? "check yourself" : ok ? "fine" : "needs attention"}">${ok === null ? "○" : ok ? "✓" : "✗"}</span><span><b>${esc(title)}</b><br><span class="sm muted">${esc(why)}</span></span></li>`).join("");
}

// 1. Node and chain: block height against the public tip, sync, peers and channels.
function renderNode(D) {
  const N = D.node;
  if (!N) { $("#nodeKpis").innerHTML = ""; $("#nodeNote").innerHTML = "The node isn't connected: set <code>LND_REST_URL</code> and the macaroons in DirectAdmin."; stamp("#nodeAge"); return; }
  if (N.error) { $("#nodeKpis").innerHTML = D.chainTip ? kpi("Chain tip (mempool.space)", num(D.chainTip), "", "The newest block the rest of the world sees.") : ""; $("#nodeNote").textContent = N.error; stamp("#nodeAge"); return; }
  $("#nodeKpis").innerHTML =
      kpi("Block height", num(N.blockHeight), "", "How many blocks your node has checked since 2009.")
    + kpi("Chain tip", D.chainTip ? num(D.chainTip) : "–", "", "The newest block, as mempool.space sees it.")
    + kpi("Behind the tip", N.behind ?? "–", judge(N.behind === null ? null : N.behind <= 2), "Good: 0–2. More means it's catching up or offline.")
    + kpi("Synced to chain", N.synced ? "Yes" : "No", judge(N.synced), "LND agrees with Bitcoin Core's newest block. Needed to pay safely.")
    + kpi("Synced to graph", N.graphSynced ? "Yes" : "No", judge(N.graphSynced), "LND knows the public map of channels. Needed to find routes when sending.")
    + kpi("Channels active", `${N.activeChannels}${N.pendingChannels ? ` (+${N.pendingChannels} opening)` : ""}`, judge(N.activeChannels > 0), "Channels whose peer is online right now.")
    + kpi("Peers", N.peers, judge(N.peers > 0), "Nodes you're connected to. A channel works only while its peer is connected.");
  $("#nodeNote").textContent = `${N.alias || "Your node"} · LND ${N.version}${N.network ? ` · ${N.network}` : ""}`;
  stamp("#nodeAge");
}

function renderBanner(D) {
  const b = $("#nodeBanner"), err = !D.node ? "it isn't connected" : D.node.error;
  if (!err) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = nodeBannerHtml(err);
}

// 2. Each channel drawn as one strip: their side, your locked reserve, what you can spend.
function drawChannels(L) {
  $("#chanDraw").innerHTML = L.channels.map((c) => {
    const reserve = Math.min(c.local, c.localReserve || 0), spend = Math.max(0, c.local - reserve), pct = (n) => (c.capacity ? (n / c.capacity) * 100 : 0);
    return `<div class="chan"><div class="sm"><b>${esc(c.alias || "Channel")}</b> · ${satsF(c.capacity)} in total${c.private ? " · private" : ""}${c.active ? "" : ' · <b class="err">offline</b>'}</div>
      <div class="strip" role="img" aria-label="You can send ${num(spend)} sats, ${num(reserve)} locked as reserve, you can receive ${num(c.remote)} sats">
        <span class="mine" style="width:${pct(spend)}%">${pct(spend) > 12 ? `send ${num(spend)}` : ""}</span><span class="res" style="width:${pct(reserve)}%"></span><span class="theirs" style="width:${pct(c.remote)}%">${pct(c.remote) > 12 ? `receive ${num(c.remote)}` : ""}</span>
      </div>
      <div class="key"><span><b style="background:var(--btc)"></b>You can send: ${satsF(spend)}</span><span><b class="res" style="background:#d9dee6"></b>Your reserve (locked): ${satsF(reserve)}</span><span><b style="background:#cfe0f3"></b>You can receive: ${satsF(c.remote)}</span></div>
      <p class="why sm muted">Paying someone moves sats from orange to blue. Getting paid moves them back. A top-up is getting paid by yourself.</p></div>`;
  }).join("");
}

// On-chain is under 10,000 sats: the exact amount to send, why, and a button
// that points at the Fund it box (paste a Mac-made address, get a QR code).
function chainLowHtml(confirmed) {
  if (confirmed === null || confirmed === undefined || confirmed >= 10_000) return "";
  const need = 10_000 - confirmed;
  return `<p class="alert warn"><b>On-chain is low: ${satsF(confirmed)}.</b> Send about <b>${satsF(need)}</b> so the wallet holds 10,000+ sats. That pays the fee if a channel ever closes by force. Make an address on the Mac, paste it in the Fund it box below, press Show QR code, then send. <button type="button" class="btn" id="chainLowGo">Show me the Fund it box</button></p>`;
}
// end chainLowHtml
function renderChainLow(D) {
  $("#chainLow").innerHTML = chainLowHtml(D.details?.onchain ? D.details.onchain.confirmed : null);
  $("#chainLowGo")?.addEventListener("click", () => {
    const box = $("#chAddrPaste");
    box.scrollIntoView({ block: "center" });
    box.focus({ preventScroll: true });
    box.classList.add("flash"); setTimeout(() => box.classList.remove("flash"), 2500);
  });
}
// end chainLowRenderer

// 4. On-chain wallet and chain fees.
function renderChain(D) {
  const C = D.details?.onchain, F = D.chainFees;
  $("#chainKpis").innerHTML =
      kpi("On-chain balance", C ? satsF(C.confirmed) : "–", C ? judge(C.confirmed >= 10_000) : "", C ? "Sats in the node's own Bitcoin wallet. Used to open channels and pay closing fees." : "Needs the read-only key.")
    + (C?.unconfirmed ? kpi("Waiting to confirm", satsF(C.unconfirmed), "", "Arrived but not yet in a block.") : "")
    + kpi("Fee now: fast", F ? `${F.fast} sat/vB` : "–", "", "Into the next block or two.")
    + kpi("Fee now: slow", F ? `${F.slow} sat/vB` : "–", "", F && F.fast === F.slow
      ? "Same price as fast: the network is quiet, so even the cheapest transaction confirms quickly. Best time to open channels."
      : "Within about an hour. Best for opening channels.");
  // One synchronous replace-then-add: reloading never stacks duplicates.
  if (lastUtxos) $("#chainKpis").insertAdjacentHTML("beforeend", kpi("Coins (UTXOs)", num(lastUtxos.count), "", "Separate pieces of bitcoin in the on-chain wallet. Each one costs fees to spend."));
  stamp("#chainAge");
}
// end renderChain
// Deposit QR: paste an address made on the Mac, get a scannable code back.
// The page checks the shape first for instant feedback; the server checks again.
const BC1Q = /^bc1q[02-9ac-hj-np-z]{38,58}$/;
$("#chAddrShow").addEventListener("click", async () => {
  const pasted = $("#chAddrPaste").value.trim();
  if (!BC1Q.test(pasted)) { $("#chAddrErr").textContent = "That isn't a bc1q address. On the Mac run lncli --lnddir=$HOME/.lnd-altradits --network=mainnet newaddress p2wkh and paste the whole address."; return; }
  $("#chAddrErr").textContent = "";
  const btn = $("#chAddrShow"); btn.disabled = true;
  try {
    const r = await api("", { action: "address_qr", address: pasted });
    $("#chAddrOut").innerHTML = `<p class="sm"><b>Send to this address.</b> Check the first and last 6 characters match your Mac's screen. First time: send a tiny test amount, press Check again, and only then send the rest.</p>
      <div class="qr">${r.qr}</div>
      <textarea readonly rows="2" class="mono">${esc(r.address)}</textarea>
      <div class="row"><button type="button" class="btn" id="chAddrCopy">Copy address</button><a class="btn" href="https://mempool.space/address/${esc(r.address)}" target="_blank" rel="noopener">Watch on mempool.space</a></div>`;
    $("#chAddrCopy").onclick = () => navigator.clipboard?.writeText(r.address).then(() => toast("Address copied."));
  } catch (err) { $("#chAddrErr").textContent = err.message; }
  btn.disabled = false;
});
$("#chRefresh").addEventListener("click", async () => {
  const btn = $("#chRefresh"); btn.disabled = true;
  try { OVERVIEW = await api(""); renderBanner(OVERVIEW); renderChecklist(OVERVIEW); renderChain(OVERVIEW); renderChainLow(OVERVIEW); await loadExplorer(); toast("Balances rechecked."); }
  catch (err) { toast(err.message, true, 6000); }
  btn.disabled = false;
});

// 5. Routing: fee policy per channel, and what passed through the node.
function renderRouting(D) {
  const R = D.details;
  $("#routeKpis").innerHTML =
      kpi("Forwarded, 30 days", R?.forwards ? `${R.forwards.count}` : "–", "", "Payments that passed through your node for others.")
    + kpi("Volume forwarded", R?.forwards ? satsF(R.forwards.volumeSats) : "–", "", "Their total size.")
    + kpi("Earned, 30 days", R?.earned ? satsF(R.earned.month) : "–", "", "Routing fees your node collected.");
  $("#feeList").innerHTML = R?.fees?.length ? `<table><thead><tr><th>Channel</th><th>Base fee</th><th>Rate</th><th>On 100,000 sats</th></tr></thead><tbody>${R.fees.map((f) =>
    `<tr><td><code>${esc(f.point.slice(0, 12))}…</code></td><td>${esc(num(f.baseMsat / 1000))} sat</td><td>${esc(f.ppm)} ppm</td><td>${esc((f.baseMsat / 1000 + (100_000 * f.ppm) / 1e6).toFixed(2))} sats</td></tr>`).join("")}</tbody></table>` : '<p class="muted sm">Fee policy needs the read-only key.</p>';
}

// 6. Ye₿ente and the settlement hooks: how payments reach the node and settle.
function renderSettlement(D) {
  const S = D.settlement, Y = D.yebente;
  $("#ybKpis").innerHTML = (Y && !Y.error ? kpi("Wallets", Y.wallets, "", "Ye₿ente wallets on this node.") + kpi("Owed to wallets", satsF(Y.owedSats), "", "What all wallets hold: sats the node owes.")
      + kpi("Node covers them", Y.covered === null ? "–" : Y.covered ? "Yes" : "No", judge(Y.covered), "Can send must be at least what's owed.") : "")
    + kpi("Can send", satsF(D.liquidity.outboundSats), "", "Your side of active channels, minus reserves.")
    + kpi("Can receive", satsF(D.liquidity.inboundSats), "", "Their side: room for incoming payments.")
    + kpi("Open invoices", S.openInvoices, "", "Asked for but not yet paid. Expired ones are cleared.");
  $("#hooks").innerHTML = [["Payments land on", S.mode], ["Ye₿ente wallets", S.wallets ? "on" : "off"], ["Lightning addresses (LNURL-pay)", S.lightningAddresses ? `${S.lightningAddresses} → ${S.lnurlp}` : "off"],
    ["Paid-invoice sweep", S.sweep], ["Payouts (send key)", S.payouts ? "set" : "not set"], ["Telebirr payouts", S.telebirr ? "on" : "off"]]
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
}

// The words node operators use, in plain English.
const GLOSSARY = [
  ["Node", "A computer running Bitcoin software that checks every rule itself, instead of trusting anyone."],
  ["Bitcoin Core (bitcoind)", "The program that downloads and verifies the blockchain. LND asks it about blocks."],
  ["LND", "Lightning Network Daemon: the program that runs your Lightning channels and payments."],
  ["Block, block height", "A batch of transactions, about every 10 minutes. Height is how many blocks exist."],
  ["Mempool", "Transactions waiting for a block. When it's full, fees rise."],
  ["sat/vB", "Fee per unit of transaction size. Higher pays to be confirmed sooner."],
  ["Channel", "Bitcoin locked between two nodes so they can pay each other instantly, many times."],
  ["Capacity", "The channel's total. It only changes when the channel is opened or closed."],
  ["Local and remote balance", "Your side (what you can send) and their side (what you can receive)."],
  ["Inbound and outbound liquidity", "Room to receive (inbound) and to send (outbound), across all channels."],
  ["Channel reserve", "About 1% each side must keep. If someone cheats, there is something to take."],
  ["Rebalancing", "Shifting sats between the two sides without closing: spend to move sats out (more room to receive), receive in to move sats to your side (more to send)."],
  ["Top-up", "Paying one of your node's own invoices from another Lightning wallet. The sats land on your side: sending power rises, receiving room shrinks by the same amount."],
  ["Invoice (BOLT11)", "A one-time payment request: amount, your node and a payment hash. Starts with lnbc."],
  ["Payment hash and preimage", "The invoice holds a hash; paying reveals the secret behind it. That's the receipt."],
  ["HTLC", "A payment in flight, locked by the hash, passed hop by hop. It settles or fails, never half."],
  ["Route, hop", "The path of channels a payment takes. Each node on it is one hop."],
  ["Private channel, route hints", "Not announced to the network. Your invoices carry hints so payers can still find you."],
  ["Base fee, ppm", "A router's price: a fixed fee per payment plus parts per million of the amount."],
  ["LNURL-pay, Lightning address", "name@domain: wallets look it up and ask your node for a fresh invoice."],
  ["Macaroon", "A permission key for LND. Invoice-only can't spend; read-only can't change anything; admin can do everything and never leaves the node."],
  ["Cooperative close", "Both sides agree to close; money returns on-chain quickly and cheaply."],
  ["Force close", "One side closes alone. Funds wait about two weeks, and fees are higher."],
  ["Anchor outputs", "Small outputs that let you add fee to a force close later. That's why on-chain sats matter."],
  ["channel.backup (SCB)", "A file that, with your 24 words, lets your peers return your channel funds after a disaster."],
  ["Seed (24 words)", "The master key to the node's wallet. Paper only. Anyone with it can take the funds."],
  ["Custodial", "Someone else holds the keys. Ye₿ente is custodial: your node holds its users' sats."],
  ["Sweep", "Sending a wallet's whole balance to one address in a single transaction: the last step of a liquidation."],
  ["Gap limit", "Wallets watch the newest 20 unused addresses. Make more than that without using them and funds can hide until you rescan."],
];
function renderGlossary() {
  $("#glossary").innerHTML = GLOSSARY.map(([t, d]) => `<details><summary>${esc(t)}</summary><p>${esc(d)}</p></details>`).join("");
}

function renderStan(S, alerts) {
  $("#stanLast").textContent = S ? `Last report ${ago(S.at)}: “${S.subject}” (${S.status}).` : "No report sent yet. The first goes out tomorrow after 06:00 UTC.";
  $("#stanHistory").innerHTML = stanHistoryHtml(alerts);
}
$("#stanGo").addEventListener("click", async () => {
  try {
    const r = await api("", { action: "stan_report" });
    toast(r.status === "sent" ? "Stan's report is on its way." : `Report ${r.status}.`, r.status !== "sent");
    const fresh = { at: new Date().toISOString(), subject: r.subject, status: r.status };
    OVERVIEW.alerts = [fresh, ...(OVERVIEW?.alerts || [])].slice(0, 20);
    renderStan(fresh, OVERVIEW.alerts);
  }
  catch (err) { toast(err.message, true, 6000); }
});

// Channel backup freshness: the button confirms a fresh off-machine copy.
function renderBackup(B) { $("#backupBody").innerHTML = backupHtml(B); }
$("#backupMark").addEventListener("click", async () => {
  $("#backupErr").textContent = "";
  try {
    const r = await api("", { action: "backup_marked" });
    toast(`Copy marked: covers ${r.channels} open channel${r.channels === 1 ? "" : "s"}.`);
    OVERVIEW = await api("");
    renderChecklist(OVERVIEW); renderBackup(OVERVIEW.backup);
  }
  catch (err) { $("#backupErr").textContent = err.message; }
});

// 3. Sending power: spendable after channel reserves, what Ye₿ente owes, and node top-ups.
let spPoll = null, lastPower = null;
// Where your money is: on-chain, your side of channels, minus what wallets are owed.
function renderMap(P) {
  const on = OVERVIEW?.details?.onchain || {};
  const conf = Number(on.confirmed) || 0, unconf = Number(on.unconfirmed) || 0;
  const spend = Number(P.spendable) || 0, reserve = Number(P.reserve) || 0;
  const local = Number(P.local) || spend + reserve;
  const owed = Number(P.owedSats) || 0, inbound = Number(P.inbound) || 0;
  const yours = conf + local - owed, total = Math.max(conf + local, 1);
  const seg = (v, cls, label) => v > 0 ? `<i class="${cls}" style="width:${Math.max(Math.round((v / total) * 100), 2)}%" title="${esc(label)}"></i>` : "";
  const row = (what, sats, note, muted) => `<tr${muted ? ' class="muted"' : ""}><td>${what}</td><td>${sats}</td><td class="sm">${note}</td></tr>`;
  $("#mapBody").innerHTML = `<span class="stack" role="img" aria-label="On-chain ${esc(satsF(conf))}, spendable ${esc(satsF(spend))}, locked ${esc(satsF(reserve))}">${seg(conf, "s-on", `On-chain: ${satsF(conf)}`)}${seg(spend, "s-sp", `Spendable: ${satsF(spend)}`)}${seg(reserve, "s-re", `Locked: ${satsF(reserve)}`)}</span>`
    + `<table><thead><tr><th>Where</th><th>Sats</th><th>What it means</th></tr></thead><tbody>`
    + row("On-chain wallet", esc(satsF(conf)), unconf > 0 ? `Plus ${esc(satsF(unconf))} waiting for confirmations. Pays for channels and fees.` : "Pays for channels and fees.")
    + row("Your side of channels, spendable", esc(satsF(spend)), "Can send right now.")
    + row("Locked in channel reserves", esc(satsF(reserve)), "Unlocks when each channel closes.")
    + row("Minus: owed to Ye₿ente wallets", "−" + esc(satsF(owed)), "Users' money, held by your node.")
    + row("<b>Yours in total</b>", `<b>${esc(satsF(yours))}</b>`, KES_PER_BTC ? esc(ksh(yours)) : "On-chain plus your side, minus what's owed.")
    + row("Peer's side (not yours)", esc(satsF(inbound)), "The peer's money in the channels. Never count it.", true)
    + `</tbody></table>`;
}

async function loadPower() {
  let P; try { P = await api("?view=liquidity"); } catch (err) { $("#spNote").textContent = err.message; return null; }
  lastPower = P;
  CK.P = P; renderCockpit();
  renderMap(P);
  $("#spNote").innerHTML = `<span class="kpis" style="display:grid;margin:0 0 .6rem">${kpi("Can send now", satsF(P.spendable), judge(P.spendable >= 1000), ksh(P.spendable))}${kpi("Owed to wallets", satsF(P.owedSats), "", ksh(P.owedSats))}${kpi("Can still receive", satsF(P.inbound), "", `${ksh(P.inbound)} · after the peer's reserve`)}</span>`
    + (P.spendable < 1000 ? `<b class="err">The node can't send anything right now.</b> Ye₿ente payments out fail until you top up.`
    : !P.covered ? `<b class="err">Short:</b> wallets hold more than the node can send. Top up so every balance can be paid out.` : "Enough to pay out every Ye₿ente balance.")
    + (KES_PER_BTC ? `<br><span class="muted">Rate: 1 BTC ≈ KSh ${esc(num(KES_PER_BTC))}, so 1,000 sats ≈ ${esc(ksh(1000))}.</span>` : "");
  if (!$("#spSats").value && P.suggested) $("#spSats").value = P.suggested;
  spKsh();
  $("#spSats").min = P.min; $("#spSats").max = P.max;
  $("#spPresets").innerHTML = P.presets.map((n) => `<button type="button" class="btn${n === P.suggested ? " primary" : ""}" data-sp="${n}">${esc(satsF(n))}${ksh(n) ? ` · ${esc(ksh(n))}` : ""}${n === P.suggested ? " (suggested)" : ""}</button>`).join("");
  $("#spList").innerHTML = P.topups.length ? P.topups.map((t) => `<div class="sm">${esc(satsKsh(t.sats))} · ${esc(t.state)} <span class="muted">${esc(ago(t.at))}</span></div>`).join("") : '<p class="muted sm">No top-ups yet.</p>';
  return P;
}
$("#spPresets").addEventListener("click", (e) => { const n = e.target.closest("[data-sp]")?.dataset.sp; if (n) { $("#spSats").value = n; spKsh(); } });
// The amount typed, in shillings too.
function spKsh() { const n = Math.floor(Number($("#spSats").value)); $("#spSats").title = n ? ksh(n) : ""; $("#spKsh").textContent = n && ksh(n) ? `≈ ${ksh(n)}` : ""; }
$("#spSats").addEventListener("input", spKsh);
$("#spGo").addEventListener("click", async () => {
  $("#spErr").textContent = "";
  let T; try { T = await api("", { action: "node_topup", sats: Number($("#spSats").value) }); } catch (err) { $("#spErr").textContent = err.message; return; }
  $("#spInvoice").innerHTML = `<p class="sm"><b>Pay ${esc(satsKsh(T.sats))} to your node</b> from any Lightning wallet. This updates when it lands (the invoice works for an hour).</p>
    <div class="qr">${T.qr}</div>
    <textarea readonly rows="3" class="mono">${esc(T.bolt11)}</textarea>
    <div class="row"><button type="button" class="btn" id="spCopy">Copy invoice</button><a class="btn" href="lightning:${esc(T.bolt11)}">Open in wallet</a></div>
    <p class="sm" id="spState" role="status">Waiting for payment…</p>`;
  $("#spCopy").onclick = () => navigator.clipboard?.writeText(T.bolt11).then(() => toast("Invoice copied."));
  clearInterval(spPoll);
  spPoll = setInterval(async () => {
    let s; try { s = await api(`?view=topup&hash=${encodeURIComponent(T.hash)}`); } catch { return; }
    if (s.state === "paid") {
      clearInterval(spPoll);
      const before = s.spendableBefore ?? lastPower?.spendable ?? null;
      const now = await loadPower(); loadChannels();
      $("#spState").innerHTML = `<b class="ok">Paid ✓</b> ${esc(satsF(s.sats))} landed on the node.`
        + (now && before !== null ? ` Can send now: <b>${esc(satsF(now.spendable))}</b> (was ${esc(satsF(before))}). Can still receive: ${esc(satsF(now.inbound))}.` : "");
    }
    else if (s.state === "expired") { clearInterval(spPoll); $("#spState").textContent = "This invoice expired. Make a new one."; }
  }, 4000);
});

// 2. Channels: the picture, alerts, the table, advice for the next channel, and the lessons log.
async function loadChannels() {
  let L; try { L = await api("?view=channels"); } catch (err) { $("#lnAlerts").textContent = err.message; return; }
  drawChannels(L);
  Object.keys(ISSUES).filter((k) => k.startsWith("ch:")).forEach((k) => delete ISSUES[k]);
  L.alerts.forEach((a, i) => issue(`ch:${i}`, a.level === "critical" ? "crit" : "warn", a.text, "channels:hChan"));
  $("#lnAlerts").innerHTML = L.alerts.length ? L.alerts.map((a) => `<p class="alert ${a.level === "critical" ? "crit" : "warn"}"><b>${a.level === "critical" ? "Action needed" : "Heads-up"}:</b> ${esc(a.text)}</p>`).join("") : '<p class="ok"><b>All good:</b> enough inbound for what the node receives.</p>';
  const rows = [...L.channels, ...L.pending].map((c) => { const pct = c.capacity ? Math.round((c.local / c.capacity) * 100) : 0;
    return `<tr><td>${c.alias ? `<b>${esc(c.alias)}</b><br>` : ""}<code title="${esc(c.peer)}">${esc(c.peer.slice(0, 16))}…</code>${c.private ? " · private" : ""}</td><td>${satsF(c.capacity)}</td><td>${satsF(c.remote)}</td><td>${satsF(c.local)}</td><td><span class="bar"><i style="width:${pct}%"></i></span><small class="muted">${pct}% ours</small></td><td>${c.status ? esc(c.status) : c.active ? "Active" : '<b class="err">Offline</b>'}</td></tr>`; });
  $("#lnList").innerHTML = rows.length ? `<table><thead><tr><th>Peer</th><th>Capacity</th><th>Can receive</th><th>Ours</th><th>Balance</th><th>Status</th></tr></thead><tbody>${rows.join("")}</tbody></table>` : '<p class="muted">No channels yet.</p>';
  const A = L.advice;
  $("#lnAdvice").innerHTML = `<p><b>Suggested size for your next channel: ${satsF(A.capacity)} of inbound.</b> ${esc(A.why)}</p>${A.fees ? `<p>${esc(A.fees)}</p>` : ""}<b>Avoid</b><ul>${A.avoid.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const T = L.totals;
  if (!T) { $("#liqKpis").innerHTML = ""; $("#liqNow").innerHTML = '<p class="muted sm">The node couldn\'t be read, so live numbers are unavailable.</p>'; }
  else {
    const cover = T.want > 0 ? Math.round((T.inbound / T.want) * 100) : null;
    $("#liqKpis").innerHTML = kpi("Can send", satsF(T.spendable), judge(T.spendable >= 10000), "Your side, minus the 1% reserves.")
      + kpi("Can receive", satsF(T.inbound), judge(T.inbound >= (T.want || 0)), "Peer sides added up, minus their reserves.")
      + kpi("30-day need covered", cover === null ? "–" : `${cover}%`, judge(cover === null ? null : cover >= 100), `Need: about ${satsF(T.want)} of room for the next two weeks.`);
    const ex = 100_000;
    $("#liqNow").innerHTML = `<p><b>Right now, a ${satsF(ex)} payment in</b> would leave receiving room at ${satsF(Math.max(0, T.inbound - ex))} and sending power at ${satsF(T.spendable + ex)}. <b>A ${satsF(ex)} payment out</b> would do the reverse. Watch coverage stay above 100% — the alerts above email you before it runs dry.</p>`;
  }
  $("#lnLessons").innerHTML = L.lessons.map((l) => `<li><b>${esc(l.at)}</b> ${esc(l.text)}</li>`).join("");
}
$("#lnAdd").addEventListener("click", async () => {
  try { await api("", { action: "ln_lesson", text: $("#lnLesson").value }); $("#lnLesson").value = ""; loadChannels(); } catch (err) { toast(err.message, true, 6000); }
});

// ==== Security watch rendering (tested in test/security-watch.test.mjs) ====
// A Deadman's Switch lift reviews the intrusion it answered: events of the
// kinds the switch watches that happened before the lift show as resolved,
// with the all-clear note, and stop nagging in "What needs you". Failed
// guesses (wrong tokens, PINs) are never resolved by a lift: they stay open.
const SEC_RESOLVABLE = ["file_tampering", "unexplained_balance_drop", "admin_compromise"];
const SEC_SEV_WORD = { high: "High", medium: "Medium", low: "Low" };
const secSevOf = (e, T) => T[e.kind]?.severity || "low";
function secLiftsOnly(deadman) {
  const out = [];
  for (const l of deadman?.liftHistory || []) if (l?.liftedAt) out.push({ at: l.liftedAt, note: l.note || "", forced: Boolean(l.forced) });
  if (deadman?.liftedAt && !out.some((l) => l.at === deadman.liftedAt)) out.push({ at: deadman.liftedAt, note: deadman?.liftNote || "", forced: Boolean(deadman?.forcedLift) });
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}
// A watch that closed after an event settles it too: the signal cleared on its
// own (the files matched the deploy again), or Stanley said "this was me".
// Without this, a watch that resolved itself kept "What needs you" nagging all day.
function secLifts(deadman) {
  const out = secLiftsOnly(deadman);
  for (const h of deadman?.history || []) {
    if (h?.closedAt && (h.outcome === "resolved" || h.outcome === "acknowledged")) out.push({ at: h.closedAt, note: h.outcome === "resolved" ? "The signal cleared on its own: the files matched the deploy again." : "You confirmed this was you.", forced: false, kind: h.kind });
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}
function secResolved(e, lifts) {
  if (!SEC_RESOLVABLE.includes(e.kind)) return null;
  return (lifts || []).filter((l) => l.at > e.at && (!l.kind || l.kind === e.kind)).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))[0] || null;
}
function secIssueText(open, resolved, T) {
  const byKind = {};
  for (const e of open) byKind[e.kind] = (byKind[e.kind] || 0) + 1;
  const what = Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${T[k]?.name || k} ×${n}`).join(", ");
  let s = `${open.length} high-severity attempt${open.length === 1 ? "" : "s"} turned away today: ${what}. Each one is listed in Security watch.`;
  if (resolved.length) s += ` (${resolved.length} more already resolved by your all-clear.)`;
  return s;
}
function secFiltersHtml(counts, T, active) {
  const sev = { high: 0, medium: 0, low: 0 };
  for (const k of Object.keys(T)) sev[T[k].severity] = (sev[T[k].severity] || 0) + (counts[k]?.today || 0);
  const total = sev.high + sev.medium + sev.low;
  return [["all", `All (${total})`], ["high", `High (${sev.high})`], ["medium", `Medium (${sev.medium})`], ["low", `Low (${sev.low})`]]
    .map(([v, label]) => `<button type="button" class="chip" data-secsev="${v}" aria-pressed="${String(v === active)}">${esc(label)}</button>`).join("");
}
function secGroupsHtml(counts, T, activeKind) {
  const rows = Object.keys(T).filter((k) => (counts[k]?.today || 0) > 0)
    .sort((a, b) => (counts[b].today - counts[a].today) || a.localeCompare(b));
  if (!rows.length) return "";
  return `<h3 class="sub">Today by technique</h3><div class="secgroups">` + rows.map((k) => {
    const t = T[k], c = counts[k];
    return `<div class="secgroup"><button type="button" class="secghead" data-seckind="${esc(k)}" aria-pressed="${String(k === activeKind)}" title="Show only these events">`
      + `<span class="sev ${t.severity}">${SEC_SEV_WORD[t.severity] || t.severity}</span> <b>${esc(t.name)}</b> <span class="muted sm">×${c.today} today · ${c.week} this week</span></button>`
      + `<details><summary>What it means and what to do</summary><p class="sm muted">${esc(t.what)} Reference: ${esc(t.ref)}.</p><p class="sm"><b>What to do:</b> ${esc(t.improve)}</p></details></div>`;
  }).join("") + `</div>`;
}
function secFilterList(events, T, f = {}) {
  const sev = f.sev || "all", kind = f.kind || "all";
  return events.slice().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .filter((e) => (sev === "all" || secSevOf(e, T) === sev) && (kind === "all" || e.kind === kind));
}
function secEventsHtml(events, T, lifts, f = {}) {
  if (!events.length) return '<p class="muted sm">Nothing turned away yet. Every blocked guess, forged request or held message will appear here, newest first.</p>';
  const list = secFilterList(events, T, f);
  if (!list.length) {
    const what = `${f.sev && f.sev !== "all" ? `${SEC_SEV_WORD[f.sev]} ` : ""}events${f.kind && f.kind !== "all" ? ` for ${T[f.kind]?.name || f.kind}` : ""}`;
    return `<p class="muted sm">No ${esc(what)} in this list. <button type="button" class="linkbtn" data-secreset>Show everything</button></p>`;
  }
  const shown = list.slice(0, 40);
  return shown.map((e) => {
    const s = secSevOf(e, T), res = secResolved(e, lifts);
    const where = e.where ? `<br>${esc(e.where)}` : "";
    const detail = !e.detail ? "" : e.detail.length <= 180 ? `<br><span class="muted">${esc(e.detail)}</span>`
      : `<br><details class="secmore"><summary><span class="muted">${esc(e.detail.slice(0, 160))}…</span> Show all</summary><span class="muted">${esc(e.detail)}</span></details>`;
    const note = res ? `<br><span class="ok">Resolved: ${res.note ? esc(res.note.length > 160 ? res.note.slice(0, 160) + "…" : res.note) : "reviewed when the Deadman's Switch was lifted"}</span> <span class="muted">(${esc(ago(res.at))})</span>` : "";
    return `<div class="sm ev"><span class="sev ${s}">${SEC_SEV_WORD[s] || s}</span> <b>${esc(T[e.kind]?.name || e.kind)}</b> <span class="muted">${esc(ago(e.at))}</span>${where}${detail}${note}</div>`;
  }).join("") + (list.length > shown.length ? `<p class="sm muted">Showing 40 of ${list.length}. Older events stay in the log.</p>` : "");
}
// end security-watch-rendering

// 7. Security watch: what was turned away, and Bitcoin's attack history with our guards.
let SEC_VIEW = null, SEC_SEV = "all", SEC_KIND = "all";
async function loadSecurity() {
  let W; try { W = await api("?view=security"); } catch { return; }
  SEC_VIEW = W;
  const T = W.techniques, kinds = Object.keys(T), lifts = secLifts(W.deadman);
  const today = kinds.reduce((t, k) => t + (W.counts[k]?.today || 0), 0), week = kinds.reduce((t, k) => t + (W.counts[k]?.week || 0), 0);
  const day = W.events.filter((e) => Date.now() - Date.parse(e.at) < 864e5);
  const open = day.filter((e) => T[e.kind]?.severity === "high" && !secResolved(e, lifts));
  const resolvedHigh = day.filter((e) => T[e.kind]?.severity === "high" && secResolved(e, lifts));
  issue("sec", open.length ? "warn" : null, secIssueText(open, resolvedHigh, T), "security:hSec:sev=high");
  $("#secKpis").innerHTML = kpi("Turned away today", today, "", "Every one was blocked. Counts show who's trying.") + kpi("Last 7 days", week)
    + kpi("High severity, still open", open.length, open.length ? "warn" : "good", resolvedHigh.length ? `${resolvedHigh.length} more already resolved by your all-clear.` : "Open one below to read what to do.");
  const s = W.solvency;
  $("#secSolvency").innerHTML = s ? `<b>Ye₿ente solvency</b> (${esc(ago(s.at))}): owed ${esc(satsF(s.owedSats))} across ${esc(s.wallets)} wallets; the node can send ${esc(satsF(s.outboundSats))}. ${s.covered === false ? '<b class="err">Short.</b>' : s.covered ? "Covered." : ""}` : "";
  $("#secGroups").innerHTML = secGroupsHtml(W.counts, T, SEC_KIND);
  $("#secFilters").innerHTML = secFiltersHtml(W.counts, T, SEC_SEV);
  renderSecEvents();
  $("#secHistory").innerHTML = attackHistoryHtml(W.history);
}
function renderSecEvents() {
  if (!SEC_VIEW) return;
  const T = SEC_VIEW.techniques;
  const list = secFilterList(SEC_VIEW.events, T, { sev: SEC_SEV, kind: SEC_KIND });
  $("#secEvents").innerHTML = secEventsHtml(SEC_VIEW.events, T, secLifts(SEC_VIEW.deadman), { sev: SEC_SEV, kind: SEC_KIND });
  $("#secCount").textContent = SEC_VIEW.events.length ? `(${Math.min(40, list.length)} of ${list.length} shown)` : "";
}
function setSecFilter(sev, kind) {
  SEC_SEV = ["all", "high", "medium", "low"].includes(sev) ? sev : "all";
  SEC_KIND = kind || "all";
  if (!SEC_VIEW) return;
  $("#secGroups").innerHTML = secGroupsHtml(SEC_VIEW.counts, SEC_VIEW.techniques, SEC_KIND);
  $("#secFilters").innerHTML = secFiltersHtml(SEC_VIEW.counts, SEC_VIEW.techniques, SEC_SEV);
  renderSecEvents();
}
$("#secFilters").addEventListener("click", (e) => { const b = e.target.closest("[data-secsev]"); if (b) setSecFilter(b.dataset.secsev, SEC_KIND); });
$("#secGroups").addEventListener("click", (e) => { const b = e.target.closest("[data-seckind]"); if (b) setSecFilter(SEC_SEV, SEC_KIND === b.dataset.seckind ? "all" : b.dataset.seckind); });
$("#secEvents").addEventListener("click", (e) => { if (e.target.closest("[data-secreset]")) setSecFilter("all", "all"); });
// Attack history: one closed accordion per attack, oldest first, each with its guard status.
const HIST_STATUS = { guarded: ["ok", "Guarded"], watch: ["warn", "Watch"], action: ["err", "Needs you"] };
function attackHistoryHtml(list) {
  return list.slice().sort((a, b) => a.year - b.year).map((a) => {
    const [cls, word] = HIST_STATUS[a.status] || ["", ""];
    return `<details><summary>${esc(a.year)}: ${esc(a.name)}${word ? ` <b class="${cls}">${word}</b>` : ""}</summary>`
      + `<p><b>What happened:</b> ${esc(a.what)}</p><p><b>Lesson:</b> ${esc(a.lesson)}</p><p><b>Our guard:</b> ${esc(a.guard)}</p></details>`;
  }).join("");
}
// end attackHistoryHtml
$("#eraseGo").addEventListener("click", async () => {
  try {
    const r = await api("", { action: "erase_person", email: $("#eraseEmail").value.trim(), confirm: $("#eraseConfirm").value.trim() });
    $("#eraseMsg").textContent = `Erased: ${r.anonymized} message${r.anonymized === 1 ? "" : "s"} anonymized, ${r.deleted} record${r.deleted === 1 ? "" : "s"} deleted, ${r.kept} kept for the books.`;
    $("#eraseEmail").value = ""; $("#eraseConfirm").value = "";
  } catch (err) { $("#eraseMsg").textContent = err.message; }
});

// Ye₿ente activity: deposits and transactions per wallet, most active first.
async function loadActivity() {
  let A; try { A = await api(`?view=activity&days=${encodeURIComponent($("#actDays").value)}`); } catch (err) { $("#actList").textContent = err.message; return; }
  const T = A.total;
  $("#actKpis").innerHTML = kpi("Active wallets", `${A.active} of ${A.wallets}`, "", "Wallets with at least one completed transaction in the period.")
    + kpi("Deposits", `${num(T.deposits)} · ${satsF(T.depositSats)}`, "", "Sats received from outside: Lightning and M-Pesa buys.")
    + kpi("Sent out", `${num(T.sends)} · ${satsF(T.sentSats)}`, "", "Payments that left Ye₿ente: Lightning and M-Pesa.")
    + kpi("Transfers", num(T.transfers), "", "Wallet-to-wallet, counted once for each side.");
  $("#actList").innerHTML = A.top.length ? `<table><thead><tr><th>#</th><th>Wallet</th><th>Transactions</th><th>Deposits</th><th>Sent</th><th>Transfers</th><th>Last active</th></tr></thead><tbody>${A.top.map((r, i) =>
    `<tr><td>${i + 1}</td><td><b>${esc(r.handle)}</b>@altradits.com</td><td>${num(r.transactions)}</td><td>${num(r.deposits)} · ${esc(satsF(r.depositSats))}</td><td>${num(r.sends)} · ${esc(satsF(r.sentSats))}</td><td>${num(r.transfers)}</td><td>${esc(ago(r.lastAt))}</td></tr>`).join("")}</tbody></table>` : '<p class="muted sm">No completed transactions in this period.</p>';
}
$("#actDays").addEventListener("change", loadActivity);

// Money received through the website: totals, by month, every payment, and a CSV for the books.
async function loadMoney() {
  let S; try { S = await api("?view=statement"); } catch (err) { $("#moneyList").textContent = err.message; return; }
  $("#moneyKpis").innerHTML = kpi("Total received", satsF(S.total.sats), "", `${S.total.count} payment${S.total.count === 1 ? "" : "s"}.`)
    + kpi("Orders", satsF(S.orders.sats), "", `${S.orders.count}, before the agency moved out.`) + kpi("Donations", satsF(S.donations.sats), "", `${S.donations.count}.`)
    + kpi("Support (/donate)", satsF(S.support.sats), "", `${S.support.count}, paid to your node.`)
    + kpi("Contact ($1)", satsF((S.contact || {}).sats || 0), "", `${(S.contact || {}).count || 0}, each with a receipt.`);
  PAYMENTS = S.payments;
  $("#moneyList").innerHTML = S.payments.length ? `<table><thead><tr><th>Date</th><th>What</th><th>Sats</th><th>Via</th><th>Receipt</th></tr></thead><tbody>${S.payments.map((x, i) =>
    `<tr><td>${esc(String(x.at).slice(0, 10))}</td><td>${esc(x.what)}${x.payer ? `<br><span class="muted sm">${esc(x.payer)}</span>` : ""}</td><td>${esc(num(x.sats))}</td><td>${esc(x.channel)}</td><td><button type="button" class="linkbtn" data-receipt="${i}">${esc(x.receipt || "View")}</button></td></tr>`).join("")}</tbody></table>`
    + (S.months.length ? `<p class="sm muted">By month: ${S.months.map((m) => `${esc(m.month)} ${esc(satsF(m.sats))}`).join(" · ")}</p>` : "") : '<p class="muted sm">No payments recorded.</p>';
}
async function download(path, name) {
  const res = await fetch("/api/admin" + path, { headers: { Authorization: "Bearer " + token } });
  if (!res.ok) { toast("Couldn't download that.", true); return; }
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(await res.blob()), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("#moneyList").addEventListener("click", (e) => { const i = e.target.closest("[data-receipt]")?.dataset.receipt; if (i !== undefined) openReceipt(Number(i)); });
$("#moneyCsv").addEventListener("click", () => download("?view=statement&format=csv", `altradits-statement-${new Date().toISOString().slice(0, 10)}.csv`));

// Developer API: accounts, volume, fees earned to the node, abuse flags, key suspension.
async function loadDeveloper() {
  let D; try { D = await api("?view=developer"); } catch (err) { $("#devAccounts").textContent = err.message; return; }
  $("#devKpis").innerHTML = kpi("Fees earned (live)", satsF(D.feesEarnedLive), "", `${ksh(D.feesEarnedLive)} to your node.`)
    + kpi("Settled volume (live)", satsF(D.settledVolumeLive), "", "Through developers' own addresses.")
    + kpi("Accounts", num(D.accountCount), "", `${D.totals.live.settledCount} live settlements, ${D.totals.test.settledCount} test.`)
    + kpi("Flags", num(D.flags.length), D.flags.length ? "warn" : "good", D.flags.length ? "See below." : "Nothing flagged.");
  $("#devSwitches").textContent = `API ${D.switches.api ? "on" : "off"} (DEVAPI) · Sandbox ${D.switches.sandbox ? "on" : "off"} (DEVAPI_SANDBOX) · Code guessing today: ${D.guessing.code.today} · Key guessing today: ${D.guessing.key.today}.`;
  issue("devflags", D.flags.length ? "soon" : null, D.flags.length ? `${D.flags.length} Developer API account${D.flags.length === 1 ? " needs" : "s need"} a look.` : "", "developer:hDevFlags");
  $("#devFlags").innerHTML = D.flags.length ? `<table><thead><tr><th>Account</th><th>Flag</th><th>Detail</th></tr></thead><tbody>${D.flags.map((f) =>
    `<tr><td>${esc(f.email)}</td><td>${esc(f.kind)}</td><td>${esc(f.detail)}</td></tr>`).join("")}</tbody></table>`
    : '<p class="muted sm">No flags.</p>';
  $("#devAccounts").innerHTML = D.accounts.length ? D.accounts.map((a) =>
    `<table><thead><tr><th colspan="4">${esc(a.email)}${a.suspended ? ' · <b class="err">suspended</b>' : ""}</th></tr></thead><tbody>`
    + `<tr><td>Live balance</td><td>${esc(satsF(a.balance.live))}</td><td>Test balance</td><td>${esc(satsF(a.balance.test))}</td></tr>`
    + `<tr><td>Live fees paid</td><td>${esc(satsF(a.totals.live.feesPaid))}</td><td>Live volume</td><td>${esc(satsF(a.totals.live.settledVolume))} (${a.totals.live.settledCount})</td></tr>`
    + `<tr><td>Destinations</td><td>${a.verifiedDestinations} of ${a.destinations} verified</td><td>Keys</td><td>${a.activeKeys} of ${a.keyCount} active</td></tr>`
    + a.keys.map((k) => `<tr><td><code>${esc(k.prefix)}…</code></td><td>${esc(k.name)} · ${k.sandbox ? "test" : "live"}${k.revokedAt ? " · revoked" : ""}</td><td class="sm muted">${esc(k.scopes.join(", "))}</td><td>${k.revokedAt ? "" : `<button type="button" class="btn" data-dev-suspend="${esc(k.id)}">Suspend</button>`}</td></tr>`).join("")
    + `</tbody></table>`).join("") : '<p class="muted sm">No developer accounts yet.</p>';
}
$("#devAccounts").addEventListener("click", async (e) => {
  const id = e.target.closest("[data-dev-suspend]")?.dataset.devSuspend;
  if (!id) return;
  try { await api("", { action: "dev_suspend_key", keyId: id }); toast("Key suspended."); loadDeveloper(); }
  catch (err) { toast(err.message, true, 6000); }
});

// Profit and loss: what the node earned and spent, and what is yours after Ye₿ente's wallet holders.
async function loadPnl() {
  let L; try { L = await api(`?view=pnl&days=${encodeURIComponent($("#pnlDays").value)}`); } catch (err) { $("#pnlTable").textContent = err.message; return; }
  CK.L = L; renderCockpit();
  const E = L.earned, S = L.spent;
  $("#pnlKpis").innerHTML = kpi("Earned", satsF(E.total), "", ksh(E.total)) + kpi("Spent", satsF(S.total), "", ksh(S.total))
    + kpi(L.net >= 0 ? "Profit" : "Loss", satsF(Math.abs(L.net)), L.net >= 0 ? "good" : "warn", ksh(Math.abs(L.net)));
  const row = (what, sats, why, sign = "") => `<tr><td>${esc(what)}<br><span class="muted sm">${esc(why)}</span></td><td>${sign}${esc(satsF(sats))}</td><td>${esc(ksh(sats))}</td></tr>`;
  $("#pnlTable").innerHTML = `<table><thead><tr><th>Item</th><th>Sats</th><th>Shillings</th></tr></thead><tbody>
    ${row("Routing fees earned", E.routing, `${E.routed} payment${E.routed === 1 ? "" : "s"} passed through you. A private channel routes few or none.`, "+")}
    ${row("M-Pesa buy spread", E.spread, E.spreadPct ? `${E.spreadPct}% on ${E.buys} buy${E.buys === 1 ? "" : "s"} (KSh ${num(E.buyKes)} paid in).` : `Off: YEBENTE_BUY_SPREAD_PCT is 0, so buys earn nothing. ${E.buys} buy${E.buys === 1 ? "" : "s"}, KSh ${num(E.buyKes)}.`, "+")}
    ${row("Support payments", E.support, `${E.supportCount} on /donate.`, "+")}
    ${row("Channel leases", E.leases || 0, `${E.leaseCount || 0} recorded by hand in the Earn tab. Voided leases excluded.`, "+")}
    ${row("Routing fees you paid", S.routeFees, `Your own payments. Of ${num(S.routeFeesAll)} sats in fees, Ye₿ente users repaid ${num(S.routeFeesRepaid)}.`, "−")}
    ${row("On-chain fees", S.onchain, "Opening or closing channels, moving coins.", "−")}
  </tbody></table>${L.nodeRead ? "" : '<p class="sm err">The node couldn\'t be read, so node figures show 0. Wake the Mac, make sure LND is running, and check LND_READONLY_MACAROON on the server.</p>'}`;
  $("#pnlYours").innerHTML = pnlYoursHtml(L);
  $("#pnlTrend").innerHTML = trendHtml(L.trend);
  stamp("#pnlAge");
}
// "What's yours right now": unknown (never a 0) when the node couldn't be read.
function pnlYoursHtml(L) {
  const Y = L.yours;
  const nodeWhy = L.nodeRead ? `${ksh(Y.assets)} · your side of channels ${num(Y.channelSats)} + on-chain ${num(Y.onchainSats)}` : "Unknown: the node couldn't be read. See the red note above.";
  const netWhy = (Y.net === null || Y.net === undefined) ? "Unknown until the node can be read." : `${ksh(Y.net)} · on the node minus what wallets hold. Below 0 means wallets hold more than the node has.`;
  return kpi("On the node", satsF(Y.assets), L.nodeRead ? "" : "warn", nodeWhy)
    + kpi("Owed to Ye₿ente wallets", satsF(Y.owed), "", ksh(Y.owed))
    + kpi("Yours", satsF(Y.net), judge(Y.net === null ? null : Y.net >= 0), netWhy);
}
// end pnlYoursHtml
$("#pnlDays").addEventListener("change", loadPnl);

// Each dashboard number, the read-only command that shows it, and where to look.
const VERIFY = [
  ["Block height, synced, channels, peers", "ln-ro getinfo | jq '{block_height, synced_to_chain, synced_to_graph, num_active_channels, num_peers}'"],
  ["Chain tip", "curl -s https://mempool.space/api/blocks/tip/height"],
  ["Can send (your side minus reserve)", "ln-ro listchannels | jq '[.channels[] | select(.active) | (.local_balance|tonumber) - (.local_constraints.chan_reserve_sat|tonumber)] | add'"],
  ["Can receive (Ye₿ente tab: the peer's whole side)", "ln-ro channelbalance | jq .remote_balance.sat"],
  ["Can still receive (Sending power: after the peer's reserve)", "ln-ro listchannels | jq '[.channels[] | select(.active) | (.remote_balance|tonumber) - (.remote_constraints.chan_reserve_sat|tonumber)] | add'"],
  ["On your side of channels", "ln-ro channelbalance | jq .local_balance.sat"],
  ["On-chain balance", "ln-ro walletbalance | jq .confirmed_balance"],
  ["Coins (UTXOs)", "ln-ro listunspent | jq '.utxos | length'"],
  ["Each coin: address, size, confirmations", "ln-ro listunspent | jq '.utxos[] | {address, amount_sat, confirmations}'"],
  ["Make a fresh receive address", "lncli --lnddir=$HOME/.lnd-altradits --network=mainnet newaddress p2wkh"],
  ["Channel backup file date", "ls -l $HOME/.lnd-altradits/data/chain/bitcoin/mainnet/channel.backup"],
  ["Find each channel's close ID", "ln-ro listchannels | jq -r '.channels[] | [.peer_alias, .channel_point] | @tsv'"],
  ["Close one channel (add --force if stuck)", "lncli --lnddir=$HOME/.lnd-altradits --network=mainnet closechannel <CHANNEL_POINT>"],
  ["Track closing channels and unlock waits", "ln-ro pendingchannels | jq '{limbo: .total_limbo_balance, closing: [.pending_closing_channels[].channel.channel_point], force: [.pending_force_closing_channels[] | {cp: .channel.channel_point, blocks_left: .blocks_til_maturity}]}'"],
  ["Sweep everything to one address", "lncli --lnddir=$HOME/.lnd-altradits --network=mainnet sendcoins --sweepall <YOUR_ADDRESS> --sat_per_vbyte <FEE>"],
  ["Fee policy", "ln-ro feereport | jq '.channel_fees[] | {base_fee_msat, fee_per_mil}'"],
  ["Routing fees earned, 30 days", "ln-ro fwdinghistory --start_time=-30d | jq '[.forwarding_events[].fee|tonumber] | add // 0'"],
  ["Payments sent and fees paid, 30 days", "ln-ro listpayments --max_payments 2000 | jq '[.payments[] | select(.status==\"SUCCEEDED\")] | {count: length, fees: (map(.fee_sat|tonumber)|add)}'"],
  ["Invoices made and paid", "ln-ro listinvoices --max_invoices 1000 | jq '[.invoices[].state] | group_by(.) | map({(.[0]): length}) | add'"],
  ["Latest top-ups: which settled", "ln-ro listinvoices --max_invoices 5 | jq '.invoices[] | {memo: .memo, sats: .value, state}'"],
  ["Preview a route's fee before a node send (divide by 1000 for sats)", "lncli --lnddir=$HOME/.lnd-altradits --network=mainnet queryroutes --dest <NODE_PUBKEY> --amt <SATS> | jq '.routes[0] | {hops: (.hops | length), fee_msat: .total_fees_msat}'"],
  ["Send sats out over Lightning (withdraw)", "lncli --lnddir=$HOME/.lnd-altradits --network=mainnet payinvoice <BOLT11>"],
  ["Send sats out on-chain (withdraw)", "lncli --lnddir=$HOME/.lnd-altradits --network=mainnet sendcoins <ADDRESS> <SATS> --sat_per_vbyte <FEE>"],
  ["On-chain fees paid", "ln-ro listchaintxns | jq '[.transactions[].total_fees|tonumber] | add // 0'"],
  ["Each channel: updates, uptime, force-close wait", "ln-ro listchannels | jq '.channels[] | {peer_alias, num_updates, uptime, lifetime, csv_delay, commitment_type}'"],
  ["Each channel: your side vs peer's side", "ln-ro listchannels | jq '.channels[] | {peer: .peer_alias, ours: .local_balance, theirs: .remote_balance}'"],
  ["Inbound per peer, biggest first", "ln-ro listchannels | jq '.channels | sort_by(.remote_balance|tonumber) | reverse | .[] | {peer: .peer_alias, inbound: .remote_balance}'"],
  ["Payments in flight (pending HTLCs)", "ln-ro listchannels | jq '[.channels[].pending_htlcs | length] | add'"],
  ["Peers: ping, reconnections and last drop", "ln-ro listpeers | jq '.peers[] | {ping_ms: ((.ping_time|tonumber)/1000), flap_count, last_flap: (if .last_flap_ns == \"0\" or .last_flap_ns == null then \"never\" else (.last_flap_ns|tonumber/1e9|strflocaltime(\"%Y-%m-%d %H:%M\")) end)}'"],
  ["Network size", "ln-ro getnetworkinfo | jq '{num_nodes, num_channels, graph_diameter}'"],
  ["Closed channels", "ln-ro closedchannels | jq '.channels[] | {close_type, capacity, settled_balance}'"],
  ["BTC price used for KSh", "curl -s https://api.coinbase.com/v2/prices/BTC-USD/spot | jq -r .data.amount; curl -s https://open.er-api.com/v6/latest/USD | jq .rates.KES"],
  ["Wallets owed (server record, needs ADMIN_TOKEN)", "curl -s -H \"Authorization: Bearer $ADMIN_TOKEN\" https://altradits.com/api/admin?view=wallets | jq '{wallets: .count, owed_sats: .total}'"],
  ["Money received (server record, needs ADMIN_TOKEN)", "curl -s -H \"Authorization: Bearer $ADMIN_TOKEN\" https://altradits.com/api/admin?view=statement | jq '.total | {sats, count}'"],
  ["Most active wallets, 30 days (needs ADMIN_TOKEN)", "curl -s -H \"Authorization: Bearer $ADMIN_TOKEN\" \"https://altradits.com/api/admin?view=activity&days=30\" | jq '{active, total}'"],
  ["Owed to Ye₿ente wallets, profit from buys", "Only on the server: the wallet records live there, not on the node."],
];
function renderVerify() {
  $("#verify").innerHTML = `<table><thead><tr><th>On the dashboard</th><th>On the Mac</th></tr></thead><tbody>${VERIFY.map(([what, cmd]) => `<tr><td>${esc(what)}</td><td>${/^(ln-ro|lncli|curl)/.test(cmd) ? `<code>${esc(cmd)}</code>` : `<span class="muted">${esc(cmd)}</span>`}</td></tr>`).join("")}</tbody></table>`;
}

// The node explorer: what a new operator can learn from the node itself.
const blocksToDays = (b) => `${num(b)} blocks ≈ ${Math.round((b * 10) / 60 / 24 * 10) / 10} days`;
const typeWhy = { ANCHORS: "Anchor channel: fees to close are added when closing, so a force close can still confirm when fees rise.", STATIC_REMOTE_KEY: "Static remote key: an older type; funds return to a fixed key on close.", SIMPLE_TAPROOT: "Taproot channel: newer; looks like a normal payment on-chain." };
const closeWhy = { COOPERATIVE_CLOSE: "Cooperative: both sides agreed. Fast and cheap.", LOCAL_FORCE_CLOSE: "Force close by you: funds waited out the delay.", REMOTE_FORCE_CLOSE: "Force close by the peer.", BREACH_CLOSE: "Breach: a cheat was punished.", FUNDING_CANCELED: "Funding cancelled: the channel never opened.", ABANDONED: "Abandoned." };
// ==== Peer flap recency (tested in test/security-watch.test.mjs) ====
// A peer counts as still dropping when it dropped in the last day, or the
// saved counts show 5 or more drops a day. The raw total is cumulative since
// the peer was first seen, so it never warns on its own.
function peerDropping(p, now = Date.now()) {
  if (!p) return false;
  if (p.lastFlapAt && now - Date.parse(p.lastFlapAt) < 864e5) return true;
  return (Number(p.flapsDay) || 0) >= 5;
}
function peerFlapText(flappy, X) {
  const bits = flappy.map((p) => {
    const alias = (X?.channels || []).find((c) => c.pubkey === p.pubkey)?.alias || `peer ${String(p.pubkey || "").slice(0, 8)}`;
    const recent = p.lastFlapAt ? `last drop ${ago(p.lastFlapAt)}` : `${p.flapsDay} drops a day`;
    return `${alias} (${recent}, ${num(p.flaps)} in total)`;
  }).join("; ");
  return `Your peer connection keeps dropping: ${bits}. Payments can fail during a drop. Check the Mac is awake with internet, LND is running, and the tunnel is up. Details in Node, under Your node, its peer and the network.`;
}
// end peer-flap-recency
async function loadExplorer() {
  let X; try { X = await api("?view=explore"); } catch (err) { $("#exInfo").textContent = err.message; return; }
  if (X.error) { $("#exInfo").textContent = X.error; $("#coinList").innerHTML = '<p class="muted">The node couldn\'t be read, so the coin list is unavailable.</p>'; return; }
  const flappy = (X.peers || []).filter((p) => peerDropping(p));
  issue("peers", flappy.length ? "warn" : null, peerFlapText(flappy, X), "node:hNet");
  const off = offlineChannels(X.channels, X.peers);
  issue("peer_off", off.length ? "crit" : null, off.length ? `Peer offline now on ${off.length} channel${off.length === 1 ? "" : "s"} (${off.map((c) => c.alias || "Channel").join(", ")}). Payments there can't move until the peer is back.` : "", "channels:hInside");
  const I = X.info, G = X.graph;
  $("#exInfo").innerHTML = I ? kpi("Last block seen", ago(I.lastBlockAt), judge(Date.now() - Date.parse(I.lastBlockAt) < 3600e3), "Blocks come about every 10 minutes. Over an hour may mean the node is stuck.")
      + kpi("Inactive channels", I.inactive, judge(I.inactive === 0), "Channels whose peer is offline. They can't move payments until it's back.")
      + `<div class="kpi"><small>Public key</small><div style="font:600 .78rem/1.35 ui-monospace,Menlo,monospace">${esc(I.pubkey)}</div><span class="why">Your node's address on the Lightning Network. Safe to share.</span></div>`
      + kpi("LND build", I.commit || "–", "", "The exact code your node runs. Compare it with the release notes before upgrading.") : "";
  $("#exGraph").innerHTML = G ? kpi("Nodes in the network", num(G.nodes), "", "Every public Lightning node your node knows about.")
      + kpi("Public channels", num(G.channels), "", "Every channel announced to the network.")
      + kpi("Network diameter", `${G.diameter} hops`, "", "The longest shortest path between two nodes. Most payments need far fewer hops.")
      + kpi("Channels per node", G.avgOutDegree, "", "On average. Well-connected nodes have many; yours has one private channel.") : "";
  $("#exPeers").innerHTML = X.peers?.length ? `<table><thead><tr><th>Peer</th><th>Ping</th><th>Reconnections</th><th>Last drop</th><th>Sent</th><th>Received</th><th>Who connected</th></tr></thead><tbody>${X.peers.map((p) =>
    `<tr><td><code title="${esc(p.pubkey)}">${esc(p.pubkey.slice(0, 16))}…</code></td><td>${esc(num(p.pingMs))} ms${p.pingMs > 500 ? ' <span class="err">slow</span>' : ""}</td><td>${esc(num(p.flaps))}${p.flapsDay === null || p.flapsDay === undefined ? "" : ` <span class="muted">(${esc(String(p.flapsDay))}/day)</span>`}${peerDropping(p) ? ' <span class="err">dropping</span>' : ""}</td><td>${p.lastFlapAt ? esc(ago(p.lastFlapAt)) : '<span class="muted">never</span>'}</td><td>${esc(satsF(p.satSent))}</td><td>${esc(satsF(p.satRecv))}</td><td>${p.inbound ? "They did" : "You did"}</td></tr>`).join("")}</tbody></table>` : '<p class="muted sm">No peers connected.</p>';
  const offPts = new Set(off.map((c) => c.point));
  stamp("#exAge");
  $("#exChans").innerHTML = (X.channels || []).map((c) => { const txid = c.point.split(":")[0];
    return `<div class="inside"><h3>${esc(c.alias || "Channel")}${offPts.has(c.point) ? ' <span class="err">peer offline</span>' : ""}</h3><div class="kpis">`
      + kpi("Short channel ID", c.scid || "private alias", "", c.scid ? "Block × transaction × output of the funding transaction." : "Private channels can use an alias instead of their on-chain position.")
      + kpi("Updates", num(c.updates), "", "Every payment, sent or received, is one signed update.")
      + kpi("Sent through it", satsF(c.sent), "", "All-time, from your side.") + kpi("Received through it", satsF(c.received), "", "All-time, into your side.")
      + kpi("Closing fee set aside", satsF(c.commitFee), "", "Kept from your balance to pay for closing on-chain.")
      + kpi("Wait if force-closed", blocksToDays(c.csvDelay), "", "If a channel is closed by one side alone, that side's sats wait this long.")
      + kpi("Uptime", c.uptimePct === null ? "–" : `${c.uptimePct}%`, judge(c.uptimePct === null ? null : c.uptimePct >= 95), "Share of its life the peer was online. Below 95% means missed payments.")
      + kpi("Payments in flight", c.pendingHtlcs, "", "HTLCs not yet settled. Usually 0; many stuck ones need attention.")
      + `</div><p class="why sm">${esc(typeWhy[c.type] || c.type)} ${c.initiator ? "You opened it." : "The peer opened it."} ${txid ? `<a href="https://mempool.space/tx/${esc(txid)}" target="_blank" rel="noopener">See the funding transaction on mempool.space</a>.` : ""}</p></div>`; }).join("") || '<p class="muted sm">No channels.</p>';
  $("#exClosed").innerHTML = X.closed?.length ? `<table><thead><tr><th>How</th><th>Capacity</th><th>Came back to you</th><th>Block</th></tr></thead><tbody>${X.closed.map((c) => `<tr><td>${esc(closeWhy[c.type] || c.type)}</td><td>${esc(satsF(c.capacity))}</td><td>${esc(satsF(c.settled))}</td><td>${esc(num(c.height))}</td></tr>`).join("")}</tbody></table>` : '<p class="muted sm">No channel has closed yet.</p>';
  const P = X.payments, V = X.invoices;
  $("#exPays").innerHTML = P ? kpi("Payments sent", `${P.succeeded} of ${P.count}`, "", `${P.failed} failed. Failures are normal when no route has enough room.`)
      + kpi("Sats sent", satsF(P.sats), "", "Total paid out over Lightning.")
      + kpi("Routing fees paid", satsF(P.feeSats), "", P.sats ? `About ${Math.round((P.feeSats / P.sats) * 1e6)} ppm of what you sent.` : "Paid to the nodes that carried your payments.") : "";
  $("#exInvs").innerHTML = V ? kpi("Invoices made", num(V.count), "", "Payment requests your node created.") + kpi("Paid", num(V.settled), "", `${satsF(V.sats)} received.`)
      + kpi("Expired unpaid", num(V.expired), "", "Normal: people open a QR and don't pay.") : "";
  lastUtxos = X.utxos || null;
  if (OVERVIEW) renderChain(OVERVIEW);
  if (X.utxos) $("#coinList").innerHTML = X.utxos.coins?.length ? `<table><thead><tr><th>Address holding it</th><th>Sats</th><th>Confirmations</th></tr></thead><tbody>${X.utxos.coins.map((c) =>
    `<tr><td><a href="https://mempool.space/address/${esc(c.address)}" target="_blank" rel="noopener"><code title="${esc(c.outpoint || c.address)}">${esc(c.address.slice(0, 14))}…${esc(c.address.slice(-6))}</code></a></td><td>${esc(satsF(c.sats))}</td><td>${c.confs > 0 ? esc(num(c.confs)) : '<b class="err">waiting</b>'}</td></tr>`).join("")}</tbody></table>
    <p class="muted">Each address links to its page on mempool.space, where you can watch for confirmations.</p>` : '<p class="muted">No coins: the on-chain wallet is empty. Fund it with the guide below.</p>';
}

// Ye₿ente wallets: your own (receive, history, send in the app), every balance, and where payments go.
const KIND = { receive: "Received", buy: "Bought with M-Pesa", send: "Sent", transfer_in: "From a Ye₿ente wallet", transfer_out: "To a Ye₿ente wallet" };
async function loadWallets() {
  let W; try { W = await api("?view=wallets"); } catch (err) { $("#allList").textContent = err.message; return; }
  $("#allKpis").innerHTML = kpi("Wallets", num(W.count), "", "Every Ye₿ente wallet on your node.") + kpi("Owed to wallets", satsF(W.total), "", ksh(W.total));
  $("#allList").innerHTML = W.wallets.length ? `<table><thead><tr><th>Wallet</th><th>Balance</th><th>Shillings</th><th>Last active</th><th>Recovery email</th></tr></thead><tbody>${W.wallets.map((w) =>
    `<tr><td><b>${esc(w.handle)}</b>@altradits.com</td><td>${esc(satsF(w.balance))}</td><td>${esc(ksh(w.balance))}</td><td>${w.lastAt ? esc(ago(w.lastAt)) : "never"}</td><td>${w.email ? "Yes" : '<span class="muted">No</span>'}</td></tr>`).join("")}</tbody></table>` : '<p class="muted sm">No wallets yet.</p>';
  $("#mineList").innerHTML = W.mine.length ? W.mine.map((w) => w.missing ? `<div class="minew"><b>${esc(w.handle)}</b>: no longer exists. <button type="button" class="linkbtn" data-remove="${esc(w.handle)}">Remove</button></div>` : `<div class="minew">
      <h3>${esc(w.address)}</h3>
      <div class="kpis">${kpi("Balance", satsF(w.balance), "", ksh(w.balance))}</div>
      <div class="row"><input type="number" inputmode="numeric" min="1" placeholder="Sats to receive" aria-label="Sats to receive into ${esc(w.handle)}" data-amt="${esc(w.handle)}" style="max-width:12rem"><button type="button" class="btn primary" data-recv="${esc(w.handle)}">Receive</button><a class="btn" href="/yebente#login" target="_blank" rel="noopener">Send in the app</a><button type="button" class="linkbtn sm" data-remove="${esc(w.handle)}">Remove from my list</button></div>
      <div data-inv="${esc(w.handle)}"></div>
      ${w.history.length ? `<table style="margin-top:.6rem"><thead><tr><th>When</th><th>What</th><th>Sats</th><th>With</th><th>Receipt</th></tr></thead><tbody>${w.history.map((e) =>
        `<tr><td>${esc(ago(e.at))}</td><td>${esc(KIND[e.kind] || e.kind)}${e.status !== "completed" ? ` <span class="muted">(${esc(e.status)})</span>` : ""}</td><td>${esc(num(e.sats))}${e.fee ? ` <span class="muted">+${esc(num(e.fee))} fee</span>` : ""}</td><td>${esc(e.counterparty)}</td><td>${e.receiptUrl ? `<a href="${esc(e.receiptUrl)}" target="_blank" rel="noopener">View receipt</a>` : ""}</td></tr>`).join("")}</tbody></table>` : '<p class="muted sm">No transactions yet.</p>'}
    </div>`).join("") : '<p class="muted sm" style="margin-top:.6rem">No wallets on your list yet. Create one, or add a handle you own.</p>';
  const first = W.mine.find((w) => !w.missing)?.handle;
  if (first) document.querySelectorAll("#cliSteps .h").forEach((x) => { x.textContent = first; });
}
// Direct M-Pesa payouts (#513): the float, open payouts and safe manual settlement.
const kshF = (n) => `KSh ${num(n)}`;
async function loadB2c() {
  let B; try { B = await api("?view=b2c"); } catch (err) { $("#b2cOpen").textContent = err.message; return; }
  CK.B = B; renderCockpit();
  $("#b2cKpis").innerHTML = kpi("Switch", B.on ? "On" : "Off", "", B.configured ? "Settings are in place." : "Settings missing: see the setup PDF.")
    + kpi("Float", kshF(B.floatKes), "", B.floatAt ? `${B.floatFrom}, ${ago(B.floatAt)}` : "from the setting")
    + kpi("Promised to open payouts", kshF(B.reservedKes), "", `${num(B.open.length)} open`)
    + kpi("Room for new payouts", kshF(Math.max(0, B.roomKes)), "", B.roomKes <= 0 ? "Refill the float." : "");
  $("#b2cOpen").innerHTML = B.open.length ? `<h3>Waiting for Safaricom</h3><table><thead><tr><th>Id (search in the org portal)</th><th>Shillings</th><th>Sats</th><th>To</th><th>Started</th><th>Last asked</th><th>Settle by hand</th></tr></thead><tbody>${B.open.map((r) =>
    `<tr><td><code>${esc(r.id)}</code></td><td>${esc(kshF(r.kes))}</td><td>${esc(num(r.sats))}</td><td>${esc(r.phone)}</td><td>${esc(ago(r.at))}</td><td>${r.askedAt ? esc(ago(r.askedAt)) : '<span class="muted">not yet</span>'}</td>
      <td><input data-b2cin="${esc(r.id)}" placeholder="M-Pesa code, or REFUND ${esc(r.id)}" aria-label="M-Pesa code or refund confirmation for ${esc(r.id)}" style="max-width:15rem"> <button type="button" class="btn sm" data-b2cpaid="${esc(r.id)}">Mark paid</button> <button type="button" class="linkbtn sm" data-b2crefund="${esc(r.id)}">Refund</button></td></tr>`).join("")}</tbody></table>`
    : '<p class="muted sm">No payouts waiting for Safaricom.</p>';
  $("#b2cRecent").innerHTML = B.recent.length ? `<h3>Recently finished</h3><table><thead><tr><th>Id</th><th>Shillings</th><th>To</th><th>Result</th><th>M-Pesa code</th><th>When</th></tr></thead><tbody>${B.recent.map((r) =>
    `<tr><td><code>${esc(r.id)}</code></td><td>${esc(kshF(r.kes))}</td><td>${esc(r.phone)}</td><td>${r.result === "paid" ? '<b class="ok">Paid</b>' : "Refunded"}${r.byHand ? ' <span class="muted">(by hand)</span>' : ""}</td><td>${esc(r.receipt || "")}</td><td>${r.finishedAt ? esc(ago(r.finishedAt)) : ""}</td></tr>`).join("")}</tbody></table>` : "";
}
$("#b2cFloatSet").addEventListener("click", async () => {
  try { await api("", { action: "b2c_float", kes: Number($("#b2cFloat").value) }); $("#b2cFloat").value = ""; toast("Float saved."); loadB2c(); } catch (err) { toast(err.message, true, 6000); }
});
$("#b2cOpen").addEventListener("click", async (e) => {
  const paid = e.target.closest("[data-b2cpaid]")?.dataset.b2cpaid, refund = e.target.closest("[data-b2crefund]")?.dataset.b2crefund;
  const id = paid || refund; if (!id) return;
  const v = document.querySelector(`[data-b2cin="${CSS.escape(id)}"]`).value;
  try {
    const r = await api("", paid ? { action: "b2c_settle", id, outcome: "paid", receipt: v } : { action: "b2c_settle", id, outcome: "refund", confirm: v });
    toast(r.result === "paid" ? "Marked paid." : "Refunded to the wallet."); loadB2c();
  } catch (err) { toast(err.message, true, 8000); }
});
$("#mineAdd").addEventListener("click", async () => {
  try { await api("", { action: "my_wallet_add", handle: $("#mineHandle").value }); $("#mineHandle").value = ""; toast("Added."); loadWallets(); } catch (err) { toast(err.message, true, 6000); }
});
let recvPoll = null;
$("#mineList").addEventListener("click", async (e) => {
  const rm = e.target.closest("[data-remove]")?.dataset.remove;
  if (rm) { try { await api("", { action: "my_wallet_remove", handle: rm }); loadWallets(); } catch (err) { toast(err.message, true); } return; }
  const h = e.target.closest("[data-recv]")?.dataset.recv; if (!h) return;
  const box = document.querySelector(`[data-inv="${CSS.escape(h)}"]`), sats = Number(document.querySelector(`[data-amt="${CSS.escape(h)}"]`).value);
  let R; try { R = await api("", { action: "wallet_invoice", handle: h, sats }); } catch (err) { box.innerHTML = `<p class="err sm">${esc(err.message)}</p>`; return; }
  box.innerHTML = `<p class="sm"><b>Pay ${esc(satsKsh(R.satsAmount))} into ${esc(h)}</b> from any Lightning wallet. This updates when it's paid.</p><div class="qr">${R.qr}</div>
    <textarea readonly rows="3" class="mono">${esc(R.invoice)}</textarea><p class="sm" data-state>Waiting for payment…</p>
    <p class="sm muted">Learn: <code>ln-ro decodepayreq ${esc(R.invoice.slice(0, 24))}…</code> shows this invoice; after paying, <code>ln-ro listinvoices --max_invoices 1</code> shows it SETTLED.</p>`;
  clearInterval(recvPoll);
  recvPoll = setInterval(async () => {
    let s; try { s = await api(`?view=walletinvoice&hash=${encodeURIComponent(R.paymentHash)}`); } catch { return; }
    if (s.state === "settled") { clearInterval(recvPoll); box.querySelector("[data-state]").innerHTML = `<b class="ok">Received ✓</b> ${esc(satsF(s.sats))} added to ${esc(h)}.`; setTimeout(loadWallets, 1500); }
    else if (s.state === "expired") { clearInterval(recvPoll); box.querySelector("[data-state]").textContent = "Expired unpaid. Make a new one."; }
  }, 4000);
});
async function loadDestinations() {
  let D; try { D = await api(`?view=destinations&days=${encodeURIComponent($("#destDays").value)}`); } catch (err) { $("#destList").textContent = err.message; return; }
  $("#destList").innerHTML = D.destinations.length ? `<table><thead><tr><th>Received by</th><th>Payments</th><th>Sats</th><th>From wallets</th><th>Last</th><th>Receipts</th></tr></thead><tbody>${D.destinations.map((d) =>
    `<tr><td>${esc(d.to)}${d.mpesa ? ' <span class="muted sm">M-Pesa</span>' : ""}</td><td>${num(d.payments)}</td><td>${esc(satsF(d.sats))}<span class="ksh">${esc(ksh(d.sats))}</span></td><td>${num(d.from)}</td><td>${esc(ago(d.lastAt))}</td><td>${d.receipts.map((r, i) => `<a href="${esc(r.url)}" target="_blank" rel="noopener">Receipt ${i + 1}</a>`).join(" · ")}</td></tr>`).join("")}</tbody></table>` : '<p class="muted sm">No payments out of Ye₿ente in this period.</p>';
}
$("#destDays").addEventListener("change", loadDestinations);

// A receipt from the statement, to read, print or save as PDF.
let PAYMENTS = [];
function openReceipt(i) {
  const x = PAYMENTS[i]; if (!x) return;
  $("#rcptTitle").textContent = "Receipt";
  $("#rcptNo").textContent = x.receipt ? `No. ${x.receipt}` : "Payment record";
  const via = { onchain: "Bitcoin on-chain", lightning: "Lightning" }[x.channel] || String(x.channel || "—");
  $("#rcptBody").innerHTML = [["Date", String(x.at).replace("T", " ").slice(0, 16) + " UTC"], ["For", x.what], ["Amount", satsKsh(x.sats)], ["Paid by", x.payer || "—"], ["Via", via], ["Received by", "Altradits · altradits.com"]]
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  $("#rcptResend").hidden = x.type !== "contact";
  $("#rcptResend").dataset.id = x.type === "contact" ? (x.id || "") : "";
  $("#rcpt").showModal();
}
$("#rcptClose").addEventListener("click", () => $("#rcpt").close());
$("#rcptPrint").addEventListener("click", () => window.print());
$("#rcptResend").addEventListener("click", async () => {
  const id = $("#rcptResend").dataset.id;
  if (!id) return;
  if (!confirm("Re-send this receipt email from finance with the current receipt number and link?")) return;
  try {
    await api("", { action: "contact_resend", id });
    toast("Receipt re-sent from finance.");
  } catch (err) { toast(err.message, true, 6000); }
});

// Choumi Yakunte tab: Deadman's Switch, department power buttons, AI status,
// the 5 departments, approvals waiting for Stanley, learning engine, and settling-in report.
// The server's own checklist keys (lib/deadman.js CHECKLIST_KEYS).
const DM_CHECK_LABELS = [
  ["attackStopped15m", "The attack has stopped: no new intrusion signs for 15 minutes"],
  ["solvencyConfirmed", "Node balances and Ye₿ente wallet records reconciled"],
  ["forensicBackupSaved", "Encrypted forensic backup saved"],
  ["secretsRotatedIfNeeded", "Exposed secrets rotated from a clean device (keys, macaroons, ADMIN_TOKEN)"],
  ["stanleyConfirmed", "I confirm the way in is found and closed"],
];
const FROZEN_LABELS = {
  yebenteSends: "Ye₿ente sends",
  yebenteTransfers: "Ye₿ente transfers",
  yebenteBuys: "M-Pesa buys",
  nonOwnerEmail: "Email (except to you and wallet security notices)",
  nodeTopup: "Node top-ups",
};

function usdF(n) { return `$${(Number(n) || 0).toFixed(4)}`; }

// Marketing: the X schedule. Static data files (one manifest, one file per
// month) rendered into downloadable posts. A new month needs no code change.
let MKT_POSTS = [], MKT_MONTHS = [], MKT_MONTH = "", MKT_SEL = "";
async function loadMarketing() {
  const sel = $("#mktMonth");
  try {
    MKT_MONTHS = await (await fetch("/assets/marketing/months.json", { cache: "no-store" })).json();
  } catch (err) { $("#mktPosts").innerHTML = `<p class="sm">Schedule unavailable: ${esc(err.message)}</p>`; return; }
  sel.innerHTML = MKT_MONTHS.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
  sel.value = MKT_MONTHS[MKT_MONTHS.length - 1];
  const isel = $("#mktIMonth");
  if (isel) { isel.innerHTML = sel.innerHTML; isel.value = sel.value; }
  sel.onchange = () => renderMarketing(sel.value);
  $("#mktPrev").onclick = () => stepMonth(-1);
  $("#mktNext").onclick = () => stepMonth(1);
  await renderMarketing(MKT_MONTHS[MKT_MONTHS.length - 1]);
  await loadTemplates();
  if (MKT_TPL.length) editTemplate(0, false);
  await loadIdeas();
}
function stepMonth(d) {
  const i = MKT_MONTHS.indexOf(MKT_MONTH) + d;
  if (i < 0 || i >= MKT_MONTHS.length) return;
  $("#mktMonth").value = MKT_MONTHS[i];
  renderMarketing(MKT_MONTHS[i]);
}
async function renderMarketing(month) {
  MKT_MONTH = month;
  let data;
  try {
    data = await (await fetch(`/assets/marketing/${encodeURIComponent(month)}.json`, { cache: "no-store" })).json();
  } catch (err) { $("#mktPosts").innerHTML = `<p class="sm">Schedule unavailable: ${esc(err.message)}</p>`; return; }
  MKT_POSTS = data.posts || [];
  try {
    const extra = await api(`?view=mktcustom&month=${encodeURIComponent(month)}`);
    const byDate = new Map(MKT_POSTS.map((p) => [p.date, p]));
    for (const c of extra.posts || []) byDate.set(c.date, { ...c, custom: true });
    MKT_POSTS = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  } catch { /* the schedule still shows without custom posts */ }
  if (!MKT_POSTS.some((p) => p.date === MKT_SEL)) MKT_SEL = MKT_POSTS.length ? MKT_POSTS[0].date : "";
  renderCalendar();
  renderXPost();
}
// Blank templates: branded backgrounds with no words baked in. Download one,
// add the words in the X composer or any editor, post. New files need only a
// templates.json line: the gallery picks them up with no code change.
async function loadTemplates() {
  const box = $("#mktTpl");
  let list;
  try {
    list = await (await fetch("/assets/marketing/templates.json", { cache: "no-store" })).json();
  } catch (err) { box.innerHTML = `<p class="sm">Templates unavailable: ${esc(err.message)}</p>`; return; }
  MKT_TPL = list;
  const fig = (t, i) =>
    `<figure data-mkt-edit="${i}"><span class="thumb"><img src="/${esc(t.file)}" alt="${esc(t.name)} blank template" title="Use ${esc(t.name)}" loading="lazy">`
    + `<a class="mktDl" href="/${esc(t.file)}" download="${esc(String(t.file).split("/").pop())}" aria-label="Download ${esc(t.name)}">↓</a></span>`
    + `<figcaption>${esc(t.name)}</figcaption></figure>`;
  const grid = (arr) => `<div class="mktTpl">` + arr.map(([t, i]) => fig(t, i)).join("") + `</div>`;
  const photos = [], posts = [], minimal = [];
  list.forEach((t, i) => (t.month ? posts : t.family ? minimal : photos).push([t, i]));
  const months = [...new Set(posts.map(([t]) => t.month))].sort();
  const mname = (m) => new Date(`${m}-02T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const fams = ["paper", "ink", "split", "frame"];
  const fname = (f) => f[0].toUpperCase() + f.slice(1);
  box.innerHTML = `<h4>Photo backgrounds</h4>` + grid(photos)
    + (posts.length ? `<h4>From our posts</h4>` + months.map((m) =>
      `<h5>${esc(mname(m))}</h5>` + grid(posts.filter(([t]) => t.month === m))).join("") : "")
    + (minimal.length ? `<h4>Minimal 2027</h4>` + fams.filter((f) => minimal.some(([t]) => t.family === f)).map((f) =>
      `<h5>${fname(f)}</h5>` + grid(minimal.filter(([t]) => t.family === f))).join("") : "");
}
let MKT_TPL = [];
// The studio editor: an ordered element list (words plus the logo) drawn on
// the template's clean background in the browser. Elements drag with the
// pointer, nudge with the arrow keys, resize from their corner handles,
// restyle from the floating toolbar, and edit in place on double-click. The
// layout is kept per template while the page is open, while the headline and
// smaller line carry across backgrounds. Nothing leaves the page until
// Download or Place is pressed.
const MKT_LOGO_W = 290, MKT_LOGO_RATIO = 119 / 325;
const MKT_FONTS = {
  hbrand: { f: '"Bricolage Grotesque", Figtree, sans-serif', w: 800 },
  hsoft: { f: '"Bricolage Grotesque", Figtree, sans-serif', w: 600 },
  hplain: { f: 'Figtree, sans-serif', w: 700 },
  hserif: { f: 'Georgia, "Times New Roman", serif', w: 700 },
  sbrand: { f: 'Figtree, sans-serif', w: 600 },
  ssoft: { f: '"Bricolage Grotesque", Figtree, sans-serif', w: 500 },
  sserif: { f: 'Georgia, "Times New Roman", serif', w: 400, st: 'italic ' },
  smono: { f: 'ui-monospace, Menlo, Consolas, monospace', w: 600 },
};
const MKT_COLORS = ["#0f1b2d", "#ffffff", "#ea5158", "#FFF7EC", "#000000"];
let MKT_IDC = 0;
// Head plus smaller line plus logo, as before: extra words join the list.
function mktDefaultEls() {
  return [
    { id: "logo", kind: "logo", x: 96, y: 1085, w: MKT_LOGO_W, white: false, locked: false },
    { id: "head", kind: "text", role: "head", text: "Your headline", x: 120, y: 270, w: 1680, size: 170, style: "hbrand", color: "#0f1b2d", align: "left", weight: null, italic: false, upper: false, lines: 3, moved: false, locked: false },
    { id: "sub", kind: "text", role: "sub", text: "Your smaller line", x: 120, y: 880, w: 1680, size: 76, style: "sbrand", color: "#ea5158", align: "left", weight: null, italic: false, upper: false, lines: 2, moved: false, locked: false },
  ];
}
let MKT_ELS = mktDefaultEls();
let MKT_EDIT = { file: "", bg: "", name: "", img: null, logoImg: null, logoWhite: null, sel: null, caret: null, caretOn: true, ideaId: null };
let MKT_HIT = [];
let MKT_HANDLES = [];
const MKT_LAYOUTS = {};
function mktEl(id) { return MKT_ELS.find((e) => e.id === id); }
function mktRoleEl(role) { return MKT_ELS.find((e) => e.role === role); }
// Undo history: element snapshots, bounded at 50 steps.
let MKT_UNDO = [], MKT_REDO = [];
function mktSnap() { return JSON.stringify(MKT_ELS); }
function mktPush() { MKT_UNDO.push(mktSnap()); if (MKT_UNDO.length > 50) MKT_UNDO.shift(); MKT_REDO = []; }
function mktUndo() {
  if (!MKT_UNDO.length) return;
  MKT_REDO.push(mktSnap());
  MKT_ELS = JSON.parse(MKT_UNDO.pop());
  if (!mktEl(MKT_EDIT.sel)) MKT_EDIT.sel = null;
  mktSyncSelText(); drawCustom(); mktSyncTools();
}
function mktRedo() {
  if (!MKT_REDO.length) return;
  MKT_UNDO.push(mktSnap());
  MKT_ELS = JSON.parse(MKT_REDO.pop());
  if (!mktEl(MKT_EDIT.sel)) MKT_EDIT.sel = null;
  mktSyncSelText(); drawCustom(); mktSyncTools();
}
function loadImg(src) {
  return new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
}
function editTemplate(i, scroll = true) {
  const t = MKT_TPL[i];
  if (!t) return;
  mktInlineCommit();
  if (MKT_EDIT.file) MKT_LAYOUTS[MKT_EDIT.file] = mktSnap();
  const keepHead = mktRoleEl("head")?.text || "", keepSub = mktRoleEl("sub")?.text || "";
  const keepCaret = MKT_EDIT.caret, keepIdea = MKT_EDIT.ideaId;
  MKT_EDIT = { file: t.file, bg: t.bg, name: t.name, img: null, logoImg: null, logoWhite: null, sel: null, caret: keepCaret, caretOn: true, ideaId: keepIdea };
  MKT_ELS = MKT_LAYOUTS[t.file] ? JSON.parse(MKT_LAYOUTS[t.file]) : mktDefaultEls();
  const head = mktRoleEl("head"), sub = mktRoleEl("sub");
  if (head) head.text = keepHead;
  if (sub) sub.text = keepSub;
  const lbl = $("#mktEditName");
  if (lbl) lbl.textContent = t.name;
  if ($("#mktLight")) $("#mktLight").checked = t.light === true;
  if ($("#mktLogoWhite")) $("#mktLogoWhite").checked = t.ink === "white";
  if (head) head.color = t.light === true ? "#ffffff" : "#0f1b2d";
  for (const l of MKT_ELS.filter((e) => e.kind === "logo")) l.white = t.ink === "white";
  MKT_UNDO = []; MKT_REDO = [];
  mktSyncSelText();
  drawCustom().then(() => { mktSyncTools(); if (scroll) $("#hMktEdit")?.scrollIntoView({ behavior: "smooth", block: "start" }); });
}
function paintLine(ctx, line, x, y, halo) {
  if (halo) { ctx.save(); ctx.lineWidth = 10; ctx.strokeStyle = "rgba(15,27,45,.55)"; ctx.strokeText(line, x, y); ctx.restore(); }
  ctx.fillText(line, x, y);
}
function wrapPaint(ctx, text, x, y, maxW, lh, maxLines, halo, align = "left") {
  const words = String(text).split(/\s+/).filter(Boolean);
  let line = "", yy = y, n = 0, w = 0, wi = 0;
  const lines = [];
  const paint = (s, py, w0, w1) => {
    const ax = align === "center" ? x + maxW / 2 : align === "right" ? x + maxW : x;
    const prev = ctx.textAlign;
    ctx.textAlign = align;
    paintLine(ctx, s, ax, py, halo);
    ctx.textAlign = prev;
    const lw = ctx.measureText(s).width;
    const lx = align === "center" ? ax - lw / 2 : align === "right" ? ax - lw : ax;
    w = Math.max(w, lw); lines.push({ x: lx, y: py, w: lw, t: s, w0, w1 });
  };
  for (let k = 0; k < words.length; k++) {
    const wd = words[k];
    if (n >= maxLines) break;
    const t = line ? line + " " + wd : wd;
    if (ctx.measureText(t).width > maxW && line) { paint(line, yy, wi, k); line = wd; wi = k; yy += lh; n++; }
    else line = t;
  }
  if (line && n < maxLines) { paint(line, yy, wi, words.length); yy += lh; }
  return { y: yy, w, lines };
}
// An element's effective font: its style, with the toolbar's bold and italic
// winning over the style's own weight and slant.
function mktSpec(el) {
  const s = MKT_FONTS[el.style] || MKT_FONTS.hbrand;
  return { st: el.italic ? "italic " : (s.st || ""), w: el.weight || s.w, f: s.f };
}
// Where the text box's cursor sits on the picture: the painted word holding
// the caret, measured with the block's own font. Past the end clamps to it.
function caretXY(ctx, hit, raw, index) {
  const words = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(raw))) words.push({ s: m.index, e: m.index + m[0].length, t: m[0] });
  let k = words.length, j = 0;
  for (let i = 0; i < words.length; i++) {
    if (index <= words[i].e) { k = i; j = Math.max(0, Math.min(index - words[i].s, words[i].e - words[i].s)); break; }
  }
  const lines = hit.lines || [];
  let line = lines[lines.length - 1], prefix = line ? line.t : "";
  for (const ln of lines) {
    if (k >= ln.w0 && k < ln.w1) {
      line = ln;
      prefix = words.slice(ln.w0, k).map((x) => x.t).join(" ") + (k > ln.w0 ? " " : "") + (words[k] ? words[k].t.slice(0, j) : "");
      break;
    }
  }
  ctx.font = hit.font;
  return { x: line.x + ctx.measureText(prefix).width, y: line.y };
}
function fitFont(ctx, text, maxW, start, min, spec) {
  let size = start;
  ctx.font = `${spec.st || ""}${spec.w} ${size}px ${spec.f}`;
  while (size > min && String(text).split(/\s+/).some((wd) => ctx.measureText(wd).width > maxW)) {
    size -= 10;
    ctx.font = `${spec.st || ""}${spec.w} ${size}px ${spec.f}`;
  }
  return size;
}
async function drawCustom(outline = true) {
  const cv = $("#mktCanvas");
  if (!cv) return; // older cached page without the editor panel
  const ctx = cv.getContext("2d");
  if (!MKT_EDIT.img) {
    try { MKT_EDIT.img = await loadImg("/" + MKT_EDIT.bg); }
    catch { toast("Template picture unavailable. Reload and try again.", true); return; }
  }
  ctx.drawImage(MKT_EDIT.img, 0, 0, 1920, 1280);
  try { await Promise.all([document.fonts.load('800 170px "Bricolage Grotesque"'), document.fonts.load('600 76px Figtree'), document.fonts.load('700 76px Figtree')]); } catch { /* system fonts stand in */ }
  ctx.textBaseline = "top";
  MKT_HIT = [];
  MKT_HANDLES = [];
  let headBottom = null, headLeft = 120;
  for (const el of MKT_ELS) {
    if (el.kind === "logo") {
      const h = Math.round(el.w * MKT_LOGO_RATIO);
      let ok = false;
      try {
        if (!MKT_EDIT.logoImg || MKT_EDIT.logoWhite !== el.white) {
          MKT_EDIT.logoImg = await loadImg(el.white ? "/assets/logo-white.png" : "/assets/logo.png");
          MKT_EDIT.logoWhite = el.white;
        }
        ctx.drawImage(MKT_EDIT.logoImg, el.x, el.y, el.w, h);
        ok = true;
      } catch { /* the wordmark below stands in */ }
      if (!ok) {
        ctx.font = '800 64px "Bricolage Grotesque", Figtree, sans-serif';
        ctx.fillStyle = el.white ? "#ffffff" : "#0f1b2d";
        ctx.fillText("Altradits", el.x, el.y);
      }
      MKT_HIT.push({ id: el.id, x: el.x, y: el.y, w: el.w, h });
      continue;
    }
    const show = el.upper ? el.text.toUpperCase() : el.text;
    if (!show) continue;
    if (el.role === "sub" && !el.moved && headBottom !== null) { el.x = headLeft; el.y = headBottom + 36; }
    const spec = mktSpec(el);
    const size = fitFont(ctx, show, el.w, el.size, 24, spec);
    ctx.font = `${spec.st || ""}${spec.w} ${size}px ${spec.f}`;
    ctx.fillStyle = el.color;
    const lh = Math.round(size * 1.12);
    // The words under the inline editor are skipped: the box shows them.
    const r = el.id === MKT_INEDIT ? { y: el.y, w: 0, lines: [] }
      : wrapPaint(ctx, show, el.x, el.y, el.w, lh, el.lines, el.color === "#ffffff", el.align);
    if (el.role === "head") { headBottom = r.y; headLeft = el.x; }
    MKT_HIT.push({ id: el.id, x: el.x, y: el.y, w: Math.max(r.w, 40), h: Math.max(r.y - el.y, 40), lh, lines: r.lines, font: ctx.font, size });
  }
  if (outline && MKT_EDIT.sel && !MKT_INEDIT) {
    const h = MKT_HIT.find((b) => b.id === MKT_EDIT.sel);
    if (h) {
      ctx.save();
      ctx.setLineDash([16, 12]);
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#0f1b2d";
      ctx.strokeRect(h.x - 8, h.y - 8, h.w + 16, h.h + 16);
      ctx.lineDashOffset = 16;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeRect(h.x - 8, h.y - 8, h.w + 16, h.h + 16);
      ctx.restore();
      const s = 26;
      ctx.save();
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#0f1b2d";
      ctx.lineWidth = 4;
      MKT_HANDLES = [
        [h.x - 8 - s / 2, h.y - 8 - s / 2],
        [h.x + h.w + 8 - s / 2, h.y - 8 - s / 2],
        [h.x - 8 - s / 2, h.y + h.h + 8 - s / 2],
        [h.x + h.w + 8 - s / 2, h.y + h.h + 8 - s / 2],
      ].map(([x, y]) => {
        ctx.beginPath();
        ctx.rect(x, y, s, s);
        ctx.fill();
        ctx.stroke();
        return { id: h.id, x, y, w: s, h: s };
      });
      ctx.restore();
    }
  }
  if (outline && MKT_EDIT.caret && MKT_EDIT.caretOn && !MKT_INEDIT) {
    const h = MKT_HIT.find((b) => b.id === MKT_EDIT.caret);
    const box = $("#mktSelText");
    const el = mktEl(MKT_EDIT.caret);
    if (h && box && el && el.kind === "text" && h.lines?.length) {
      const raw = el.upper ? el.text.toUpperCase() : el.text;
      const at = box.selectionDirection === "backward" ? box.selectionStart : box.selectionEnd;
      const c = caretXY(ctx, h, raw, at ?? raw.length);
      ctx.save();
      ctx.fillStyle = el.color;
      ctx.fillRect(c.x, c.y, 7, h.lh);
      ctx.restore();
    }
  }
  if (outline && MKT_DRAG && MKT_DRAG.mode === "move" && $("#mktSnap")?.checked !== false) {
    ctx.save();
    ctx.setLineDash([12, 10]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(15,27,45,.45)";
    ctx.strokeRect(96, 96, 1920 - 192, 1280 - 192);
    ctx.setLineDash([]);
    ctx.strokeStyle = MKT_DRAG.snapX ? "#ea5158" : "rgba(15,27,45,.3)";
    ctx.beginPath(); ctx.moveTo(960, 0); ctx.lineTo(960, 1280); ctx.stroke();
    ctx.strokeStyle = MKT_DRAG.snapY ? "#ea5158" : "rgba(15,27,45,.3)";
    ctx.beginPath(); ctx.moveTo(0, 640); ctx.lineTo(1920, 640); ctx.stroke();
    ctx.restore();
  }
  if (outline) mktPositionActions();
}
let MKT_DRAG = null;
function mktPos(e) {
  const r = $("#mktCanvas").getBoundingClientRect();
  return { x: (e.clientX - r.left) * 1920 / r.width, y: (e.clientY - r.top) * 1280 / r.height };
}
function mktHit(p) {
  return [...MKT_HIT].reverse().find((h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) || null;
}
function mktHandleHit(p) {
  return MKT_HANDLES.find((h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) || null;
}
function mktPlaceOf(id) {
  return mktEl(id);
}
$("#mktCanvas")?.addEventListener("pointerdown", (e) => {
  if (MKT_INEDIT) { mktInlineCommit(); return; } // click-away commits first
  const p = mktPos(e);
  const hd = mktHandleHit(p);
  const h = hd ? MKT_HIT.find((b) => b.id === hd.id) : mktHit(p);
  MKT_EDIT.sel = h ? h.id : null;
  const el = h ? mktEl(h.id) : null;
  if (h && el && !el.locked) {
    const o = mktPlaceOf(h.id);
    MKT_DRAG = hd
      ? { mode: "resize", id: h.id, startX: p.x, size0: el.size || el.w, w0: el.w, before: mktSnap(), moved: false }
      : { mode: "move", w: h.w, h: h.h, dx: p.x - o.x, dy: p.y - o.y, before: mktSnap(), moved: false, snapX: false, snapY: false };
    e.target.setPointerCapture?.(e.pointerId);
  } else {
    MKT_DRAG = null;
  }
  drawCustom();
  mktSyncTools();
});
$("#mktCanvas")?.addEventListener("pointermove", (e) => {
  const cv = $("#mktCanvas"), p = mktPos(e);
  if (!MKT_DRAG || !MKT_EDIT.sel) {
    if (mktHandleHit(p)) { cv.style.cursor = "nwse-resize"; return; }
    const h = mktHit(p);
    cv.style.cursor = !h ? "default" : mktEl(h.id)?.kind === "logo" ? "grab" : "text";
    return;
  }
  const el = mktEl(MKT_EDIT.sel);
  if (!el) { MKT_DRAG = null; return; }
  if (MKT_DRAG.mode === "resize") {
    const dx = p.x - MKT_DRAG.startX;
    if (el.kind === "logo") el.w = Math.min(900, Math.max(60, Math.round(MKT_DRAG.w0 + dx)));
    else el.size = Math.min(260, Math.max(24, Math.round(MKT_DRAG.size0 + dx / 6)));
    MKT_DRAG.moved = true;
    drawCustom();
    mktSyncTools();
    return;
  }
  const o = mktPlaceOf(el.id);
  let nx = Math.round(Math.min(Math.max(p.x - MKT_DRAG.dx, 0), 1920 - MKT_DRAG.w));
  let ny = Math.round(Math.min(Math.max(p.y - MKT_DRAG.dy, 0), 1280 - MKT_DRAG.h));
  MKT_DRAG.snapX = MKT_DRAG.snapY = false;
  if ($("#mktSnap")?.checked !== false) {
    if (Math.abs(nx + MKT_DRAG.w / 2 - 960) < 12) { nx = Math.round(960 - MKT_DRAG.w / 2); MKT_DRAG.snapX = true; }
    if (Math.abs(ny + MKT_DRAG.h / 2 - 640) < 12) { ny = Math.round(640 - MKT_DRAG.h / 2); MKT_DRAG.snapY = true; }
    if (Math.abs(nx - 96) < 12) nx = 96;
    else if (Math.abs(nx + MKT_DRAG.w - 1824) < 12) nx = 1824 - MKT_DRAG.w;
    if (Math.abs(ny - 96) < 12) ny = 96;
    else if (Math.abs(ny + MKT_DRAG.h - 1184) < 12) ny = 1184 - MKT_DRAG.h;
  }
  o.x = nx; o.y = ny;
  if (el.kind === "text") el.moved = true;
  MKT_DRAG.moved = true;
  cv.style.cursor = "grabbing";
  drawCustom();
});
function mktEndDrag(commit) {
  if (MKT_DRAG?.moved && MKT_DRAG.before) {
    if (commit) { MKT_UNDO.push(MKT_DRAG.before); if (MKT_UNDO.length > 50) MKT_UNDO.shift(); MKT_REDO = []; }
    else MKT_ELS = JSON.parse(MKT_DRAG.before);
  }
  MKT_DRAG = null;
  const cv = $("#mktCanvas");
  if (cv) cv.style.cursor = "default";
  drawCustom();
  mktSyncTools();
}
$("#mktCanvas")?.addEventListener("pointerup", () => mktEndDrag(true));
$("#mktCanvas")?.addEventListener("pointercancel", () => mktEndDrag(false));
$("#mktCanvas")?.addEventListener("keydown", (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) mktRedo(); else mktUndo(); return; }
  if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); mktDuplicate(); return; }
  if ((e.key === "Delete" || e.key === "Backspace") && MKT_EDIT.sel) { e.preventDefault(); mktDelete(); return; }
  if (!MKT_EDIT.sel) return;
  const step = e.shiftKey ? 20 : 4;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (!d) return;
  e.preventDefault();
  const el = mktEl(MKT_EDIT.sel);
  if (!el || el.locked) return;
  const h = MKT_HIT.find((b) => b.id === MKT_EDIT.sel), o = mktPlaceOf(MKT_EDIT.sel);
  const w = h ? h.w : 200, hh = h ? h.h : 100;
  mktPush();
  o.x = Math.round(Math.min(Math.max(o.x + d[0], 0), 1920 - w));
  o.y = Math.round(Math.min(Math.max(o.y + d[1], 0), 1280 - hh));
  if (el.kind === "text") el.moved = true;
  drawCustom();
});
$("#mktCanvas")?.addEventListener("dblclick", (e) => {
  if (MKT_INEDIT) return;
  const h = mktHit(mktPos(e));
  const el = h && mktEl(h.id);
  if (!el || el.kind !== "text" || el.locked) return;
  mktInlineOpen(el, h);
});
// In-place words: a transparent box over the element, matching its font and
// size. Escape or click-away commits.
let MKT_INEDIT = null;
let MKT_INSIZE = 0;
function mktInlineOpen(el, hit) {
  const cv = $("#mktCanvas"), ta = $("#mktInline");
  if (!cv || !ta) return;
  const r = cv.getBoundingClientRect();
  const sx = r.width / 1920, sy = r.height / 1280;
  const spec = mktSpec(el);
  MKT_INEDIT = el.id;
  MKT_INSIZE = hit.size || el.size;
  ta.hidden = false;
  ta.value = el.text;
  ta.style.left = (cv.offsetLeft + hit.x * sx) + "px";
  ta.style.top = (cv.offsetTop + hit.y * sy) + "px";
  ta.style.font = `${spec.st || ""}${spec.w} ${Math.max(8, MKT_INSIZE * sx)}px ${spec.f}`;
  ta.style.lineHeight = (hit.lh * sy) + "px";
  ta.style.color = el.color;
  ta.style.textAlign = el.align;
  ta.style.textTransform = el.upper ? "uppercase" : "none";
  mktInlineFit();
  $("#mktActions").hidden = true;
  ta.focus();
  ta.select();
  drawCustom();
}
// The edit box fits its words: width from the measured lines, then height
// from the wrapped content, both clamped to the canvas.
function mktInlineFit() {
  const cv = $("#mktCanvas"), ta = $("#mktInline");
  const el = mktEl(MKT_INEDIT);
  if (!cv || !ta || !el) return;
  const r = cv.getBoundingClientRect();
  const sx = r.width / 1920;
  const spec = mktSpec(el);
  const ctx = cv.getContext("2d");
  ctx.font = `${spec.st || ""}${spec.w} ${MKT_INSIZE}px ${spec.f}`;
  const display = el.upper ? ta.value.toUpperCase() : ta.value;
  const longest = display.split("\n").reduce((m, ln) => Math.max(m, ctx.measureText(ln || " ").width), 0);
  const left = parseFloat(ta.style.left) || 0, top = parseFloat(ta.style.top) || 0;
  const maxW = Math.max(60, cv.offsetLeft + r.width - left - 4);
  const maxH = Math.max(30, cv.offsetTop + r.height - top - 4);
  ta.style.width = Math.min(maxW, Math.max(60, longest * sx + 24)) + "px";
  ta.style.height = "auto";
  ta.style.height = Math.min(maxH, Math.max(30, ta.scrollHeight + 8)) + "px";
  const box = $("#mktSelText");
  if (box && box.value !== ta.value) box.value = ta.value;
}
function mktInlineCommit() {
  const ta = $("#mktInline");
  if (!MKT_INEDIT || !ta) return;
  const el = mktEl(MKT_INEDIT);
  MKT_INEDIT = null;
  ta.hidden = true;
  if (el && ta.value !== el.text) { mktPush(); el.text = ta.value; mktSyncSelText(); }
  drawCustom();
  mktSyncTools();
  $("#mktCanvas")?.focus({ preventScroll: true });
}
function mktAddText(kind) {
  mktPush();
  const n = MKT_ELS.filter((e) => e.kind === "text").length;
  const presets = {
    heading: { text: "Heading", size: 170, w: 1680, style: "hbrand", color: "#0f1b2d", lines: 3 },
    subheading: { text: "Subheading", size: 110, w: 1400, style: "ssoft", color: "#0f1b2d", lines: 2 },
    body: { text: "Body text", size: 64, w: 1100, style: "ssoft", color: "#0f1b2d", lines: 4 },
  };
  const p = presets[kind] || presets.body;
  const t = MKT_TPL.find((x) => x.file === MKT_EDIT.file);
  const ink = t && (t.light || t.ink === "white") ? "#ffffff" : "#0f1b2d";
  const lowest = MKT_HIT.filter((h) => mktEl(h.id)?.kind === "text").reduce((m, h) => Math.max(m, h.y + h.h), 0);
  const x = Math.max(0, Math.min(1920 - p.w, 200 + (n % 4) * 60));
  const y = Math.max(0, Math.min(1280 - 160, lowest + 60));
  const el = { id: `t${++MKT_IDC}`, kind: "text", role: null, x, y, align: "left", weight: null, italic: false, upper: false, moved: true, locked: false, ...p, color: ink };
  MKT_ELS.push(el);
  MKT_EDIT.sel = el.id;
  drawCustom();
  mktSyncTools();
  $("#mktCanvas")?.focus({ preventScroll: true });
  return el;
}
function mktDuplicate() {
  const el = mktEl(MKT_EDIT.sel);
  if (!el) { toast("Select something on the picture first."); return; }
  mktPush();
  const c = JSON.parse(JSON.stringify(el));
  c.id = `${el.kind === "logo" ? "logo" : "t"}${++MKT_IDC}`;
  c.role = null;
  c.x = Math.min(1920 - 40, c.x + 60);
  c.y = Math.min(1280 - 40, c.y + 60);
  c.locked = false;
  c.moved = true;
  MKT_ELS.push(c);
  MKT_EDIT.sel = c.id;
  drawCustom();
  mktSyncTools();
}
function mktDelete() {
  const el = mktEl(MKT_EDIT.sel);
  if (!el) return;
  if (el.locked) { toast("Unlock it first."); return; }
  mktPush();
  MKT_ELS = MKT_ELS.filter((e) => e.id !== el.id);
  MKT_EDIT.sel = null;
  mktSyncSelText();
  drawCustom();
  mktSyncTools();
}
// The side panel mirrors the selected words, whichever way they were
// written. A box being typed in is left alone.
function mktSyncSelText() {
  const box = $("#mktSelText");
  if (!box) return;
  const el = mktEl(MKT_EDIT.sel);
  box.disabled = !(el && el.kind === "text");
  if (el?.kind === "text") {
    if (document.activeElement !== box && box.value !== el.text) box.value = el.text;
  } else {
    box.value = "";
  }
}
function mktSyncTools() {
  const el = mktEl(MKT_EDIT.sel);
  const tools = $("#mktTools"), tt = $("#mktToolsText"), tl = $("#mktToolsLogo"), hint = $("#mktToolsHint");
  // The bar keeps its space so the canvas never jumps; empty, it idles.
  if (tools) {
    tools.hidden = false;
    tools.querySelectorAll("button, input, select").forEach((c) => { c.disabled = !el; });
  }
  if (hint) hint.hidden = !!el;
  if (tt) tt.hidden = !(el && el.kind === "text");
  if (tl) tl.hidden = !(el && el.kind === "logo");
  if (el?.kind === "text") {
    const tv = $("#mktTStyle");
    if (tv) tv.value = el.style;
    const ts = $("#mktTSize");
    if (ts && document.activeElement !== ts) ts.value = el.size;
    for (const id of ["mktTSw", "mktBrandSw"]) {
      document.querySelectorAll(`#${id} [data-mkt-color]`).forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.mktColor === el.color)));
    }
    $("#mktTBold")?.setAttribute("aria-pressed", String(el.weight === 800));
    $("#mktTItalic")?.setAttribute("aria-pressed", String(el.italic));
    $("#mktTAl")?.setAttribute("aria-pressed", String(el.align === "left"));
    $("#mktTAc")?.setAttribute("aria-pressed", String(el.align === "center"));
    $("#mktTAr")?.setAttribute("aria-pressed", String(el.align === "right"));
    $("#mktTCase")?.setAttribute("aria-pressed", String(el.upper));
  }
  if (el?.kind === "logo") {
    $("#mktLBlue")?.setAttribute("aria-pressed", String(!el.white));
    $("#mktLWhite")?.setAttribute("aria-pressed", String(el.white));
    const ls = $("#mktLSize");
    if (ls && document.activeElement !== ls) ls.value = el.w;
  }
  const addLogo = $("#mktAddLogo");
  if (addLogo) addLogo.hidden = MKT_ELS.some((e) => e.kind === "logo");
  mktSyncSelText();
  mktPositionActions();
}
function mktPositionActions() {
  const bar = $("#mktActions");
  const el = mktEl(MKT_EDIT.sel);
  const h = el && MKT_HIT.find((b) => b.id === el.id);
  if (!bar || !h || MKT_INEDIT) { if (bar) bar.hidden = true; return; }
  const cv = $("#mktCanvas");
  const r = cv.getBoundingClientRect();
  const sx = r.width / 1920, sy = r.height / 1280;
  bar.hidden = false;
  const lock = $("#mktLock");
  if (lock) { lock.setAttribute("aria-pressed", String(el.locked)); lock.textContent = el.locked ? "Unlock" : "Lock"; }
  const bw = bar.offsetWidth / sx, bh = bar.offsetHeight / sy;
  let top = h.y - bh - 8 / sy, left = h.x;
  // Below the selection when above would cover words or leave the canvas.
  const covers = (t) => t < 0 || MKT_HIT.some((o) => o.id !== el.id && left < o.x + o.w && left + bw > o.x && t < o.y + o.h && t + bh > o.y);
  if (covers(top)) top = h.y + h.h + 8 / sy;
  left = Math.max(0, Math.min(1920 - bw, left));
  top = Math.max(0, Math.min(1280 - bh, top));
  bar.style.left = (cv.offsetLeft + left * sx) + "px";
  bar.style.top = (cv.offsetTop + top * sy) + "px";
}
let mktCaretTimer = null;
function mktCaret(on) {
  MKT_EDIT.caret = on;
  MKT_EDIT.caretOn = true;
  if (mktCaretTimer) { clearInterval(mktCaretTimer); mktCaretTimer = null; }
  let still = false;
  try { still = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* blink */ }
  if (on && !still) mktCaretTimer = setInterval(() => { MKT_EDIT.caretOn = !MKT_EDIT.caretOn; drawCustom(); }, 530);
  drawCustom();
}
$("#mktSelText")?.addEventListener("focus", () => {
  const el = mktEl(MKT_EDIT.sel);
  mktCaret(el?.kind === "text" ? el.id : null);
});
$("#mktSelText")?.addEventListener("blur", () => mktCaret(null));
// Content types colour the calendar tiles. Fixed list: a month file may only
// use these, and posts without one get the neutral tile with a "Post" label.
const MKT_TYPES = {
  "Lesson": "mkt-t-lesson",
  "Ye₿ente": "mkt-t-yebente",
  "Myth vs fact": "mkt-t-myth",
  "Story": "mkt-t-story",
  "Tip": "mkt-t-tip",
  "Question": "mkt-t-question",
};
const MKT_MONTH_NAME = (ym) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const MKT_DAY_NAME = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
function renderCalendar() {
  const [y, m] = MKT_MONTH.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDate = new Map(MKT_POSTS.map((p) => [p.date, p]));
  const custom = MKT_POSTS.filter((p) => p.custom).length;
  let cells = "";
  for (let i = 0; i < first; i++) cells += "<td></td>";
  for (let d = 1; d <= days; d++) {
    const iso = `${MKT_MONTH}-${String(d).padStart(2, "0")}`;
    const p = byDate.get(iso);
    if (p) {
      const typed = MKT_TYPES[p.type] ? p.type : "Post";
      const cls = MKT_TYPES[p.type] || "mkt-t-none";
      const src = p.imageData || `/${p.image}`;
      cells += `<td><button type="button" class="mktTile ${esc(cls)}${iso === MKT_SEL ? " mktSel" : ""}" data-mkt-day="${esc(iso)}"`
        + ` aria-label="${esc(MKT_DAY_NAME(iso))}: ${esc(typed)}${p.custom ? ", custom" : ""}">`
        + `<span class="d">${d}</span><img src="${esc(src)}" alt="" loading="lazy">`
        + `<span class="lb">${esc(typed)}</span>${p.custom ? `<span class="cu">Custom</span>` : ""}</button></td>`;
    } else {
      cells += `<td><button type="button" class="mktEmptyDay" data-mkt-new="${esc(iso)}" aria-label="Design a post for ${esc(MKT_DAY_NAME(iso))}">`
        + `<span class="d">${d}</span><span class="plus" aria-hidden="true">+</span></button></td>`;
    }
    if ((first + d) % 7 === 0) cells += "</tr><tr>";
  }
  const legend = `<ul class="mktLegend" aria-label="Content types">` + Object.keys(MKT_TYPES).map((t) =>
    `<li><span class="sw ${MKT_TYPES[t]}" aria-hidden="true"></span>${esc(t)}</li>`).join("") + `</ul>`;
  $("#mktCal").innerHTML = `<table class="mktCal"><caption><span class="mktMonthName">${esc(MKT_MONTH_NAME(MKT_MONTH))}</span> `
    + `<span class="sm">${MKT_POSTS.length} post${MKT_POSTS.length === 1 ? "" : "s"} · ${custom} custom</span></caption>`
    + `<thead><tr><th scope="col">Su</th><th scope="col">Mo</th><th scope="col">Tu</th><th scope="col">We</th><th scope="col">Th</th><th scope="col">Fr</th><th scope="col">Sa</th></tr></thead>`
    + `<tbody><tr>${cells}</tr></tbody></table>` + legend;
}
function renderXPost() {
  const box = $("#mktPosts");
  const i = MKT_POSTS.findIndex((p) => p.date === MKT_SEL);
  if (i < 0) { box.innerHTML = `<p class="sm muted">Pick a day with a tile on the calendar to preview its post.</p>`; return; }
  const p = MKT_POSTS[i];
  const src = p.imageData || `/${p.image}`;
  const base = p.imageData ? `custom-${p.date}` : String(p.image).split("/").pop().replace(/\.jpg$/, "");
  const media = p.video
    ? `<video src="/${esc(p.video)}" poster="/${esc(p.image)}" controls muted loop playsinline preload="metadata"></video>`
    : `<img src="${esc(src)}" alt="${esc(p.alt)}" loading="lazy">`;
  const dl = p.video
    ? `<a class="btn" href="/${esc(p.video)}" download="${esc(base)}.mp4">Download video</a>`
    : `<a class="btn" href="${esc(src)}" download="${esc(base)}.jpg">Download image</a>`;
  const custom = p.custom ? ` <span class="muted">· Custom</span>` : ``;
  box.innerHTML = `<div class="xpost"><div class="who"><span class="ava">A</span><div><b>Altradits</b> <span class="muted">@altradits · ${esc(p.date)}</span>${custom}</div></div>`
    + `<p class="cap">${esc(p.caption)}</p>`
    + media
    + `<p class="acts">Reply · Repost · Like &nbsp;·&nbsp; ${p.caption.length} / 280 characters</p>`
    + `<div class="row">${dl}`
    + `<button type="button" class="btn" data-mkt-copy="${i}">Copy caption</button>`
    + `<button type="button" class="btn" data-mkt-txt="${i}">Download caption</button></div></div>`;
}
$("#mktCal").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mkt-day]");
  if (b) {
    MKT_SEL = b.dataset.mktDay;
    renderCalendar();
    renderXPost();
    return;
  }
  // An empty day's plus: pre-fill Place with that day and open the editor.
  const n = e.target.closest("[data-mkt-new]");
  if (!n) return;
  const iso = n.dataset.mktNew;
  if ($("#mktIMonth")) $("#mktIMonth").value = iso.slice(0, 7);
  if ($("#mktIDay")) $("#mktIDay").value = String(Number(iso.slice(8)));
  $("#mkt-edit")?.scrollIntoView();
  toast(`Day pre-filled: ${iso}. Design the picture, then press Place.`);
});
$("#mktCal").addEventListener("keydown", (e) => {
  const btn = e.target.closest("[data-mkt-day],[data-mkt-new]");
  if (!btn) return;
  const all = [...$("#mktCal").querySelectorAll("[data-mkt-day],[data-mkt-new]")];
  const i = all.indexOf(btn);
  let j = null;
  if (e.key === "ArrowRight") j = i + 1;
  else if (e.key === "ArrowLeft") j = i - 1;
  else if (e.key === "ArrowDown") j = i + 7;
  else if (e.key === "ArrowUp") j = i - 7;
  else if (e.key === "Home") j = 0;
  else if (e.key === "End") j = all.length - 1;
  else return;
  e.preventDefault();
  if (j >= 0 && j < all.length) all[j].focus();
});
$("#mktTpl").addEventListener("click", (e) => {
  if (e.target.closest("a")) return; // downloads stay downloads
  const b = e.target.closest("[data-mkt-edit]");
  if (!b) return;
  editTemplate(Number(b.dataset.mktEdit));
});
// Side-panel fallback box: typing writes straight into the selected words.
let MKT_TYPE_BEFORE = null;
$("#mktSelText")?.addEventListener("focus", () => { MKT_TYPE_BEFORE = mktSnap(); });
$("#mktSelText")?.addEventListener("input", (e) => {
  const el = mktEl(MKT_EDIT.sel);
  if (el?.kind === "text" && !el.locked) { el.text = e.target.value; drawCustom(); }
});
$("#mktSelText")?.addEventListener("blur", () => {
  if (MKT_TYPE_BEFORE !== null && MKT_TYPE_BEFORE !== mktSnap()) {
    MKT_UNDO.push(MKT_TYPE_BEFORE);
    if (MKT_UNDO.length > 50) MKT_UNDO.shift();
    MKT_REDO = [];
  }
  MKT_TYPE_BEFORE = null;
});
for (const ev of ["keyup", "click", "select"]) $("#mktSelText")?.addEventListener(ev, () => drawCustom());
$("#mktLight")?.addEventListener("change", (e) => {
  const head = mktRoleEl("head");
  if (!head) return;
  mktPush();
  head.color = e.target.checked ? "#ffffff" : "#0f1b2d";
  drawCustom(); mktSyncTools();
});
$("#mktLogoWhite")?.addEventListener("change", (e) => {
  const logos = MKT_ELS.filter((el) => el.kind === "logo");
  if (!logos.length) return;
  mktPush();
  for (const l of logos) l.white = e.target.checked;
  drawCustom(); mktSyncTools();
});
$("#mktReset")?.addEventListener("click", () => {
  mktInlineCommit();
  mktPush();
  if (MKT_EDIT.file) delete MKT_LAYOUTS[MKT_EDIT.file];
  const texts = { head: mktRoleEl("head")?.text || "", sub: mktRoleEl("sub")?.text || "" };
  MKT_ELS = mktDefaultEls();
  mktRoleEl("head").text = texts.head;
  mktRoleEl("sub").text = texts.sub;
  mktRoleEl("head").color = $("#mktLight")?.checked ? "#ffffff" : "#0f1b2d";
  mktEl("logo").white = $("#mktLogoWhite")?.checked === true;
  MKT_EDIT.sel = null;
  mktSyncSelText();
  drawCustom();
  mktSyncTools();
});
// The icon rail switches side panels; the zoom group scales the canvas.
document.querySelector(".mktRail")?.addEventListener("click", (e) => {
  const b = e.target.closest("[data-mkt-panel]");
  if (!b) return;
  document.querySelectorAll("[data-mkt-panel]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  document.querySelectorAll("[data-mkt-pane]").forEach((p) => { p.hidden = p.dataset.mktPane !== b.dataset.mktPanel; });
});
const MKT_ZOOM = { fit: "100%", 50: "960px", 75: "1440px", 100: "1920px" };
document.querySelector(".mktZoom")?.addEventListener("click", (e) => {
  const b = e.target.closest("[data-mkt-zoom]");
  if (!b || !MKT_ZOOM[b.dataset.mktZoom]) return;
  mktInlineCommit();
  document.querySelectorAll("[data-mkt-zoom]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  $("#mktCanvas").style.width = MKT_ZOOM[b.dataset.mktZoom];
  mktPositionActions();
});
$("#mktAddHead")?.addEventListener("click", () => mktAddText("heading"));
$("#mktAddSub")?.addEventListener("click", () => mktAddText("subheading"));
$("#mktAddBody")?.addEventListener("click", () => mktAddText("body"));
$("#mktAddLogo")?.addEventListener("click", () => {
  mktPush();
  const el = { id: MKT_ELS.some((e) => e.id === "logo") ? `logo${++MKT_IDC}` : "logo", kind: "logo", x: 96, y: 1085, w: MKT_LOGO_W, white: $("#mktLogoWhite")?.checked === true, locked: false };
  MKT_ELS.unshift(el);
  MKT_EDIT.sel = el.id;
  drawCustom();
  mktSyncTools();
});
$("#mktDup")?.addEventListener("click", mktDuplicate);
$("#mktDel")?.addEventListener("click", mktDelete);
$("#mktLock")?.addEventListener("click", () => {
  const el = mktEl(MKT_EDIT.sel);
  if (!el) return;
  mktPush();
  el.locked = !el.locked;
  drawCustom();
  mktSyncTools();
});
$("#mktUndo")?.addEventListener("click", mktUndo);
$("#mktRedo")?.addEventListener("click", mktRedo);
$("#mktCentre")?.addEventListener("click", () => {
  const el = mktEl(MKT_EDIT.sel);
  const h = el && MKT_HIT.find((b) => b.id === el.id);
  if (!el || !h) { toast("Select something on the picture first."); return; }
  if (el.locked) { toast("Unlock it first."); return; }
  mktPush();
  el.x = Math.round(960 - h.w / 2);
  el.y = Math.round(640 - h.h / 2);
  if (el.kind === "text") el.moved = true;
  drawCustom();
});
// The contextual toolbar edits the selection in place.
function mktSelText() {
  const el = mktEl(MKT_EDIT.sel);
  if (!el || el.kind !== "text") return null;
  if (el.locked) { toast("Unlock it first."); return null; }
  return el;
}
$("#mktTStyle")?.addEventListener("change", (e) => {
  const el = mktSelText();
  if (!el || !MKT_FONTS[e.target.value]) return;
  mktPush();
  el.style = e.target.value;
  drawCustom(); mktSyncTools();
});
function mktTextSize(size) {
  const el = mktSelText();
  if (!el) return;
  const v = Math.min(260, Math.max(24, Math.round(size)));
  if (v === el.size || Number.isNaN(v)) return;
  mktPush();
  el.size = v;
  drawCustom(); mktSyncTools();
}
$("#mktTMinus")?.addEventListener("click", () => { const el = mktEl(MKT_EDIT.sel); if (el?.kind === "text") mktTextSize(el.size - 4); });
$("#mktTPlus")?.addEventListener("click", () => { const el = mktEl(MKT_EDIT.sel); if (el?.kind === "text") mktTextSize(el.size + 4); });
$("#mktTSize")?.addEventListener("change", (e) => mktTextSize(Number(e.target.value)));
for (const id of ["mktTSw", "mktBrandSw"]) $(`#${id}`)?.addEventListener("click", (e) => {
  const b = e.target.closest("[data-mkt-color]");
  if (!b || !MKT_COLORS.includes(b.dataset.mktColor)) return;
  const el = mktEl(MKT_EDIT.sel);
  if (!el || el.kind !== "text") { toast("Select words on the picture first."); return; }
  if (el.locked) { toast("Unlock it first."); return; }
  if (el.color === b.dataset.mktColor) return;
  mktPush();
  el.color = b.dataset.mktColor;
  if (el.role === "head") { const light = $("#mktLight"); if (light) light.checked = el.color === "#ffffff"; }
  drawCustom(); mktSyncTools();
});
$("#mktTBold")?.addEventListener("click", () => { const el = mktSelText(); if (!el) return; mktPush(); el.weight = el.weight === 800 ? null : 800; drawCustom(); mktSyncTools(); });
$("#mktTItalic")?.addEventListener("click", () => { const el = mktSelText(); if (!el) return; mktPush(); el.italic = !el.italic; drawCustom(); mktSyncTools(); });
$("#mktTAl")?.addEventListener("click", () => mktAlign("left"));
$("#mktTAc")?.addEventListener("click", () => mktAlign("center"));
$("#mktTAr")?.addEventListener("click", () => mktAlign("right"));
function mktAlign(a) { const el = mktSelText(); if (!el || el.align === a) return; mktPush(); el.align = a; drawCustom(); mktSyncTools(); }
$("#mktTCase")?.addEventListener("click", () => { const el = mktSelText(); if (!el) return; mktPush(); el.upper = !el.upper; drawCustom(); mktSyncTools(); });
$("#mktTFwd")?.addEventListener("click", () => mktReorder(1));
$("#mktTBack")?.addEventListener("click", () => mktReorder(-1));
function mktReorder(d) {
  const i = MKT_ELS.findIndex((e) => e.id === MKT_EDIT.sel);
  const j = i + d;
  if (i < 0 || j < 0 || j >= MKT_ELS.length) return;
  const el = MKT_ELS[i];
  if (el.locked) { toast("Unlock it first."); return; }
  mktPush();
  MKT_ELS[i] = MKT_ELS[j]; MKT_ELS[j] = el;
  drawCustom(); mktSyncTools();
}
function mktSelLogo() {
  const el = mktEl(MKT_EDIT.sel);
  if (!el || el.kind !== "logo") return null;
  if (el.locked) { toast("Unlock it first."); return null; }
  return el;
}
$("#mktLBlue")?.addEventListener("click", () => mktLogoWhite(false));
$("#mktLWhite")?.addEventListener("click", () => mktLogoWhite(true));
function mktLogoWhite(white) {
  const el = mktSelLogo();
  if (!el || el.white === white) return;
  mktPush();
  el.white = white;
  if (el.id === "logo") { const box = $("#mktLogoWhite"); if (box) box.checked = white; }
  drawCustom(); mktSyncTools();
}
function mktLogoSize(w) {
  const el = mktSelLogo();
  if (!el) return;
  const v = Math.min(900, Math.max(60, Math.round(w)));
  if (v === el.w || Number.isNaN(v)) return;
  mktPush();
  el.w = v;
  drawCustom(); mktSyncTools();
}
$("#mktLMinus")?.addEventListener("click", () => { const el = mktEl(MKT_EDIT.sel); if (el?.kind === "logo") mktLogoSize(el.w - 10); });
$("#mktLPlus")?.addEventListener("click", () => { const el = mktEl(MKT_EDIT.sel); if (el?.kind === "logo") mktLogoSize(el.w + 10); });
$("#mktLSize")?.addEventListener("change", (e) => mktLogoSize(Number(e.target.value)));
// The inline editor commits on click-away and on Escape.
$("#mktInline")?.addEventListener("input", mktInlineFit);
$("#mktInline")?.addEventListener("blur", mktInlineCommit);
$("#mktInline")?.addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Escape") mktInlineCommit();
});
addEventListener("resize", () => mktPositionActions());
// A clean full-size render: outlines, handles and carets never reach it.
async function mktRenderClean(quality) {
  mktInlineCommit();
  const keep = MKT_EDIT.sel;
  MKT_EDIT.sel = null;
  await drawCustom(false);
  const url = $("#mktCanvas").toDataURL("image/jpeg", quality);
  MKT_EDIT.sel = keep;
  drawCustom();
  return url;
}
// A clean render sized for the server: quality steps down until the picture
// fits the custom-post cap, so Place works on every template.
const MKT_PLACE_MAX = 700 * 1024; // mirrors lib/marketing.js MAX_IMAGE_CHARS
async function mktRenderCapped() {
  mktInlineCommit();
  const keep = MKT_EDIT.sel;
  MKT_EDIT.sel = null;
  await drawCustom(false);
  const cv = $("#mktCanvas");
  let url = "";
  for (const q of [0.88, 0.8, 0.75, 0.7, 0.65, 0.6]) {
    url = cv.toDataURL("image/jpeg", q);
    if (url.length <= MKT_PLACE_MAX) break;
  }
  MKT_EDIT.sel = keep;
  drawCustom();
  return url;
}
$("#mktDl")?.addEventListener("click", async () => {
  const a = document.createElement("a");
  a.href = await mktRenderClean(0.9);
  a.download = `altradits-${MKT_EDIT.name.toLowerCase()}-custom.jpg`;
  a.click();
});
$("#mktPlace")?.addEventListener("click", async () => {
  const st = $("#mktIStatus");
  st.textContent = "Placing…";
  const month = $("#mktIMonth").value, day = String($("#mktIDay").value).padStart(2, "0");
  try {
    const r = await api("", { action: "mkt_place", month, date: `${month}-${day}`,
      caption: $("#mktICap").value, alt: `${MKT_EDIT.name} template with custom words`,
      type: $("#mktIType").value, imageData: await mktRenderCapped() });
    st.textContent = `Placed on ${r.placed}.`;
    await renderMarketing(month);
  } catch (err) { st.textContent = err.message; }
});
$("#mktUnplace")?.addEventListener("click", async () => {
  const st = $("#mktIStatus");
  st.textContent = "Removing…";
  const month = $("#mktIMonth").value, day = String($("#mktIDay").value).padStart(2, "0");
  try {
    await api("", { action: "mkt_remove", month, date: `${month}-${day}` });
    st.textContent = `Removed ${month}-${day}.`;
    await renderMarketing(month);
  } catch (err) { st.textContent = err.message; }
});
$("#mktPosts").addEventListener("click", async (e) => {
  const c = e.target.closest("[data-mkt-copy]"), t = e.target.closest("[data-mkt-txt]");
  if (!c && !t) return;
  const p = MKT_POSTS[Number(c ? c.dataset.mktCopy : t.dataset.mktTxt)];
  if (!p) return;
  if (c) {
    let ok = false;
    try { await navigator.clipboard.writeText(p.caption); ok = true; }
    catch {
      const ta = document.createElement("textarea");
      ta.value = p.caption; document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch { /* old browser */ } ta.remove();
    }
    toast(ok ? "Caption copied." : "Caption not copied.");
  } else {
    const base = String(p.image).split("/").pop().replace(/\.jpg$/, "");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([p.caption], { type: "text/plain" }));
    a.download = `${base}.txt`; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    toast("Caption downloaded.");
  }
});
// Ideas board: rough cuts for future posts, stored server-side. Board and
// gallery views, four columns, drag and drop plus a keyboard Move to menu.
const MKT_IDEA_COLS = [["ideas", "Ideas"], ["drafting", "Drafting"], ["approved", "Approved"], ["placed", "Placed"]];
const MKT_MAX_IMAGE = 60 * 1024; // mirrors lib/marketing.js MAX_IDEA_IMAGE_CHARS
const MKT_MAX_IDEAS = 200; // mirrors lib/marketing.js MAX_IDEAS
let MKT_IDEAS = [];
let MKT_IDEA_VIEW = "board";
let MKT_IDEA_EDIT = null, MKT_IDEA_PIC = null, MKT_IDEA_LAYOUT = null, MKT_IDEAC = 0;
let MKT_IDEA_DEL = null, MKT_IDEA_PLACE = null;
async function loadIdeas() {
  try {
    const d = await api("?view=mktideas");
    MKT_IDEAS = d.ideas || [];
  } catch (err) { $("#mktIdeas").innerHTML = `<p class="sm">Ideas unavailable: ${esc(err.message)}</p>`; return; }
  renderIdeas();
}
function mktIdeaCard(idea) {
  const placing = MKT_IDEA_PLACE === idea.id, del = MKT_IDEA_DEL === idea.id;
  const move = `<details class="mktMove"><summary>Move to</summary><div class="menu">`
    + MKT_IDEA_COLS.filter(([c]) => c !== idea.column).map(([c, label]) =>
      `<button type="button" data-mkt-ie="move" data-to="${c}">Move to ${esc(label)}</button>`).join("") + `</div></details>`;
  const placeBtn = idea.column === "approved" ? `<button type="button" data-mkt-ie="place">Place on calendar</button>` : "";
  const placed = idea.column === "placed" && idea.placedDate ? ` <span class="sm muted">Placed ${esc(idea.placedDate)}</span>` : "";
  return `<article class="mktCard" draggable="true" data-mkt-idea="${esc(idea.id)}">`
    + `<b>${esc(idea.title)}</b>${placed}`
    + (idea.caption ? `<p class="cap">${esc(idea.caption)}</p>` : `<p class="cap muted">No draft yet.</p>`)
    + (idea.imageData ? `<img src="${esc(idea.imageData)}" alt="" loading="lazy">` : "")
    + `<div class="ops"><button type="button" data-mkt-ie="open">Open in editor</button>${placeBtn}${move}`
    + `<button type="button" data-mkt-ie="edit">Edit</button><button type="button" data-mkt-ie="del">Delete</button></div>`
    + (placing ? mktPlaceMini(idea) : "")
    + (del ? `<p class="mktDelAsk">Delete this idea? <button type="button" data-mkt-ie="delYes">Yes, delete</button> <button type="button" data-mkt-ie="delNo">Keep</button></p>` : "")
    + `</article>`;
}
function mktPlaceMini(idea) {
  const opts = MKT_MONTHS.map((m) => `<option value="${esc(m)}"${m === MKT_MONTH ? " selected" : ""}>${esc(m)}</option>`).join("");
  const types = `<option value="">None</option>` + Object.keys(MKT_TYPES).map((t) => `<option>${esc(t)}</option>`).join("");
  return `<form class="mktPlaceMini" data-mkt-placeform="${esc(idea.id)}">`
    + `<label>Month <select name="month" class="sel">${opts}</select></label> `
    + `<label>Day <input name="day" inputmode="numeric" size="2" style="width:4rem" placeholder="25"></label> `
    + `<label>Type <select name="type" class="sel">${types}</select></label> `
    + `<button type="submit">Place</button> <button type="button" data-mkt-ie="placeNo">Cancel</button> `
    + `<span class="sm" data-mkt-placestatus role="status"></span><br><span class="sm muted">The full-size picture comes from the editor.</span></form>`;
}
function renderIdeas() {
  const box = $("#mktIdeas");
  if (!box) return;
  $("#mktBoardBtn")?.setAttribute("aria-pressed", String(MKT_IDEA_VIEW === "board"));
  $("#mktGalleryBtn")?.setAttribute("aria-pressed", String(MKT_IDEA_VIEW === "gallery"));
  if (MKT_IDEA_VIEW === "gallery") {
    box.innerHTML = MKT_IDEAS.length
      ? `<div class="mktGallery">${MKT_IDEAS.map(mktIdeaCard).join("")}</div>`
      : `<p class="sm muted">No ideas yet. Press New idea to draft one.</p>`;
    return;
  }
  box.innerHTML = `<div class="mktCols">` + MKT_IDEA_COLS.map(([col, label]) => {
    const cards = MKT_IDEAS.filter((e) => e.column === col);
    return `<section class="mktCol" data-mkt-col="${col}" aria-label="${esc(label)}">`
      + `<h3>${esc(label)} <span><span class="n">${cards.length}</span> <button type="button" data-mkt-ie="newcol" data-to="${col}" aria-label="New idea in ${esc(label)}">+</button></span></h3>`
      + cards.map(mktIdeaCard).join("")
      + `<button type="button" class="mktNewCard" data-mkt-ie="newcol" data-to="${col}">+ New idea</button></section>`;
  }).join("") + `</div>`;
}
function mktIdeaCount() {
  $("#mktIdeaTitleN").textContent = `${$("#mktIdeaTitle").value.length} / 80`;
  $("#mktIdeaCapN").textContent = `${$("#mktIdeaCap").value.length} / 280`;
}
function mktIdeaPicShow() {
  $("#mktIdeaPic").innerHTML = MKT_IDEA_PIC ? `<img src="${esc(MKT_IDEA_PIC)}" alt="Idea picture preview">` : "";
}
function mktIdeaLayout() {
  if (MKT_ELS.length > 12) return { error: "Too many elements (12 max). Delete some first." };
  return { layout: { template: MKT_EDIT.file, elements: MKT_ELS.map((el) => el.kind === "logo"
    ? { kind: "logo", x: el.x, y: el.y, w: el.w, white: el.white === true }
    : { kind: "text", role: el.role || null, text: String(el.text).slice(0, 200), x: el.x, y: el.y, w: el.w, size: el.size, style: el.style, color: el.color, align: el.align, weight: el.weight, italic: el.italic === true, upper: el.upper === true, lines: el.lines }) } };
}
function mktIdeaFormOpen(idea, column) {
  MKT_IDEA_EDIT = idea ? idea.id : null;
  MKT_IDEA_PIC = idea?.imageData || null;
  MKT_IDEA_LAYOUT = idea?.layout || null;
  $("#mktIdeaFormT").textContent = idea ? "Edit idea" : "New idea";
  $("#mktIdeaTitle").value = idea?.title || "";
  $("#mktIdeaCap").value = idea?.caption || "";
  $("#mktIdeaCol").value = idea?.column || column || "ideas";
  $("#mktIdeaStatus").textContent = "";
  mktIdeaCount();
  mktIdeaPicShow();
  $("#mktIdeaForm").hidden = false;
  $("#mktIdeaTitle").focus();
}
function mktIdeaOpen(idea) {
  MKT_EDIT.ideaId = idea.id;
  mktInlineCommit();
  mktPush();
  if (idea.layout && Array.isArray(idea.layout.elements)) {
    const t = MKT_TPL.find((x) => x.file === idea.layout.template);
    if (t) {
      if (MKT_EDIT.file) MKT_LAYOUTS[MKT_EDIT.file] = mktSnap();
      MKT_EDIT.file = t.file; MKT_EDIT.bg = t.bg; MKT_EDIT.name = t.name; MKT_EDIT.img = null;
      const lbl = $("#mktEditName");
      if (lbl) lbl.textContent = t.name;
      if ($("#mktLight")) $("#mktLight").checked = t.light === true;
      if ($("#mktLogoWhite")) $("#mktLogoWhite").checked = t.ink === "white";
    }
    MKT_ELS = idea.layout.elements.map((s) => {
      const el = JSON.parse(JSON.stringify(s));
      el.id = el.role === "head" ? "head" : el.role === "sub" ? "sub" : `${el.kind === "logo" ? "logo" : "t"}${++MKT_IDC}`;
      el.locked = false;
      if (el.kind === "text") el.moved = true;
      return el;
    });
    const head = mktRoleEl("head") || MKT_ELS.find((e) => e.kind === "text");
    MKT_EDIT.sel = head ? head.id : (MKT_ELS[0]?.id || null);
  } else {
    MKT_ELS = mktDefaultEls();
    const head = mktRoleEl("head"), sub = mktRoleEl("sub");
    head.text = idea.title;
    const first = String(idea.caption).split(/[.?!]\s/)[0] || "";
    sub.text = first.slice(0, 90);
    MKT_EDIT.sel = "head";
  }
  mktSyncSelText();
  drawCustom();
  mktSyncTools();
  $("#mkt-edit")?.scrollIntoView();
  toast("Idea loaded in the editor.");
}
async function mktIdeaPlace(idea, month, day, type) {
  // The picture comes from the canvas, so the canvas must hold this idea:
  // otherwise card B would go out under card A's picture.
  if (MKT_EDIT.ideaId !== idea.id) {
    mktIdeaOpen(idea);
    throw new Error("Check the picture in the editor, then press Place again.");
  }
  const date = `${month}-${day}`;
  const full = await mktRenderCapped();
  await api("", { action: "mkt_place", month, date, caption: idea.caption,
    alt: `${idea.title} (from the ideas board)`.slice(0, 200), type: type || "", imageData: full });
  const r = await api("", { action: "mkt_idea_save", ...idea, column: "placed", placedDate: date });
  MKT_IDEAS[MKT_IDEAS.findIndex((x) => x.id === idea.id)] = r.idea;
  if (month === MKT_MONTH) { MKT_SEL = date; await renderMarketing(month); }
}
$("#mktIdeas").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-mkt-ie]");
  if (!b) return;
  const card = b.closest("[data-mkt-idea]");
  const id = card?.dataset.mktIdea;
  const op = b.dataset.mktIe;
  if (op === "newcol") { mktIdeaFormOpen(null, b.dataset.to); return; }
  const idea = MKT_IDEAS.find((x) => x.id === id);
  if (!idea) return;
  if (op === "open") { mktIdeaOpen(idea); return; }
  if (op === "edit") { mktIdeaFormOpen(idea); return; }
  if (op === "del") { MKT_IDEA_DEL = id; MKT_IDEA_PLACE = null; renderIdeas(); return; }
  if (op === "delNo") { MKT_IDEA_DEL = null; renderIdeas(); return; }
  if (op === "delYes") {
    try { await api("", { action: "mkt_idea_delete", id }); } catch (err) { toast(err.message, true); return; }
    MKT_IDEAS = MKT_IDEAS.filter((x) => x.id !== id);
    MKT_IDEA_DEL = null;
    renderIdeas();
    toast("Idea deleted.");
    return;
  }
  if (op === "move") {
    try {
      const r = await api("", { action: "mkt_idea_save", ...idea, column: b.dataset.to });
      MKT_IDEAS[MKT_IDEAS.findIndex((x) => x.id === id)] = r.idea;
      renderIdeas();
    } catch (err) { toast(err.message, true); }
    return;
  }
  if (op === "place") { MKT_IDEA_PLACE = MKT_IDEA_PLACE === id ? null : id; MKT_IDEA_DEL = null; renderIdeas(); return; }
  if (op === "placeNo") { MKT_IDEA_PLACE = null; renderIdeas(); return; }
});
$("#mktIdeas").addEventListener("submit", async (e) => {
  const f = e.target.closest("[data-mkt-placeform]");
  if (!f) return;
  e.preventDefault();
  const idea = MKT_IDEAS.find((x) => x.id === f.dataset.mktPlaceform);
  const st = f.querySelector("[data-mkt-placestatus]");
  if (!idea) return;
  if (!idea.imageData) { st.textContent = "This idea has no picture yet. Open it in the editor, design it, then attach the picture."; return; }
  if (!idea.caption) { st.textContent = "Write the caption draft first."; return; }
  const month = f.month.value, day = String(f.day.value).padStart(2, "0");
  st.textContent = "Placing…";
  try {
    await mktIdeaPlace(idea, month, day, f.type.value);
    MKT_IDEA_PLACE = null;
    renderIdeas();
    toast(`Placed on ${month}-${day}.`);
  } catch (err) { st.textContent = err.message; }
});
$("#mktIdeas").addEventListener("dragstart", (e) => {
  const card = e.target.closest("[data-mkt-idea]");
  if (!card) return;
  e.dataTransfer.setData("text/plain", card.dataset.mktIdea);
  e.dataTransfer.effectAllowed = "move";
});
$("#mktIdeas").addEventListener("dragover", (e) => {
  const col = e.target.closest("[data-mkt-col]");
  if (!col) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  col.classList.add("over");
});
$("#mktIdeas").addEventListener("dragleave", (e) => {
  const col = e.target.closest("[data-mkt-col]");
  if (col && !col.contains(e.relatedTarget)) col.classList.remove("over");
});
$("#mktIdeas").addEventListener("drop", async (e) => {
  const col = e.target.closest("[data-mkt-col]");
  if (!col) return;
  e.preventDefault();
  col.classList.remove("over");
  const id = e.dataTransfer.getData("text/plain");
  const idea = MKT_IDEAS.find((x) => x.id === id);
  if (!idea || idea.column === col.dataset.mktCol) return;
  try {
    const r = await api("", { action: "mkt_idea_save", ...idea, column: col.dataset.mktCol });
    MKT_IDEAS[MKT_IDEAS.findIndex((x) => x.id === id)] = r.idea;
    renderIdeas();
  } catch (err) { toast(err.message, true); }
});
$("#mktIdeaForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = $("#mktIdeaStatus");
  st.textContent = "Saving…";
  const body = { action: "mkt_idea_save", id: MKT_IDEA_EDIT || ("i" + Date.now().toString(36) + (++MKT_IDEAC).toString(36)),
    column: $("#mktIdeaCol").value, title: $("#mktIdeaTitle").value, caption: $("#mktIdeaCap").value, imageData: MKT_IDEA_PIC,
    layout: MKT_IDEA_LAYOUT, placedDate: (MKT_IDEAS.find((x) => x.id === MKT_IDEA_EDIT) || {}).placedDate || null };
  try {
    const r = await api("", body);
    const at = MKT_IDEAS.findIndex((x) => x.id === r.idea.id);
    if (at < 0) MKT_IDEAS.push(r.idea); else MKT_IDEAS[at] = r.idea;
    $("#mktIdeaForm").hidden = true;
    renderIdeas();
    toast("Idea saved.");
  } catch (err) { st.textContent = err.message; }
});
$("#mktIdeaShot")?.addEventListener("click", async () => {
  const st = $("#mktIdeaStatus");
  st.textContent = "Rendering…";
  mktInlineCommit();
  const keep = MKT_EDIT.sel;
  MKT_EDIT.sel = null;
  await drawCustom(false);
  const small = document.createElement("canvas");
  small.width = 480; small.height = 320;
  small.getContext("2d").drawImage($("#mktCanvas"), 0, 0, 480, 320);
  MKT_EDIT.sel = keep;
  drawCustom();
  let url = "";
  for (let q = 80; q >= 50; q -= 10) {
    url = small.toDataURL("image/jpeg", q / 100);
    if (url.length <= MKT_MAX_IMAGE) break;
  }
  if (url.length > MKT_MAX_IMAGE) { st.textContent = "That picture is too big. Simplify the design and try again."; return; }
  const built = mktIdeaLayout();
  if (built.error) { st.textContent = built.error; return; }
  MKT_IDEA_PIC = url;
  MKT_IDEA_LAYOUT = built.layout;
  mktIdeaPicShow();
  st.textContent = "Picture attached.";
});
$("#mktIdeaNoPic")?.addEventListener("click", () => { MKT_IDEA_PIC = null; MKT_IDEA_LAYOUT = null; mktIdeaPicShow(); });
$("#mktIdeaCancel")?.addEventListener("click", () => { $("#mktIdeaForm").hidden = true; });
$("#mktIdeaTitle")?.addEventListener("input", mktIdeaCount);
$("#mktIdeaCap")?.addEventListener("input", mktIdeaCount);
$("#mktIdeaNew")?.addEventListener("click", () => {
  if (MKT_IDEAS.length >= MKT_MAX_IDEAS) { toast("The board is full (200 ideas). Delete one first."); return; }
  mktIdeaFormOpen(null, "ideas");
});
$("#mktBoardBtn")?.addEventListener("click", () => { MKT_IDEA_VIEW = "board"; renderIdeas(); });
$("#mktGalleryBtn")?.addEventListener("click", () => { MKT_IDEA_VIEW = "gallery"; renderIdeas(); });
async function loadChoumi() {
  let C; try { C = await api("?view=choumi"); } catch (err) { $("#dmReason").textContent = err.message; return; }
  const dm = C.deadman || {}, ai = C.ai || {}, status = ai.status || {};
  const cl = dm.checklist || {};
  const done = DM_CHECK_LABELS.filter(([k]) => cl[k]).length;

  // 1. Deadman's Switch
  issue("deadman", dm.active ? "crit" : null, dm.active ? `Deadman's Switch TRIGGERED (${dm.trigger || "manual"}): ${dm.reason || "lockdown active"}` : "", "choumi:hDeadman");
  const dmLevel = dm.active ? 3 : Number(dm.level) || 0;
  const dmState = dm.active ? ["TRIGGERED", "warn", `Since ${dm.trippedAt ? ago(dm.trippedAt) : "?"} (${dm.trigger || "manual"}).`]
    : dmLevel === 2 ? ["Confirm: was this you?", "warn", "The signal persisted. Evidence emailed with a one-tap link. Nothing is frozen."]
    : dmLevel === 1 ? ["Watch", "", "One weak signal. Watching and re-checking. Nothing is frozen."]
    : ["Armed", "good", "Watching for intrusion 24/7."];
  $("#dmKpis").innerHTML =
      kpi("Switch state", dmState[0], dmState[1], dmState[2])
    + kpi("Neutralized checklist", `${done} / ${DM_CHECK_LABELS.length}`, dm.active ? (done === DM_CHECK_LABELS.length ? "good" : "warn") : "", "Every item must be ticked before you can lift the lockdown.")
    + kpi("Incident override", ai.incidentOverrideActive ? "Active" : "Standby", ai.incidentOverrideActive ? "warn" : "", "Powers on response departments during lockdown.")
    + kpi("Last drill", dm.lastDrill?.at ? ago(dm.lastDrill.at) : "None yet", dm.lastDrill?.ok ? "good" : "", dm.lastDrill?.scenario || "Run monthly on a local copy.");
  $("#dmReason").innerHTML = dm.active
    ? `<b class="err">Lockdown active:</b> ${esc(dm.reason || "Triggered")} ${dm.detail ? `<span class="muted">(${esc(dm.detail)})</span>` : ""}${dm.cause ? `<br><span class="muted">Likely cause: ${esc(dm.cause)}</span>` : ""}`
    : "All triggers quiet. Money-out and external actions are operating normally.";
  const frozenEntries = Object.entries(dm.frozen || {}).filter(([, v]) => v).map(([k]) => FROZEN_LABELS[k] || k);
  $("#dmFrozen").innerHTML = frozenEntries.length
    ? `<p class="alert crit"><b>Frozen right now:</b> ${frozenEntries.map(esc).join(" · ")}</p>`
    : "";
  const w = dm.watch;
  $("#dmWatch").innerHTML = (!dm.active && w)
    ? `<p class="alert ${w.level >= 2 ? "warn" : ""}"><b>Level ${esc(w.level)}, ${esc(w.level >= 2 ? "confirm" : "watch")}:</b> ${esc(w.detail || "server files differ from the last deploy")}<br><span class="muted">First seen ${esc(ago(w.firstSeen))} · seen ${esc(w.sightings)} time(s) · nothing is frozen.${dm.cause ? ` Likely cause: ${esc(dm.cause)}` : ""}</span></p>`
    : "";
  $("#dmAck").hidden = Boolean(dm.active || !w);
  const DM_WATCH_OUTCOMES = { resolved: "resolved itself", acknowledged: "you confirmed: this was me", escalated_freeze: "escalated to a freeze", cleared_on_trip: "closed by the freeze", cleared_on_lift: "closed on lift" };
  const hist = (dm.history || []).slice(0, 5);
  $("#dmHistory").innerHTML = hist.length
    ? hist.map((h) => `<div class="sm ev"><b>Level ${esc(h.level)}</b> · ${esc(DM_WATCH_OUTCOMES[h.outcome] || h.outcome || "closed")} · ${esc(ago(h.closedAt))} · seen ${esc(h.sightings)} time(s)<br><span class="muted">${esc((h.detail || "").slice(0, 160))}</span></div>`).join("")
    : '<p class="muted sm">No watches yet.</p>';
  $("#dmChecklist").innerHTML = DM_CHECK_LABELS.map(([k, label]) =>
    `<label class="switch" style="display:flex;margin:.3rem 0"><input type="checkbox" data-dm-check="${esc(k)}"${cl[k] ? " checked" : ""}> ${esc(label)}</label>`
  ).join("");
  const toggleBtn = $("#dmToggle");
  toggleBtn.textContent = dm.active ? "Lift Deadman's Switch" : "Trip Deadman's Switch";
  toggleBtn.dataset.active = dm.active ? "1" : "0";
  if (dm.lastDrill) {
    $("#dmDrillNote").textContent = `Last local drill (${dm.lastDrill.scenario}): ${dm.lastDrill.lesson || "completed"} · ${ago(dm.lastDrill.at)}.`;
  }

  // 2. AI status & circuit breaker
  const inc = status.incidentOverride;
  const anyOn = (ai.departments || []).some((d) => d.on);
  issue("ai_paused", status.paused && anyOn ? "warn" : null, `AI is paused (${status.kind || "unavailable"}) while departments are switched on: their tasks wait.`, "choumi:hAiStatus");
    $("#aiKpis").innerHTML =
      kpi("AI status", status.paused ? "Paused" : "Running", status.paused ? "warn" : "good", status.paused ? (status.reason || status.kind || "paused") : `The ${(status.provider === "meta" ? "Meta" : "Anthropic")} key (${status.model || "default model"}) works and every budget has room.`)
    + kpi("Calls today", `${num(status.todayCalls)} / ${num(status.dailyCallLimit)}`, "", `${usdF(status.todayUsd)} today`)
    + kpi("Month spend", `${usdF(status.monthUsd)} / $${Number(status.monthlyUsdCap || 0).toFixed(2)}`, (status.monthUsd || 0) < (status.monthlyUsdCap || 0) ? "good" : "warn", `${num(status.monthCalls)} calls this month`)
    + kpi("Incident spend", inc ? `${usdF(inc.usd)} / $${Number(status.incidentUsdCap || 0).toFixed(2)}` : "No incident", inc ? "warn" : "", inc ? `${num(inc.calls)} calls in incident ${inc.incidentId}` : `Cap per incident: $${Number(status.incidentUsdCap || 0).toFixed(2)}.`);
  $("#aiNote").textContent = status.paused
    ? `Paused (${status.kind || "unavailable"}): ${String(status.reason || "").replace(/\.$/, "")}${status.retryAt ? ` · Retries after ${new Date(status.retryAt).toLocaleTimeString()}` : ""}. The site keeps running.`
    : "Healthy. If credit runs out or the key fails, AI pauses and the site keeps running.";

  // 3. Department power buttons
  const pRows = (ai.departments || []).map((d) =>
    `<tr><td><code>${esc(d.id)}</code></td>`
    + `<td><button type="button" class="btn${d.on ? " primary" : ""}" data-dept-power="${esc(d.id)}" data-on="${d.on ? "1" : "0"}" aria-pressed="${d.on}">${d.on ? "ON" : "OFF"}</button></td>`
    + `<td>${num(d.today?.calls)} · ${esc(usdF(d.today?.usd))}</td>`
    + `<td>${num(d.month?.calls)} · ${esc(usdF(d.month?.usd))}</td></tr>`
  ).concat((ai.permanentlyDisabled || []).map((d) => `<tr><td><code>${esc(d.id)}</code></td><td class="muted sm">Disabled in code</td><td>–</td><td>–</td></tr>`));
  $("#deptPowerList").innerHTML = pRows.length
    ? `<table><thead><tr><th>Department</th><th>Power</th><th>Today</th><th>This month</th></tr></thead><tbody>${pRows.join("")}</tbody></table>`
      + (ai.updatedAt ? `<p class="sm muted">Last changed ${esc(ago(ai.updatedAt))}${ai.updatedBy ? ` by ${esc(ai.updatedBy)}` : ""}.</p>` : "")
      + (ai.incidentOverride ? '<p class="sm"><b>Incident override:</b> the response departments are on until the switch is lifted; your settings come back then.</p>' : "")
    : '<p class="muted sm">No department power records.</p>';

  // 4. The 5 departments (queue, last output, QA verdict)
  const dRows = (C.departments || []).map((d) => {
    const lt = d.lastTask;
    const verdict = lt?.qaVerdict
      ? `<span class="${lt.qaVerdict === "approve" ? "ok" : "err"}"><b>${esc(lt.qaVerdict.toUpperCase())}</b>${lt.qaRounds ? ` (${num(lt.qaRounds)} round${lt.qaRounds === 1 ? "" : "s"})` : ""}</span>${lt.qaHeadline ? `<br><span class="muted sm">${esc(lt.qaHeadline)}</span>` : ""}`
      : '<span class="muted sm">No QA run yet</span>';
    const lastOut = lt
      ? `<b>${esc(lt.title)}</b> <span class="muted sm">(${esc(lt.status)})</span>${lt.lastOutput ? `<br><span class="sm">${esc(lt.lastOutput)}</span>` : ""}`
      : '<span class="muted sm">No output yet</span>';
    return `<tr>`
      + `<td><b>${esc(d.name)}</b><br><span class="sm muted">${esc(d.agent?.name)} · ${esc(d.agent?.title)}</span><br><span class="sm">${esc(d.currentWork)}</span></td>`
      + `<td>${d.power?.on ? '<b class="ok">ON</b>' : '<span class="muted">OFF</span>'}</td>`
      + `<td>${num(d.queue)} queued<br><span class="muted sm">${num(d.waiting)} waiting · ${num(d.doneCount)} done</span></td>`
      + `<td>${lastOut}</td>`
      + `<td>${verdict}</td>`
      + `</tr>`;
  });
  $("#choumiDepts").innerHTML = dRows.length
    ? `<table><thead><tr><th>Department &amp; specialist</th><th>Power</th><th>Queue</th><th>Last output</th><th>Choumi QA verdict</th></tr></thead><tbody>${dRows.join("")}</tbody></table>`
    : '<p class="muted sm">No departments configured.</p>';

  // Active / held / waiting tasks
  const ops = C.ops || {};
  const activeTasks = (ops.recent || []).slice(0, 20);
  const heldCount = ops.counts?.held || 0;
  issue("choumi_held", heldCount ? "warn" : null, `${heldCount} task(s) held by the security screen waiting for your review.`, "choumi:hDepts");
  $("#choumiTasks").innerHTML = activeTasks.length
    ? `<table><thead><tr><th>Task</th><th>Dept</th><th>Status</th><th>Summary / Notes</th><th>Actions</th></tr></thead><tbody>${activeTasks.map((t) => {
        const btns = [];
        if (t.status === "held") {
          btns.push(`<button type="button" class="btn" data-task-act="release" data-id="${esc(t.id)}">Release</button>`);
          btns.push(`<button type="button" class="btn" data-task-act="cancel" data-id="${esc(t.id)}">Cancel</button>`);
        } else if (t.status === "queued") {
          btns.push(`<button type="button" class="btn primary" data-task-work="${esc(t.id)}">Run queue</button>`);
          btns.push(`<button type="button" class="btn" data-task-act="cancel" data-id="${esc(t.id)}">Cancel</button>`);
        } else if (["owner", "review", "follow_up"].includes(t.status)) {
          btns.push(`<button type="button" class="btn primary" data-task-act="approve" data-id="${esc(t.id)}">Approve 5★</button>`);
          btns.push(`<button type="button" class="btn" data-task-act="rerun" data-id="${esc(t.id)}">Revise</button>`);
          btns.push(`<button type="button" class="btn" data-task-act="close" data-id="${esc(t.id)}">Close</button>`);
        }
        const summary = t.deliverable?.summary || (t.held?.reasons || []).join(", ") || t.details || "";
        return `<tr><td><b>${esc(t.title)}</b><br><code class="muted">${esc(t.id)}</code></td><td>${esc(t.department)}</td><td><b>${esc(t.status)}</b></td><td class="sm">${esc(summary.slice(0, 200))}</td><td><div class="row" style="margin:0">${btns.join("")}</div></td></tr>`;
      }).join("")}</tbody></table>`
    : '<p class="muted sm">No tasks in the queue right now.</p>';

  // 4b. Paid contact messages waiting for the team
  const inbox = C.contact || [];
  const fresh = inbox.filter((m) => !m.handled);
  issue("contact_inbox", fresh.length ? "warn" : null, `${fresh.length} paid contact message(s) waiting for the team.`, "choumi:hContact");
  $("#contactInbox").innerHTML = inbox.length
    ? inbox.map((m) => `<div class="inside">
        <h3>${esc(m.label || m.topic)} <span class="muted sm">· ${esc(m.dept)} · ${esc(m.name)} &lt;${esc(m.email)}&gt; · ${esc(ago(m.at))} · ${esc(String(m.sats))} sats paid${m.handled ? " · handled" : ""}${m.ack ? ` · ack ${esc(m.ack)}` : ""}${m.held ? ` · <b>hold: ${(m.held.reasons || []).map(esc).join(", ")}</b>` : ""}</span></h3>
        <p class="sm" style="white-space:pre-wrap">${esc(m.message)}</p>
        ${m.handled ? "" : `<div class="row">
          ${m.held ? "" : `<button type="button" class="btn primary" data-contact-ack="${esc(m.id)}">Queue acknowledgment</button>`}
          <button type="button" class="btn" data-contact-read="${esc(m.id)}">Mark handled</button>
        </div>`}
      </div>`).join("")
    : '<p class="muted sm">No contact messages yet.</p>';

  // 4c. Screened email replies
  const replies = C.replies || [];
  const heldReplies = replies.filter((m) => m.held && !m.handled);
  issue("reply_inbox", heldReplies.length ? "warn" : null, `${heldReplies.length} email ${heldReplies.length === 1 ? "reply" : "replies"} on security hold.`, "choumi:hReplies");
  $("#replyInbox").innerHTML = replies.length
    ? replies.map((m) => `<div class="inside">
        <h3>${esc(m.from)} <span class="muted sm">· ${esc(m.dept || "office")} · ${esc(ago(m.at))}${m.handled ? " · handled" : ""}${m.rejected ? ` · rejected (${esc(m.rejected.dept)})` : ""}${m.held ? ` · <b>hold: ${(m.held.reasons || []).map(esc).join(", ")}</b>` : " · clean"}</span></h3>
        <p class="sm" style="white-space:pre-wrap">${esc(m.text)}</p>
        ${m.handled ? "" : `<div class="row"><button type="button" class="btn primary" data-reply-reject="${esc(m.id)}">Reject with ${esc(m.dept || "office")} message</button><button type="button" class="btn" data-reply-read="${esc(m.id)}">Mark handled</button></div>`}
      </div>`).join("")
    : '<p class="muted sm">No screened replies yet.</p>';

  // 5. Approvals waiting for Stanley
  const approvals = C.approvals || [];
  issue("choumi_approvals", approvals.length ? "warn" : null, `${approvals.length} draft(s) from Choumi's team waiting for your approval.`, "choumi:hApprovals");
  $("#choumiApprovals").innerHTML = approvals.length
    ? approvals.map((a) => `<div class="inside">
        <h3>${esc(a.subject || a.title || "Draft")} <span class="muted sm">· ${esc(a.dept)} ${a.to ? `→ ${esc(a.to)}` : ""} · ${esc(ago(a.at || a.createdAt))}</span></h3>
        <p class="sm" style="white-space:pre-wrap">${esc(a.body || a.text || "")}</p>
        <div class="row">
          <button type="button" class="btn primary" data-draft-decide="${esc(a.id)}" data-approve="1">${String(a.to || "").toLowerCase() === "altradits@gmail.com" ? "Approve &amp; send to me" : "Approve &amp; send"}</button>
          <button type="button" class="btn" data-draft-decide="${esc(a.id)}" data-approve="0">Reject</button>
        </div>
      </div>`).join("")
    : '<p class="muted sm">No drafts waiting for approval right now.</p>';

  // 6. Continual learning engine
  const L = C.learning || {};
  $("#learnKpis").innerHTML =
      kpi("Active rules", num(L.totalRules || 0), "", "Distilled rules injected into specialist briefs.")
    + kpi("5★ exemplars", num(L.totalExemplars || 0), "", "Approved deliverables kept as gold standards.")
    + kpi("Answer Bank", num(L.answerBankCount || 0), "", "Stanley's past answers reused across tasks.");
  const byDept = (L.departments || []).map((d) => `${esc(d.dept)}: <b>${num((d.rules || []).length)}</b>`).join(" · ");
  $("#learnByDept").innerHTML = byDept ? `Rules by department: ${byDept}` : "";
  const allRules = (L.departments || []).flatMap((d) => (d.rules || []).map((r) => ({ ...r, dept: d.dept }))).slice(0, 20);
  $("#learnRules").innerHTML = allRules.length
    ? allRules.map((r) => `<div class="sm ev"><b>[${esc(r.dept)}]</b> ${esc(r.rule)} <span class="muted">(${esc(r.source || "distilled")})</span></div>`).join("")
    : '<p class="muted sm">No distilled rules yet. Pin a rule above or complete a review cycle.</p>';

  // 7. Settling-in report & open questions
  const S = C.settlingIn || {}, lesson = C.report?.lesson;
  $("#choumiSettling").innerHTML =
      `<p>${esc(S.summary || "")}</p>`
    + `<p><b>References:</b> <a href="${esc(S.issueUrl || "https://github.com/altradits/altradits/issues/248")}" target="_blank" rel="noopener">Settling-in report (#${esc(S.issueNumber || 248)})</a> · <a href="${esc(S.workingMemoryUrl || "https://github.com/altradits/altradits/issues/253")}" target="_blank" rel="noopener">Working memory (#${esc(S.workingMemoryIssue || 253)})</a></p>`
    + (S.decisions?.length ? `<b>Agreed guardrails</b><ul>${S.decisions.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "")
    + (S.openQuestions?.length ? `<b>Open items for Stanley</b><ul>${S.openQuestions.map((q) => `<li>${esc(q.text)}</li>`).join("")}</ul>` : "")
    + (lesson ? `<div class="learn" style="margin-top:.8rem"><b>Today's security lesson:</b> ${esc(typeof lesson === "string" ? lesson : lesson.lesson || "")}</div>` : "");
}

function readDmChecklistInputs() {
  const out = {};
  document.querySelectorAll("[data-dm-check]").forEach((el) => { out[el.dataset.dmCheck] = el.checked; });
  return out;
}

$("#dmSaveCheck").addEventListener("click", async () => {
  try {
    await api("", { action: "deadman_checklist", checklist: readDmChecklistInputs() });
    toast("Neutralized checklist saved.");
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#dmToggle").addEventListener("click", async () => {
  const active = $("#dmToggle").dataset.active === "1";
  const note = $("#dmNote").value.trim();
  try {
    if (active) {
      await api("", { action: "deadman_lift", note: note || "Lifted from Choumi admin tab", checklist: readDmChecklistInputs() });
      toast("Deadman's Switch lifted.");
    } else {
      await api("", { action: "deadman_trip", reason: note || "Manual trigger from Choumi admin tab" });
      toast("Deadman's Switch tripped: lockdown active.");
    }
    $("#dmNote").value = "";
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#dmAck").addEventListener("click", async () => {
  try {
    await api("", { action: "deadman_ack" });
    toast("Watch closed: this was you.");
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#dmDrill").addEventListener("click", async () => {
  try {
    const r = await api("", { action: "deadman_drill", scenario: "monthly_admin_drill", lesson: $("#dmNote").value.trim() });
    toast("Local security drill passed.");
    $("#dmDrillNote").textContent = `Drill passed (${r.scenario}): ${r.lesson}`;
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#aiRecheck").addEventListener("click", async () => {
  try {
    await api("", { action: "ai_resume" });
    toast("AI circuit breaker re-checked.");
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

// Turning everything on spends credit in every department: it takes a second click.
let allOnArmed = 0;
$("#deptAllOn").addEventListener("click", async () => {
  const b = $("#deptAllOn");
  if (!allOnArmed) { allOnArmed = setTimeout(() => { allOnArmed = 0; b.textContent = "Turn all on"; }, 5000); b.textContent = "Click again to turn all on"; return; }
  clearTimeout(allOnArmed); allOnArmed = 0; b.textContent = "Turn all on";
  try { await api("", { action: "dept_power_all", on: true }); toast("All departments powered ON."); loadChoumi(); }
  catch (err) { toast(err.message, true, 6000); }
});

$("#deptAllOff").addEventListener("click", async () => {
  try { await api("", { action: "dept_power_all", on: false }); toast("All departments powered OFF."); loadChoumi(); }
  catch (err) { toast(err.message, true, 6000); }
});

$("#deptPowerList").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-dept-power]");
  if (!btn) return;
  const dept = btn.dataset.deptPower, nextOn = btn.dataset.on !== "1";
  try {
    await api("", { action: "dept_power", dept, on: nextOn });
    toast(`${dept} turned ${nextOn ? "ON" : "OFF"}.`);
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#choumiQueueBtn").addEventListener("click", async () => {
  const title = $("#choumiInput").value.trim(), department = $("#choumiTaskDept").value;
  if (!title) { toast("Give the task a title first.", true); return; }
  try {
    const r = await api("", { action: "task_create", title, department });
    $("#choumiInput").value = "";
    $("#choumiActionReply").textContent = `Task ${r.task.id} (${r.task.department}): ${r.task.status}`;
    toast(`Task ${r.task.status} (${r.task.department}).`);
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#choumiWorkBtn").addEventListener("click", async () => {
  try {
    const r = await api("", { action: "task_work", budgetMs: 5000 });
    toast(r.count ? `Ran ${r.count} task(s).` : "No queued tasks to run (check department power buttons).");
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#choumiTasks").addEventListener("click", async (e) => {
  const workBtn = e.target.closest("[data-task-work]");
  if (workBtn) {
    try {
      const r = await api("", { action: "task_work", budgetMs: 5000 });
      toast(r.count ? `Ran ${r.count} task(s).` : "No queued tasks ran (check department power buttons).");
      loadChoumi();
    } catch (err) { toast(err.message, true, 6000); }
    return;
  }
  const actBtn = e.target.closest("[data-task-act]");
  if (!actBtn) return;
  try {
    await api("", { action: "task_decide", id: actBtn.dataset.id, subaction: actBtn.dataset.taskAct, note: $("#choumiInput").value.trim() });
    toast(`Task ${actBtn.dataset.taskAct} complete.`);
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#choumiApprovals").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-draft-decide]");
  if (!btn) return;
  const id = btn.dataset.draftDecide, approve = btn.dataset.approve === "1";
  try {
    await api("", { action: "draft_decide", id, approve });
    toast(approve ? "Draft approved." : "Draft rejected.");
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#replyScreenBtn").addEventListener("click", async () => {
  try {
    const r = await api("", { action: "reply_screen", from: $("#replyFrom").value.trim(), dept: $("#replyDept").value, text: $("#replyText").value });
    toast(r.held ? `Held: ${(r.held.reasons || []).join(", ")}.` : "Clean. Safe to act on.");
    $("#replyFrom").value = ""; $("#replyText").value = "";
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#replyInbox").addEventListener("click", async (e) => {
  const rej = e.target.closest("[data-reply-reject]");
  if (rej) {
    if (!confirm("Send this department's fixed rejection message? Replies are never answered any other way.")) return;
    try {
      await api("", { action: "reply_reject", id: rej.dataset.replyReject });
      toast("Rejection sent. The writer was pointed to the contact form.");
      loadChoumi();
    } catch (err) { toast(err.message, true, 6000); }
    return;
  }
  const btn = e.target.closest("[data-reply-read]");
  if (!btn) return;
  try {
    await api("", { action: "reply_read", id: btn.dataset.replyRead });
    toast("Marked handled.");
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#contactInbox").addEventListener("click", async (e) => {
  const ack = e.target.closest("[data-contact-ack]"), read = e.target.closest("[data-contact-read]");
  if (!ack && !read) return;
  try {
    if (ack) { const r = await api("", { action: "contact_ack", id: ack.dataset.contactAck }); toast(`Acknowledgment queued for approval (${r.draft}).`); }
    else { await api("", { action: "contact_read", id: read.dataset.contactRead }); toast("Marked handled."); }
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#learnAddBtn").addEventListener("click", async () => {
  const note = $("#learnRuleText").value.trim(), dept = $("#learnDept").value;
  if (!note) { toast("Write a rule to pin first.", true); return; }
  try {
    await api("", { action: "learning_rule", dept, note });
    $("#learnRuleText").value = "";
    toast("Rule pinned to the learning engine.");
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

$("#learnConsolidateBtn").addEventListener("click", async () => {
  try {
    await api("", { action: "learning_consolidate" });
    toast("Learning rules consolidated.");
    loadChoumi();
  } catch (err) { toast(err.message, true, 6000); }
});

// ---- Njia Earn tab (docs/njia.md): read-only dashboard, checklist, ledger ----
const NJIA_DOT = { done: ["\u2713", "y", "Done"], progress: ["\u25D0", "", "In progress"], blocked: ["\u2717", "n", "Not yet"], unknown: ["\u25CB", "u", "Check yourself"] };
function njiaStepNumbers(step, V) {
  const n = step.numbers || {};
  if (step.key === "backup") return n.markedAt ? `Last copy ${esc(ago(n.markedAt))}${n.stale === true ? ", but channels changed since" : n.stale === false ? `, covers all ${num(n.current)} channels` : ", freshness unknown"}.` : "No copy marked yet.";
  if (step.key === "reserve") return n.confirmed === undefined ? "The node could not be read." : `${satsF(n.confirmed)} confirmed, ${satsF(n.unconfirmed)} unconfirmed. Floor ${satsF(10000)}${n.gap ? `, gap ${satsF(n.gap)}` : ", covered"}.`;
  if (step.key === "privacy") return `${n.decided ? "Decided." : "Not decided yet: pick A, B or C before the first public channel."}${n.aliasWarn ? " The alias names the business." : ""}`;
  if (step.key === "channels") return n.public === undefined ? "The node could not be read." : `${n.public} public active, ${n.pending || 0} opening${n.announced === null || n.announced === undefined ? "" : `, graph shows ${n.announced}`}.`;
  if (step.key === "fees") {
    if (!n.rows) return n.note || "The node could not be read.";
    return `<table><thead><tr><th>Channel</th><th>Base</th><th>PPM</th><th>Earns on 100k</th><th></th></tr></thead><tbody>${n.rows.map((r) => r.known
      ? `<tr><td><code>${esc(r.point)}</code></td><td>${num(r.baseMsat)} msat</td><td>${num(r.ppm)}</td><td>${satsF(r.earn100k)}</td><td>${r.def ? '<b class="err">Default</b>' : r.ok ? '<span class="ok">Fair</span>' : '<b class="err">Out of band</b>'}</td></tr>`
      : `<tr><td><code>${esc(r.point)}</code></td><td colspan="4">No policy seen</td></tr>`).join("")}</tbody></table>`;
  }
  if (step.key === "uptime") {
    if (n.samples === undefined) return "The node could not be read.";
    if (!n.peers) return n.note || "Waiting for samples.";
    const drops = n.peers.map((x) => x.flapsDay === null || x.flapsDay === undefined ? "?" : x.flapsDay).join(", ");
    return `${n.samples} days sampled, ${n.pct === null || n.pct === undefined ? "?" : `${n.pct}%`} reachable. Peer drops per day: ${esc(drops)} (must stay under 5). Slowest channel uptime: ${n.uptimeMin === null || n.uptimeMin === undefined ? "?" : `${n.uptimeMin}%`}.`;
  }
  if (step.key === "lease") return `${n.live || 0} live in the ledger.`;
  return "";
}
function njiaStepExtra(step, V) {
  if (step.key === "privacy" && step.status !== "done") return `<p class="row"><button type="button" class="btn" id="btnDecided">Decided: A, B or C is picked</button></p>`;
  if (step.key === "channels") {
    const est = V.feeRates ? Math.max(150, Math.round(V.feeRates.fast * 250)) : 1000;
    return `<p class="row"><input id="nodeActionSats" inputmode="numeric" value="${est}" style="max-width:9rem" aria-label="Expected chain fee in sats"> <button type="button" class="btn" id="btnNodeAction">Record expected chain fee</button></p>
    <p class="sm muted">About ${num(est)} sats at today's fast rate (estimate). Record it before opening, or the Deadman balance check may trip on the spend. Peer criteria: uptime over 98%, well connected, real volume, sane fees, different owners.</p>`;
  }
  if (step.key === "lease") return `<p class="sm muted">With no prices entered: 1,000,000 sats at 1% earns 10,000 sats once (estimate).</p>`;
  return "";
}
function renderNjiaSteps(V) {
  $("#njiaSteps").innerHTML = `<ul class="check">${(V.steps || []).map((st) => {
    const [mark, cls, word] = NJIA_DOT[st.status] || NJIA_DOT.unknown;
    return `<li><span class="m ${cls}"${cls ? "" : ' style="color:var(--warn)"'}>${mark}</span><span><b>${esc(st.title)}</b> <span class="sm muted">${esc(word)}</span><br>`
      + `<span class="sm">${esc(st.why)}</span><br><span class="sm">${njiaStepNumbers(st, V)}</span>`
      + (st.how ? `<br><span class="sm">${esc(st.how)}</span>` : "")
      + st.cmds.map((c) => `<br><code>${esc(c)}</code>`).join("")
      + st.checks.map((c) => `<br><span class="sm muted">Check: <code>${esc(c)}</code></span>`).join("")
      + njiaStepExtra(st, V) + `</span></li>`;
  }).join("")}</ul>`;
  $("#btnDecided")?.addEventListener("click", async () => {
    try { await api("", { action: "njia_settings", field: "decided", value: true }); toast("Privacy option marked decided."); loadNjia(); }
    catch (err) { toast(err.message, true, 6000); }
  });
  $("#btnNodeAction")?.addEventListener("click", async () => {
    try { await api("", { action: "node_action_record", sats: Number($("#nodeActionSats").value), reason: "njia channel open" }); toast("Chain fee recorded."); }
    catch (err) { toast(err.message, true, 6000); }
  });
}
function renderNjiaPrivacy(V) {
  const S = V.settings || {};
  $("#swIdentityState").innerHTML = S.identity ? "<b>On</b>" : "<b>Off</b>";
  $("#swNumbersState").innerHTML = S.numbers ? "<b>On</b>" : "<b>Off</b>";
  $("#cfIdentityWrap").hidden = S.identity; $("#btnIdentityOff").hidden = !S.identity;
  $("#cfNumbersWrap").hidden = S.numbers; $("#btnNumbersOff").hidden = !S.numbers;
  const alias = V.nodeInfo?.alias || "";
  const warn = S.identity && /altradits|stanley/i.test(alias);
  $("#aliasWarn").hidden = !warn;
  if (warn) $("#aliasWarn").textContent = `Your alias reads '${alias}'. The page now links this node to Altradits in public.`;
  $("#listingSaved").textContent = S.listingUrl ? `Saved: ${S.listingUrl} (public only while Identity is on)` : "No link saved.";
  if (!$("#listingUrl").value) $("#listingUrl").value = S.listingUrl || "";
  $("#setLog").innerHTML = (V.setlog || []).map((e) => `<li>${esc(ago(e.at))}: ${esc(e.field)} ${esc(String(e.from ?? "?"))} to ${esc(String(e.to ?? "?"))}</li>`).join("") || "<li>None yet.</li>";
}
function renderNjiaPreview(V) {
  const P = V.preview;
  if (!P) return;
  let h = `<p class="sm"><b>Visitors see${P.locked === false || V.locked === false ? "" : ""}:</b> ${esc(P.line || "")}</p><ul class="check">`;
  h += (P.stops || []).map((s) => `<li><span class="m ${s.done ? "y" : "u"}">${s.done ? "\u2713" : "\u25CB"}</span><span>${esc(s.key)}: ${s.done ? "Done" : "Not yet"}</span></li>`).join("");
  h += "</ul>";
  if (P.numbers) h += `<p class="sm">Routing this month: <b>${esc(P.numbers.routing)}</b>. Leases: <b>${esc(P.numbers.leases)}</b>. Public channels: <b>${esc(P.numbers.channels)}</b>.<br><span class="muted">${esc(P.numbers.note || "")}</span></p>`;
  if (P.identity) h += `<p class="sm">Alias: <b>${esc(P.identity.alias)}</b><br><code>${esc(P.identity.pubkey)}</code>${P.identity.onion ? `<br><code>${esc(P.identity.onion)}</code>` : ""}${P.identity.listingUrl ? `<br><a href="${esc(P.identity.listingUrl)}">${esc(P.identity.listingUrl)}</a>` : ""}<br><span class="muted">${esc(P.identity.note || "")}</span></p>`;
  $("#njiaPreview").innerHTML = h;
  $("#njiaPreview").hidden = false;
}
function renderNjiaDash(V) {
  const T = V.totals, R = V.reserve;
  $("#njiaKpis").innerHTML =
      kpi("Reading", V.node === "earning" ? "Earning node" : "Site node", "", "Which node this tab reads. Set NJIA_LND_* for a separate earning node.")
    + kpi("Channels", T ? `${T.channels} (${T.public} public, ${T.private} private)` : "\u2013", T ? judge(T.channels > 0) : "", "Public channels route and earn. Private ones only serve their two owners.")
    + kpi("Active", T ? `${T.active}${T.pending ? ` (+${T.pending} opening)` : ""}` : "\u2013", "", "Channels whose peer is online right now.")
    + kpi("You can send", T ? satsF(T.spendable) : "\u2013", "", "Local balance minus the locked reserve. See it yourself: ln-ro channelbalance.")
    + kpi("You can receive", T ? satsF(T.receivable) : "\u2013", "", "Remote balance minus the peer reserve. See it yourself: ln-ro channelbalance.")
    + kpi("On-chain reserve", R ? satsF(R.confirmed) : "\u2013", R ? judge(R.confirmed >= 10000) : "", R ? `Floor ${satsF(R.floor)}${R.gap ? `, gap ${satsF(R.gap)}` : ", covered"}. See it yourself: ln-ro walletbalance.` : "See it yourself: ln-ro walletbalance.")
    + kpi("Routing, 30 days", V.feeSums ? satsF(V.feeSums.month) : "\u2013", "", "From the fee report. See it yourself: ln-ro feereport.")
    + kpi("Forwards, 30 days", V.fwd ? num(V.fwd.count) : "\u2013", "", "Payments routed for others. See it yourself: ln-ro fwdinghistory --start_time=-30d.");
  $("#njiaHint").hidden = !V.readHint;
  if (V.readHint) $("#njiaHint").textContent = V.readHint;
  $("#njiaChan").querySelector("tbody").innerHTML = (V.perChannel || []).map((c) => `<tr><td><code>${esc(c.point)}</code>${c.active ? "" : ' <b class="err">offline</b>'}</td>`
    + `<td>${c.private ? "private" : "public"}</td><td>${satsF(c.capacity)}</td><td>${c.localShare}% yours</td><td>${satsF(c.spendable)}</td><td>${satsF(c.receivable)}</td>`
    + `<td>${c.uptimePct === null ? "\u2013" : `${c.uptimePct}%`}</td></tr>`).join("") || '<tr><td colspan="7">No channels read.</td></tr>';
  const reach = V.reach, bars = (reach?.days || []).map((d) => {
    const pct = d.checks ? Math.round((d.ok / d.checks) * 100) : null;
    return `<div style="flex:1;min-width:2px;background:${pct === null ? "var(--line)" : pct >= 98 ? "var(--ok)" : "var(--warn)"};height:${pct === null ? 4 : Math.max(6, Math.round(pct * 0.6))}px" title="${esc(d.day)}: ${d.ok}/${d.checks}"></div>`;
  }).join("");
  const drops = (V.peers || []).map((p) => `<tr><td><code title="${esc(p.pubkey)}">${esc(p.pubkey.slice(0, 16))}\u2026</code></td><td>${p.flapsDay === null || p.flapsDay === undefined ? "waiting for baseline" : `${p.flapsDay}/day`}</td><td>${p.pingMs ? `${num(p.pingMs)} ms` : "\u2013"}</td></tr>`).join("");
  $("#njiaReach").innerHTML = `<p class="sm">Site reachability measures the tunnel and the node together: ${reach && reach.pct !== null ? `<b>${reach.pct}%</b> over ${reach.samples} sampled days` : "no samples yet (needs NJIA=on)"}.</p>`
    + `<div style="display:flex;align-items:flex-end;gap:2px;height:36px" role="img" aria-label="Reachability per day">${bars}</div>`
    + (drops ? `<div class="scroll"><table><thead><tr><th>Peer</th><th>Drops</th><th>Ping</th></tr></thead><tbody>${drops}</tbody></table></div>` : "");
  $("#njiaFees").innerHTML = V.feeSums ? `<p class="sm">Earned: today <b>${satsF(V.feeSums.day)}</b>, 7 days <b>${satsF(V.feeSums.week)}</b>, 30 days <b>${satsF(V.feeSums.month)}</b>. See it yourself: <code>ln-ro feereport</code>.</p>` : '<p class="muted sm">No fee report read.</p>';
  $("#njiaFwd").innerHTML = V.fwd ? `<p class="sm">${num(V.fwd.count)} forwards moved ${satsF(V.fwd.volume)} and earned ${satsF(V.fwd.fees)} in 30 days.</p>` : '<p class="muted sm">No forwarding history read.</p>';
  $("#njiaTrend").innerHTML = V.trend ? trendHtml(V.trend) : "";
  $("#njiaMonthly").innerHTML = (V.monthly && V.monthly.length) ? `<div class="scroll"><table><thead><tr><th>Month</th><th>Routing fees</th><th>Forwards</th></tr></thead><tbody>${V.monthly.map((m) => `<tr><td>${esc(m.month)}</td><td>${satsF(m.fees)}</td><td>${num(m.count)}</td></tr>`).join("")}</tbody></table></div>` : "";
  const I = V.income || {};
  $("#njiaLeaseInc").innerHTML = `<div class="kpis">` + kpi("Leases, 30 days", satsF(I.month || 0), "", "Fees typed into the ledger below.")
    + kpi("Leases, 90 days", satsF(I.m3 || 0), "", "Same source.") + kpi("Leases, all time", satsF(I.all || 0), "", "Voided leases excluded.")
    + kpi("Chain fees on leases", satsF(I.chainFees || 0), "", "What the lease opens cost on-chain.")
    + kpi("Open lease capital", satsF(V.openCapital || 0), "", "Sizes of leases whose channel is still open.") + `</div>`;
}
function renderNjiaLedger(V) {
  $("#leaseTable").querySelector("tbody").innerHTML = (V.leases || []).map((l) => l.kind === "void"
    ? `<tr><td colspan="7"><s>Voided ${esc(l.voids || "")}: ${esc(l.reason || "")}</s></td><td></td></tr>`
    : `<tr${l.live ? "" : ' style="opacity:.55"'}><td>${esc(l.date)}${l.buyer ? `<br><span class="sm muted">${esc(l.buyer)}</span>` : ""}</td><td>${satsF(l.sizeSats)}</td><td>${satsF(l.feeSats)}</td><td>${num(l.termDays)}d</td><td>${esc(l.market)}</td>`
    + `<td>${esc(l.chan || "?")}</td><td>${l.yearlyPct === null || l.yearlyPct === undefined ? "\u2013" : `${l.yearlyPct}%`}</td>`
    + `<td>${l.live ? `<button type="button" class="btn" data-void="${esc(l.id)}">Void</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="8">No leases yet.</td></tr>';
  $("#priceEst").innerHTML = V.estimates ? `<p class="sm">From your ${esc(V.estimates.market)} entry of ${esc(V.estimates.from)} (estimate): a 1M channel earns ${satsF(V.estimates.fee1M)}, a 2M channel ${satsF(V.estimates.fee2M)}${V.estimates.yearlyPct === null ? "" : `, about ${V.estimates.yearlyPct}% a year`}.</p>` : "";
  $("#priceTable").querySelector("tbody").innerHTML = (V.prices || []).map((q) => `<tr${q.stale ? ' style="opacity:.55"' : ""}><td>${esc(q.date)}</td><td>${esc(q.market)}</td><td>${satsF(q.sizeSats)}</td>`
    + `<td>${q.priceSats === null || q.priceSats === undefined ? "\u2013" : satsF(q.priceSats)}</td>`
    + `<td>${q.ratePct === null || q.ratePct === undefined ? (q.ppm === null || q.ppm === undefined ? "\u2013" : `${num(q.ppm)} ppm`) : `${q.ratePct}%`}</td>`
    + `<td>${q.termDays === null || q.termDays === undefined ? "\u2013" : `${num(q.termDays)}d`}</td><td>${q.stale ? "stale" : ""}</td></tr>`).join("") || '<tr><td colspan="7">No quotes yet.</td></tr>';
}
function renderNjia(V) {
  $("#njiaOff").hidden = V.on !== false;
  renderNjiaPrivacy(V); renderNjiaSteps(V); renderNjiaDash(V); renderNjiaLedger(V);
  if (!$("#njiaPreview").hidden) renderNjiaPreview(V);
  const res = (V.steps || []).find((s) => s.key === "reserve");
  issue("njia-reserve", res && res.status === "blocked" ? "crit" : null, `Earn: on-chain reserve below ${satsF(10000)}.`, "earn:hEarnSteps");
  const priv = (V.steps || []).find((s) => s.key === "privacy");
  issue("njia-privacy", priv && priv.status === "blocked" ? "warn" : null, "Earn: a public channel names the business while the page hides it.", "earn:hEarnSteps");
}
async function loadNjia(force = false) {
  try {
    NJIA = await api("?view=njia" + (force ? "&refresh=1" : ""));
    njiaLoaded = true;
    renderNjia(NJIA);
  } catch (err) {
    if (!NJIA) $("#njiaSteps").innerHTML = `<p class="err sm">${esc(err.message)}</p>`;
    else toast(err.message, true, 4000);
  }
  stamp("#njiaAge");
}
// end loadNjia
$("#btnIdentity")?.addEventListener("click", async () => {
  try { await api("", { action: "njia_settings", field: "identity", value: true, confirm: $("#cfIdentity").value.trim() }); $("#cfIdentity").value = ""; toast("Identity is now public."); loadNjia(); }
  catch (err) { toast(err.message, true, 6000); }
});
$("#btnIdentityOff")?.addEventListener("click", async () => {
  try { await api("", { action: "njia_settings", field: "identity", value: false }); toast("Identity hidden."); loadNjia(); }
  catch (err) { toast(err.message, true, 6000); }
});
$("#btnNumbers")?.addEventListener("click", async () => {
  try { await api("", { action: "njia_settings", field: "numbers", value: true, confirm: $("#cfNumbers").value.trim() }); $("#cfNumbers").value = ""; toast("Numbers are now public."); loadNjia(); }
  catch (err) { toast(err.message, true, 6000); }
});
$("#btnNumbersOff")?.addEventListener("click", async () => {
  try { await api("", { action: "njia_settings", field: "numbers", value: false }); toast("Numbers hidden."); loadNjia(); }
  catch (err) { toast(err.message, true, 6000); }
});
$("#btnListing")?.addEventListener("click", async () => {
  try { await api("", { action: "njia_listing", url: $("#listingUrl").value.trim() }); toast("Listing link saved."); loadNjia(); }
  catch (err) { toast(err.message, true, 6000); }
});
$("#btnPreview")?.addEventListener("click", async () => { await loadNjia(); if (NJIA) renderNjiaPreview(NJIA); });
$("#fLease")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#leaseErr").textContent = "";
  const lease = { date: $("#lDate").value, market: $("#lMarket").value, sizeSats: $("#lSize").value, feeSats: $("#lFee").value,
    termDays: $("#lTerm").value, chainFeeSats: $("#lChainFee").value || 0, point: $("#lPoint").value.trim(), buyer: $("#lBuyer").value, note: $("#lNote").value };
  try { await api("", { action: "njia_lease", lease }); toast("Lease recorded."); loadNjia(); }
  catch (err) { $("#leaseErr").textContent = err.message; }
});
$("#leaseTable")?.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-void]");
  if (!b) return;
  const reason = ($("#leaseVoidReason")?.value || "").trim() || null;
  if (!reason) {
    if (!$("#leaseVoidReason")) b.closest("td").insertAdjacentHTML("beforeend", ` <input id="leaseVoidReason" placeholder="Why void?" style="max-width:10rem"> <button type="button" class="btn" id="leaseVoidGo">Void it</button>`);
    $("#leaseVoidReason").dataset.id = b.dataset.void;
    $("#leaseVoidReason").focus();
    return;
  }
});
document.addEventListener("click", async (e) => {
  if (e.target?.id !== "leaseVoidGo") return;
  const input = $("#leaseVoidReason");
  try { await api("", { action: "njia_lease_void", id: input.dataset.id, reason: input.value }); toast("Lease voided."); loadNjia(); }
  catch (err) { toast(err.message, true, 6000); }
});
$("#btnLeaseCsv")?.addEventListener("click", async () => {
  try {
    const res = await fetch("/api/admin?view=njia_csv", { headers: { Authorization: "Bearer " + token } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Download failed");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await res.blob()); a.download = "njia-ledger.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (err) { toast(err.message, true, 6000); }
});
$("#fPrice")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#priceErr").textContent = "";
  const price = { date: $("#pDate").value, market: $("#pMarket").value, sizeSats: $("#pSize").value, priceSats: $("#pPrice").value || null,
    ratePct: $("#pRate").value || null, ppm: $("#pPpm").value || null, termDays: $("#pTerm").value || null, note: $("#pNote").value };
  try { await api("", { action: "njia_price", price }); toast("Quote recorded."); loadNjia(); }
  catch (err) { $("#priceErr").textContent = err.message; }
});
try { const t = new Date().toISOString().slice(0, 10); if ($("#lDate") && !$("#lDate").value) $("#lDate").value = t; if ($("#pDate") && !$("#pDate").value) $("#pDate").value = t; } catch {}
// Kazi board moderation: waiting tasks with Approve, open tasks with Hide.
// Every task word goes through esc(); flags and word-screen notes show so a
// glance decides. Waiting tasks raise a "needs you" item until cleared.
const kaziMoney = (n, unit) => unit === "KES" ? `KSh ${num(n)}` : `${num(n)} SATS`;
function kaziCard(t, waiting) {
  const notes = [...(t.flags ? [`${t.flags} flag${t.flags === 1 ? "" : "s"}`] : []), ...(t.screenReasons || [])];
  return `<div class="panel" style="margin:.6rem 0" data-kazi="${esc(t.id)}">`
    + `<h3 class="sub">${esc(t.title)} · ${esc(kaziMoney(t.reward, t.unit))}</h3>`
    + `<p class="sm muted">${esc(t.location)} · ${esc(t.poster)} · ${esc(t.contact)} · ${esc(ago(t.createdAt))}</p>`
    + `<p style="white-space:pre-wrap">${esc(t.desc)}</p>`
    + (notes.length ? `<p class="sm"><b>Notes:</b> ${esc(notes.join(", "))}</p>` : "")
    + ((t.reasons || []).length ? `<p class="sm"><b>Flags:</b> ${esc(t.reasons.join(" | "))}</p>` : "")
    + `<div class="row"><button type="button" class="btn ${waiting ? "primary" : ""}" data-kazi-act="${waiting ? "approve" : "hide"}" data-id="${esc(t.id)}">${waiting ? "Approve" : "Hide"}</button></div></div>`;
}
async function loadKazi() {
  try {
    const { tasks } = await api("", { action: "kazi_list" });
    const waiting = tasks.filter((t) => t.status === "pending"), open = tasks.filter((t) => t.status === "open");
    $("#kaziPendingCount").textContent = waiting.length ? `${waiting.length} waiting` : "";
    $("#kaziOpenCount").textContent = open.length ? `${open.length} open` : "";
    $("#kaziPending").innerHTML = waiting.length ? waiting.map((t) => kaziCard(t, true)).join("") : '<p class="sm muted">Nothing waits. New tasks land here.</p>';
    $("#kaziOpen").innerHTML = open.length ? open.map((t) => kaziCard(t, false)).join("") : '<p class="sm muted">Nothing on the board.</p>';
    issue("kazi", waiting.length ? "soon" : null, `${waiting.length} Kazi task${waiting.length === 1 ? "" : "s"} wait${waiting.length === 1 ? "s" : ""} for review.`, "kazi:hKazi");
  } catch (err) { $("#kaziPending").innerHTML = `<p class="sm muted">${esc(err.message)}</p>`; }
}
document.querySelector('[data-pane="kazi"]').addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-kazi-act]");
  if (!btn) return;
  try {
    await api("", { action: btn.dataset.kaziAct === "approve" ? "kazi_approve" : "kazi_hide", id: btn.dataset.id });
    toast(btn.dataset.kaziAct === "approve" ? "Task approved. It is on the board." : "Task hidden.");
    loadKazi();
  } catch (err) { toast(err.message, true, 6000); }
});

// ---- kTown shops and their A4 posters. The QR is drawn here, on Stanley's
// screen, from the same link the shop's own app shows: nothing is sent anywhere.
let KTOWN = [];
// The poster: the Bitcoin mark (public domain) and "bitcoin" across the top,
// "Accepted here", the shop, a large framed QR with the Altradits logo in the
// middle, and an orange "Scan to pay" band ending in www.altradits.com.
// Same design as the "Bitcoin QR code template" kept outside the repo. The QR uses level H error correction (30%)
// so the centre logo covers well under what the code can lose and still scan.
const BTC_MARK = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="#F7931A"/><g transform="rotate(14 32 32)" fill="#fff"><path d="M22 14h4v6h-4zM30 14h4v6h-4zM22 44h4v6h-4zM30 44h4v6h-4z"/><path d="M18 19h17.5c6 0 9.5 3 9.5 7.6 0 3.2-1.8 5.2-4.4 6 3.4.7 5.6 3 5.6 6.8 0 5-3.8 8.6-10.2 8.6H18v-5h3.5V24H18zm9.5 5v7h7c2.4 0 3.8-1.3 3.8-3.5S36.9 24 34.5 24zm0 12v7.3h7.8c2.7 0 4.2-1.4 4.2-3.7s-1.5-3.6-4.2-3.6z"/></g></svg>';
const PHONE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2.5"/><path d="M11 18h2"/><path d="M9 7h2v2H9zM13 7h2v2h-2zM9 11h2v2H9z"/></svg>';
function posterQr(text) {
  const qr = window.qrcode(0, "H");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
}
function posterHtml(m) {
  return `<section class="poster"><div class="burst"></div><div class="ptop"><div class="brand">${BTC_MARK}<span class="word">bitcoin</span></div>`
    + `<p class="acc">Accepted here</p><p class="shop">${esc(m.shop)}</p></div>`
    + `<div class="frame"><div class="q">${posterQr(`${m.payUrl}?lightning=${m.lnurl}`)}</div><div class="mid"><img src="/assets/logo.png" alt="Altradits"></div></div>`
    + `<div class="band"><div class="scan">${PHONE_ICON}Scan to pay</div><div class="fine">Tunapokea Bitcoin · Any Lightning wallet · Shop gets M-Pesa</div>`
    + `<div class="sign">www.altradits.com</div></div></section>`;
}
// Stanley prints a poster only for a shop he visited, so printing secures it
// first (no 48-hour takeover). A shop that can't be secured is not printed.
async function secureShops(list) {
  for (const m of list) {
    if (m.securedAt) continue;
    const r = await api("", { action: "ktown_secure", id: m.id });
    m.claimed = true; m.securedAt = r.securedAt; m.securedBy = r.securedBy;
  }
}
async function printPosters(list) {
  if (!list.length) return;
  if (typeof window.qrcode !== "function") { toast("The QR maker didn't load. Refresh the page.", true); return; }
  try { await secureShops(list); } catch (err) { toast(`Not printed: ${err.message}`, true, 6000); loadKtown(); return; }
  renderKtown();
  $("#posters").innerHTML = list.map(posterHtml).join("");
  document.body.classList.add("posters-on");
  setTimeout(() => window.print(), 50);
}
window.addEventListener("afterprint", () => { document.body.classList.remove("posters-on"); $("#posters").innerHTML = ""; });

// ---- The poster as a ready-to-print A4 PDF: download it, or share it from a
// phone, and print with no settings to change (A4, no margins, full colour).
// The poster is laid out off-screen with the same HTML and styles the print
// uses, each part's place is measured, and the parts are drawn on an A4 canvas
// at 200 dpi. The canvas becomes a JPEG page in a small PDF written here: no
// library, nothing sent anywhere.
const A4_PT = [595.28, 841.89], PDF_DPI = 200;
const loadImage = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("An image for the poster didn't load.")); i.src = src; });
const svgImage = (svg) => loadImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.includes("xmlns=") ? svg : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"')));
function roundRect(cx, x, y, w, h, r) { cx.beginPath(); if (cx.roundRect) cx.roundRect(x, y, w, h, r); else cx.rect(x, y, w, h); }
// Text centred in its box, wrapped the way the page wrapped it.
function drawText(cx, el, box, k) {
  const st = getComputedStyle(el);
  cx.font = `${st.fontWeight} ${parseFloat(st.fontSize) * k}px ${st.fontFamily}`;
  cx.fillStyle = st.color;
  if ("letterSpacing" in cx) cx.letterSpacing = st.letterSpacing === "normal" ? "0px" : `${parseFloat(st.letterSpacing) * k}px`;
  cx.textAlign = "center"; cx.textBaseline = "middle";
  const text = st.textTransform === "uppercase" ? el.textContent.toUpperCase() : el.textContent;
  const lines = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && cx.measureText(`${last} ${word}`).width <= box.w + 1) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const lh = box.h / Math.max(1, lines.length);
  lines.forEach((l, n) => cx.fillText(l, box.x + box.w / 2, box.y + lh * (n + .5)));
}
async function posterCanvas(m, logo) {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-400mm;top:0;pointer-events:none";
  host.setAttribute("aria-hidden", "true");
  host.innerHTML = posterHtml(m);
  document.body.append(host);
  try {
    await document.fonts.ready;
    const p = host.querySelector(".poster"), P = p.getBoundingClientRect();
    const W = Math.round(210 / 25.4 * PDF_DPI), H = Math.round(297 / 25.4 * PDF_DPI), k = W / P.width, mm = P.width / 210;
    const at = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - P.left) * k, y: (r.top - P.top) * k, w: r.width * k, h: r.height * k }; };
    const q = (s) => p.querySelector(s);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const cx = cv.getContext("2d");
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, W, H);
    // The sunburst: 6-degree orange rays from 40 mm below the top of its area.
    const b = at(q(".burst")), ox = b.x + b.w / 2, oy = b.y + 40 * mm * k, R = Math.hypot(W, H);
    // Drawn on its own layer, then faded out towards its lower edge (as the page's mask does).
    const rays = document.createElement("canvas"); rays.width = W; rays.height = H;
    const rx = rays.getContext("2d");
    rx.fillStyle = "rgba(247,147,26,.22)";
    for (let a = 0; a < 360; a += 12) {
      const t0 = (a - 90) * Math.PI / 180, t1 = (a + 6 - 90) * Math.PI / 180;
      rx.beginPath(); rx.moveTo(ox, oy); rx.lineTo(ox + R * Math.cos(t0), oy + R * Math.sin(t0)); rx.lineTo(ox + R * Math.cos(t1), oy + R * Math.sin(t1)); rx.closePath(); rx.fill();
    }
    const fade = rx.createLinearGradient(0, b.y, 0, b.y + b.h);
    fade.addColorStop(0, "#000"); fade.addColorStop(.55, "#000"); fade.addColorStop(1, "rgba(0,0,0,0)");
    rx.globalCompositeOperation = "destination-in"; rx.fillStyle = fade; rx.fillRect(0, 0, W, H);
    cx.drawImage(rays, 0, 0);
    // The Bitcoin mark, "bitcoin", "Accepted here" and the shop's name.
    const mark = q(".brand svg"), mb = at(mark);
    cx.drawImage(await svgImage(mark.outerHTML), mb.x, mb.y, mb.w, mb.h);
    for (const s of [".word", ".acc", ".shop"]) drawText(cx, q(s), at(q(s)), k);
    // The frame: a pale orange ring, a white gap, the orange border, then the code.
    const f = at(q(".frame")), r = 9 * mm * k, bw = 2.2 * mm * k;
    const ring = (d, rr, colour) => { roundRect(cx, f.x - d, f.y - d, f.w + 2 * d, f.h + 2 * d, rr); cx.fillStyle = colour; cx.fill(); };
    ring(4 * mm * k, r + 4 * mm * k, "rgba(247,147,26,.6)");
    ring(3 * mm * k, r + 3 * mm * k, "#fff");
    ring(0, r, "#F7931A");
    roundRect(cx, f.x + bw, f.y + bw, f.w - 2 * bw, f.h - 2 * bw, Math.max(0, r - bw)); cx.fillStyle = "#fff"; cx.fill();
    const code = q(".q svg"), cb = at(code);
    cx.imageSmoothingEnabled = false; // crisp modules
    cx.drawImage(await svgImage(code.outerHTML), cb.x, cb.y, cb.w, cb.h);
    cx.imageSmoothingEnabled = true;
    const mid = at(q(".mid")), lb = at(q(".mid img"));
    roundRect(cx, mid.x, mid.y, mid.w, mid.h, 4 * mm * k); cx.fillStyle = "#fff"; cx.fill();
    cx.drawImage(logo, lb.x, lb.y, lb.w, lb.h);
    // The orange band: "Scan to pay" with the phone, the fine print, the website.
    const band = at(q(".band")), g = cx.createLinearGradient(0, band.y, 0, band.y + band.h);
    g.addColorStop(0, "#FFA02E"); g.addColorStop(.45, "#F7931A"); g.addColorStop(1, "#F7931A");
    cx.fillStyle = g; cx.fillRect(band.x, band.y, band.w, band.h);
    const phone = q(".scan svg");
    if (phone) { const pb = at(phone); cx.drawImage(await svgImage(phone.outerHTML), pb.x, pb.y, pb.w, pb.h); }
    // "Scan to pay" sits right of the phone: draw it in the text's own box.
    const scan = q(".scan"), sr = document.createRange(); sr.selectNodeContents(scan); if (phone) sr.setStartAfter(phone);
    const tr = sr.getBoundingClientRect();
    drawText(cx, scan, { x: (tr.left - P.left) * k, y: (tr.top - P.top) * k, w: tr.width * k, h: tr.height * k }, k);
    for (const s of [".fine", ".sign"]) drawText(cx, q(s), at(q(s)), k);
    return cv;
  } finally { host.remove(); }
}
// A PDF with one full-bleed A4 page per JPEG.
function pdfFromJpegs(pages) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let length = 0;
  const put = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); length += b.length; };
  const obj = (n, body, stream) => {
    offsets[n] = length;
    put(`${n} 0 obj\n${body}\n`);
    if (stream) { put("stream\n"); put(stream); put("\nendstream\n"); }
    put("endobj\n");
  };
  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const [pw, ph] = A4_PT, kids = pages.map((_, n) => `${3 + n * 3} 0 R`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  pages.forEach((pg, n) => {
    const page = 3 + n * 3, content = page + 1, image = page + 2;
    const draw = enc.encode(`q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`);
    obj(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`);
    obj(content, `<< /Length ${draw.length} >>`, draw);
    obj(image, `<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>`, pg.jpeg);
  });
  const count = 3 + pages.length * 3, xref = length;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
const slugOf = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "shop";
// The finished PDF: Download and Share buttons, so each starts from a click
// (a browser shares only straight after one, and the PDF takes a moment).
function pdfReady(file) {
  document.getElementById("pdfReady")?.remove();
  const box = document.createElement("div");
  box.id = "pdfReady";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Poster PDF ready");
  box.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:60;max-width:min(420px,calc(100vw - 32px));background:var(--card,#fff);color:inherit;border:1px solid var(--line,#ddd);border-radius:14px;padding:14px 16px;box-shadow:0 12px 32px -12px rgba(15,27,45,.45)";
  const canShare = !!navigator.canShare?.({ files: [file] });
  box.innerHTML = `<p style="margin:0 0 4px;font-weight:700">PDF ready</p><p class="sm muted" style="margin:0 0 10px">${esc(file.name)} · A4, no margins: it prints as it is.${canShare ? "" : " This browser can't share files: download it, then send it."}</p>`
    + `<div class="row"><button type="button" class="btn primary" data-pdf-act="download">Download</button>${canShare ? '<button type="button" class="btn" data-pdf-act="share">Share</button>' : ""}<button type="button" class="btn" data-pdf-act="close">Close</button></div>`;
  box.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-pdf-act]")?.dataset.pdfAct;
    if (act === "download") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file); a.download = file.name;
      document.body.append(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      toast(`Downloaded ${file.name}.`);
    } else if (act === "share") {
      try { await navigator.share({ files: [file], title: file.name }); toast("Shared."); }
      catch (err) { if (err?.name !== "AbortError") toast(`Not shared: ${err.message || "this browser refused"}. Download it instead.`, true, 6000); }
    } else if (act === "close") box.remove();
  });
  document.body.append(box);
  box.querySelector("[data-pdf-act]").focus();
  toast("PDF ready.");
}
async function posterPdf(list) {
  if (!list.length) return;
  if (typeof window.qrcode !== "function") { toast("The QR maker didn't load. Refresh the page.", true); return; }
  try { await secureShops(list); } catch (err) { toast(`No PDF made: ${err.message}`, true, 6000); loadKtown(); return; }
  renderKtown();
  toast(list.length > 1 ? `Making the PDF of ${list.length} posters…` : "Making the PDF…", false, 0);
  try {
    const logo = await loadImage("/assets/logo.png");
    const pages = [];
    for (const m of list) {
      const cv = await posterCanvas(m, logo);
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", .95));
      if (!blob) throw new Error("This browser couldn't draw the poster.");
      pages.push({ w: cv.width, h: cv.height, jpeg: new Uint8Array(await blob.arrayBuffer()) });
    }
    const name = list.length > 1 ? `ktown-posters-${new Date().toISOString().slice(0, 10)}.pdf` : `ktown-poster-${slugOf(list[0].shop)}.pdf`;
    const file = new File([pdfFromJpegs(pages)], name, { type: "application/pdf" });
    pdfReady(new File([pdfFromJpegs(pages)], name, { type: "application/pdf" }));
  } catch (err) { toast(`No PDF made: ${err.message}`, true, 6000); }
}
// Secured: Stanley secured it, or a matched first payment claimed it. Either
// way the 48-hour takeover can't take the number.
function renderKtown() {
  const shops = KTOWN;
  $("#ktownList").innerHTML = shops.length ? `<table><thead><tr><th>Shop</th><th>M-Pesa name</th><th>Phone ends</th><th>Paid</th><th>Joined</th><th>Number</th><th></th></tr></thead><tbody>${shops.map((m, i) =>
    `<tr><td>${esc(m.shop)}${m.verified ? "" : ' <span class="muted sm">(not confirmed)</span>'}</td><td>${esc(m.mpesaName)}</td><td>…${esc(m.phoneEnd)}</td><td>${esc(String(m.paidCount))}</td><td>${esc(String(m.createdAt || "").slice(0, 10))}</td>`
    + `<td>${m.claimed ? "Secured" : '<span class="muted">Not secured</span>'}</td>`
    + `<td><button type="button" class="btn" data-poster="${i}">Print poster</button> <button type="button" class="btn" data-pdf="${i}">PDF</button> ${m.claimed ? "" : `<button type="button" class="btn" data-secure="${i}">Secure</button> `}<button type="button" class="btn" data-resetpin="${i}">Reset PIN</button> <button type="button" class="btn" data-delshop="${i}">Delete</button></td></tr>`).join("")}</tbody></table>`
    : '<p class="sm muted">No shops yet. They appear here as soon as they register at altradits.com/ktown.</p>';
}
async function loadKtown() {
  try {
    const { shops, max } = await api("", { action: "ktown_shops" });
    KTOWN = shops;
    CK.shopsLoaded = true; CK.ktownMax = max; renderCockpit();
    $("#ktownCount").textContent = `${shops.length} of ${max} places`;
    renderKtown();
    issue("ktown", shops.length >= max ? "soon" : null, `kTown is full: ${shops.length} of ${max} places. Raise KTOWN_MAX_MERCHANTS to let more shops in.`, "ktown:hKtown");
  } catch (err) { $("#ktownList").innerHTML = `<p class="sm muted">${esc(err.message)}</p>`; }
}
$("#ktownList").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-poster],[data-pdf],[data-secure],[data-resetpin],[data-delshop]");
  if (!btn) return;
  if (btn.dataset.delshop !== undefined) {
    const m = KTOWN[Number(btn.dataset.delshop)];
    if (!m) return;
    const typed = prompt(`Delete "${m.shop}"? Its QR stops working and its phones are signed out. Its record is archived and its payments are kept. Type the shop name to confirm:`);
    if (typed === null) return;
    btn.disabled = true;
    try {
      await api("", { action: "ktown_delete", id: m.id, confirm: typed });
      toast(`"${m.shop}" deleted. Its record is archived and its payments are kept.`);
      loadKtown();
    } catch (err) { toast(err.message, true, 6000); btn.disabled = false; }
    return;
  }
  if (btn.dataset.poster !== undefined) return printPosters([KTOWN[Number(btn.dataset.poster)]]);
  if (btn.dataset.pdf !== undefined) { btn.disabled = true; await posterPdf([KTOWN[Number(btn.dataset.pdf)]]); btn.disabled = false; return; }
  if (btn.dataset.secure !== undefined) {
    const m = KTOWN[Number(btn.dataset.secure)];
    if (!m || !confirm(`Secure "${m.shop}"? Do this only for a shop you visited. Its number can then never be taken over.`)) return;
    btn.disabled = true;
    try { await secureShops([m]); toast(`"${m.shop}" is secured.`); renderKtown(); } catch (err) { toast(err.message, true, 6000); btn.disabled = false; }
    return;
  }
  const m = KTOWN[Number(btn.dataset.resetpin)];
  if (!m || !confirm(`Reset the PIN of "${m.shop}"? The shop keeps its QR. Its phones are signed out and you get a temporary PIN to give the owner.`)) return;
  btn.disabled = true;
  try {
    const r = await api("", { action: "ktown_reset_pin", id: m.id });
    // Shown once, on Stanley's screen only: never logged, never stored.
    toast(`Temporary PIN for "${m.shop}": ${r.pin}. Give it to the owner in person. They set their own in Settings.`, false, 0);
  } catch (err) { toast(err.message, true, 6000); }
  btn.disabled = false;
});
$("#ktownPrintAll").addEventListener("click", () => {
  if (KTOWN.some((m) => !m.claimed) && !confirm("Printing secures every shop listed here: their numbers can never be taken over. Print only for shops you visited. Go on?")) return;
  printPosters(KTOWN);
});
$("#ktownPdfAll").addEventListener("click", () => {
  if (KTOWN.some((m) => !m.claimed) && !confirm("Making the PDF secures every shop listed here: their numbers can never be taken over. Do this only for shops you visited. Go on?")) return;
  posterPdf(KTOWN);
});
$("#ktownReload").addEventListener("click", loadKtown);

// ---- The cockpit: what matters, first on the Overview (#519).
// A health strip (node, online time, sending power, on-chain), one table of
// Ye₿ente and kTown over the last 30 days against the 30 before, earnings by
// source, and why payments out failed. Each part fills in as its data arrives.
// Trends show only where there is something to compare; colours carry a word.
const CK_DAYS = 30;
const pctChange = (now, before) => {
  if (now === null || now === undefined || !before) return null; // nothing to compare yet
  const p = Math.round(((now - before) / before) * 100);
  return { text: `${p > 0 ? "+" : ""}${p}%`, dir: Math.sign(p) };
};
// A per-day line: muted ink, today's point in Bitcoin orange. Hover (or focus
// and use the arrow keys) to read any day: a guide, a dot and the value appear.
function spark(points, label, fmt = num) {
  if (!points || points.length < 2) return "";
  const v = points.map((p) => Number(p.v) || 0), max = Math.max(1, ...v), w = 120, h = 26, step = w / (v.length - 1);
  const xy = v.map((x, i) => [+(i * step).toFixed(1), +(h - 3 - (x / max) * (h - 6)).toFixed(1)]);
  const last = xy[xy.length - 1];
  const data = JSON.stringify(points.map((p, i) => [p.label, fmt(p.v), xy[i][0], xy[i][1]]));
  return `<svg class="ck-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" tabindex="0" role="img" aria-label="${esc(label)}. Use the arrow keys to read each day." data-pts="${esc(data)}">`
    + `<polygon class="ck-area" points="0,${h} ${xy.map(([x, y]) => `${x},${y}`).join(" ")} ${w},${h}"/><polyline points="${xy.map(([x, y]) => `${x},${y}`).join(" ")}"/><line class="ck-guide" x1="0" x2="0" y1="0" y2="${h}" visibility="hidden"/>`
    + `<circle class="ck-now" cx="${last[0]}" cy="${last[1]}" r="2.4"/><circle class="ck-hov" r="2.8" visibility="hidden"/></svg>`;
}
const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const statusWord = (s) => (s ? `<span class="ck-st ${s}">${s === "good" ? "Good" : s === "warn" ? "Watch" : "Act"}</span>` : "");
// The number large, its unit small beside it, so "1,650,000 sats" stays on one line.
const unitHtml = (v) => { const t = String(v), m = /^([\d.,]+) (sats)$/.exec(t) || /^(KSh) ([\d.,]+)$/.exec(t); return `<span class="ck-n">${!m ? esc(t) : m[1] === "KSh" ? `<span class="ck-u">KSh</span>${esc(m[2])}` : `${esc(m[1])}<span class="ck-u">${m[2]}</span>`}</span>`; };
// One tile of the at-a-glance grid (the merged design, #525): a status edge,
// the label, the number with its change, a line of context, and a trend or bar
// that can be read by hover or keyboard. A word always sits beside the colour.
function ckTile({ label, value, sub, state, change, upIsBad, trend, trendLabel, fmt, extra = "", go, wait, error, opens }) {
  if (wait) return `<div class="ck-tile ck-wait" aria-busy="true"><span class="ck-l">${esc(label)}</span><span class="ck-v">…</span><span class="ck-s">Loading</span></div>`;
  if (error) return `<a class="ck-tile warn" href="#${esc(go.split(":")[0])}" data-go="${esc(go)}"><span class="ck-l">${esc(label)}</span><span class="ck-v">–</span><span class="ck-s">${esc(error)}</span></a>`;
  const good = change && change.dir ? (change.dir > 0) !== Boolean(upIsBad) : null;
  const chip = change ? `<span class="ck-d ${good === null ? "" : good ? "up" : "down"}" title="Against the 30 days before">${change.dir > 0 ? "↑" : change.dir < 0 ? "↓" : ""} ${esc(change.text)}</span>` : "";
  return `<a class="ck-tile${state ? ` ${state}` : ""}" href="#${esc(go.split(":")[0])}" data-go="${esc(go)}"${opens ? ' data-opens="1"' : ""}>`
    + `<span class="ck-l">${esc(label)}${statusWord(state)}</span><span class="ck-row"><span class="ck-v">${unitHtml(value)}</span>${chip}</span>`
    + (sub ? `<span class="ck-s">${esc(sub)}</span>` : "") + extra + (trend ? spark(trend, trendLabel || label, fmt) : "") + `</a>`;
}
// Bars on one scale, one hue, the figure on the right.
function meterList(rows, fmt, empty) {
  const max = Math.max(1, ...rows.map((r) => r.v || 0));
  return rows.length ? `<ul class="ck-meters">${rows.map((r) => `<li><span class="ck-mn">${esc(r.name)}${r.note ? ` <span class="muted">${esc(r.note)}</span>` : ""}</span>`
    + `<span class="ck-mb" data-tip="${esc(r.name)}: ${esc(fmt(r.v))}"><i style="width:${r.v ? Math.max(2, Math.round((r.v / max) * 100)) : 0}%"></i></span><span class="ck-mf">${esc(fmt(r.v))}</span></li>`).join("")}</ul>`
    : `<p class="sm muted">${esc(empty)}</p>`;
}
function renderCockpit() {
  const box = document.getElementById("cockpit");
  if (!box) return;
  const { D, P, L, B, C } = CK, tiles = [];
  const col = (k) => C.series.map((d) => ({ label: dayLabel(d.day), v: d[k] }));
  // Row 1: is everything working right now?
  const N = D?.node;
  tiles.push(!D ? ckTile({ label: "Node", wait: !CK.Derr, error: CK.Derr, go: "node:hNode" })
    : !N || N.error ? ckTile({ label: "Node", value: "Not answering", state: "crit", sub: "Wake the Mac and check LND and the tunnel.", go: "node:hNode" })
    : ckTile({ label: "Node", value: N.synced ? "Synced" : "Catching up", state: N.synced && N.activeChannels > 0 ? "good" : "warn", sub: `Block ${num(N.blockHeight)} · ${num(N.activeChannels)} channel${N.activeChannels === 1 ? "" : "s"} · ${num(N.peers)} peer${N.peers === 1 ? "" : "s"}`, go: "node:hNode" }));
  const R = C?.reach;
  if (!C) tiles.push(ckTile({ label: "Online, 14 days", wait: !CK.Cerr, error: CK.Cerr, go: "earn:" }));
  else if (!C.reachOn || !R?.samples) tiles.push(ckTile({ label: "Online, 14 days", value: "Not measured", sub: "Set NJIA=on in DirectAdmin: the server then checks the node every 5 minutes.", go: "earn:" }));
  else {
    const bars = R.days.filter((d) => d.checks).map((d) => { const p = Math.round((d.ok / d.checks) * 100); return `<i style="height:${Math.max(4, p)}%" tabindex="0" data-tip="${esc(dayLabel(d.day))}: ${p}% reached (${num(d.ok)} of ${num(d.checks)} checks)"></i>`; }).join("");
    const last3 = R.days.slice(-3).filter((d) => d.checks), recent = last3.length ? Math.round((last3.reduce((t, d) => t + d.ok, 0) / last3.reduce((t, d) => t + d.checks, 0)) * 100) : null;
    tiles.push(ckTile({ label: "Online, 14 days", value: `${R.pct}%`, state: R.pct >= 98 ? "good" : R.pct >= 90 ? "warn" : "crit", sub: `${recent === null ? "" : `Last 3 days ${recent}%. `}Routing needs 98%.`,
      extra: `<span class="ck-days" role="img" aria-label="Share of checks that reached the node, per day">${bars}<b class="ck-goal" style="bottom:98%"></b></span>`, go: "earn:" }));
  }
  tiles.push(!P ? ckTile({ label: "Sending power", wait: true, go: "channels:hPower" }) : (() => {
    const share = P.spendable > 0 ? Math.min(100, Math.round((P.owedSats / P.spendable) * 100)) : 100;
    return ckTile({ label: "Sending power", value: satsF(P.spendable), state: P.spendable < 1000 || !P.covered ? "crit" : share > 80 ? "warn" : "good",
      sub: P.covered ? `Covers the ${satsF(P.owedSats)} wallets hold (${share}%).` : `Short: wallets hold ${satsF(P.owedSats)}.`,
      extra: `<span class="ck-meter" role="img" aria-label="Wallet balances use ${share}% of sending power" data-tip="Wallet balances use ${share}% of what the node can send"><i style="width:${share}%"></i></span>`, go: "channels:hPower" });
  })());
  const on = OVERVIEW?.details?.onchain, onSats = Number(on?.confirmed) || 0;
  tiles.push(!on ? ckTile({ label: "On-chain", wait: !D || !CK.Derr, error: D ? null : CK.Derr, go: "money:" })
    : ckTile({ label: "On-chain", value: satsF(onSats), state: onSats >= 10000 ? "good" : "warn", sub: onSats >= 10000 ? "Enough for fees if a channel closes." : "Keep 10,000 sats here for fees if a channel ever closes.", go: "money:" }));
  // Row 2: Ye₿ente, last 30 days.
  if (!C) for (const label of ["Held for wallets", "New wallets", "Active wallets", "Money in"]) tiles.push(ckTile({ label, wait: !CK.Cerr, error: CK.Cerr, go: "yebente:hAll" }));
  else {
    const T = C.totals, Pv = C.previous;
    tiles.push(ckTile({ label: "Held for wallets", value: satsF(C.heldSats), sub: `${num(C.wallets)} wallets${ksh(C.heldSats) ? ` · ${ksh(C.heldSats)}` : ""}. Users' money.`, go: "yebente:hAll" }));
    tiles.push(ckTile({ label: "New wallets, 30 days", value: num(T.newWallets), change: pctChange(T.newWallets, Pv.newWallets), sub: Pv.newWallets ? `${num(Pv.newWallets)} the 30 days before` : "First 30 days measured", trend: col("newWallets"), trendLabel: "New wallets per day", go: "yebente:hAll" }));
    tiles.push(ckTile({ label: "Active wallets, 30 days", value: num(T.active), change: pctChange(T.active, Pv.active), sub: "Used at least once", trend: col("active"), trendLabel: "Wallets active per day", go: "yebente:hAct" }));
    tiles.push(ckTile({ label: "Money in, 30 days", value: satsF(T.depositSats), change: pctChange(T.depositSats, Pv.depositSats), sub: `${num(T.deposits)} deposits${ksh(T.depositSats) ? ` · ${ksh(T.depositSats)}` : ""}`, trend: col("depositSats"), fmt: satsF, trendLabel: "Sats deposited per day", go: "yebente:hAct" }));
    // Row 3: money out, earnings, kTown, what is stuck.
    const tried = T.sends + T.failedSends, failPct = tried ? Math.round((T.failedSends / tried) * 100) : 0;
    tiles.push(ckTile({ label: "Money out, 30 days", value: satsF(T.sentSats), state: failPct >= 20 ? "crit" : failPct >= 10 ? "warn" : "", change: pctChange(T.sentSats, Pv.sentSats), sub: `${num(T.sends)} paid · ${num(T.failedSends)} failed (${failPct}%)`, trend: col("sentSats"), fmt: satsF, trendLabel: "Sats sent per day", go: "yebente:hDest" }));
  }
  tiles.push(!L ? ckTile({ label: "Profit", wait: true, go: "money:hPnl" })
    : ckTile({ label: `${L.net >= 0 ? "Profit" : "Loss"}, ${L.days} days`, value: satsF(Math.abs(L.net)), state: L.net >= 0 ? "good" : "warn", sub: `Earned ${satsF(L.earned.total)} · spent ${satsF(L.spent.total)}`, trend: L.trend ? L.trend.map((d) => ({ label: dayLabel(d.day), v: d.fees })) : null, fmt: satsF, trendLabel: "Routing fees per day", go: "money:hPnl" }));
  if (C?.ktown) {
    const K = C.ktown;
    tiles.push(ckTile({ label: "kTown payments, 30 days", value: satsF(K.total.sats), state: "", change: pctChange(K.total.sats, K.previous.sats), sub: `${num(K.total.payments)} paid${CK.shopsLoaded ? ` · ${num(KTOWN.length)}${CK.ktownMax ? ` of ${num(CK.ktownMax)}` : ""} shops` : ""}${K.stuck ? ` · ${num(K.stuck)} invoices unpaid` : ""}`, trend: K.series.map((d) => ({ label: dayLabel(d.day), v: d.sats })), fmt: satsF, trendLabel: "kTown sats paid per day", go: "ktown:hKtown" }));
  }
  if (C?.open) {
    const O = C.open, count = O.payments.count + O.buys.count + O.payouts.count, late = O.payments.late + O.buys.late + O.payouts.late;
    tiles.push(ckTile({ label: "Open right now", value: count ? `${num(count)} waiting` : "Nothing waiting", state: late ? "warn" : "good", sub: late ? `${num(late)} longer than usual. Details below.` : `${num(O.payments.count)} payments out · ${num(O.buys.count)} buys · ${num(O.payouts.count)} payouts`, go: "overview:hCockpit", opens: true }));
  }
  if (B?.configured) tiles.push(ckTile({ label: "M-Pesa payout float", value: kshF(Math.max(0, B.roomKes)), state: !B.on ? "" : B.roomKes <= 0 ? "crit" : B.open.length ? "warn" : "good", sub: `${num(B.open.length)} waiting for Safaricom${B.on ? "" : " · switched off"}`, go: "yebente:hB2c" }));
  // The details, below the glance: the full comparison, what is open, earnings and failures.
  let details = "";
  if (C) {
    const S = C.series, T = C.totals, Pv = C.previous;
    const rows = [
      { name: "New wallets", go: "yebente:hAll", now: T.newWallets, before: Pv.newWallets, pts: col("newWallets") },
      { name: "Active wallets", go: "yebente:hAct", now: T.active, before: Pv.active, pts: col("active") },
      { name: "Money in", go: "yebente:hAct", now: T.depositSats, before: Pv.depositSats, pts: col("depositSats"), fmt: satsF, note: `${num(T.deposits)} deposits` },
      { name: "Money out", go: "yebente:hDest", now: T.sentSats, before: Pv.sentSats, pts: col("sentSats"), fmt: satsF, note: `${num(T.sends)} payments` },
      { name: "Failed payments out", go: "yebente:hDest", now: T.failedSends, before: Pv.failedSends, pts: col("failedSends"), upIsBad: true },
    ];
    if (C.ktown) rows.push({ name: "kTown payments", go: "ktown:hKtown", now: C.ktown.total.sats, before: C.ktown.previous.sats, pts: C.ktown.series.map((d) => ({ label: dayLabel(d.day), v: d.sats })), fmt: satsF, note: `${num(C.ktown.total.payments)} paid` });
    if (CK.shopsLoaded) {
      const start = Date.parse(`${S[0].day}T00:00:00+03:00`), per = S.map((d) => ({ label: dayLabel(d.day), v: 0 })); let before = 0;
      for (const m of KTOWN) { const i = Math.floor((Date.parse(m.createdAt) - start) / 864e5); if (i >= 0 && i < per.length) per[i].v++; else if (i < 0 && i >= -CK_DAYS) before++; }
      rows.push({ name: "New kTown shops", go: "ktown:hKtown", now: per.reduce((t, p) => t + p.v, 0), before, pts: per });
    }
    const table = `<table class="ck-table"><thead><tr><th scope="col">Last ${CK_DAYS} days</th><th scope="col">Total</th><th scope="col">${CK_DAYS} days before</th><th scope="col">Change</th><th scope="col">Per day</th></tr></thead><tbody>`
      + rows.map((r) => {
        const f = r.fmt || num, ch = pctChange(r.now, r.before), good = ch && ch.dir ? (ch.dir > 0) !== Boolean(r.upIsBad) : null;
        return `<tr><th scope="row"><a href="#${esc(r.go.split(":")[0])}" data-go="${esc(r.go)}">${esc(r.name)}</a>${r.note ? `<span>${esc(r.note)}</span>` : ""}</th>`
          + `<td>${esc(f(r.now))}</td><td class="muted">${esc(f(r.before))}</td>`
          + `<td>${ch ? `<span class="ck-ch ${good === null ? "" : good ? "up" : "down"}">${ch.dir > 0 ? "↑" : ch.dir < 0 ? "↓" : ""} ${esc(ch.text)}</span>` : '<span class="muted" title="Nothing in the 30 days before to compare with">New</span>'}</td>`
          + `<td>${spark(r.pts, `${r.name} per day, last ${CK_DAYS} days`, f)}</td></tr>`;
      }).join("") + "</tbody></table>";
    const O = C.open, K = C.ktown || { stuck: 0 };
    const line = (label, g, unit, late, go) => `<li class="${g.late ? "late" : ""}"><a href="#${esc(go.split(":")[0])}" data-go="${esc(go)}">${esc(label)}</a><span>${g.count ? `${esc(num(g.count))}${unit ? ` · ${esc(unit(g.amount))}` : ""}${g.late ? ` · <b>${esc(num(g.late))} over ${esc(late)}</b>` : ""}` : '<span class="muted">none</span>'}</span></li>`;
    const openNow = O ? `<ul class="ck-open">${line("Lightning payments out in progress", O.payments, satsF, "10 min", "yebente:hAll")}${line("M-Pesa and card buys waiting", O.buys, kshF, "30 min", "yebente:hAll")}${line("Direct M-Pesa payouts waiting", O.payouts, kshF, "15 min", "yebente:hB2c")}`
      + `<li><a href="#ktown" data-go="ktown:hKtown">kTown invoices not paid after 1 hour</a><span>${K.stuck ? `${esc(num(K.stuck))} <span class="muted">(usually abandoned; paid ones are confirmed hourly)</span>` : '<span class="muted">none</span>'}</span></li></ul>` : "";
    const earned = !L ? '<p class="sm muted">Loading…</p>' : meterList([
      { name: "Routing fees", v: L.earned.routing, note: `${num(L.earned.routed)} routed` },
      { name: "M-Pesa buy spread", v: L.earned.spread, note: L.earned.spreadPct ? `${L.earned.spreadPct}% on ${num(L.earned.buys)} buys` : "off" },
      { name: "Support payments", v: L.earned.support, note: `${num(L.earned.supportCount)} on /donate` },
      { name: "Channel leases", v: L.earned.leases || 0, note: `${num(L.earned.leaseCount || 0)} recorded` },
    ], satsF, "") + `<p class="sm ck-net">${L.net >= 0 ? "Profit" : "Loss"} <b>${esc(satsF(Math.abs(L.net)))}</b> after ${esc(satsF(L.spent.total))} spent.</p>`;
    const failed = meterList((C.failReasons || []).map((r) => ({ name: r.why, v: r.count })), num, "No payments out failed.");
    details = `<details class="ck-more" ${CK.open ? "open" : ""}><summary>Details: the last 30 days against the 30 before, what's open, earnings and failures</summary>`
      + `<div class="ck-block">${table}</div>`
      + (openNow ? `<div class="ck-block"><h3 id="hCkOpen">Open right now</h3>${openNow}</div>` : "")
      + `<div class="ck-two"><div class="ck-block"><h3>Earned${L ? `, last ${L.days} days` : ""}</h3>${earned}</div><div class="ck-block"><h3>Why payments out failed, last ${CK_DAYS} days</h3>${failed}</div></div></details>`;
  }
  box.innerHTML = `<div class="ck">${tiles.join("")}</div>${details}`;
  box.querySelector(".ck-more")?.addEventListener("toggle", (e) => { CK.open = e.target.open; });
  if (C) $("#ckAge").textContent = `${CK.live ? "Live, updates every 30 seconds. " : ""}Figures from ${new Date(C.at).toLocaleTimeString()}.`;
}

// Lightning payments out still open, with the node's answer for each.
function openPayHtml(r) {
  if (!r.open.length) return '<p class="sm muted">None: every payment out has finished.</p>';
  return `<table><thead><tr><th>Started</th><th>From</th><th>To</th><th>Sats</th><th>What the node says</th><th></th></tr></thead><tbody>${r.open.map((p) =>
    `<tr><td>${esc(ago(p.at))}</td><td>${esc(p.handle)}</td><td class="sm">${esc(String(p.to).slice(0, 40))}</td><td>${esc(num(p.sats))}</td><td class="sm"><b>${esc(p.node.status.replace("_", " "))}</b><br>${esc(p.node.why)}</td>`
    + `<td><button type="button" class="btn" data-paycheck="${esc(p.hash)}">Ask the node now</button></td></tr>`).join("")}</tbody></table>`;
}
// Recent payments out, with who each was meant for.
async function loadRecentPay() {
  let r; try { r = await api("?view=recentpay"); } catch (err) { $("#recentPay").innerHTML = `<p class="sm err">${esc(err.message)}</p>`; return; }
  const short = (k) => (k ? `${k.slice(0, 10)}…${k.slice(-4)}` : "");
  $("#recentPay").innerHTML = r.payments.length ? `<table><thead><tr><th>When</th><th>From</th><th>Meant for</th><th>Sats</th><th>Result</th></tr></thead><tbody>${r.payments.map((p) =>
    `<tr><td>${esc(ago(p.at))}</td><td>${esc(p.from)}</td><td class="sm">${esc(p.to)}${p.alias ? `<br><b>${esc(p.alias)}</b>` : ""}${p.description ? `<br>“${esc(p.description)}”` : ""}${p.payee ? `<br><span class="muted" title="${esc(p.payee)}">node ${esc(short(p.payee))}</span>` : ""}</td>`
    + `<td>${esc(num(p.sats))}</td><td class="sm">${p.status === "completed" ? '<b class="ok">Paid</b>' : p.status === "failed" ? `<b class="err">Failed</b><br>${esc(p.error || "")}` : "Pending"}</td></tr>`).join("")}</tbody></table>`
    : '<p class="sm muted">No payments out yet.</p>';
}
async function loadOpenPay() {
  try { $("#openPay").innerHTML = openPayHtml(await api("?view=openpay")); } catch (err) { $("#openPay").innerHTML = `<p class="sm err">${esc(err.message)}</p>`; }
}
$("#openPay").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-paycheck]");
  if (!b) return;
  b.disabled = true; b.textContent = "Asking…";
  try {
    const r = await api("", { action: "ypay_check", hash: b.dataset.paycheck });
    const done = r.closed.find((x) => x.hash === b.dataset.paycheck);
    toast(done ? `Settled: ${done.result === "succeeded" ? "paid" : "failed and refunded"}.` : "Still open: the node hasn't given a final answer.");
    $("#openPay").innerHTML = openPayHtml(r);
    loadCockpit();
  } catch (err) { toast(err.message, true, 6000); b.disabled = false; b.textContent = "Ask the node now"; }
});
async function loadCockpit() {
  try { CK.C = await api("?view=cockpit"); CK.Cerr = null; } catch (err) { CK.Cerr = err.message; }
  renderCockpit();
  // Anything stuck, and a node that is often unreachable, also join "needs you".
  const O = CK.C?.open, K = CK.C?.ktown, R = CK.C?.reach;
  const late = O ? [[O.payments, "Lightning payment out"], [O.buys, "M-Pesa or card buy"], [O.payouts, "direct M-Pesa payout"]].filter(([g]) => g.late) : [];
  issue("stuck", late.length ? "soon" : null, late.map(([g, what]) => `${g.late} ${what}${g.late === 1 ? "" : "s"} waiting longer than usual.`).join(" ") + " See what the node says in the Ye₿ente tab.", O?.payments.late ? "yebente:hOpenPay" : "yebente:hAll");
  issue("ktstuck", null); // kTown invoices left pending are almost always unpaid; the server confirms paid ones hourly
  const last = R?.days?.at(-1);
  issue("offline", last?.checks >= 12 && last.ok / last.checks < 0.9 ? "soon" : null, `The node answered only ${last ? Math.round((last.ok / last.checks) * 100) : 0}% of checks today. Payments fail while it's unreachable: check the Mac, the internet and the tunnel.`, "overview:hCockpit");
}
// Live: while the dashboard is open and in front, the cockpit's parts are read
// again every 30 seconds (the server answers from its recent copy, so this is
// cheap and never queues work on the node). Hidden tabs don't poll.
let ckTimer = null, ckBusy = false;
async function ckTick() {
  if (ckBusy || document.hidden || $("#app").hidden) return;
  ckBusy = true;
  try {
    const [c, d, p, b] = await Promise.allSettled([api("?view=cockpit"), api(""), api("?view=liquidity"), api("?view=b2c")]);
    if (c.status === "fulfilled") { CK.C = c.value; CK.Cerr = null; }
    if (d.status === "fulfilled") { CK.D = d.value; OVERVIEW = d.value; }
    if (p.status === "fulfilled") CK.P = p.value;
    if (b.status === "fulfilled") CK.B = b.value;
    CK.live = true;
    if (!ckBox.contains(document.activeElement) && ckTip.hidden) renderCockpit(); // never redraw under the pointer or the keyboard
  } finally { ckBusy = false; }
}
function ckLive() { clearInterval(ckTimer); ckTimer = setInterval(ckTick, 30e3); }
document.addEventListener("visibilitychange", () => { if (!document.hidden && ckTimer) ckTick(); });
// One tooltip for the whole cockpit: trend lines, online bars and meters.
const ckTip = Object.assign(document.createElement("div"), { className: "ck-tip", role: "status" });
ckTip.hidden = true; document.body.append(ckTip);
function tipAt(text, x, y) {
  ckTip.textContent = text; ckTip.hidden = false;
  const r = ckTip.getBoundingClientRect();
  ckTip.style.left = `${Math.min(innerWidth - r.width - 8, Math.max(8, x - r.width / 2)) + scrollX}px`;
  ckTip.style.top = `${Math.max(8, y - r.height - 12) + scrollY}px`;
}
function sparkAt(svg, i) {
  const pts = JSON.parse(svg.dataset.pts), k = Math.max(0, Math.min(pts.length - 1, i)), [label, val, x, y] = pts[k];
  svg.dataset.i = k;
  const g = svg.querySelector(".ck-guide"), d = svg.querySelector(".ck-hov");
  g.setAttribute("x1", x); g.setAttribute("x2", x); g.setAttribute("visibility", "visible");
  d.setAttribute("cx", x); d.setAttribute("cy", y); d.setAttribute("visibility", "visible");
  const box = svg.getBoundingClientRect();
  tipAt(`${label}: ${val}`, box.left + (x / 120) * box.width, box.top);
}
function sparkOff(svg) { svg.querySelector(".ck-guide")?.setAttribute("visibility", "hidden"); svg.querySelector(".ck-hov")?.setAttribute("visibility", "hidden"); ckTip.hidden = true; }
const ckBox = $("#cockpit");
ckBox.addEventListener("pointermove", (e) => {
  const svg = e.target.closest(".ck-spark");
  if (svg) { const b = svg.getBoundingClientRect(), n = JSON.parse(svg.dataset.pts).length; sparkAt(svg, Math.round(((e.clientX - b.left) / b.width) * (n - 1))); return; }
  const t = e.target.closest("[data-tip]");
  if (t) tipAt(t.dataset.tip, e.clientX, t.getBoundingClientRect().top); else ckTip.hidden = true;
});
ckBox.addEventListener("pointerout", (e) => { const svg = e.target.closest(".ck-spark"); if (svg && !svg.contains(e.relatedTarget)) sparkOff(svg); else if (!e.relatedTarget?.closest?.("[data-tip]")) ckTip.hidden = true; });
ckBox.addEventListener("focusin", (e) => {
  if (e.target.matches(".ck-spark")) sparkAt(e.target, JSON.parse(e.target.dataset.pts).length - 1);
  else if (e.target.matches("[data-tip]")) { const r = e.target.getBoundingClientRect(); tipAt(e.target.dataset.tip, r.left + r.width / 2, r.top); }
});
ckBox.addEventListener("focusout", (e) => { if (e.target.matches(".ck-spark")) sparkOff(e.target); else ckTip.hidden = true; });
ckBox.addEventListener("keydown", (e) => {
  const svg = e.target.closest(".ck-spark");
  if (!svg || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  const n = JSON.parse(svg.dataset.pts).length, i = Number(svg.dataset.i ?? n - 1);
  sparkAt(svg, e.key === "Home" ? 0 : e.key === "End" ? n - 1 : i + (e.key === "ArrowLeft" ? -1 : 1));
});
$("#cockpit").addEventListener("click", (e) => {
  const a = e.target.closest("[data-go]");
  if (!a) return;
  e.preventDefault();
  const more = a.dataset.opens && $("#cockpit .ck-more");
  if (more) { more.open = true; CK.open = true; setTimeout(() => $("#hCkOpen")?.scrollIntoView({ block: "center" }), 80); }
  go(a.dataset.go);
});

// ---- Dashboard visual system (#519, step 3): colour theme and tables.
// Theme: Auto follows the device; Light or Dark sticks on this browser.
const THEMES = ["auto", "light", "dark"];
function applyTheme(t) {
  if (t === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = t;
  const b = document.getElementById("theme");
  if (b) b.textContent = `Theme: ${t[0].toUpperCase()}${t.slice(1)}`;
}
let THEME = "auto";
try { THEME = THEMES.includes(localStorage.getItem("altra.theme")) ? localStorage.getItem("altra.theme") : "auto"; } catch { /* private mode */ }
applyTheme(THEME);
document.getElementById("theme")?.addEventListener("click", () => {
  THEME = THEMES[(THEMES.indexOf(THEME) + 1) % THEMES.length];
  try { localStorage.setItem("altra.theme", THEME); } catch { /* private mode */ }
  applyTheme(THEME);
});

// Tables: click (or Enter on) a heading to sort by it; a filter box on tables
// longer than 8 rows; wide tables scroll sideways inside their panel. Applied
// to every table as the panels draw them, so no panel needs its own code.
const cellValue = (td) => {
  const t = (td?.innerText || "").trim();
  const n = t.replace(/[,\s]|sats?|KSh|%/gi, "");
  if (/^[-+−]?\d+(\.\d+)?$/.test(n.replace("−", "-"))) return Number(n.replace("−", "-"));
  const ago = /^(\d+)([mhd]) ago$/.exec(t);
  if (ago) return -Number(ago[1]) * { m: 1, h: 60, d: 1440 }[ago[2]]; // newer first when ascending is "most recent"
  return t.toLowerCase();
};
function enhanceTable(table) {
  if (table.dataset.enh || table.closest("#posters,#rcpt")) return;
  table.dataset.enh = "1";
  if (!table.parentElement.classList.contains("tscroll")) {
    const wrap = document.createElement("div");
    wrap.className = "tscroll";
    table.replaceWith(wrap);
    wrap.append(table);
  }
  const body = table.tBodies[0];
  const heads = table.tHead ? [...table.tHead.rows[0].cells] : [];
  if (!body || body.rows.length < 2) return;
  heads.forEach((th, col) => {
    if (!th.textContent.trim()) return; // action columns
    th.classList.add("sortable");
    th.tabIndex = 0;
    th.setAttribute("aria-sort", "none");
    const sort = () => {
      const dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
      heads.forEach((h) => h.classList.contains("sortable") && h.setAttribute("aria-sort", "none"));
      th.setAttribute("aria-sort", dir);
      const rows = [...body.rows].sort((a, b) => {
        const x = cellValue(a.cells[col]), y = cellValue(b.cells[col]);
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
        return dir === "ascending" ? c : -c;
      });
      body.append(...rows);
    };
    th.addEventListener("click", sort);
    th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sort(); } });
  });
  if (body.rows.length > 8) {
    const box = Object.assign(document.createElement("input"), { type: "search", className: "tfilter", placeholder: `Filter these ${body.rows.length} rows` });
    box.setAttribute("aria-label", "Filter the table below");
    const none = Object.assign(document.createElement("p"), { className: "tfilter-none", hidden: true, textContent: "No rows match." });
    table.parentElement.before(box);
    table.parentElement.after(none);
    box.addEventListener("input", () => {
      const q = box.value.trim().toLowerCase();
      let shown = 0;
      for (const r of body.rows) { const hit = !q || r.innerText.toLowerCase().includes(q); r.hidden = !hit; if (hit) shown++; }
      none.hidden = shown > 0;
    });
  }
}
// Panels replace their HTML when data arrives (which also drops an old
// table's filter box): enhance whatever they draw.
let enhPending = false;
new MutationObserver(() => {
  if (enhPending) return;
  enhPending = true;
  requestAnimationFrame(() => {
    enhPending = false;
    document.querySelectorAll("#app .panel table:not([data-enh])").forEach(enhanceTable);
  });
}).observe(document.getElementById("app"), { childList: true, subtree: true });

// ---- Quick search (#519, step 4): Ctrl/Cmd+K or the Search button finds any
// panel (or tab) by name and goes there. The list is built from the page
// itself, so a new panel is searchable with no extra code.
function qsIndex() {
  const tabName = (pane) => document.querySelector(`[data-tab="${pane}"]`)?.textContent.trim() || pane;
  const out = [...document.querySelectorAll("[data-tab]")].map((b) => ({ label: b.textContent.trim(), where: "Tab", go: b.dataset.tab }));
  for (const h of document.querySelectorAll(".pane .panel h2[id]")) {
    const pane = h.closest("[data-pane]")?.dataset.pane;
    if (!pane) continue;
    // Searchable by what the panel says, not only its title: its sub-headings and its explanation.
    const panel = h.closest(".panel");
    const more = panel ? [...panel.querySelectorAll("h3, .learn, label, .kpi small")].map((x) => x.textContent).join(" ").slice(0, 1500) : "";
    out.push({ label: h.childNodes[0]?.textContent.trim() || h.textContent.trim(), where: tabName(pane), go: `${pane}:${h.id}`, keys: more });
  }
  return out;
}
let QS = [], qsPick = 0;
function qsRender() {
  const q = $("#qsInput").value.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  // Title matches first, then panels that only mention the words.
  const has = (x, inKeys) => words.every((w) => `${x.label} ${x.where}${inKeys ? ` ${x.keys || ""}` : ""}`.toLowerCase().includes(w));
  const hits = [...QS.filter((x) => has(x, false)), ...QS.filter((x) => !has(x, false) && has(x, true))].slice(0, 30);
  qsPick = Math.min(qsPick, Math.max(0, hits.length - 1));
  $("#qsList").innerHTML = hits.length ? hits.map((x, i) => `<li role="option" id="qs${i}" data-go="${esc(x.go)}" aria-selected="${i === qsPick}">${esc(x.label)}<span>${esc(x.where)}</span></li>`).join("")
    : '<li aria-disabled="true">Nothing matches.</li>';
  $("#qsInput").setAttribute("aria-activedescendant", hits.length ? `qs${qsPick}` : "");
  document.getElementById(`qs${qsPick}`)?.scrollIntoView({ block: "nearest" });
}
function qsOpen() {
  QS = qsIndex(); qsPick = 0;
  $("#qsInput").value = "";
  qsRender();
  $("#qs").showModal();
  $("#qsInput").focus();
}
function qsGo(li) {
  if (!li?.dataset.go) return;
  $("#qs").close();
  const t = li.dataset.go;
  if (t.includes(":")) go(t); else tab(t);
}
$("#qsOpen").addEventListener("click", qsOpen);
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !$("#app").hidden) { e.preventDefault(); $("#qs").open ? $("#qs").close() : qsOpen(); }
});
$("#qsInput").addEventListener("input", () => { qsPick = 0; qsRender(); });
$("#qsInput").addEventListener("keydown", (e) => {
  const n = $("#qsList").querySelectorAll("li[data-go]").length;
  if (e.key === "ArrowDown") { e.preventDefault(); qsPick = Math.min(n - 1, qsPick + 1); qsRender(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); qsPick = Math.max(0, qsPick - 1); qsRender(); }
  else if (e.key === "Enter") { e.preventDefault(); qsGo(document.getElementById(`qs${qsPick}`)); }
});
$("#qsList").addEventListener("click", (e) => qsGo(e.target.closest("li")));
$("#qs").addEventListener("click", (e) => { if (e.target === $("#qs")) $("#qs").close(); }); // a click on the backdrop closes it

// Signing in shows the dashboard as soon as the token is confirmed (a quick
// check); then the overview and every panel load at the same time, each
// appearing when its data arrives. The server answers from a recent copy, so
// a repeat visit is near instant; Refresh asks for fresh data (#519).
async function load() {
  oldestAt = null; anyStale = false;
  $("#loginErr").textContent = "Loading…";
  try { await api("?view=b2c"); } catch (err) { if (!$("#login").hidden) $("#loginErr").textContent = err.message; else toast(err.message, true, 8000); return; }
  $("#loginErr").textContent = "";
  $("#login").hidden = true; $("#app").hidden = false;
  loadKtown(); // the shop list needs no node: show it at once
  const panels = Promise.allSettled([loadPower(), loadChannels(), loadSecurity(), loadMoney(), loadDeveloper(), loadActivity(), loadExplorer(), loadPnl(), loadWallets(), loadB2c(), loadCockpit(), loadOpenPay(), loadRecentPay(), loadDestinations(), loadChoumi(), loadMarketing(), loadKazi(), import("./admin-billing.js").then((m) => m.loadBilling())]);
  const over = api("").then((D) => {
    KES_PER_BTC = D.kesPerBtc;
    OVERVIEW = D;
    CK.D = D; CK.Derr = null; renderCockpit();
    renderChecklist(D); renderStan(D.stan, D.alerts); renderNode(D); renderChain(D); renderChainLow(D); renderRouting(D); renderSettlement(D); renderGlossary(); renderBanner(D); renderBackup(D.backup);
    renderVerify();
    if (lastPower) renderMap(lastPower); // the money map needs the overview's on-chain figures
  }).catch((err) => { CK.Derr = err.message; renderCockpit(); toast(err.message, true, 8000); });
  await over;
  if (KES_PER_BTC) loadWallets(); // shillings appear once the rate is known (the server answers from its copy)
  await panels;
  ckLive();
  if (document.querySelector('[data-pane="earn"].on') && !njiaLoaded) await loadNjia(false);
  const mins = oldestAt ? Math.round((Date.now() - oldestAt) / 60e3) : 0;
  $("#checked").textContent = mins >= 2 ? `Data from up to ${mins} min ago${anyStale ? ", updating" : ""}` : `Checked ${new Date().toLocaleTimeString()}`;
  // Some parts came from an older copy while the server makes a fresh one: show the fresh one shortly.
  clearTimeout(staleTimer);
  if (anyStale) staleTimer = setTimeout(load, 20000);
}
token ? load() : showLogin();

// Shared with split-out dashboard modules (admin-billing.js first): small
// helpers only, so the monolith stops growing without rewiring callers.
export { $, esc, api, issue, toast };

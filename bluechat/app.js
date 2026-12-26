/* BlueChat installable PWA controller (bluechat/app.js).
   Wires the standalone mobile-first chat UI to BlueChatSDK (bluechat/sdk.js)
   and the sealed-envelope core (assets/bluechat-core.js).
   Registers /bluechat/sw.js for full offline boot and handles PWA install
   prompts cleanly. Pure helpers are exported on window.BlueChatApp for tests. */
"use strict";
window.BlueChatApp = (() => {
  const BC = () => window.BlueChat;
  const SDK = () => window.BlueChatSDK;
  const shortId = (id) => (!id ? "" : id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id);

  async function parsePeerInput(text) {
    const t = String(text || "").trim();
    if (!t) throw new Error("Paste a phone ID or a BlueChat card.");
    if (/^[0-9a-f]{32}$/i.test(t)) return { deviceId: t.toLowerCase(), name: "", pub: "" };
    let card = null;
    try { card = JSON.parse(t); } catch { card = null; }
    if (card && card.deviceId && card.pubHex) {
      if (!(await BC().verifyIdentityCard(card))) throw new Error("That card did not pass its seal.");
      return { deviceId: card.deviceId, name: String(card.name || ""), pub: card.boxPubHex || "" };
    }
    throw new Error("Paste a phone ID or a BlueChat card.");
  }

  function decodeAnyEnvelope(text) {
    const t = String(text || "").trim();
    if (!t) throw new Error("Paste a message code first.");
    if (t.startsWith("BC1.")) return BC().compactDecode(t);
    return JSON.parse(t);
  }

  function looksLikeFrameLines(text) {
    if (typeof text !== "string" || !text.includes("\n")) return false;
    const first = text.split("\n").map((l) => l.trim()).find(Boolean);
    if (!first) return false;
    try {
      const f = JSON.parse(first);
      return Boolean(f && f.v === 1 && typeof f.fid === "string" && Number.isInteger(f.seq) && Number.isInteger(f.total));
    } catch { return false; }
  }

  // Storage failures stay loud: never silently mint a fresh identity.
  const localStorageAdapter = () => ({
    get: (k) => { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); },
    set: (k, v) => { localStorage.setItem(k, JSON.stringify(v)); },
  });

  if (typeof document === "undefined") return { parsePeerInput, decodeAnyEnvelope, looksLikeFrameLines, shortId };

  const $ = (id) => document.getElementById(id);
  const els = {
    err: $("bcErr"), status: $("bcStatus"),
    blePill: $("bcBlePill"), blePillText: $("bcBlePillText"),
    installBtn: $("bcInstallBtn"), installCardBtn: $("bcInstallCardBtn"), installHint: $("bcInstallHint"),
    paneChats: $("pane-chats"), paneMesh: $("pane-mesh"), paneMe: $("pane-me"),
    tabChats: $("tab-chats"), tabMesh: $("tab-mesh"), tabMe: $("tab-me"),
    listView: $("bcListView"), emptyState: $("bcEmptyState"), emptyBleBtn: $("bcEmptyBleBtn"), emptyPairBtn: $("bcEmptyPairBtn"),
    peers: $("bcPeers"), threadView: $("bcThreadView"),
    backBtn: $("bcBackBtn"), threadName: $("bcThreadName"), threadSub: $("bcThreadSub"),
    renameBtn: $("bcRenameBtn"), renameBar: $("bcRenameBar"), renameInput: $("bcRenameInput"), renameSave: $("bcRenameSave"),
    messages: $("bcMessages"), plusBtn: $("bcPlusBtn"), extras: $("bcExtras"),
    kind: $("bcKind"), promiseAmt: $("bcPromiseAmt"), promiseMemo: $("bcPromiseMemo"), promiseBtn: $("bcPromiseBtn"),
    text: $("bcText"), sendBtn: $("bcSendBtn"),
    newGroupBtn: $("bcNewGroupBtn"), inviteBtn: $("bcInviteBtn"),
    groupForm: $("bcGroupForm"), groupTitle: $("bcGroupTitle"), groupName: $("bcGroupName"),
    groupMembers: $("bcGroupMembers"), groupCreate: $("bcGroupCreate"), groupCancel: $("bcGroupCancel"),
    groupInviteBtn: $("bcGroupInviteBtn"), replyBar: $("bcReplyBar"), replyText: $("bcReplyText"), replyCancel: $("bcReplyCancel"),
    bleBadge: $("bcBleBadge"), bleNote: $("bcBleNote"), ownerName: $("bcOwnerName"),
    connectBleBtn: $("bcConnectBleBtn"), connectAllBleBtn: $("bcConnectAllBleBtn"), reconnectBleBtn: $("bcReconnectBleBtn"), syncBtn: $("bcSyncBtn"),
    meshStats: $("bcMeshStats"), connectedPeers: $("bcConnectedPeers"),
    outboxCount: $("bcOutboxCount"), outbox: $("bcOutbox"),
    myShort: $("bcMyShort"), copyId: $("bcCopyId"), name: $("bcName"), myQr: $("bcMyQr"),
    cardBtn: $("bcCardBtn"), shareCardBtn: $("bcShareCardBtn"), myCard: $("bcMyCard"),
    scanBox: $("bcScanBox"), peerLabel: $("bcPeerLabel"), peerInput: $("bcPeerInput"), addBtn: $("bcAddBtn"), scanCard: $("bcScanCard"),
    incoming: $("bcIncoming"), receiveBtn: $("bcReceiveBtn"), scanCode: $("bcScanCode"), receiveState: $("bcReceiveState"),
  };

  let mesh = null;
  let bc = null;
  let peers = {};
  let selected = null;
  let myId = "";
  let activeTab = "chats";
  let deferredInstall = null;
  let statusTimer = null;
  let frameAssembler = null;
  let scanStream = null;
  let scanTimer = null;
  const unreadByPeer = new Map();
  const GROUP_KEY = "bc:groups:v1";
  let groups = {};
  try { groups = JSON.parse(localStorage.getItem(GROUP_KEY) || "{}") || {}; } catch { groups = {}; }
  let selectedGroup = null;
  let replyContext = null;
  let groupFormMode = "create";
  let groupFormTarget = null;
  function saveGroups() { try { localStorage.setItem(GROUP_KEY, JSON.stringify(groups)); } catch {} }
  function encodeInviteText(t) {
    const bytes = new TextEncoder().encode(t);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function decodeInviteText(t) {
    const bin = atob(t);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  function sayErr(msg) {
    els.err.textContent = msg || "";
    els.err.hidden = !msg;
  }

  function sayStatus(msg) {
    if (statusTimer) clearTimeout(statusTimer);
    els.status.textContent = msg || "";
    els.status.hidden = !msg;
    if (msg) statusTimer = setTimeout(() => { els.status.hidden = true; }, 3500);
  }

  const peerName = (id) => peers[id]?.label || shortId(id);
  const savedName = () => {
    try { return (localStorage.getItem("bc:displayName") || "").trim(); } catch { return ""; }
  };
  const myName = () => savedName() || "You";
  function renderOwnerName() {
    els.ownerName.textContent = savedName() || "BlueChat";
  }
  const AUTO_WORDS = ["Simba", "Tembo", "Zuri", "Nia", "Baraka", "Duma", "Kibo", "Amara", "Jengo", "Nyoni", "Pendo", "Sefu"];
  // Joining assigns a username automatically (word plus number from this
  // device's id); the owner can change it anytime in the Me tab.
  function ensureAutoName() {
    const existing = savedName();
    if (existing) { renderOwnerName(); return existing; }
    let h = 0;
    const seed = myId || "bluechat";
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    const name = `${AUTO_WORDS[h % AUTO_WORDS.length]} ${(h % 90) + 10}`;
    try { localStorage.setItem("bc:displayName", name); } catch {}
    if (els.name) els.name.value = name;
    if (mesh) mesh.setDisplayName(name);
    renderOwnerName();
    return name;
  }
  function unwrapReply(body) {
    try { const d = JSON.parse(body || ""); if (d && d.bcr === 1 && typeof d.t === "string") return d; } catch {}
    return null;
  }
  const displayText = (body) => { const d = unwrapReply(body); return d ? d.t : (body || ""); };
  function setReply(ctx) {
    replyContext = ctx;
    els.replyText.textContent = `Reply to ${ctx.n}: ${ctx.x}`;
    els.replyBar.hidden = false;
    els.text.focus();
  }
  function clearReply() {
    replyContext = null;
    els.replyBar.hidden = true;
    els.replyText.textContent = "";
  }

  function when(iso) {
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  }

  async function copyText(text, btn) {
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = mk("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.append(ta);
      ta.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      ta.remove();
    }
    if (btn) {
      const old = btn.textContent;
      btn.textContent = ok ? "Copied" : "Select";
      btn.disabled = true;
      setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1400);
    }
    return ok;
  }

  function showQr(box, text) {
    box.replaceChildren();
    try {
      const qr = window.qrcode(0, "M");
      qr.addData(text);
      qr.make();
      const svg = qr.createSvgTag({ cellSize: 4, margin: 6, scalable: true });
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      box.append(doc.documentElement);
    } catch {
      box.append(mk("p", "bc-muted", "QR is too dense here. Copy the code instead."));
    }
  }

  function stopScan() {
    if (scanTimer) clearInterval(scanTimer);
    scanTimer = null;
    if (scanStream) {
      for (const tr of scanStream.getTracks()) tr.stop();
      scanStream = null;
    }
    els.scanBox.hidden = true;
    els.scanBox.replaceChildren();
  }

  async function startScan(onDetect) {
    stopScan();
    try {
      const det = new window.BarcodeDetector();
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const v = mk("video", "bc-scan-video");
      v.playsInline = true;
      v.muted = true;
      v.srcObject = scanStream;
      const cancel = mk("button", "bc-btn sm", "Stop camera");
      cancel.type = "button";
      cancel.addEventListener("click", stopScan);
      els.scanBox.replaceChildren(v, cancel);
      els.scanBox.hidden = false;
      await v.play().catch(() => {});
      scanTimer = setInterval(async () => {
        try {
          const codes = await det.detect(v);
          const val = codes && codes[0] ? String(codes[0].rawValue || "").trim() : "";
          if (val) { stopScan(); onDetect(val); }
        } catch { /* keep scanning */ }
      }, 400);
    } catch {
      sayErr("Camera scan is not available here.");
    }
  }

  function setTab(name) {
    activeTab = name;
    stopScan();
    const map = { chats: [els.paneChats, els.tabChats], mesh: [els.paneMesh, els.tabMesh], me: [els.paneMe, els.tabMe] };
    for (const [k, [pane, tab]] of Object.entries(map)) {
      pane.hidden = k !== name;
      tab.setAttribute("aria-selected", String(k === name));
    }
    if (name === "me") refreshMyCardQr().catch(() => {});
  }

  function openThread(peerId) {
    selected = peerId;
    selectedGroup = null;
    els.groupInviteBtn.hidden = true;
    els.renameBtn.hidden = false;
    clearReply();
    unreadByPeer.delete(peerId);
    updateUnreadTab();
    els.listView.hidden = true;
    els.threadView.hidden = false;
    els.renameBar.hidden = true;
    renderThread().catch(() => {});
  }

  function updateUnreadTab() {
    let total = 0;
    for (const n of unreadByPeer.values()) total += n;
    els.tabChats.textContent = total > 0 ? `Chats (${total})` : "Chats";
  }

  function closeThread() {
    selected = null;
    selectedGroup = null;
    els.groupInviteBtn.hidden = true;
    els.renameBtn.hidden = false;
    clearReply();
    els.threadView.hidden = true;
    els.listView.hidden = false;
    els.renameBar.hidden = true;
    renderPeerList().catch(() => {});
  }

  function connectedDeviceIds() {
    const set = new Set();
    if (!mesh) return set;
    for (const p of mesh.connectedPeers()) if (p.deviceId) set.add(p.deviceId);
    return set;
  }

  function updateBleHeader() {
    if (!mesh) return;
    const live = mesh.connectedPeers();
    const count = live.length;
    const supported = mesh.isBluetoothSupported();
    els.blePill.classList.toggle("live", count > 0);
    els.blePillText.textContent = count > 0 ? `${count} connected` : (supported ? "Bluetooth" : "Relay");

    els.bleBadge.textContent = count > 0 ? `${count} linked` : (supported ? "Ready" : "Via relay");
    els.bleBadge.classList.toggle("ok", count > 0);
    els.connectBleBtn.disabled = !supported;
    els.connectAllBleBtn.disabled = !supported;
    els.reconnectBleBtn.disabled = !supported;
    els.emptyBleBtn.disabled = !supported;
    els.bleNote.textContent = "";
  }

  async function renderPeerList() {
    els.peers.replaceChildren();
    const ids = Object.keys(peers).sort((x, y) => String(peers[y].lastSeen || "").localeCompare(String(peers[x].lastSeen || "")));
    const gids = Object.keys(groups);
    els.emptyState.hidden = ids.length > 0 || gids.length > 0;
    for (const gid of gids) {
      const g = groups[gid];
      const btn = mk("button", "bc-peer-item");
      btn.type = "button";
      const initials = (g.name || "Group").split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase() || "G";
      const av = mk("span", "bc-avatar", initials);
      const meta = mk("span", "bc-peer-meta");
      meta.append(mk("span", "bc-peer-name", g.name));
      const lastG = g.msgs && g.msgs[g.msgs.length - 1];
      const previewG = lastG ? (lastG.sys ? lastG.body : (lastG.out ? "You: " : `${peerName(lastG.from)}: `) + lastG.body) : `${g.members.length} member${g.members.length === 1 ? "" : "s"}`;
      meta.append(mk("span", "bc-peer-prev", previewG));
      btn.append(av, meta);
      const unreadG = unreadByPeer.get(gid) || 0;
      if (unreadG > 0) btn.append(mk("span", "bc-unread", String(unreadG)));
      else if (lastG?.at) btn.append(mk("span", "bc-peer-time", when(lastG.at)));
      btn.addEventListener("click", () => openGroupThread(gid));
      els.peers.append(btn);
    }
    if (!ids.length) return;
    const [inbox, history] = await Promise.all([bc.inbox(), bc.history()]);
    const liveIds = connectedDeviceIds();

    for (const id of ids) {
      const msgs = [];
      for (const e of inbox) if (e.from === id) msgs.push({ body: e.body, at: e.createdAt, kind: e.kind });
      for (const h of history) if (h.to === id && h.kind !== "receipt") msgs.push({ body: h.body, at: h.at, kind: h.kind, out: true, state: h.state });
      msgs.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
      const last = msgs[msgs.length - 1];

      const btn = mk("button", "bc-peer-item");
      btn.type = "button";
      const label = peerName(id);
      const av = mk("span", "bc-avatar", label.slice(0, 2).toUpperCase());
      if (liveIds.has(id)) av.append(mk("span", "bc-avatar-dot"));
      const meta = mk("span", "bc-peer-meta");
      meta.append(mk("span", "bc-peer-name", label));
      let preview = peers[id]?.pub ? "Sealed ready" : "Pair by card to seal";
      if (last) {
        const p = bc.parsePromise({ kind: last.kind, body: last.body });
        const text = p ? `Promise: ${p.sats} sats` : displayText(last.body);
        preview = (last.out ? "You: " : "") + text;
      }
      meta.append(mk("span", "bc-peer-prev", preview));
      btn.append(av, meta);
      const unread = unreadByPeer.get(id) || 0;
      if (unread > 0) btn.append(mk("span", "bc-unread", String(unread)));
      else if (last?.at) btn.append(mk("span", "bc-peer-time", when(last.at)));
      btn.addEventListener("click", () => openThread(id));
      els.peers.append(btn);
    }
  }

  async function renderThread() {
    if (!selected || !peers[selected]) { closeThread(); return; }
    const live = connectedDeviceIds().has(selected);
    const sealed = Boolean(peers[selected]?.pub);
    els.threadName.textContent = peerName(selected);
    els.threadSub.textContent = `${live ? "Bluetooth connected" : "Mesh store-and-forward"} · ${sealed ? "Sealed" : "Needs card"} · ${shortId(selected)}`;
    els.sendBtn.disabled = false;

    const [inbox, history] = await Promise.all([bc.inbox(), bc.history()]);
    const thread = [];
    for (const e of inbox) if (e.from === selected) thread.push({ dir: "in", body: e.body, kind: e.kind, at: e.createdAt, env: e });
    for (const h of history) if (h.to === selected && h.kind !== "receipt") thread.push({ dir: "out", body: h.body, kind: h.kind, at: h.at, state: h.state });
    thread.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));

    els.messages.replaceChildren();
    if (!thread.length) {
      els.messages.append(mk("p", "bc-muted", "No messages yet. Sealed messages send immediately over Bluetooth or wait in your outbox for the next hop."));
      return;
    }
    for (const m of thread) {
      const bubble = mk("article", `bc-bubble ${m.dir}`);
      const promise = bc.parsePromise(m.env || { kind: m.kind, body: m.body });
      if (m.kind && m.kind !== "chat") bubble.append(mk("span", "bc-bubble-tag", m.kind === "email" ? "Mail" : m.kind));
      const bodyText = promise
        ? `Promise: ${promise.sats} sats${promise.kes != null ? ` · KSh ${promise.kes}` : ""}${promise.memo ? ` · ${promise.memo}` : ""}`
        : displayText(m.body);
      const replyWrap = unwrapReply(m.body);
      if (replyWrap?.q) bubble.append(mk("span", "bc-bubble-tag", `Reply to ${replyWrap.q.n}: ${replyWrap.q.x}`));
      bubble.append(mk("span", null, bodyText));
      const stateLabel = m.dir === "out"
        ? (m.state === "delivered" ? "Delivered" : m.state === "expired" ? "Expired" : "Held")
        : "";
      const senderName = m.dir === "out" ? myName() : peerName(selected);
      const metaText = [senderName, when(m.at), stateLabel].filter(Boolean).join(" · ");
      bubble.append(mk("span", "bc-bubble-meta", metaText));
      bubble.title = "Tap to reply";
      bubble.addEventListener("click", () => setReply({
        from: m.dir === "out" ? myId : selected,
        n: m.dir === "out" ? myName() : peerName(selected),
        x: String(bodyText).slice(0, 80),
      }));
      els.messages.append(bubble);
    }
    els.messages.scrollTop = els.messages.scrollHeight;
  }

  function renderGroupThread() {
    const g = groups[selectedGroup];
    if (!g) { closeThread(); return; }
    els.threadName.textContent = g.name;
    els.threadSub.textContent = `${g.members.length} member${g.members.length === 1 ? "" : "s"}`;
    els.sendBtn.disabled = false;
    els.messages.replaceChildren();
    if (!g.msgs.length) {
      els.messages.append(mk("p", "bc-muted", "No messages yet. Say hello to the group."));
      return;
    }
    for (const m of g.msgs) {
      if (m.sys) { els.messages.append(mk("p", "bc-muted", m.body)); continue; }
      const out = m.from === myId;
      const bubble = mk("article", `bc-bubble ${out ? "out" : "in"}`);
      if (m.q) bubble.append(mk("span", "bc-bubble-tag", `Reply to ${m.q.n}: ${m.q.x}`));
      bubble.append(mk("span", null, m.body || ""));
      const metaText = [out ? myName() : peerName(m.from), when(m.at)].filter(Boolean).join(" · ");
      bubble.append(mk("span", "bc-bubble-meta", metaText));
      bubble.title = "Tap to reply";
      bubble.addEventListener("click", () => setReply({
        from: m.from,
        n: out ? myName() : peerName(m.from),
        x: String(m.body || "").slice(0, 80),
      }));
      els.messages.append(bubble);
    }
    els.messages.scrollTop = els.messages.scrollHeight;
  }

  function openGroupThread(id) {
    selected = null;
    selectedGroup = id;
    unreadByPeer.delete(id);
    updateUnreadTab();
    els.listView.hidden = true;
    els.threadView.hidden = false;
    els.renameBar.hidden = true;
    els.renameBtn.hidden = true;
    els.groupInviteBtn.hidden = false;
    clearReply();
    renderGroupThread();
  }

  async function sendGroupMessage(text) {
    const g = groups[selectedGroup];
    if (!g) throw new Error("Choose a contact first.");
    const wrapData = { bcg: 1, g: selectedGroup, gn: g.name, t: text };
    if (replyContext) wrapData.q = { n: replyContext.n, x: replyContext.x };
    const wrap = JSON.stringify(wrapData);
    let firstErr = null;
    for (const member of g.members) {
      if (member === myId) continue;
      try { await mesh.sendMessage(member, wrap); } catch (e) { if (!firstErr) firstErr = e; }
    }
    g.msgs.push({ from: myId, body: text, at: new Date().toISOString(), out: true, ...(replyContext ? { q: { n: replyContext.n, x: replyContext.x } } : {}) });
    saveGroups();
    renderGroupThread();
    if (firstErr) sayStatus("Saved here; delivery waits for a member to come online.");
  }

  function handleGroupWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bcg !== 1 || !data.g) return false;
    let g = groups[data.g];
    if (!g) {
      g = { name: String(data.gn || "Group").slice(0, 60), members: [], msgs: [] };
      groups[data.g] = g;
    }
    if (envelope.from !== myId && !g.members.includes(envelope.from)) g.members.push(envelope.from);
    if (data.inv) {
      g.msgs.push({ sys: true, body: `You were added to ${g.name}`, at: new Date().toISOString() });
    } else {
      g.msgs.push({ from: envelope.from, body: String(data.t || ""), at: new Date().toISOString(), ...(data.q ? { q: { n: String(data.q.n || "").slice(0, 60), x: String(data.q.x || "").slice(0, 80) } } : {}) });
    }
    saveGroups();
    if (selectedGroup === data.g) {
      renderGroupThread();
    } else {
      unreadByPeer.set(data.g, (unreadByPeer.get(data.g) || 0) + 1);
      updateUnreadTab();
      renderPeerList().catch(() => {});
    }
    sayStatus(data.inv ? `You were added to ${g.name}.` : `New group message in ${g.name}.`);
    return true;
  }

  function openGroupForm(mode) {
    groupFormMode = mode;
    groupFormTarget = mode === "add" ? selectedGroup : null;
    const inGroup = mode === "add" ? (groups[groupFormTarget]?.members || []) : [];
    const candidates = Object.keys(peers).filter((id) => !inGroup.includes(id));
    els.groupTitle.textContent = mode === "create" ? "New group" : "Add to group";
    els.groupCreate.textContent = mode === "create" ? "Create group" : "Add";
    els.groupName.hidden = mode !== "create";
    els.groupMembers.replaceChildren();
    if (!candidates.length) els.groupMembers.append(mk("p", "bc-muted", "No contacts yet. Add a friend first, then make a group."));
    for (const id of candidates) {
      const row = mk("label", "bc-row");
      const cb = mk("input");
      cb.type = "checkbox";
      cb.dataset.peer = id;
      row.append(cb, mk("span", null, peerName(id)));
      els.groupMembers.append(row);
    }
    els.threadView.hidden = true;
    els.listView.hidden = false;
    els.groupForm.hidden = false;
    if (mode === "create") els.groupName.focus();
  }

  async function renderMesh() {
    const live = mesh.connectedPeers();
    const st = mesh.stats();
    els.meshStats.textContent = `${live.length} link${live.length === 1 ? "" : "s"} · ${st.relayedCount} relayed`;

    els.connectedPeers.replaceChildren();
    if (!live.length) {
      els.connectedPeers.append(mk("p", "bc-muted", "No devices connected yet. Other BlueChat apps find each other automatically when online; tap Connect Bluetooth to pair a nearby node."));
    } else {
      for (const p of live) {
        const row = mk("div", "bc-mesh-row");
        const info = mk("div");
        info.append(
          mk("div", "bc-peer-name", p.name || p.bleName),
          mk("div", "bc-muted", `${p.deviceId ? shortId(p.deviceId) : "Handshaking..."} · ${p.profile} · rx ${p.rxFrames} / tx ${p.txFrames}`),
        );
        const disc = mk("button", "bc-btn sm", "Disconnect");
        disc.type = "button";
        disc.addEventListener("click", () => busy(disc, async () => {
          await mesh.disconnectPeer(p.linkKey);
          await refresh();
        }));
        row.append(info, disc);
        els.connectedPeers.append(row);
      }
    }

    const box = await bc.outbox();
    els.outboxCount.textContent = `${box.length} held`;
    els.outbox.replaceChildren();
    if (!box.length) {
      els.outbox.append(mk("p", "bc-muted", "Nothing waiting in outbox."));
      return;
    }
    for (const env of box) {
      const t = await bc.track(env.id);
      const wrap = mk("div", "bc-mesh-row");
      const info = mk("div");
      const title = env.kind === "receipt"
        ? `Delivery note to ${peerName(env.to)}`
        : `${peerName(env.to)} · ${env.kind === "chat" ? "message" : env.kind}`;
      info.append(
        mk("div", "bc-peer-name", title),
        mk("div", "bc-muted", `Hops left ${t.ttlLeft ?? env.ttl} · copies ${t.copiesLeft ?? env.copies}`),
      );
      const actions = mk("div", "bc-row");
      const codeVal = BC().compactEncode(env);
      const copyBtn = mk("button", "bc-btn sm", "Copy");
      copyBtn.type = "button";
      copyBtn.addEventListener("click", () => copyText(codeVal, copyBtn));
      const qrBtn = mk("button", "bc-btn sm", "QR");
      qrBtn.type = "button";
      const qrBox = mk("div", "bc-qr");
      qrBox.hidden = true;
      qrBtn.addEventListener("click", () => {
        qrBox.hidden = !qrBox.hidden;
        if (!qrBox.hidden) showQr(qrBox, codeVal);
      });
      actions.append(copyBtn, qrBtn);
      wrap.append(info, actions);
      els.outbox.append(wrap, qrBox);
    }
  }

  async function refreshMyCardQr() {
    if (!mesh) return;
    const savedName = localStorage.getItem("bc:displayName") || "";
    if (!els.name.value && savedName) els.name.value = savedName;
    renderOwnerName();
    mesh.setDisplayName(els.name.value);
    const cardJson = await mesh.exportCard(els.name.value);
    els.myCard.value = cardJson;
    showQr(els.myQr, cardJson);
  }

  async function refresh() {
    if (!bc || !mesh) return;
    // Fill a linked peer's claimed name only while you have saved no
    // label of your own for them; your own saved name always wins.
    try {
      const known = await bc.peers();
      for (const p of mesh.connectedPeers()) {
        if (p.deviceId && p.name && p.name !== p.bleName && !known[p.deviceId]?.label) {
          await bc.setLabel(p.deviceId, p.name).catch(() => {});
        }
      }
    } catch {}
    peers = await bc.peers();
    renderOwnerName();
    updateBleHeader();
    await renderPeerList();
    if (selected) await renderThread();
    else if (selectedGroup) renderGroupThread();
    await renderMesh();
  }

  const busy = async (btn, fn) => {
    if (btn) btn.disabled = true;
    try { await fn(); } catch (e) { sayErr(String(e?.message || e)); }
    if (btn) btn.disabled = false;
  };

  async function doConnectBluetooth(btn, { acceptAll = false } = {}) {
    sayErr("");
    if (btn) btn.disabled = true;
    try {
      const found = await mesh.reconnectBluetooth().catch(() => []);
      let info = found[0];
      if (!found.length) info = await mesh.connectBluetooth({ acceptAllDevices: true });
      await mesh.flushOutbox().catch(() => {});
      if (info) sayStatus(`Connected to ${info.name || "BlueChat peer"}.`);
      await refresh();
      setTab("chats");
    } catch (e) {
      // User cancelling the browser Bluetooth chooser is normal, not an error.
      if (e?.name !== "NotFoundError" && !/cancel/i.test(String(e?.message || ""))) {
        sayErr(String(e?.message || e));
      }
    } finally {
      if (btn) btn.disabled = false;
      updateBleHeader();
    }
  }

  async function doReceiveInput(rawText) {
    sayErr("");
    const text = String(rawText || "").trim();
    if (!text) throw new Error("Paste or scan a message code first.");
    // Support either single BC1/JSON envelope or newline-separated JSON frames.
    if (looksLikeFrameLines(text)) {
      if (!frameAssembler) frameAssembler = BC().createAssembler();
      let assembled = null;
      for (const line of text.split("\n")) {
        const s = line.trim();
        if (!s) continue;
        try { assembled = frameAssembler.add(JSON.parse(s)) || assembled; } catch { /* skip bad line */ }
      }
      if (!assembled) {
        els.receiveState.textContent = `Frames held: ${frameAssembler.pending()}. Paste remaining frames.`;
        return;
      }
      frameAssembler = BC().createAssembler();
      await doReceiveInput(assembled);
      return;
    }
    const r = await mesh.importEnvelopeCode(text);
    const lines = {
      delivered: "Message received.",
      receipt: r.state === "delivered" ? "Delivery confirmed." : "Copy expired before delivery.",
      "ignored-receipt": "Ignored receipt not signed by destination.",
      queued: "Queued for relay to the next nearby phone.",
      duplicate: "Already received.",
      expired: "Expired out of hops.",
      invalid: "Code did not pass its cryptographic seal.",
    };
    els.receiveState.textContent = lines[r.action] || "Done.";
    if (["delivered", "receipt", "queued"].includes(r.action)) els.incoming.value = "";
    await refresh();
  }

  // --- Wire UI events ---
  els.tabChats.addEventListener("click", () => setTab("chats"));
  els.tabMesh.addEventListener("click", () => setTab("mesh"));
  els.tabMe.addEventListener("click", () => setTab("me"));
  els.blePill.addEventListener("click", () => {
    if (mesh?.isBluetoothSupported() && mesh.connectedPeers().length === 0) {
      doConnectBluetooth(els.blePill);
    } else {
      setTab("mesh");
    }
  });

  els.emptyBleBtn.addEventListener("click", () => doConnectBluetooth(els.emptyBleBtn));
  els.emptyPairBtn.addEventListener("click", () => setTab("me"));
  els.connectBleBtn.addEventListener("click", () => doConnectBluetooth(els.connectBleBtn));
  els.connectAllBleBtn.addEventListener("click", () => doConnectBluetooth(els.connectAllBleBtn, { acceptAll: true }));
  els.reconnectBleBtn.addEventListener("click", () => busy(els.reconnectBleBtn, async () => {
    sayErr("");
    const found = await mesh.reconnectBluetooth();
    sayStatus(found.length ? `Reconnected ${found.length} Bluetooth device(s).` : "No previously paired Bluetooth devices in range.");
    await refresh();
  }));
  els.syncBtn.addEventListener("click", () => busy(els.syncBtn, async () => {
    sayErr("");
    const n = await mesh.flushOutbox();
    sayStatus(n ? `Sent ${n} envelope(s) over Bluetooth mesh.` : "Outbox already synced with connected peers.");
    await refresh();
  }));

  els.replyCancel.addEventListener("click", clearReply);
  els.newGroupBtn.addEventListener("click", () => openGroupForm("create"));
  els.groupInviteBtn.addEventListener("click", () => openGroupForm("add"));
  els.groupCancel.addEventListener("click", () => { els.groupForm.hidden = true; });
  els.groupCreate.addEventListener("click", () => busy(els.groupCreate, async () => {
    sayErr("");
    const chosen = [...els.groupMembers.querySelectorAll("input[type=checkbox]:checked")].map((cb) => cb.dataset.peer);
    if (!chosen.length) throw new Error("Choose at least one friend.");
    if (groupFormMode === "create") {
      const name = els.groupName.value.trim().slice(0, 60) || "Group";
      const id = "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      groups[id] = { name, members: chosen, msgs: [] };
      saveGroups();
      const inv = JSON.stringify({ bcg: 1, g: id, gn: name, inv: true });
      for (const m of chosen) { try { await mesh.sendMessage(m, inv); } catch {} }
      els.groupForm.hidden = true;
      els.groupName.value = "";
      openGroupThread(id);
      await refresh();
    } else {
      const g = groups[groupFormTarget];
      if (!g) throw new Error("Open a group first.");
      for (const m of chosen) if (!g.members.includes(m)) g.members.push(m);
      saveGroups();
      const inv = JSON.stringify({ bcg: 1, g: groupFormTarget, gn: g.name, inv: true });
      for (const m of chosen) { try { await mesh.sendMessage(m, inv); } catch {} }
      els.groupForm.hidden = true;
      openGroupThread(groupFormTarget);
      await refresh();
    }
  }));
  els.inviteBtn.addEventListener("click", () => busy(els.inviteBtn, async () => {
    await refreshMyCardQr();
    const link = `${location.origin}${location.pathname}#invite=${encodeURIComponent(encodeInviteText(els.myCard.value))}`;
    await copyText(link, els.inviteBtn);
    sayStatus("Invite link copied. Send it to a friend; opening it adds you as a contact.");
  }));

  els.backBtn.addEventListener("click", closeThread);
  els.renameBtn.addEventListener("click", () => {
    if (!selected) return;
    els.renameBar.hidden = !els.renameBar.hidden;
    if (!els.renameBar.hidden) {
      els.renameInput.value = peers[selected]?.label || "";
      els.renameInput.focus();
    }
  });
  els.renameSave.addEventListener("click", () => busy(els.renameSave, async () => {
    if (!selected) return;
    await bc.setLabel(selected, els.renameInput.value);
    els.renameBar.hidden = true;
    await refresh();
  }));

  els.plusBtn.addEventListener("click", () => {
    const open = els.extras.hidden;
    els.extras.hidden = !open;
    els.plusBtn.setAttribute("aria-expanded", String(open));
  });

  els.sendBtn.addEventListener("click", () => busy(els.sendBtn, async () => {
    sayErr("");
    const text = els.text.value.trim();
    if (!text) throw new Error("Write a message first.");
    if (selectedGroup) {
      await sendGroupMessage(text);
      clearReply();
      els.text.value = "";
      return;
    }
    if (!selected) throw new Error("Choose a contact first.");
    if (!peers[selected]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this message stays sealed.");
    const body = replyContext ? JSON.stringify({ bcr: 1, q: { n: replyContext.n, x: replyContext.x }, t: text }) : text;
    await mesh.sendMessage(selected, body, { kind: els.kind.value || "chat" });
    clearReply();
    els.text.value = "";
    await refresh();
  }));

  els.promiseBtn.addEventListener("click", () => busy(els.promiseBtn, async () => {
    sayErr("");
    if (selectedGroup) throw new Error("Promises are one-to-one. Open a chat first.");
    if (!selected) throw new Error("Choose a contact first.");
    if (!peers[selected]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this promise stays sealed.");
    const sats = Number(els.promiseAmt.value);
    if (!Number.isInteger(sats) || sats <= 0) throw new Error("Promise needs whole sats above zero.");
    await mesh.sendPromise(selected, { sats, memo: els.promiseMemo.value.trim() });
    els.promiseAmt.value = "";
    els.promiseMemo.value = "";
    els.extras.hidden = true;
    els.plusBtn.setAttribute("aria-expanded", "false");
    await refresh();
  }));

  els.text.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); els.sendBtn.click(); }
  });

  els.copyId.addEventListener("click", () => copyText(myId, els.copyId));
  els.name.addEventListener("change", () => {
    try { localStorage.setItem("bc:displayName", els.name.value.trim().slice(0, 60)); } catch {}
    refreshMyCardQr().catch(() => {});
  });
  els.cardBtn.addEventListener("click", () => busy(els.cardBtn, async () => {
    await refreshMyCardQr();
    els.myCard.hidden = false;
    await copyText(els.myCard.value, els.cardBtn);
    els.myCard.select();
  }));
  els.shareCardBtn.addEventListener("click", () => busy(els.shareCardBtn, async () => {
    await refreshMyCardQr();
    await navigator.share({ title: "BlueChat card", text: els.myCard.value });
  }));

  els.addBtn.addEventListener("click", () => busy(els.addBtn, async () => {
    sayErr("");
    const added = await mesh.importPeer(els.peerInput.value, els.peerLabel.value);
    ensureAutoName();
    els.peerInput.value = "";
    els.peerLabel.value = "";
    sayStatus(`Added ${added.name || shortId(added.deviceId)}.`);
    await refresh();
    setTab("chats");
    openThread(added.deviceId);
  }));

  els.receiveBtn.addEventListener("click", () => busy(els.receiveBtn, () => doReceiveInput(els.incoming.value)));

  // --- PWA install & offline worker ---
  function triggerInstall() {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    deferredInstall.userChoice.then((choice) => {
      if (choice && choice.outcome === "accepted") {
        els.installBtn.hidden = true;
        els.installCardBtn.hidden = true;
        els.installHint.textContent = "BlueChat is installed on this device and opens offline.";
      }
      deferredInstall = null;
    }).catch(() => {});
  }

  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    deferredInstall = ev;
    els.installBtn.hidden = false;
    els.installCardBtn.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    deferredInstall = null;
    els.installBtn.hidden = true;
    els.installCardBtn.hidden = true;
    els.installHint.textContent = "BlueChat is installed on this device and opens offline.";
  });
  els.installBtn.addEventListener("click", triggerInstall);
  els.installCardBtn.addEventListener("click", triggerInstall);

  // Mobile keyboard viewport adaptation so composer stays visible above soft keyboard.
  if (window.visualViewport) {
    const syncVp = () => {
      const h = Math.round(window.visualViewport.height);
      document.documentElement.style.setProperty("--bc-vvh", `${h}px`);
      document.body.classList.toggle("bc-kb-open", window.innerHeight - h > 140);
    };
    window.visualViewport.addEventListener("resize", syncVp);
    syncVp();
  }

  // --- Boot ---
  (async () => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/bluechat/sw.js", { scope: "/bluechat/" }).then((reg) => {
        // Background updates: an installed app checks for a new worker every
        // minute, on focus, and on returning to the tab, so it never sits on
        // stale code. A new worker applies only while the tab is hidden and
        // no draft is typed, so nobody loses a message to an upgrade.
        const check = () => { reg.update().catch(() => {}); };
        setInterval(check, 60_000);
        window.addEventListener("focus", check);
        document.addEventListener("visibilitychange", () => {
          if (document.hidden) {
            if (window.__bcPendingUpdate && !els.text.value.trim()) location.reload();
          } else {
            check();
          }
        });
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (document.hidden && !els.text.value.trim()) location.reload();
          else window.__bcPendingUpdate = true;
        });
      }).catch(() => {});
    }
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (standalone) {
      els.installHint.textContent = "Installed and ready offline.";
    } else if (isIos) {
      els.installHint.textContent = "On iPhone or iPad, tap Share in Safari, then Add to Home Screen so BlueChat opens offline.";
    }
    if (typeof navigator.share === "function") els.shareCardBtn.hidden = false;
    if ("BarcodeDetector" in window && navigator.mediaDevices?.getUserMedia) {
      els.scanCard.hidden = false;
      els.scanCode.hidden = false;
      els.scanCard.addEventListener("click", () => startScan((v) => { els.peerInput.value = v; }));
      els.scanCode.addEventListener("click", () => startScan((v) => { els.incoming.value = v; }));
    }

    try {
      const savedName = localStorage.getItem("bc:displayName") || "";
      els.name.value = savedName;
      mesh = SDK().createMeshNode({ storage: localStorageAdapter(), displayName: savedName, relay: true });
      bc = mesh.core;
      myId = await bc.deviceId();
      els.myShort.textContent = shortId(myId);

      mesh.on("peer:handshake", (p) => {
        ensureAutoName();
        sayStatus(`Bluetooth paired with ${p.name || shortId(p.deviceId)}.`);
        refresh().catch(() => {});
      });
      mesh.on("peer:disconnected", () => refresh().catch(() => {}));
      mesh.on("message:received", ({ envelope }) => {
        if (handleGroupWrap(envelope)) return;
        if (activeTab !== "chats" || selected !== envelope.from) {
          unreadByPeer.set(envelope.from, (unreadByPeer.get(envelope.from) || 0) + 1);
          updateUnreadTab();
        }
        sayStatus(`New message from ${peerName(envelope.from)}.`);
        refresh().catch(() => {});
      });
      mesh.on("message:relayed", () => refresh().catch(() => {}));
      mesh.on("receipt:received", () => refresh().catch(() => {}));
      mesh.on("error", (err) => sayErr(String(err?.message || err)));

      await refresh();
      ensureAutoName();
      await refreshMyCardQr();
      if (location.hash.startsWith("#invite=")) {
        try {
          const added = await mesh.importPeer(decodeInviteText(decodeURIComponent(location.hash.slice(8))), "");
          ensureAutoName();
          sayStatus(`Added ${added.name || shortId(added.deviceId)}.`);
          history.replaceState(null, "", location.pathname + location.search);
          openThread(added.deviceId);
        } catch {
          history.replaceState(null, "", location.pathname + location.search);
        }
      }
      // Quietly reconnect any previously authorized BLE peripherals in range.
      mesh.reconnectBluetooth().then((found) => {
        if (found.length) refresh().catch(() => {});
      }).catch(() => {});
    } catch {
      let storageBad = false;
      try { localStorage.setItem("bc:probe", "1"); localStorage.removeItem("bc:probe"); } catch { storageBad = true; }
      sayErr(storageBad
        ? "BlueChat storage is unavailable or full on this device, so messages cannot be saved."
        : "BlueChat could not start here. Open it over https in a modern browser.");
    }
  })();

  return { parsePeerInput, decodeAnyEnvelope, looksLikeFrameLines, shortId };
})();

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
    messages: $("bcMessages"), extras: $("bcExtras"),
    kind: $("bcKind"), promiseAmt: $("bcPromiseAmt"), promiseMemo: $("bcPromiseMemo"), promiseBtn: $("bcPromiseBtn"),
    text: $("bcText"), sendBtn: $("bcSendBtn"),
    newGroupBtn: $("bcNewGroupBtn"), inviteBtn: $("bcInviteBtn"),
    groupForm: $("bcGroupForm"), groupTitle: $("bcGroupTitle"), groupName: $("bcGroupName"),
    groupMembers: $("bcGroupMembers"), groupCreate: $("bcGroupCreate"), groupCancel: $("bcGroupCancel"),
    groupInviteBtn: $("bcGroupInviteBtn"), replyBar: $("bcReplyBar"), replyText: $("bcReplyText"), replyCancel: $("bcReplyCancel"),
    emojiBtn: $("bcEmojiBtn"), gifBtn: $("bcGifBtn"), emojiPanel: $("bcEmojiPanel"), gifPanel: $("bcGifPanel"),
    deleteChatBtn: $("bcDeleteChatBtn"), disconnectBtn: $("bcDisconnectBtn"), resetAllBtn: $("bcResetAllBtn"), chatMenuBtn: $("bcChatMenuBtn"), chatMenu: $("bcChatMenu"),
    threadOptions: $("bcThreadOptions"), pinBtn: $("bcPinBtn"), muteBtn: $("bcMuteBtn"), blockBtn: $("bcBlockBtn"), exportBtn: $("bcExportBtn"),
    callBtn: $("bcCallBtn"), videoCallBtn: $("bcVideoBtn"), expirySelect: $("bcExpirySelect"), searchInput: $("bcSearch"), statusRow: $("bcStatusRow"),
    statusText: $("bcStatusText"), statusPostBtn: $("bcStatusPostBtn"), photoBtn: $("bcPhotoBtn"), photoInput: $("bcPhotoInput"), voiceBtn: $("bcVoiceBtn"),
    locationBtn: $("bcLocationBtn"), pollBtn: $("bcPollBtn"), pollForm: $("bcPollForm"), pollQ: $("bcPollQ"), pollA: $("bcPollA"), pollB: $("bcPollB"),
    pollCreate: $("bcPollCreate"), pollCancel: $("bcPollCancel"), callBox: $("bcCallBox"), callTitle: $("bcCallTitle"), remoteVideo: $("bcRemoteVideo"),
    localVideo: $("bcLocalVideo"), callIncomingBtns: $("bcCallIncomingBtns"), callActiveBtns: $("bcCallActiveBtns"),
    callAnswerBtn: $("bcCallAnswerBtn"), callDeclineBtn: $("bcCallDeclineBtn"), callMuteBtn: $("bcCallMuteBtn"), callVideoBtn: $("bcCallVideoBtn"), callEndBtn: $("bcCallEndBtn"),
    bleBadge: $("bcBleBadge"), bleNote: $("bcBleNote"), ownerName: $("bcOwnerName"), meName: $("bcMeName"), meGear: $("bcMeGear"), emptyTitle: $("bcEmptyTitle"),
    connectBleBtn: $("bcConnectBleBtn"), connectAllBleBtn: $("bcConnectAllBleBtn"), reconnectBleBtn: $("bcReconnectBleBtn"), syncBtn: $("bcSyncBtn"),
    meshStats: $("bcMeshStats"), connectedPeers: $("bcConnectedPeers"),
    outboxCount: $("bcOutboxCount"), outbox: $("bcOutbox"),
    myShort: $("bcMyShort"), copyId: $("bcCopyId"), name: $("bcName"), resetNameBtn: $("bcResetNameBtn"), myQr: $("bcMyQr"),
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
  const DELETED_KEY = "bc:deleted:v1";
  let deletedKeys = new Set();
  try { deletedKeys = new Set(JSON.parse(localStorage.getItem(DELETED_KEY) || "[]")); } catch {}
  function saveDeletedKeys() { try { localStorage.setItem(DELETED_KEY, JSON.stringify([...deletedKeys])); } catch {} }
  function tombstone(key) { deletedKeys.add(key); saveDeletedKeys(); }
  function hashStr(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
  const legacyGroupKey = (from, body) => `lg:${from}|${hashStr(body || "")}`;
  const groupMsgKey = (m) => (m.mid ? `m:${m.mid}` : legacyGroupKey(m.from, m.body));
  // Legacy messages carry no sender id, so the bare from+hash key collides
  // for repeated texts. The occurrence ordinal (0-based among identical
  // from+hash messages, in stored order) makes each legacy key unique on
  // sender and receiver alike; both sides store the same sequence.
  function legacyOrdinalKey(msgs, m) {
    const base = legacyGroupKey(m.from, m.body);
    let n = 0;
    for (const x of msgs) {
      if (x === m) break;
      if (!x.mid && legacyGroupKey(x.from, x.body) === base) n++;
    }
    return `${base}|${n}`;
  }
  function tombstoneForGroupMsg(gs, m) {
    if (!gs || !Array.isArray(gs.msgs)) return;
    if (m.mid) { tombstone(`m:${m.mid}`); return; }
    tombstone(legacyOrdinalKey(gs.msgs, m));
    tombstone(legacyGroupKey(m.from, m.body));
  }
  function groupMsgDeleted(gs, m) {
    if (deletedKeys.has(groupMsgKey(m))) return true;
    if (!m.mid && gs && Array.isArray(gs.msgs) && deletedKeys.has(legacyOrdinalKey(gs.msgs, m))) return true;
    if (!m.mid && gs && Array.isArray(gs.msgs) && deletedKeys.has(legacyGroupKey(m.from, m.body)) && legacyOrdinalKey(gs.msgs, m).endsWith("|0")) return true;
    return false;
  }
  const genMid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  function loadSet(key) { try { return new Set(JSON.parse(localStorage.getItem(key) || "[]")); } catch { return new Set(); } }
  function saveSet(key, set) { try { localStorage.setItem(key, JSON.stringify([...set])); } catch {} }
  function loadMap(key) { try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { return {}; } }
  function saveMap(key, obj) { try { localStorage.setItem(key, JSON.stringify(obj)); } catch {} }
  const pinnedKeys = loadSet("bc:pinned:v1");
  const mutedKeys = loadSet("bc:muted:v1");
  const blockedIds = loadSet("bc:blocked:v1");
  const readMine = loadSet("bc:readmine:v1");
  const readByPeer = loadSet("bc:readby:v1");
  let reactionsMap = loadMap("bc:reactions:v1");
  let editsMap = loadMap("bc:edits:v1");
  let pollVotes = loadMap("bc:votes:v1");
  let threadExpiry = loadMap("bc:expiry:v1");
  let statusList = [];
  try { statusList = JSON.parse(localStorage.getItem("bc:statuses:v1") || "[]"); } catch {}
  function saveStatusList() { try { localStorage.setItem("bc:statuses:v1", JSON.stringify(statusList.slice(-50))); } catch {} }
  let editContext = null;
  let typingFrom = null;
  let searchTerm = "";
  let suppressReplyUntil = 0;
  let typingUntil = 0;
  let callState = null;
  let pendingCall = null;
  function expiryTsFor(key) {
    const days = Number(threadExpiry[key] || 0);
    return days > 0 ? Date.now() + days * 86400000 : 0;
  }
  function msgExpired(exp) { return !!exp && Number(exp) > 0 && Number(exp) < Date.now(); }
  let lastSweepAt = 0;
  function sweepExpired() {
    const now = Date.now();
    if (now - lastSweepAt < 30000) return;
    lastSweepAt = now;
    try {
      for (const key of ["bc:inbox", "bc:history", "bc:outbox"]) {
        const arr = JSON.parse(localStorage.getItem(key) || "[]");
        if (!Array.isArray(arr)) continue;
        const kept = [];
        let changed = false;
        for (const e of arr) {
          const d = bodyWrapType(e.body);
          if (d && msgExpired(d.exp)) { tombstone(`e:${e.id}`); changed = true; }
          else kept.push(e);
        }
        if (changed) localStorage.setItem(key, JSON.stringify(kept));
      }
    } catch {}
    let changedGroups = false;
    for (const gid of Object.keys(groups)) {
      const g = groups[gid];
      const before = g.msgs.length;
      g.msgs = g.msgs.filter((m) => { if (msgExpired(m.exp)) { tombstone(groupMsgKey(m)); return false; } return true; });
      if (g.msgs.length !== before) changedGroups = true;
    }
    if (changedGroups) saveGroups();
  }

  function purgeById(ids) {
    for (const key of ["bc:inbox", "bc:history", "bc:outbox"]) {
      try {
        const arr = JSON.parse(localStorage.getItem(key) || "[]");
        if (!Array.isArray(arr)) continue;
        const kept = arr.filter((e) => !ids.has(e.id));
        if (kept.length !== arr.length) localStorage.setItem(key, JSON.stringify(kept));
      } catch {}
    }
  }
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
    const label = savedName() || "BlueChat";
    els.ownerName.textContent = label;
    if (els.meName) els.meName.textContent = label;
    if (els.emptyTitle) els.emptyTitle.textContent = label;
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
  function unwrapGif(body) {
    try { const d = JSON.parse(body || ""); if (d && d.bcgif === 1 && typeof d.url === "string" && d.url.startsWith("/bluechat/gif/")) return d.url; } catch {}
    return null;
  }
  function unwrapCard(body) {
    try { const d = JSON.parse(body || ""); if (d && d.bccard === 1 && typeof d.card === "string") return d; } catch {}
    return null;
  }
  // The username a message was sent under travels inside its sealed
  // envelope, so past and future messages stay tied to that sender name
  // even if the local label for the peer is later cleared or changed.
  function embeddedName(body) {
    try { const d = JSON.parse(body || ""); if (d && typeof d.sn === "string" && d.sn.trim()) return d.sn.slice(0, 60); } catch {}
    return "";
  }
  function groupGifUrl(m) {
    if (typeof m?.gif !== "string") return null;
    try {
      const u = new URL(m.gif, location.origin);
      if ((u.protocol === "https:" || u.protocol === "http:") && u.pathname.startsWith("/bluechat/gif/")) return u.href;
    } catch {}
    return null;
  }
  function groupImgUrl(m) {
    if (typeof m?.img !== "string") return null;
    try {
      const u = new URL(m.img);
      if (u.protocol === "data:" && /^data:image\//.test(m.img)) return u.href;
    } catch {}
    return null;
  }
  function groupVoiceUrl(m) {
    if (typeof m?.voice !== "string") return null;
    try {
      const u = new URL(m.voice);
      if (u.protocol === "data:" && /^data:audio\//.test(m.voice)) return u.href;
    } catch {}
    return null;
  }
  function unwrapImg(body) {
    try { const d = JSON.parse(body || ""); if (d && d.bcimg === 1 && typeof d.data === "string" && d.data.startsWith("data:image/")) return d.data; } catch {}
    return null;
  }
  function unwrapLoc(body) {
    try { const d = JSON.parse(body || ""); if (d && d.bcloc === 1 && Number.isFinite(Number(d.lat)) && Number.isFinite(Number(d.lng))) return { lat: Number(d.lat), lng: Number(d.lng) }; } catch {}
    return null;
  }
  function unwrapVoice(body) {
    try { const d = JSON.parse(body || ""); if (d && d.bcvoice === 1 && typeof d.data === "string" && d.data.startsWith("data:audio/")) return d.data; } catch {}
    return null;
  }
  function unwrapPoll(body) {
    try { const d = JSON.parse(body || ""); if (d && d.bcpoll === 1 && d.pid && typeof d.q === "string" && Array.isArray(d.opts)) return { pid: String(d.pid), q: d.q, opts: d.opts.slice(0, 4).map(String) }; } catch {}
    return null;
  }
  function bodyWrapType(body) {
    try { const d = JSON.parse(body || ""); return d && typeof d === "object" ? d : null; } catch { return null; }
  }
  function isControlBody(body) {
    const d = bodyWrapType(body);
    return !!(d && (d.bcg === 1 || d.bctyping === 1 || d.bcrx === 1 || d.bcedit === 1 || d.bcdel === 1 || d.bcread === 1 || d.bcstatus === 1 || d.bcvote === 1 || d.bccall === 1));
  }
  const isForwarded = (body) => { const d = bodyWrapType(body); return !!(d && d.fwd === 1); };
  function reactionsFor(key) {
    return Object.entries(reactionsMap).filter(([k]) => k.startsWith(`${key}|`)).map(([, v]) => v);
  }
  const displayText = (body) => { if (unwrapCard(body)) return "Connected"; if (unwrapGif(body)) return "GIF"; if (unwrapImg(body)) return "Photo"; if (unwrapLoc(body)) return "Location"; if (unwrapVoice(body)) return "Voice message"; const poll = unwrapPoll(body); if (poll) return `Poll: ${poll.q}`; const d = unwrapReply(body); if (d) return d.t; try { const m = JSON.parse(body || ""); if (m && m.bcm === 1 && typeof m.t === "string") return m.t; } catch {} return body || ""; };
  function setReply(ctx) {
    replyContext = ctx;
    els.replyText.replaceChildren(mk("span", "bc-reply-name", ctx.n), mk("span", "bc-reply-snippet", ctx.x));
    els.replyBar.hidden = false;
    els.text.focus();
  }
  function clearReply() {
    replyContext = null;
    editContext = null;
    els.replyBar.hidden = true;
    els.replyText.textContent = "";
  }

  function when(iso) {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return "";
    let h = d.getHours();
    const suffix = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${h}:${String(d.getMinutes()).padStart(2, "0")} ${suffix}`;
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
    els.renameBtn.textContent = "Options";
    document.body.classList.add("bc-in-thread");
    els.chatMenu.hidden = true;
    els.chatMenuBtn.setAttribute("aria-expanded", "false");
    els.threadOptions.hidden = true;
    clearReply();
    unreadByPeer.delete(peerId);
    updateUnreadTab();
    els.listView.hidden = true;
    els.threadView.hidden = false;
    els.renameBar.hidden = true;
    renderThread().catch(() => {});
    maybeMarkRead().catch(() => {});
    refreshThreadOptions();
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
    els.threadOptions.hidden = true;
    document.body.classList.remove("bc-in-thread");
    els.chatMenu.hidden = true;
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
    els.blePillText.textContent = `Peers • ${count}`;

    els.bleBadge.textContent = count > 0 ? `${count} linked` : (supported ? "Ready" : "Via relay");
    els.bleBadge.classList.toggle("ok", count > 0);
    els.connectBleBtn.disabled = !supported;
    els.connectAllBleBtn.disabled = !supported;
    els.reconnectBleBtn.disabled = !supported;
    els.emptyBleBtn.disabled = !supported;
    els.bleNote.textContent = "";
  }

  async function renderPeerList() {
    const liveStatus = statusList.filter((s) => !msgExpired(s.exp));
    if (liveStatus.length) {
      const latest = liveStatus[liveStatus.length - 1];
      els.statusRow.hidden = false;
      els.statusRow.replaceChildren(mk("div", "bc-peer-name", `Status · ${latest.sn}`), mk("div", "bc-muted", latest.text));
      els.statusRow.onclick = () => sayStatus(`${latest.sn}: ${latest.text}`);
    } else {
      els.statusRow.hidden = true;
    }
    els.peers.replaceChildren();
    const ids = Object.keys(peers).sort((x, y) => ((pinnedKeys.has(y) ? 1 : 0) - (pinnedKeys.has(x) ? 1 : 0)) || String(peers[y].lastSeen || "").localeCompare(String(peers[x].lastSeen || "")) );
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
      const lastG = g.msgs && [...g.msgs].reverse().find((x) => !deletedKeys.has(groupMsgKey(x)));
      const previewG = lastG ? (lastG.sys ? lastG.body : (lastG.out ? "You: " : `${peerName(lastG.from)}: `) + lastG.body) : `${g.members.length} member${g.members.length === 1 ? "" : "s"}`;
      if (searchTerm && !`${g.name} ${previewG}`.toLowerCase().includes(searchTerm)) continue;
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
      for (const e of inbox) if (e.from === id && !deletedKeys.has(`e:${e.id}`) && !isControlBody(e.body)) msgs.push({ body: e.body, at: e.createdAt, kind: e.kind });
      for (const h of history) if (h.to === id && h.kind !== "receipt" && !deletedKeys.has(`e:${h.id}`) && !isControlBody(h.body)) msgs.push({ body: h.body, at: h.at, kind: h.kind, out: true, state: h.state });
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
      if (searchTerm && !`${label} ${preview}`.toLowerCase().includes(searchTerm)) continue;
      meta.append(mk("span", "bc-peer-prev", preview));
      btn.append(av, meta);
      const unread = unreadByPeer.get(id) || 0;
      if (unread > 0) btn.append(mk("span", "bc-unread", String(unread)));
      else if (last?.at) btn.append(mk("span", "bc-peer-time", when(last.at)));
      btn.addEventListener("click", () => openThread(id));
      els.peers.append(btn);
    }
  }

  async function deleteDirectMessage(m, forEveryone) {
    const key = `e:${m.id}`;
    tombstone(key);
    purgeById(new Set([m.id]));
    if (forEveryone) {
      try { await mesh.sendMessage(selected, JSON.stringify({ bcdel: 1, k: key })); } catch {}
    }
    sayStatus(forEveryone ? "Deleted for everyone." : "Deleted.");
    await refresh();
  }

  async function deleteGroupMessage(m, forEveryone) {
    const g = groups[selectedGroup];
    if (!g) return;
    const key = m.mid ? groupMsgKey(m) : legacyOrdinalKey(g.msgs, m);
    tombstoneForGroupMsg(g, m);
    const ix = g.msgs.findIndex((x) => x === m || groupMsgKey(x) === key || (!x.mid && legacyOrdinalKey(g.msgs, x) === key));
    if (ix >= 0) g.msgs.splice(ix, 1);
    saveGroups();
    if (forEveryone) {
      const wrap = JSON.stringify({ bcg: 1, g: selectedGroup, gn: g.name, sn: myName(), t: "", del: key });
      for (const member of g.members) {
        if (member === myId) continue;
        try { await mesh.sendMessage(member, wrap); } catch {}
      }
    }
    sayStatus(forEveryone ? "Deleted for everyone." : "Deleted.");
    renderGroupThread();
  }

  async function reactDirectMessage(m, emoji) {
    const key = `e:${m.id}`;
    reactionsMap[`${key}|${myId}`] = emoji;
    saveMap("bc:reactions:v1", reactionsMap);
    try { await mesh.sendMessage(selected, JSON.stringify({ bcrx: 1, k: key, e: emoji })); } catch {}
    await refresh();
  }

  async function reactGroupMessage(m, emoji) {
    const g = groups[selectedGroup];
    if (!g) return;
    const key = groupMsgKey(m);
    reactionsMap[`${key}|${myId}`] = emoji;
    saveMap("bc:reactions:v1", reactionsMap);
    const wrap = JSON.stringify({ bcg: 1, g: selectedGroup, gn: g.name, sn: myName(), t: "", rx: { k: key, e: emoji } });
    for (const member of g.members) { if (member === myId) continue; try { await mesh.sendMessage(member, wrap); } catch {} }
    renderGroupThread();
  }

  function rewriteStoredBody(id, newBody) {
    for (const key of ["bc:history", "bc:outbox"]) {
      try {
        const arr = JSON.parse(localStorage.getItem(key) || "[]");
        if (!Array.isArray(arr)) continue;
        let changed = false;
        for (const e of arr) if (e.id === id) { e.body = newBody; changed = true; }
        if (changed) localStorage.setItem(key, JSON.stringify(arr));
      } catch {}
    }
  }

  function startEditDirect(m) {
    editContext = { type: "direct", key: `e:${m.id}`, id: m.id };
    els.text.value = editsMap[`e:${m.id}`] ?? displayText(m.body);
    els.replyText.textContent = "Editing message";
    els.replyBar.hidden = false;
    els.text.focus();
  }

  function startEditGroup(m) {
    editContext = { type: "group", key: groupMsgKey(m) };
    els.text.value = editsMap[groupMsgKey(m)] ?? (m.body || "");
    els.replyText.textContent = "Editing message";
    els.replyBar.hidden = false;
    els.text.focus();
  }

  async function forwardMessage(src, tid, isGroup) {
    const { text, gifUrl, imgUrl, voiceUrl, fnName } = src;
    if (isGroup) {
      const g = groups[tid];
      if (!g) return;
      const mid = genMid();
      const expTs = expiryTsFor(tid);
      const wd = { bcg: 1, g: tid, gn: g.name, sn: myName(), mid, t: gifUrl || imgUrl || voiceUrl ? "" : text, fwd: 1, fn: fnName };
      if (gifUrl) wd.gif = gifUrl;
      if (imgUrl) wd.img = imgUrl;
      if (voiceUrl) wd.voice = voiceUrl;
      if (expTs) wd.exp = expTs;
      const wrap = JSON.stringify(wd);
      for (const member of g.members) { if (member === myId) continue; try { await mesh.sendMessage(member, wrap); } catch {} }
      g.msgs.push({ from: myId, body: gifUrl || imgUrl || voiceUrl ? "" : text, sn: myName(), mid, fwd: 1, fn: fnName, at: new Date().toISOString(), out: true, ...(gifUrl ? { gif: gifUrl } : {}), ...(imgUrl ? { img: imgUrl } : {}), ...(voiceUrl ? { voice: voiceUrl } : {}), ...(expTs ? { exp: expTs } : {}) });
      saveGroups();
    } else {
      if (!peers[tid]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this forward stays sealed.");
      const expTs = expiryTsFor(tid);
      const body = gifUrl ? JSON.stringify({ bcgif: 1, sn: myName(), url: gifUrl, fwd: 1, fn: fnName, ...(expTs ? { exp: expTs } : {}) })
        : imgUrl ? JSON.stringify({ bcimg: 1, sn: myName(), data: imgUrl, fwd: 1, fn: fnName, ...(expTs ? { exp: expTs } : {}) })
        : voiceUrl ? JSON.stringify({ bcvoice: 1, sn: myName(), data: voiceUrl, fwd: 1, fn: fnName, ...(expTs ? { exp: expTs } : {}) })
        : JSON.stringify({ bcm: 1, sn: myName(), fwd: 1, fn: fnName, t: text, ...(expTs ? { exp: expTs } : {}) });
      await mesh.sendMessage(tid, body);
    }
    sayStatus("Forwarded.");
    await refresh().catch(() => {});
  }

  async function votePoll(pid, idx) {
    pollVotes[pid] = { ...(pollVotes[pid] || {}), [myId]: idx };
    saveMap("bc:votes:v1", pollVotes);
    if (selectedGroup) {
      const g = groups[selectedGroup];
      const wrap = JSON.stringify({ bcg: 1, g: selectedGroup, gn: g?.name || "Group", sn: myName(), t: "", vote: { pid, e: idx } });
      for (const member of g.members) { if (member === myId) continue; try { await mesh.sendMessage(member, wrap); } catch {} }
      renderGroupThread();
    } else if (selected) {
      await mesh.sendMessage(selected, JSON.stringify({ bcvote: 1, pid, e: idx })).catch(() => {});
      await refresh();
    }
  }

  function appendLinked(parent, text) {
    const parts = String(text || "").split(/(https?:\/\/[^\s]+)/g);
    for (const part of parts) {
      if (/^https?:\/\//.test(part)) {
        let u = null;
        try { u = new URL(part); } catch {}
        if (u && (u.protocol === "http:" || u.protocol === "https:")) {
          const a = mk("a");
          a.href = u.href;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = part;
          parent.append(a);
        } else if (part) parent.append(mk("span", null, part));
      } else if (part) parent.append(mk("span", null, part));
    }
  }

  function pollOptionButtons(poll) {
    const votes = pollVotes[poll.pid] || {};
    return poll.opts.map((opt, idx) => {
      const count = Object.values(votes).filter((v) => v === idx).length;
      const b = mk("button", "bc-btn sm bc-poll-opt", `${opt} · ${count}`);
      b.type = "button";
      b.addEventListener("click", (e) => { e.stopPropagation(); busy(null, () => votePoll(poll.pid, idx)); });
      return b;
    });
  }

  function attachMessageControls(bubble, opts) {
    const wrap = mk("span", "bc-del-wrap");
    const showMain = () => {
      wrap.replaceChildren();
      const mkBtn = (label, fn) => { const b = mk("button", "bc-btn sm", label); b.type = "button"; b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); return b; };
      wrap.append(mkBtn("React", showReact), mkBtn("Reply", () => opts.onReply && opts.onReply()), ...(opts.canEdit ? [mkBtn("Edit", () => opts.onEdit())] : []), mkBtn("Forward", showForward), mkBtn("Delete", showDelete));
    };
    const choiceRow = (items) => {
      wrap.replaceChildren();
      for (const [label, fn] of items) {
        const b = mk("button", "bc-btn sm", label);
        b.type = "button";
        b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
        wrap.append(b);
      }
      const cancel = mk("button", "bc-btn sm", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", (e) => { e.stopPropagation(); showMain(); });
      wrap.append(cancel);
    };
    const showReact = () => choiceRow(["❤️", "👍", "😂", "😮", "😢", "🙏"].map((em) => [em, () => busy(null, () => opts.onReact(em))]));
    const showDelete = () => choiceRow([["Delete for me", () => busy(null, () => opts.onDelete(false))], ["Delete for everyone", () => busy(null, () => opts.onDelete(true))]]);
    const showForward = () => {
      const items = [];
      for (const id of Object.keys(peers)) items.push([peerName(id), () => busy(null, () => opts.onForward(id, false))]);
      for (const gid of Object.keys(groups)) items.push([`${groups[gid].name} (group)`, () => busy(null, () => opts.onForward(gid, true))]);
      if (!items.length) items.push(["No contacts yet", () => {}]);
      choiceRow(items);
    };
    bubble.addEventListener("contextmenu", (e) => { e.preventDefault(); suppressReplyUntil = Date.now() + 900; bubble.classList.add("bc-menu-open"); });
    let pressTimer = null;
    bubble.addEventListener("pointerdown", () => { pressTimer = setTimeout(() => { suppressReplyUntil = Date.now() + 900; bubble.classList.add("bc-menu-open"); }, 450); });
    const cancelPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };
    bubble.addEventListener("pointerup", cancelPress);
    bubble.addEventListener("pointerleave", cancelPress);
    bubble.addEventListener("click", (e) => { if (Date.now() < suppressReplyUntil) { e.stopPropagation(); bubble.classList.remove("bc-menu-open"); } }, true);
    if (!window.__bcMenuCloseWired) {
      window.__bcMenuCloseWired = true;
      document.addEventListener("pointerdown", (e) => {
        if (!e.target.closest(".bc-bubble")) document.querySelectorAll(".bc-bubble.bc-menu-open").forEach((b) => b.classList.remove("bc-menu-open"));
      });
    }
    showMain();
    bubble.append(wrap);
  }

  async function renderThread() {
    if (!selected || !peers[selected]) { closeThread(); return; }
    const live = connectedDeviceIds().has(selected);
    const sealed = Boolean(peers[selected]?.pub);
    els.threadName.textContent = peerName(selected);
    els.threadSub.textContent = typingFrom === selected && Date.now() < typingUntil ? "typing…" : `${live ? "Bluetooth connected" : "Mesh store-and-forward"} · ${sealed ? "Sealed" : "Needs card"} · ${shortId(selected)}`;
    els.threadSub.classList.toggle("live", live);
    els.sendBtn.disabled = false;

    const [inbox, history] = await Promise.all([bc.inbox(), bc.history()]);
    const thread = [];
    for (const e of inbox) if (e.from === selected && !deletedKeys.has(`e:${e.id}`) && !isControlBody(e.body) && !msgExpired(bodyWrapType(e.body)?.exp)) thread.push({ dir: "in", body: e.body, kind: e.kind, at: e.createdAt, env: e, id: e.id });
    for (const h of history) if (h.to === selected && h.kind !== "receipt" && !deletedKeys.has(`e:${h.id}`) && !isControlBody(h.body) && !msgExpired(bodyWrapType(h.body)?.exp)) thread.push({ dir: "out", body: h.body, kind: h.kind, at: h.at, state: h.state, id: h.id });
    thread.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));

    els.messages.replaceChildren();
    if (!thread.length) {
      els.messages.append(mk("p", "bc-muted", "No messages yet. Sealed messages send immediately over Bluetooth or wait in your outbox for the next hop."));
      return;
    }
    let prevSenderKey = null;
    for (const m of thread) {
      const bubble = mk("article", `bc-bubble ${m.dir}`);
      const senderKey = m.dir;
      const firstOfRun = prevSenderKey !== senderKey;
      if (firstOfRun && prevSenderKey !== null) bubble.classList.add("bc-new-sender");
      if (firstOfRun) bubble.classList.add("bc-first");
      prevSenderKey = senderKey;
      const senderName = embeddedName(m.body) || (m.dir === "out" ? myName() : peerName(selected));
      if (firstOfRun && m.dir === "in") bubble.append(mk("span", "bc-sender", senderName));
      const promise = bc.parsePromise(m.env || { kind: m.kind, body: m.body });
      if (m.kind && m.kind !== "chat") bubble.append(mk("span", "bc-bubble-tag", m.kind === "email" ? "Mail" : m.kind));
      const cardWrap = unwrapCard(m.body);
      const gifUrl = unwrapGif(m.body);
      const imgUrl = unwrapImg(m.body);
      const loc = unwrapLoc(m.body);
      const voiceUrl = unwrapVoice(m.body);
      const pollWrap = unwrapPoll(m.body);
      const bodyText = gifUrl ? "GIF" : imgUrl ? "Photo" : loc ? "Location" : voiceUrl ? "Voice message" : pollWrap ? `Poll: ${pollWrap.q}` : cardWrap ? peerName(selected) : promise
        ? `Promise: ${promise.sats} sats${promise.kes != null ? ` · KSh ${promise.kes}` : ""}${promise.memo ? ` · ${promise.memo}` : ""}`
        : displayText(m.body);
      const replyWrap = unwrapReply(m.body);
      if (replyWrap?.q) bubble.append(mk("span", "bc-bubble-tag", `Reply to ${replyWrap.q.n}: ${replyWrap.q.x}`));
      if (cardWrap) bubble.append(mk("span", "bc-bubble-tag", "Connected"));
      if (isForwarded(m.body)) bubble.append(mk("span", "bc-bubble-tag", "Forwarded"));
      const shownText = editsMap[`e:${m.id}`] ?? bodyText;
      const rxn = reactionsFor(`e:${m.id}`);
      if (rxn.length) bubble.append(mk("span", "bc-bubble-tag", rxn.join(" ")));
      if (gifUrl || imgUrl) {
        const img = mk("img", "bc-gif");
        img.src = gifUrl || imgUrl;
        img.alt = gifUrl ? "GIF" : "Photo";
        bubble.append(img);
      } else if (loc) {
        const a = mk("a", "bc-bubble-tag");
        a.href = `https://www.openstreetmap.org/?mlat=${loc.lat}&mlon=${loc.lng}#map=16/${loc.lat}/${loc.lng}`;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "📍 Location";
        bubble.append(a);
      } else if (voiceUrl) {
        const au = mk("audio", "bc-gif");
        au.controls = true;
        au.src = voiceUrl;
        bubble.append(au);
      } else if (pollWrap) {
        bubble.append(mk("span", null, shownText));
        bubble.append(...pollOptionButtons(pollWrap));
      } else {
        appendLinked(bubble, shownText);
      }
      const stateLabel = m.dir === "out"
        ? (m.state === "delivered" ? "Delivered" : m.state === "expired" ? "Expired" : "Held")
        : "";
      const metaName = firstOfRun ? senderName : "";
      const metaText = [metaName, when(m.at), editsMap[`e:${m.id}`] ? "Edited" : "", m.dir === "out" && readByPeer.has(`e:${m.id}`) ? "Read" : stateLabel].filter(Boolean).join(" · ");
      bubble.append(mk("span", "bc-bubble-meta", metaText));
      bubble.title = "Tap to reply";
      const replyFn = () => setReply({
        from: m.dir === "out" ? myId : selected,
        n: senderName,
        x: String(shownText).slice(0, 80),
      });
      bubble.addEventListener("click", replyFn);
      attachMessageControls(bubble, {
        canEdit: m.dir === "out" && !gifUrl && !imgUrl && !loc && !voiceUrl && !pollWrap && !cardWrap && !promise,
        onDelete: (fe) => deleteDirectMessage(m, fe),
        onReact: (emoji) => reactDirectMessage(m, emoji),
        onEdit: () => startEditDirect(m),
        onReply: replyFn,
        onForward: (tid, isGroup) => forwardMessage({ text: shownText, gifUrl, imgUrl, voiceUrl, fnName: senderName }, tid, isGroup),
      });
      els.messages.append(bubble);
    }
    els.messages.scrollTop = els.messages.scrollHeight;
  }

  function renderGroupThread() {
    const g = groups[selectedGroup];
    if (!g) { closeThread(); return; }
    els.threadName.textContent = g.name;
    els.threadSub.textContent = `${g.members.length} member${g.members.length === 1 ? "" : "s"}`;
    els.threadSub.classList.remove("live");
    els.sendBtn.disabled = false;
    els.messages.replaceChildren();
    if (!g.msgs.length) {
      els.messages.append(mk("p", "bc-muted", "No messages yet. Say hello to the group."));
      return;
    }
    let prevSenderKey = null;
    for (const m of g.msgs) {
      if (groupMsgDeleted(g, m) || msgExpired(m.exp)) continue;
      if (m.sys) { prevSenderKey = null; els.messages.append(mk("p", "bc-muted", m.body)); continue; }
      const out = m.from === myId;
      const bubble = mk("article", `bc-bubble ${out ? "out" : "in"}`);
      const senderKey = m.from;
      const firstOfRun = prevSenderKey !== senderKey;
      if (firstOfRun && prevSenderKey !== null) bubble.classList.add("bc-new-sender");
      if (firstOfRun) bubble.classList.add("bc-first");
      prevSenderKey = senderKey;
      const gSender = m.sn || (out ? myName() : peerName(m.from));
      if (firstOfRun && !out) bubble.append(mk("span", "bc-sender", gSender));
      if (m.q) bubble.append(mk("span", "bc-bubble-tag", `Reply to ${m.q.n}: ${m.q.x}`));
      if (m.fwd) bubble.append(mk("span", "bc-bubble-tag", "Forwarded"));
      const gShown = editsMap[groupMsgKey(m)] ?? (m.body || "");
      const grx = reactionsFor(groupMsgKey(m));
      if (grx.length) bubble.append(mk("span", "bc-bubble-tag", grx.join(" ")));
      const gLoc = m.loc ? unwrapLoc(JSON.stringify({ bcloc: 1, lat: m.loc.lat, lng: m.loc.lng })) : null;
      const gGif = groupGifUrl(m);
      const gImg = groupImgUrl(m);
      const gVoice = groupVoiceUrl(m);
      if (gGif || gImg) {
        const img = mk("img", "bc-gif");
        img.src = gGif || gImg;
        img.alt = gGif ? "GIF" : "Photo";
        bubble.append(img);
      } else if (gLoc) {
        const a = mk("a", "bc-bubble-tag");
        const u = new URL(`https://www.openstreetmap.org/?mlat=${gLoc.lat}&mlon=${gLoc.lng}#map=16/${gLoc.lat}/${gLoc.lng}`);
        if (u.protocol === "https:") a.href = u.href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "📍 Location";
        bubble.append(a);
      } else if (gVoice) {
        const au = mk("audio", "bc-gif");
        au.controls = true;
        au.src = gVoice;
        bubble.append(au);
      } else if (m.poll) {
        bubble.append(mk("span", null, gShown || `Poll: ${m.poll.q}`));
        bubble.append(...pollOptionButtons(m.poll));
      } else {
        appendLinked(bubble, gShown);
      }
      const metaText = [firstOfRun ? gSender : "", when(m.at), editsMap[groupMsgKey(m)] ? "Edited" : ""].filter(Boolean).join(" · ");
      bubble.append(mk("span", "bc-bubble-meta", metaText));
      bubble.title = "Tap to reply";
      const replyFn = () => setReply({
        from: m.from,
        n: gSender,
        x: m.gif ? "GIF" : m.img ? "Photo" : m.voice ? "Voice message" : m.loc ? "Location" : m.poll ? `Poll: ${m.poll.q}` : String(gShown).slice(0, 80),
      });
      bubble.addEventListener("click", replyFn);
      attachMessageControls(bubble, {
        canEdit: out && !m.gif && !m.img && !m.voice && !m.loc && !m.poll,
        onDelete: (fe) => deleteGroupMessage(m, fe),
        onReact: (emoji) => reactGroupMessage(m, emoji),
        onEdit: () => startEditGroup(m),
        onReply: replyFn,
        onForward: (tid, isGroup) => forwardMessage({ text: gShown, gifUrl: m.gif || null, imgUrl: m.img || null, voiceUrl: m.voice || null, fnName: m.sn || peerName(m.from) }, tid, isGroup),
      });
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
    els.renameBtn.hidden = false;
    els.renameBtn.textContent = "Options";
    document.body.classList.add("bc-in-thread");
    els.chatMenu.hidden = true;
    els.chatMenuBtn.setAttribute("aria-expanded", "false");
    els.groupInviteBtn.hidden = false;
    clearReply();
    els.threadOptions.hidden = true;
    refreshThreadOptions();
    renderGroupThread();
  }

  async function sendGroupMessage(text, gifUrl = null, imgData = null, locData = null, voiceData = null, pollData = null) {
    const g = groups[selectedGroup];
    if (!g) throw new Error("Choose a contact first.");
    const mid = genMid();
    const wrapData = { bcg: 1, g: selectedGroup, gn: g.name, sn: myName(), mid, t: text };
    if (replyContext) wrapData.q = { n: replyContext.n, x: replyContext.x };
    if (gifUrl) wrapData.gif = gifUrl;
    if (imgData) wrapData.img = imgData;
    if (locData) wrapData.loc = locData;
    if (voiceData) wrapData.voice = voiceData;
    if (pollData) wrapData.poll = pollData;
    const expTs = expiryTsFor(selectedGroup);
    if (expTs) wrapData.exp = expTs;
    const wrap = JSON.stringify(wrapData);
    let firstErr = null;
    for (const member of g.members) {
      if (member === myId) continue;
      try { await mesh.sendMessage(member, wrap); } catch (e) { if (!firstErr) firstErr = e; }
    }
    g.msgs.push({ from: myId, body: text, at: new Date().toISOString(), out: true, sn: myName(), mid, ...(replyContext ? { q: { n: replyContext.n, x: replyContext.x } } : {}), ...(gifUrl ? { gif: gifUrl } : {}), ...(imgData ? { img: imgData } : {}), ...(locData ? { loc: locData } : {}), ...(voiceData ? { voice: voiceData } : {}), ...(pollData ? { poll: pollData } : {}), ...(expTs ? { exp: expTs } : {}) });
    saveGroups();
    renderGroupThread();
    if (firstErr) sayStatus("Saved here; delivery waits for a member to come online.");
  }

  async function sendGif(url) {
    if (selectedGroup) {
      await sendGroupMessage("", url);
      clearReply();
    } else if (selected) {
      if (!peers[selected]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this GIF stays sealed.");
      const expTs = expiryTsFor(selected);
      await mesh.sendMessage(selected, JSON.stringify({ bcgif: 1, sn: myName(), url, ...(expTs ? { exp: expTs } : {}) }));
      await refresh();
    } else {
      throw new Error("Choose a contact first.");
    }
    els.gifPanel.hidden = true;
    els.gifBtn.setAttribute("aria-expanded", "false");
  }

  // After a scan or join import, send our own card back sealed so the
  // other side connects our username too, without scanning anything.
  async function shareMyCardWith(peerId) {
    try {
      const hist = await bc.history();
      if (hist.some((h) => h.to === peerId && unwrapCard(h.body))) return;
      const card = await mesh.exportCard(els.name.value);
      await mesh.sendMessage(peerId, JSON.stringify({ bccard: 1, card }));
    } catch { /* delivers on the next link; the import already worked */ }
  }

  function handleReactWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bcrx !== 1 || typeof data.k !== "string" || typeof data.e !== "string") return false;
    reactionsMap[`${data.k}|${envelope.from}`] = data.e.slice(0, 8);
    saveMap("bc:reactions:v1", reactionsMap);
    refresh().catch(() => {});
    return true;
  }

  function handleEditWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bcedit !== 1 || typeof data.k !== "string" || typeof data.t !== "string") return false;
    editsMap[data.k] = data.t.slice(0, 4000);
    saveMap("bc:edits:v1", editsMap);
    refresh().catch(() => {});
    return true;
  }

  function handleTypingWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bctyping !== 1) return false;
    typingFrom = envelope.from;
    typingUntil = Date.now() + 3000;
    if (selected === envelope.from) renderThread().catch(() => {});
    return true;
  }

  function handleReadWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bcread !== 1 || !Array.isArray(data.ids)) return false;
    for (const id of data.ids) readByPeer.add(`e:${id}`);
    saveSet("bc:readby:v1", readByPeer);
    if (selected === envelope.from) renderThread().catch(() => {});
    return true;
  }

  function handleStatusWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bcstatus !== 1 || typeof data.text !== "string") return false;
    statusList.push({ from: envelope.from, sn: String(data.sn || peerName(envelope.from)).slice(0, 60), text: data.text.slice(0, 140), at: Date.now(), exp: Number(data.exp) || Date.now() + 86400000 });
    saveStatusList();
    renderPeerList().catch(() => {});
    return true;
  }

  function handleVoteWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bcvote !== 1 || typeof data.pid !== "string" || !Number.isInteger(data.e)) return false;
    pollVotes[data.pid] = { ...(pollVotes[data.pid] || {}), [envelope.from]: data.e };
    saveMap("bc:votes:v1", pollVotes);
    refresh().catch(() => {});
    return true;
  }

  const CALL_ICE = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ];
  function setCallFace() {
    window.__bcCallState = callState ? callState.phase : pendingCall ? "incoming" : "none";
  }
  function showCallBox(mode) {
    els.callBox.hidden = false;
    els.callIncomingBtns.hidden = mode !== "incoming";
    els.callActiveBtns.hidden = !(mode === "active" || mode === "calling");
  }
  function hideCallBox() { els.callBox.hidden = true; }
  async function sendCallWrap(peerId, act, extra = {}) {
    const callId = extra.callId || callState?.callId || pendingCall?.callId || "";
    try { await mesh.sendMessage(peerId, JSON.stringify({ bccall: 1, act, callId, ...extra })); } catch {}
  }
  function wireCallPc(pc, peerId, callId) {
    pc.ontrack = (e) => { els.remoteVideo.srcObject = e.streams[0]; els.remoteVideo.hidden = false; };
    pc.onicecandidate = (e) => { if (e.candidate) sendCallWrap(peerId, "ice", { callId, cand: e.candidate }); };
    pc.oniceconnectionstatechange = () => {
      setCallFace();
      if ((pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") && callState) {
        callState.phase = "active";
        setCallFace();
        els.callTitle.textContent = peerName(peerId);
        els.callActiveBtns.hidden = false;
      }
      if (pc.iceConnectionState === "failed") sayErr("Call connection failed. Both sides need internet or the same network, then try again.");
    };
  }
  async function startCall(peerId, video) {
    if (callState || pendingCall) throw new Error("A call is already in progress.");
    if (!peers[peerId]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this call stays sealed.");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: "user" } : false });
    const pc = new RTCPeerConnection({ iceServers: CALL_ICE });
    const callId = genMid();
    callState = { callId, peerId, pc, stream, phase: "calling", video };
    setCallFace();
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    els.localVideo.srcObject = stream;
    els.localVideo.hidden = !video;
    els.remoteVideo.hidden = true;
    wireCallPc(pc, peerId, callId);
    els.callTitle.textContent = `Calling ${peerName(peerId)}…`;
    els.callMuteBtn.textContent = "Mute";
    els.callVideoBtn.textContent = "Camera off";
    showCallBox("calling");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await sendCallWrap(peerId, "offer", { callId, video, sdp: pc.localDescription });
  }

  async function answerCall() {
    if (!pendingCall) return;
    const { callId, peerId, sdp, video } = pendingCall;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: "user" } : false });
    const pc = new RTCPeerConnection({ iceServers: CALL_ICE });
    callState = { callId, peerId, pc, stream, phase: "active", video };
    pendingCall = null;
    setCallFace();
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    els.localVideo.srcObject = stream;
    els.localVideo.hidden = !video;
    els.remoteVideo.hidden = !video;
    wireCallPc(pc, peerId, callId);
    await pc.setRemoteDescription(sdp);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await sendCallWrap(peerId, "answer", { callId, sdp: pc.localDescription });
    els.callTitle.textContent = peerName(peerId);
    els.callMuteBtn.textContent = "Mute";
    els.callVideoBtn.textContent = "Camera off";
    showCallBox("active");
  }

  async function endCall(sendEnd = true) {
    const cs = callState || pendingCall;
    if (sendEnd && cs) await sendCallWrap(cs.peerId, "end", { callId: cs.callId });
    try { callState?.pc?.close(); } catch {}
    try { callState?.stream?.getTracks().forEach((t) => t.stop()); } catch {}
    callState = null;
    pendingCall = null;
    setCallFace();
    try { els.remoteVideo.srcObject = null; els.localVideo.srcObject = null; } catch {}
    hideCallBox();
  }

  function handleCallWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bccall !== 1 || typeof data.act !== "string") return false;
    if (data.act === "offer") {
      if (callState || pendingCall) { sendCallWrap(envelope.from, "end", { callId: data.callId }); return true; }
      pendingCall = { callId: String(data.callId || ""), peerId: envelope.from, sdp: data.sdp, video: Boolean(data.video) };
      els.callTitle.textContent = `${peerName(envelope.from)} is calling…`;
      els.remoteVideo.hidden = !pendingCall.video;
      els.localVideo.hidden = true;
      showCallBox("incoming");
      setCallFace();
      return true;
    }
    if (!callState || data.callId !== callState.callId) return true;
    if (data.act === "answer") {
      callState.pc.setRemoteDescription(data.sdp).catch(() => {});
      if (callState.phase === "calling") { callState.phase = "active"; setCallFace(); }
      els.callTitle.textContent = peerName(callState.peerId);
      showCallBox("active");
    } else if (data.act === "ice") {
      callState.pc.addIceCandidate(data.cand).catch(() => {});
    } else if (data.act === "end") {
      sayStatus("Call ended.");
      endCall(false).catch(() => {});
    }
    return true;
  }

  function handleDeleteWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bcdel !== 1 || typeof data.k !== "string") return false;
    tombstone(data.k);
    if (data.k.startsWith("e:")) purgeById(new Set([data.k.slice(2)]));
    refresh().catch(() => {});
    return true;
  }

  function handleCardWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bccard !== 1 || typeof data.card !== "string") return false;
    (async () => {
      try {
        const added = await mesh.importPeer(data.card, "");
        sayStatus(`Connected with ${added.name || peerName(added.deviceId)}.`);
        await refresh();
      } catch {}
    })().catch(() => {});
    return true;
  }

  function handleGroupWrap(envelope) {
    let data = null;
    try { data = JSON.parse(envelope.body || ""); } catch { return false; }
    if (!data || data.bcg !== 1 || !data.g) return false;
    if (blockedIds.has(envelope.from)) return true;
    if (data.del) {
      const key = String(data.del);
      tombstone(key);
      const gg = groups[data.g];
      if (gg) {
        const ix = gg.msgs.findIndex((x) => groupMsgKey(x) === key || (!x.mid && legacyOrdinalKey(gg.msgs, x) === key));
        if (ix >= 0) gg.msgs.splice(ix, 1);
        saveGroups();
        if (selectedGroup === data.g) renderGroupThread();
      }
      return true;
    }
    if (data.mid && deletedKeys.has(`m:${data.mid}`)) return true;
    if (data.rx && typeof data.rx.k === "string" && typeof data.rx.e === "string") {
      reactionsMap[`${data.rx.k}|${envelope.from}`] = data.rx.e.slice(0, 8);
      saveMap("bc:reactions:v1", reactionsMap);
      if (selectedGroup === data.g) renderGroupThread();
      return true;
    }
    if (data.edit && typeof data.edit.k === "string" && typeof data.edit.t === "string") {
      const newText = data.edit.t.slice(0, 4000);
      editsMap[data.edit.k] = newText;
      saveMap("bc:edits:v1", editsMap);
      const gg = groups[data.g];
      if (gg) {
        const gm = gg.msgs.find((x) => groupMsgKey(x) === data.edit.k);
        if (gm) { gm.body = newText; saveGroups(); }
        if (selectedGroup === data.g) renderGroupThread();
      }
      return true;
    }
    if (data.vote && typeof data.vote.pid === "string" && Number.isInteger(data.vote.e)) {
      pollVotes[data.vote.pid] = { ...(pollVotes[data.vote.pid] || {}), [envelope.from]: data.vote.e };
      saveMap("bc:votes:v1", pollVotes);
      if (selectedGroup === data.g) renderGroupThread();
      return true;
    }
    let g = groups[data.g];
    if (!g) {
      g = { name: String(data.gn || "Group").slice(0, 60), members: [], msgs: [] };
      groups[data.g] = g;
    }
    if (envelope.from !== myId && !g.members.includes(envelope.from)) g.members.push(envelope.from);
    if (data.inv) {
      g.msgs.push({ sys: true, body: `You were added to ${g.name}`, at: new Date().toISOString() });
    } else {
      g.msgs.push({ from: envelope.from, body: String(data.t || ""), at: new Date().toISOString(), ...(data.q ? { q: { n: String(data.q.n || "").slice(0, 60), x: String(data.q.x || "").slice(0, 80) } } : {}), ...(data.gif && String(data.gif).startsWith("/bluechat/gif/") ? { gif: String(data.gif) } : {}), ...(typeof data.sn === "string" && data.sn.trim() ? { sn: data.sn.slice(0, 60) } : {}), ...(data.mid ? { mid: String(data.mid) } : {}), ...(typeof data.img === "string" && data.img.startsWith("data:image/") ? { img: data.img.slice(0, 140000) } : {}), ...(data.loc && Number.isFinite(Number(data.loc.lat)) && Number.isFinite(Number(data.loc.lng)) ? { loc: { lat: Number(data.loc.lat), lng: Number(data.loc.lng) } } : {}), ...(typeof data.voice === "string" && data.voice.startsWith("data:audio/") ? { voice: data.voice.slice(0, 180000) } : {}), ...(data.poll && data.poll.pid ? { poll: { pid: String(data.poll.pid), q: String(data.poll.q || "").slice(0, 120), opts: Array.isArray(data.poll.opts) ? data.poll.opts.slice(0, 4).map((o) => String(o).slice(0, 60)) : [] } } : {}), ...(data.exp ? { exp: Number(data.exp) } : {}), ...(data.fwd ? { fwd: 1, fn: String(data.fn || "").slice(0, 60) } : {}) });
    }
    saveGroups();
    if (selectedGroup === data.g) {
      renderGroupThread();
    } else {
      if (!mutedKeys.has(data.g)) unreadByPeer.set(data.g, (unreadByPeer.get(data.g) || 0) + 1);
      updateUnreadTab();
      renderPeerList().catch(() => {});
    }
    if (!mutedKeys.has(data.g)) sayStatus(data.inv ? `You were added to ${g.name}.` : `New group message in ${g.name}.`);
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
    sweepExpired();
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
  els.meGear?.addEventListener("click", () => {
    setTab("me");
    const acc = document.getElementById("bcProfileAcc");
    if (acc) acc.open = true;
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

  let clearArmedAt = 0;
  els.deleteChatBtn.addEventListener("click", () => busy(els.deleteChatBtn, async () => {
    if (!selected && !selectedGroup) return;
    if (Date.now() - clearArmedAt > 4000) {
      clearArmedAt = Date.now();
      els.deleteChatBtn.textContent = "Tap again to clear";
      setTimeout(() => { els.deleteChatBtn.textContent = "Clear chat"; }, 4000);
      return;
    }
    clearArmedAt = 0;
    els.deleteChatBtn.textContent = "Clear chat";
    if (selectedGroup) {
      delete groups[selectedGroup];
      saveGroups();
      closeThread();
      sayStatus("Group deleted from this device.");
    } else if (selected) {
      const [inbox, history] = await Promise.all([bc.inbox(), bc.history()]);
      const ids = new Set();
      for (const e of inbox) if (e.from === selected) ids.add(e.id);
      for (const h of history) if (h.to === selected) ids.add(h.id);
      for (const id of ids) tombstone(`e:${id}`);
      purgeById(ids);
      clearReply();
      await refresh();
      sayStatus("Chat cleared on this device.");
    }
  }));
  els.disconnectBtn.addEventListener("click", () => busy(els.disconnectBtn, async () => {
    try { if (mesh?.destroy) await mesh.destroy(); } catch {}
    try { await fetch(`/api/bluechat/presence?id=${encodeURIComponent(myId)}`, { method: "DELETE" }); } catch {}
    sayStatus("Disconnected. Reopen BlueChat to connect again.");
    await refresh().catch(() => {});
  }));
  let resetArmedAt = 0;
  els.resetAllBtn.addEventListener("click", () => busy(els.resetAllBtn, async () => {
    if (Date.now() - resetArmedAt > 4000) {
      resetArmedAt = Date.now();
      els.resetAllBtn.textContent = "Tap again to reset everything";
      setTimeout(() => { els.resetAllBtn.textContent = "Reset all data"; }, 4000);
      return;
    }
    try { await fetch(`/api/bluechat/presence?id=${encodeURIComponent(myId)}`, { method: "DELETE" }); } catch {}
    try { if (mesh?.destroy) await mesh.destroy(); } catch {}
    for (const k of ["bc:id", "bc:peers", "bc:outbox", "bc:inbox", "bc:history", "bc:seen", "bc:receipts", "bc:displayName", "bc:groups:v1", "bc:deleted:v1"]) {
      try { localStorage.removeItem(k); } catch {}
    }
    try { sessionStorage.clear(); } catch {}
    location.reload();
  }));
  function threadKey() { return selectedGroup || selected; }
  function refreshThreadOptions() {
    const k = threadKey();
    if (!k) return;
    els.pinBtn.textContent = pinnedKeys.has(k) ? "Unpin chat" : "Pin chat";
    els.muteBtn.textContent = mutedKeys.has(k) ? "Unmute" : "Mute";
    els.blockBtn.textContent = selected && blockedIds.has(selected) ? "Unblock" : "Block";
    els.blockBtn.disabled = !selected;
    els.expirySelect.value = String(Number(threadExpiry[k] || 0));
  }
  async function maybeMarkRead() {
    if (!selected || selectedGroup) return;
    try {
      const inbox = await bc.inbox();
      const fresh = inbox.filter((e) => e.from === selected && !readMine.has(`e:${e.id}`)).map((e) => e.id);
      if (!fresh.length) return;
      for (const id of fresh) readMine.add(`e:${id}`);
      saveSet("bc:readmine:v1", readMine);
      await mesh.sendMessage(selected, JSON.stringify({ bcread: 1, ids: fresh })).catch(() => {});
      renderThread().catch(() => {});
    } catch {}
  }
  async function exportCurrentChat() {
    const lines = [];
    if (selectedGroup) {
      const g = groups[selectedGroup];
      if (!g) return;
      lines.push(`Group: ${g.name}`);
      for (const m of g.msgs) {
        if (groupMsgDeleted(g, m) || msgExpired(m.exp)) continue;
        const label = m.sys ? "" : `${m.sn || peerName(m.from)} · `;
        const text = m.gif ? "[GIF]" : m.img ? "[Photo]" : m.voice ? "[Voice message]" : m.loc ? "[Location]" : m.poll ? `Poll: ${m.poll.q}` : (editsMap[groupMsgKey(m)] ?? m.body);
        lines.push(`${label}${when(m.at)} ${text}`);
      }
    } else if (selected) {
      const [inbox, history] = await Promise.all([bc.inbox(), bc.history()]);
      lines.push(`Chat with ${peerName(selected)}`);
      const thread = [];
      for (const e of inbox) if (e.from === selected && !deletedKeys.has(`e:${e.id}`) && !isControlBody(e.body)) thread.push({ at: e.createdAt, from: embeddedName(e.body) || peerName(selected), text: editsMap[`e:${e.id}`] ?? displayText(e.body) });
      for (const h of history) if (h.to === selected && h.kind !== "receipt" && !deletedKeys.has(`e:${h.id}`) && !isControlBody(h.body)) thread.push({ at: h.at, from: embeddedName(h.body) || myName(), text: editsMap[`e:${h.id}`] ?? displayText(h.body) });
      thread.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      for (const m of thread) lines.push(`${m.from} · ${when(m.at)} ${m.text}`);
    }
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "bluechat-chat.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    sayStatus("Chat exported.");
  }
  async function photoToDataUrl(file) {
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", 0.65);
      if (data.length > 120000) throw new Error("Photo is too large to send here. Try a smaller photo.");
      return data;
    } catch (e) {
      if (e && /too large/.test(e.message || "")) throw e;
      throw new Error("Could not read that photo. Try a JPG or PNG file.");
    } finally { try { bitmap?.close?.(); } catch {} }
  }
  els.pinBtn.addEventListener("click", () => busy(els.pinBtn, async () => {
    const k = threadKey();
    if (!k) return;
    if (pinnedKeys.has(k)) pinnedKeys.delete(k); else pinnedKeys.add(k);
    saveSet("bc:pinned:v1", pinnedKeys);
    refreshThreadOptions();
    await renderPeerList();
    sayStatus(pinnedKeys.has(k) ? "Chat pinned." : "Chat unpinned.");
  }));
  els.muteBtn.addEventListener("click", () => busy(els.muteBtn, async () => {
    const k = threadKey();
    if (!k) return;
    if (mutedKeys.has(k)) mutedKeys.delete(k); else mutedKeys.add(k);
    saveSet("bc:muted:v1", mutedKeys);
    refreshThreadOptions();
    sayStatus(mutedKeys.has(k) ? "Muted. No notifications from this chat." : "Unmuted.");
  }));
  els.blockBtn.addEventListener("click", () => busy(els.blockBtn, async () => {
    if (!selected) return;
    if (blockedIds.has(selected)) blockedIds.delete(selected); else blockedIds.add(selected);
    saveSet("bc:blocked:v1", blockedIds);
    refreshThreadOptions();
    sayStatus(blockedIds.has(selected) ? "Blocked. Their messages will not arrive here." : "Unblocked.");
  }));
  els.exportBtn.addEventListener("click", () => busy(els.exportBtn, () => exportCurrentChat()));
  els.expirySelect.addEventListener("change", () => {
    const k = threadKey();
    if (!k) return;
    const v = Number(els.expirySelect.value);
    if (v > 0) threadExpiry[k] = v; else delete threadExpiry[k];
    saveMap("bc:expiry:v1", threadExpiry);
    sayStatus(v > 0 ? `Disappearing messages on for this chat: ${els.expirySelect.options[els.expirySelect.selectedIndex].text.replace("Disappearing: ", "")}. New messages will vanish after that. Past messages are not affected.` : "Disappearing messages off for this chat.");
  });
  els.searchInput.addEventListener("input", () => {
    searchTerm = els.searchInput.value.trim().toLowerCase();
    renderPeerList().catch(() => {});
  });
  let lastTypingAt = 0;
  els.text.addEventListener("input", () => {
    if (!selected || selectedGroup) return;
    const now = Date.now();
    if (!els.text.value.trim() || now - lastTypingAt < 2500) return;
    lastTypingAt = now;
    mesh.sendMessage(selected, JSON.stringify({ bctyping: 1 })).catch(() => {});
  });
  els.photoBtn.addEventListener("click", () => els.photoInput.click());
  els.photoInput.addEventListener("change", () => busy(els.photoBtn, async () => {
    const file = els.photoInput.files?.[0];
    els.photoInput.value = "";
    if (!file) return;
    const data = await photoToDataUrl(file);
    if (selectedGroup) { await sendGroupMessage("", null, data); clearReply(); }
    else if (selected) {
      if (blockedIds.has(selected)) throw new Error("This person is blocked.");
      if (!peers[selected]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this photo stays sealed.");
      const expTs = expiryTsFor(selected);
      await mesh.sendMessage(selected, JSON.stringify({ bcimg: 1, sn: myName(), data, ...(expTs ? { exp: expTs } : {}) }));
      await refresh();
    } else throw new Error("Choose a contact first.");
  }));
  els.locationBtn.addEventListener("click", () => busy(els.locationBtn, async () => {
    if (!selected && !selectedGroup) throw new Error("Choose a contact first.");
    const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 10000 }));
    const loc = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) };
    if (selectedGroup) { await sendGroupMessage("", null, null, loc); clearReply(); }
    else {
      if (blockedIds.has(selected)) throw new Error("This person is blocked.");
      if (!peers[selected]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this location stays sealed.");
      const expTs = expiryTsFor(selected);
      await mesh.sendMessage(selected, JSON.stringify({ bcloc: 1, sn: myName(), lat: loc.lat, lng: loc.lng, ...(expTs ? { exp: expTs } : {}) }));
      await refresh();
    }
  }));
  els.pollBtn.addEventListener("click", () => { els.pollForm.hidden = !els.pollForm.hidden; });
  els.pollCancel.addEventListener("click", () => { els.pollForm.hidden = true; });
  els.pollCreate.addEventListener("click", () => busy(els.pollCreate, async () => {
    const q = els.pollQ.value.trim();
    const a = els.pollA.value.trim();
    const b = els.pollB.value.trim();
    if (!q || !a || !b) throw new Error("A poll needs a question and two options.");
    const poll = { pid: genMid(), q: q.slice(0, 120), opts: [a.slice(0, 60), b.slice(0, 60)] };
    if (selectedGroup) { await sendGroupMessage("", null, null, null, null, poll); clearReply(); }
    else if (selected) {
      if (blockedIds.has(selected)) throw new Error("This person is blocked.");
      if (!peers[selected]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this poll stays sealed.");
      const expTs = expiryTsFor(selected);
      await mesh.sendMessage(selected, JSON.stringify({ bcpoll: 1, sn: myName(), ...poll, ...(expTs ? { exp: expTs } : {}) }));
      await refresh();
    } else throw new Error("Choose a contact first.");
    els.pollForm.hidden = true;
    els.pollQ.value = "";
    els.pollA.value = "";
    els.pollB.value = "";
  }));
  els.statusPostBtn.addEventListener("click", () => busy(els.statusPostBtn, async () => {
    const text = els.statusText.value.trim().slice(0, 140);
    if (!text) throw new Error("Write a status first.");
    const exp = Date.now() + 86400000;
    for (const id of Object.keys(peers)) {
      try { await mesh.sendMessage(id, JSON.stringify({ bcstatus: 1, sn: myName(), text, exp })); } catch {}
    }
    statusList.push({ from: myId, sn: myName(), text, at: Date.now(), exp });
    saveStatusList();
    els.statusText.value = "";
    sayStatus("Status posted for today.");
    await refresh();
  }));
  els.statusText.addEventListener("keydown", (e) => { if (e.key === "Enter") els.statusPostBtn.click(); });
  let mediaRecorder = null;
  let voiceChunks = [];
  els.voiceBtn.addEventListener("click", () => busy(els.voiceBtn, async () => {
    if (mediaRecorder && mediaRecorder.state === "recording") { mediaRecorder.stop(); return; }
    if (!selected && !selectedGroup) throw new Error("Choose a contact first.");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => { if (e.data.size) voiceChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      els.voiceBtn.textContent = "🎤";
      els.voiceBtn.setAttribute("aria-expanded", "false");
      const blob = new Blob(voiceChunks, { type: mediaRecorder.mimeType || "audio/webm" });
      const reader = new FileReader();
      reader.onload = () => busy(null, async () => {
        const data = String(reader.result || "");
        if (data.length > 160000) throw new Error("Voice message is too long to send here. Keep it under about 15 seconds.");
        if (selectedGroup) { await sendGroupMessage("", null, null, null, data); clearReply(); }
        else if (selected) {
          if (blockedIds.has(selected)) throw new Error("This person is blocked.");
          if (!peers[selected]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this voice message stays sealed.");
          const expTs = expiryTsFor(selected);
          await mesh.sendMessage(selected, JSON.stringify({ bcvoice: 1, sn: myName(), data, ...(expTs ? { exp: expTs } : {}) }));
          await refresh();
        }
      });
      reader.readAsDataURL(blob);
    };
    mediaRecorder.start();
    els.voiceBtn.textContent = "⏹";
    els.voiceBtn.setAttribute("aria-expanded", "true");
    sayStatus("Recording… tap the microphone again to send.");
  }));
  els.callBtn.addEventListener("click", () => busy(els.callBtn, async () => {
    if (selectedGroup) throw new Error("Group calls are not supported yet. Open a one-to-one chat to call.");
    if (!selected) throw new Error("Choose a contact first.");
    await startCall(selected, false);
  }));
  els.videoCallBtn.addEventListener("click", () => busy(els.videoCallBtn, async () => {
    if (selectedGroup) throw new Error("Group calls are not supported yet. Open a one-to-one chat to call.");
    if (!selected) throw new Error("Choose a contact first.");
    await startCall(selected, true);
  }));
  els.callAnswerBtn.addEventListener("click", () => busy(els.callAnswerBtn, () => answerCall()));
  els.callDeclineBtn.addEventListener("click", () => busy(els.callDeclineBtn, async () => {
    if (pendingCall) await sendCallWrap(pendingCall.peerId, "end", { callId: pendingCall.callId });
    pendingCall = null;
    hideCallBox();
    setCallFace();
    sayStatus("Call declined.");
  }));
  els.callEndBtn.addEventListener("click", () => busy(els.callEndBtn, async () => { await endCall(true); sayStatus("Call ended."); }));
  els.callMuteBtn.addEventListener("click", () => {
    const t = callState?.stream?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    els.callMuteBtn.textContent = t.enabled ? "Mute" : "Unmute";
  });
  els.callVideoBtn.addEventListener("click", () => {
    const t = callState?.stream?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    els.callVideoBtn.textContent = t.enabled ? "Camera off" : "Camera on";
    els.localVideo.hidden = !t.enabled;
  });
  els.replyCancel.addEventListener("click", clearReply);
  els.emojiBtn.addEventListener("click", () => {
    const open = els.emojiPanel.hidden;
    els.emojiPanel.hidden = !open;
    els.gifPanel.hidden = true;
    els.extras.hidden = true;
    els.gifBtn.setAttribute("aria-expanded", "false");
    els.emojiBtn.setAttribute("aria-expanded", String(open));
  });
  els.gifBtn.addEventListener("click", () => {
    const open = els.gifPanel.hidden;
    els.gifPanel.hidden = !open;
    els.extras.hidden = !open;
    els.emojiPanel.hidden = true;
    els.emojiBtn.setAttribute("aria-expanded", "false");
    els.gifBtn.setAttribute("aria-expanded", String(open));
  });
  els.emojiPanel.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-emoji]");
    if (!btn) return;
    const t = els.text;
    if (typeof t.setRangeText === "function") t.setRangeText(btn.dataset.emoji);
    else t.value += btn.dataset.emoji;
    t.focus();
  });
  els.gifPanel.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-gif]");
    if (!btn) return;
    busy(null, () => sendGif(btn.dataset.gif));
  });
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
  els.chatMenuBtn.addEventListener("click", () => {
    const open = els.chatMenu.hidden;
    els.chatMenu.hidden = !open;
    els.chatMenuBtn.setAttribute("aria-expanded", String(open));
  });
  els.chatMenu.addEventListener("click", (e) => {
    if (e.target.closest("button")) { els.chatMenu.hidden = true; els.chatMenuBtn.setAttribute("aria-expanded", "false"); }
  });
  els.renameBtn.addEventListener("click", () => {
    if (!selected && !selectedGroup) return;
    if (selected) els.renameBar.hidden = !els.renameBar.hidden;
    els.threadOptions.hidden = !els.threadOptions.hidden;
    if (!els.threadOptions.hidden) refreshThreadOptions();
    els.chatMenu.hidden = true;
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


  els.sendBtn.addEventListener("click", () => busy(els.sendBtn, async () => {
    sayErr("");
    const text = els.text.value.trim();
    if (!text) throw new Error("Write a message first.");
    if (selectedGroup) {
      if (editContext?.type === "group") {
        const ctx = editContext;
        editsMap[ctx.key] = text;
        saveMap("bc:edits:v1", editsMap);
        const g = groups[selectedGroup];
        const gm = g?.msgs.find((x) => groupMsgKey(x) === ctx.key);
        if (gm) gm.body = text;
        if (g) saveGroups();
        const wrap = JSON.stringify({ bcg: 1, g: selectedGroup, gn: g?.name || "Group", sn: myName(), t: "", edit: { k: ctx.key, t: text } });
        if (g) for (const member of g.members) { if (member === myId) continue; try { await mesh.sendMessage(member, wrap); } catch {} }
        clearReply();
        els.text.value = "";
        renderGroupThread();
        return;
      }
      await sendGroupMessage(text);
      clearReply();
      els.text.value = "";
      return;
    }
    if (!selected) throw new Error("Choose a contact first.");
    if (!peers[selected]?.pub) throw new Error("Pair by card or Bluetooth handshake first so this message stays sealed.");
    if (blockedIds.has(selected)) throw new Error("This person is blocked.");
    if (editContext?.type === "direct") {
      const ctx = editContext;
      editsMap[ctx.key] = text;
      saveMap("bc:edits:v1", editsMap);
      rewriteStoredBody(ctx.id, JSON.stringify({ bcm: 1, sn: myName(), t: text }));
      await mesh.sendMessage(selected, JSON.stringify({ bcedit: 1, k: ctx.key, t: text })).catch(() => {});
      clearReply();
      els.text.value = "";
      await refresh();
      return;
    }
    const expTs = expiryTsFor(selected);
    const body = replyContext ? JSON.stringify({ bcr: 1, sn: myName(), q: { n: replyContext.n, x: replyContext.x }, t: text, ...(expTs ? { exp: expTs } : {}) }) : JSON.stringify({ bcm: 1, sn: myName(), t: text, ...(expTs ? { exp: expTs } : {}) });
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
    els.gifBtn.setAttribute("aria-expanded", "false");
    await refresh();
  }));

  els.text.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); els.sendBtn.click(); }
  });

  els.copyId.addEventListener("click", () => copyText(myId, els.copyId));
  els.resetNameBtn.addEventListener("click", () => busy(els.resetNameBtn, async () => {
    try { localStorage.removeItem("bc:displayName"); } catch {}
    ensureAutoName();
    await refreshMyCardQr();
    await refresh();
    sayStatus("Username reset to the automatic one. Type a new name above anytime to change it.");
  }));
  els.name.addEventListener("change", () => {
    try { localStorage.setItem("bc:displayName", els.name.value.trim().slice(0, 60)); } catch {}
    refreshMyCardQr().catch(() => {});
  });
  els.cardBtn.addEventListener("click", () => busy(els.cardBtn, async () => {
    await refreshMyCardQr();
    if (typeof navigator.share === "function") {
      try { await navigator.share({ title: "BlueChat card", text: els.myCard.value }); return; }
      catch (e) { if (e?.name === "AbortError") return; }
    }
    await copyText(els.myCard.value, els.cardBtn);
  }));
  els.shareCardBtn.addEventListener("click", () => busy(els.shareCardBtn, async () => {
    await refreshMyCardQr();
    await navigator.share({ title: "BlueChat card", text: els.myCard.value });
  }));

  els.addBtn.addEventListener("click", () => busy(els.addBtn, async () => {
    sayErr("");
    const added = await mesh.importPeer(els.peerInput.value, els.peerLabel.value);
    ensureAutoName();
    if (added.sealed) await shareMyCardWith(added.deviceId);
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
        window.addEventListener("focus", () => { ensureAutoName(); check(); });
        document.addEventListener("visibilitychange", () => {
          if (document.hidden) {
            if (window.__bcPendingUpdate && !els.text.value.trim()) location.reload();
          } else {
            ensureAutoName();
            check();
          }
        });
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          // An unnamed app also reloads while open (draft empty): the new
          // rules rename it on this reload, so an already-open BlueChat
          // does not sit under the old "BlueChat" header. Named apps keep
          // the calm hidden-only apply.
          if (!els.text.value.trim() && (document.hidden || !savedName())) location.reload();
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
        if (blockedIds.has(envelope.from)) { purgeById(new Set([envelope.id])); refresh().catch(() => {}); return; }
        if (deletedKeys.has(`e:${envelope.id}`)) { purgeById(new Set([envelope.id])); refresh().catch(() => {}); return; }
        if (handleDeleteWrap(envelope)) return;
        if (handleReactWrap(envelope)) return;
        if (handleEditWrap(envelope)) return;
        if (handleTypingWrap(envelope)) return;
        if (handleReadWrap(envelope)) return;
        if (handleStatusWrap(envelope)) return;
        if (handleVoteWrap(envelope)) return;
        if (handleCallWrap(envelope)) return;
        if (handleCardWrap(envelope)) return;
        if (handleGroupWrap(envelope)) return;
        if (selected === envelope.from) maybeMarkRead().catch(() => {});
        if (!mutedKeys.has(envelope.from) && (activeTab !== "chats" || selected !== envelope.from)) {
          unreadByPeer.set(envelope.from, (unreadByPeer.get(envelope.from) || 0) + 1);
          updateUnreadTab();
        }
        if (!mutedKeys.has(envelope.from)) sayStatus(`New message from ${peerName(envelope.from)}.`);
        refresh().catch(() => {});
      });
      mesh.on("message:relayed", () => refresh().catch(() => {}));
      mesh.on("receipt:received", () => refresh().catch(() => {}));
      mesh.on("error", (err) => {
        const msg = String(err?.message || err);
        if (/failed to fetch|network|load failed/i.test(msg)) return;
        sayErr(msg);
      });

      await refresh();
      ensureAutoName();
      await refreshMyCardQr();
      if (location.hash.startsWith("#invite=")) {
        try {
          const added = await mesh.importPeer(decodeInviteText(decodeURIComponent(location.hash.slice(8))), "");
          ensureAutoName();
          if (added.sealed) await shareMyCardWith(added.deviceId);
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

/* BlueChat app screen (bluechat.html): the usable tool behind the story.
   One phone identity (from bluechat-core.js), an address book of phones
   met before, send to a sealed envelope, copy its BC1 code to the other
   phone by any channel, receive it there, and track held copies and
   delivered receipts. The code is the transport today; the same sealed
   envelopes ride Bluetooth LE when the till transport lands, because
   carriers only ever carry bytes. Money never settles here.
   Classic script, no imports. Pure helpers are exported on
   window.BlueChatApp for tests; DOM wiring runs only in a browser. */
"use strict";
window.BlueChatApp = (() => {
  const BC = () => window.BlueChat;
  const shortId = (id) => (!id ? "" : id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id);

  // Add-a-phone input: a bare device id, or a signed identity card (JSON)
  // whose claim must verify against its own key before it is trusted.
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

  // Receive input: a compact BC1 code, or the full JSON envelope.
  function decodeAnyEnvelope(text) {
    const t = String(text || "").trim();
    if (!t) throw new Error("Paste a message code first.");
    if (t.startsWith("BC1.")) return BC().compactDecode(t);
    return JSON.parse(t);
  }

  // Storage failures stay loud: a blocked or full store surfaces an
  // error instead of silently minting a fresh identity on every load.
  const localStorageAdapter = () => ({
    get: (k) => { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); },
    set: (k, v) => { localStorage.setItem(k, JSON.stringify(v)); },
  });

  if (typeof document === "undefined") return { parsePeerInput, decodeAnyEnvelope, shortId };

  const $ = (id) => document.getElementById(id);
  const els = {
    err: $("bcErr"), myShort: $("bcMyShort"), copyId: $("bcCopyId"), name: $("bcName"),
    cardBtn: $("bcCardBtn"), myCard: $("bcMyCard"), peerLabel: $("bcPeerLabel"),
    peerInput: $("bcPeerInput"), addBtn: $("bcAddBtn"), peers: $("bcPeers"),
    text: $("bcText"), sendBtn: $("bcSendBtn"), outbox: $("bcOutbox"),
    incoming: $("bcIncoming"), receiveBtn: $("bcReceiveBtn"), receiveState: $("bcReceiveState"),
    inbox: $("bcInbox"), kind: $("bcKind"), promiseAmt: $("bcPromiseAmt"), promiseMemo: $("bcPromiseMemo"),
    promiseBtn: $("bcPromiseBtn"), frames: $("bcFrames"), framesBtn: $("bcFramesBtn"),
    scanCard: $("bcScanCard"), scanCode: $("bcScanCode"), scanBox: $("bcScanBox"),
  };
  let bc = null;
  let peers = {};
  let selected = null;
  let myId = "";

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const sayErr = (msg) => { els.err.textContent = msg || ""; els.err.hidden = !msg; };
  const peerName = (id) => peers[id]?.label || shortId(id);

  async function copyText(text, btn) {
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = mk("textarea");
      ta.value = text; ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.append(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      ta.remove();
    }
    if (btn) {
      const old = btn.textContent;
      btn.textContent = ok ? "✓" : "Select";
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
      const svg = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      box.append(doc.documentElement);
    } catch {
      box.append(mk("p", "bc-muted", "QR is not available here. Copy the code instead."));
    }
  }

  let assembler = null;
  let scanStream = null;
  let scanTimer = null;
  function stopScan() {
    if (scanTimer) clearInterval(scanTimer);
    scanTimer = null;
    if (scanStream) { for (const tr of scanStream.getTracks()) tr.stop(); scanStream = null; }
    if (els.scanBox) { els.scanBox.hidden = true; els.scanBox.replaceChildren(); }
  }
  async function startScan(fill) {
    try {
      const det = new window.BarcodeDetector();
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const v = mk("video");
      v.playsInline = true; v.muted = true; v.srcObject = scanStream;
      v.style.cssText = "width:100%";
      els.scanBox.replaceChildren(v);
      els.scanBox.hidden = false;
      await v.play().catch(() => {});
      scanTimer = setInterval(async () => {
        try {
          const codes = await det.detect(v);
          const val = codes && codes[0] ? String(codes[0].rawValue || "").trim() : "";
          if (val) { stopScan(); fill(val); }
        } catch { /* keep scanning through blips */ }
      }, 400);
    } catch { sayErr("Camera scan is not available here."); }
  }

  function renderPeers() {
    els.peers.replaceChildren();
    const ids = Object.keys(peers).sort((x, y) => String(peers[y].lastSeen || "").localeCompare(String(peers[x].lastSeen || "")));
    if (selected && !peers[selected]) selected = null;
    if (!selected && ids.length) selected = ids[0];
    for (const id of ids) {
      const row = mk("div", "bc-peerrow");
      const pick = mk("button", "bc-btn bc-peer", peerName(id));
      pick.type = "button";
      pick.setAttribute("aria-pressed", String(id === selected));
      pick.addEventListener("click", () => { selected = id; renderPeers(); });
      const label = mk("input", "bc-peerlabel");
      label.value = peers[id].label || "";
      label.placeholder = "Name this phone";
      label.setAttribute("aria-label", `Name for ${shortId(id)}`);
      label.addEventListener("change", async () => { await bc.setLabel(id, label.value); await refresh(); });
      row.append(pick, label);
      els.peers.append(row);
    }
    els.sendBtn.disabled = !selected;
  }

  const when = (iso) => {
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "";
  };

  async function renderInbox() {
    // One thread per phone: what they sent us and what we sent them, in
    // time order. Outgoing bubbles carry their delivery state.
    els.inbox.replaceChildren();
    const thread = [];
    if (selected) {
      for (const e of await bc.inbox()) if (e.from === selected) thread.push({ dir: "in", body: e.body, kind: e.kind, at: e.createdAt, env: e });
      for (const h of await bc.history()) if (h.to === selected && h.kind !== "receipt") thread.push({ dir: "out", body: h.body, kind: h.kind, at: h.at, state: h.state });
    }
    thread.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
    if (!thread.length) { els.inbox.append(mk("p", "bc-muted", selected ? "No messages with this phone yet." : "Add a phone to start talking.")); return; }
    for (const m of thread) {
      const art = mk("article", "bc-item");
      const promise = bc.parsePromise(m.env || { kind: m.kind, body: m.body });
      let body = m.body || "";
      if (promise) body = `Promise: ${promise.sats} sats${promise.kes != null ? ` \u00b7 KSh ${promise.kes}` : ""}${promise.memo ? ` \u00b7 ${promise.memo}` : ""}`;
      const who = m.dir === "in" ? peerName(selected) : "You";
      const stateTxt = m.dir === "out" ? ` \u00b7 ${m.state === "delivered" ? "Delivered" : m.state === "expired" ? "Expired" : "Held"}` : "";
      art.append(
        mk("p", "bc-itemhead", `${who} \u00b7 ${when(m.at)}${stateTxt}`),
        mk("p", "bc-body", body),
      );
      els.inbox.append(art);
    }
  }

  async function renderOutbox() {
    els.outbox.replaceChildren();
    const box = await bc.outbox();
    if (!box.length) { els.outbox.append(mk("p", "bc-muted", "Nothing held.")); return; }
    for (const env of box) {
      const t = await bc.track(env.id);
      const art = mk("article", "bc-item");
      const title = env.kind === "receipt"
        ? `Delivery note to ${peerName(env.to)}`
        : `${peerName(env.to)} · ${env.kind === "chat" ? "message" : env.kind}`;
      const head = mk("p", "bc-itemhead");
      head.append(mk("span", null, title), mk("span", "bc-state", t.state === "held" ? "Held" : t.state));
      art.append(head);
      if (t.state === "held") {
        art.append(mk("p", "bc-detail", `Hops left ${t.ttlLeft} · copies ${t.copiesLeft}`));
      }
      if (t.suggestion) art.append(mk("p", "bc-muted", t.suggestion));
      const code = mk("textarea", "bc-code");
      code.rows = 3; code.readOnly = true; code.hidden = true;
      code.setAttribute("aria-label", "Message code");
      code.value = BC().compactEncode(env);
      const copyBtn = mk("button", "bc-btn", "Copy code");
      copyBtn.type = "button";
      copyBtn.addEventListener("click", async () => {
        code.hidden = false;
        await copyText(code.value, copyBtn);
        code.select();
      });
      const qrBox = mk("div", "bc-qr");
      qrBox.hidden = true;
      const qrBtn = mk("button", "bc-btn", "Show QR");
      qrBtn.type = "button";
      qrBtn.addEventListener("click", () => {
        qrBox.hidden = !qrBox.hidden;
        if (!qrBox.hidden) showQr(qrBox, code.value);
      });
      const framesBtn = mk("button", "bc-btn", "Copy frames");
      framesBtn.type = "button";
      framesBtn.addEventListener("click", async () => {
        const frames = BC().fragmentText(code.value);
        await copyText(frames.map((f) => JSON.stringify(f)).join("\n"), framesBtn);
      });
      const giveSel = mk("select", "bc-give");
      giveSel.setAttribute("aria-label", "Give copy to");
      for (const cid of [env.to, ...Object.keys(peers).filter((x) => x !== env.to)]) {
        const o = mk("option", null, peerName(cid) + (cid === env.to ? " (destination)" : ""));
        o.value = cid;
        giveSel.append(o);
      }
      const giveBtn = mk("button", "bc-btn", "Give copy");
      giveBtn.type = "button";
      giveBtn.addEventListener("click", () => busy(giveBtn, async () => {
        if (!giveSel.value) throw new Error("Pick a phone to carry this copy.");
        const r = await bc.handOff(env.id, giveSel.value);
        if (!r) throw new Error("No copies left to give away.");
        await refresh();
      }));
      art.append(code, copyBtn, qrBtn, framesBtn, giveSel, giveBtn, qrBox);
      els.outbox.append(art);
    }
  }

  async function refresh() {
    peers = await bc.peers();
    renderPeers();
    await renderInbox();
    await renderOutbox();
  }

  const busy = async (btn, fn) => {
    btn.disabled = true;
    try { await fn(); } catch (e) { sayErr(String(e?.message || e)); }
    btn.disabled = false;
  };

  els.copyId.addEventListener("click", () => copyText(myId, els.copyId));
  els.cardBtn.addEventListener("click", () => busy(els.cardBtn, async () => {
    const card = await bc.identityCard(els.name.value);
    els.myCard.hidden = false;
    els.myCard.value = JSON.stringify(card);
    await copyText(els.myCard.value, els.cardBtn);
    els.myCard.select();
  }));

  els.addBtn.addEventListener("click", () => busy(els.addBtn, async () => {
    sayErr("");
    const p = await parsePeerInput(els.peerInput.value);
    if (p.deviceId === myId) throw new Error("That is this phone.");
    await bc.noteEncounter(p.deviceId, p.pub ? { pub: p.pub } : {});
    const label = els.peerLabel.value.trim();
    if (label) await bc.setLabel(p.deviceId, label);
    selected = p.deviceId;
    els.peerInput.value = "";
    els.peerLabel.value = "";
    await refresh();
  }));

  els.sendBtn.addEventListener("click", () => busy(els.sendBtn, async () => {
    sayErr("");
    const text = els.text.value.trim();
    if (!text) throw new Error("Write a message first.");
    if (!selected) throw new Error("Add a phone first.");
    if (!peers[selected]?.pub) throw new Error("Pair by card first so this message stays sealed: paste their BlueChat card in Add a phone.");
    await bc.send(selected, els.kind.value || "chat", text);
    els.text.value = "";
    await refresh();
  }));

  els.promiseBtn.addEventListener("click", () => busy(els.promiseBtn, async () => {
    sayErr("");
    if (!selected) throw new Error("Add a phone first.");
    if (!peers[selected]?.pub) throw new Error("Pair by card first so this promise stays sealed: paste their BlueChat card in Add a phone.");
    const sats = Number(els.promiseAmt.value);
    if (!Number.isInteger(sats) || sats <= 0) throw new Error("Promise needs whole sats above zero.");
    await bc.sendPromise(selected, { sats, memo: els.promiseMemo.value.trim() });
    els.promiseAmt.value = "";
    els.promiseMemo.value = "";
    await refresh();
  }));

  els.text.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); els.sendBtn.click(); }
  });

  async function doReceive(text) {
    sayErr("");
    const env = decodeAnyEnvelope(text);
    const r = await bc.receive(env);
    const lines = {
      delivered: "Received.",
      receipt: r.state === "delivered" ? "Delivery confirmed." : "That copy ran out of hops. Send it again, or use the internet.",
      "ignored-receipt": "That delivery note did not come from the destination, so nothing was settled.",
      queued: "Carried onward. It keeps hopping.",
      duplicate: "Already had that one.",
      expired: "Ran out of hops before reaching its phone.",
      invalid: "That code did not pass its seal.",
    };
    els.receiveState.textContent = lines[r.action] || "Done.";
    if (["delivered", "receipt", "queued"].includes(r.action)) els.incoming.value = "";
    await refresh();
  }

  els.receiveBtn.addEventListener("click", () => busy(els.receiveBtn, async () => { await doReceive(els.incoming.value); }));

  els.framesBtn.addEventListener("click", () => busy(els.framesBtn, async () => {
    if (!assembler) assembler = BC().createAssembler();
    let assembled = null;
    for (const line of els.frames.value.split("\n")) {
      const t = line.trim();
      if (!t) continue;
      let frame = null;
      try { frame = JSON.parse(t); } catch { continue; }
      assembled = assembler.add(frame) || assembled;
    }
    if (!assembled) { els.receiveState.textContent = `Frames held: ${assembler.pending()}. Send the rest.`; return; }
    assembler = BC().createAssembler();
    els.frames.value = "";
    await doReceive(assembled);
  }));

  (async () => {
    try {
      bc = BC().create({ storage: localStorageAdapter() });
      myId = await bc.deviceId();
      els.myShort.textContent = shortId(myId);
      await refresh();
      if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
        els.scanCard.hidden = true;
        els.scanCode.hidden = true;
      }
      els.scanCard.addEventListener("click", () => startScan((v) => { els.peerInput.value = v; }));
      els.scanCode.addEventListener("click", () => startScan((v) => { els.incoming.value = v; }));
    } catch {
      let storageBad = false;
      try { localStorage.setItem("bc:probe", "1"); localStorage.removeItem("bc:probe"); } catch { storageBad = true; }
      sayErr(storageBad
        ? "BlueChat storage is unavailable or full on this phone, so messages cannot be kept here."
        : "BlueChat could not start here. Open it over https in Chrome or Firefox.");
    }
  })();

  return { parsePeerInput, decodeAnyEnvelope, shortId };
})();

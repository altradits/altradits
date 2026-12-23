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
    if (/^[0-9a-f]{32}$/i.test(t)) return { deviceId: t.toLowerCase(), name: "" };
    let card = null;
    try { card = JSON.parse(t); } catch { card = null; }
    if (card && card.deviceId && card.pubHex) {
      if (!(await BC().verifyIdentityCard(card))) throw new Error("That card did not pass its seal.");
      return { deviceId: card.deviceId, name: String(card.name || "") };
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

  const localStorageAdapter = () => ({
    get: (k) => { try { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  });

  if (typeof document === "undefined") return { parsePeerInput, decodeAnyEnvelope, shortId };

  const $ = (id) => document.getElementById(id);
  const els = {
    err: $("bcErr"), myShort: $("bcMyShort"), copyId: $("bcCopyId"), name: $("bcName"),
    cardBtn: $("bcCardBtn"), myCard: $("bcMyCard"), peerLabel: $("bcPeerLabel"),
    peerInput: $("bcPeerInput"), addBtn: $("bcAddBtn"), peers: $("bcPeers"),
    text: $("bcText"), sendBtn: $("bcSendBtn"), outbox: $("bcOutbox"),
    incoming: $("bcIncoming"), receiveBtn: $("bcReceiveBtn"), receiveState: $("bcReceiveState"),
    inbox: $("bcInbox"),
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
    els.inbox.replaceChildren();
    const items = await bc.inbox();
    if (!items.length) { els.inbox.append(mk("p", "bc-muted", "No messages yet.")); return; }
    for (const env of [...items].reverse()) {
      const art = mk("article", "bc-item");
      const promise = bc.parsePromise(env);
      let body = env.body || "";
      if (promise) body = `Promise: ${promise.sats} sats${promise.kes != null ? ` · KSh ${promise.kes}` : ""}${promise.memo ? ` · ${promise.memo}` : ""}`;
      art.append(
        mk("p", "bc-itemhead", `${peerName(env.from)} · ${when(env.createdAt)}`),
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
      art.append(code, copyBtn);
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
    await bc.noteEncounter(p.deviceId);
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
    await bc.send(selected, "chat", text);
    els.text.value = "";
    await refresh();
  }));

  els.receiveBtn.addEventListener("click", () => busy(els.receiveBtn, async () => {
    sayErr("");
    const env = decodeAnyEnvelope(els.incoming.value);
    const r = await bc.receive(env);
    const lines = {
      delivered: "Received.",
      receipt: r.state === "delivered" ? "Delivery confirmed." : "That copy ran out of hops. Send it again, or use the internet.",
      queued: "Carried onward. It keeps hopping.",
      duplicate: "Already had that one.",
      expired: "Ran out of hops before reaching its phone.",
      invalid: "That code did not pass its seal.",
    };
    els.receiveState.textContent = lines[r.action] || "Done.";
    if (["delivered", "receipt", "queued"].includes(r.action)) els.incoming.value = "";
    await refresh();
  }));

  (async () => {
    try {
      bc = BC().create({ storage: localStorageAdapter() });
      myId = await bc.deviceId();
      els.myShort.textContent = shortId(myId);
      await refresh();
    } catch {
      sayErr("BlueChat could not start here. Open it over https in Chrome or Firefox.");
    }
  })();

  return { parsePeerInput, decodeAnyEnvelope, shortId };
})();

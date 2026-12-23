/* BlueChat proximity core: sealed envelopes that hop phone to phone until
they reach a phone the sender has met before, plus the encounter memory
that chooses carriers. Transport-agnostic by design: the same envelopes
ride Bluetooth LE (fragmented by the transport), QR, NFC or the internet,
and the transport only ever carries bytes it cannot read.
Money never settles here: envelopes can carry chat, orders and signed
payment promises, and a promise settles online through the wallets.
Classic script, no imports: it sets window.BlueChat. Node tests load the
same file in a vm context. Keys and state live behind the storage adapter
the app passes in ({ get(k), set(k, v) } of JSON values); with none given,
state lives in memory for the session only. */
"use strict";
window.BlueChat = (() => {
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const unhex = (s) => Uint8Array.from(s.match(/../g).map((h) => parseInt(h, 16)));
  const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
  const sha256hex = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  // A device id is the fingerprint of its public key: derived, never chosen,
  // so nobody can claim another phone's id.
  const fingerprint = async (pubHex) => (await sha256hex(pubHex)).slice(0, 32);

  // Canonical signing form: sorted keys over the immutable fields only.
  // ttl, copies and the hop trail are relay-mutable, so they stay outside
  // the signature (bitchat excludes its TTL byte for the same reason).
  function canon(o) {
    const out = {};
    for (const k of Object.keys(o).sort()) out[k] = o[k];
    return JSON.stringify(out);
  }
  const SIGNED = ["v", "id", "to", "from", "fromPub", "kind", "body", "nonce", "createdAt"];
  const signable = (e) => Object.fromEntries(SIGNED.map((k) => [k, e[k]]));

  function memStorage() {
    const m = new Map();
    return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
  }

  // Rank nearby carriers for one envelope. A candidate is
  // { id, summary?: { [deviceId]: isoLastMet }, lastSeen?: iso } where
  // summary is the candidate's own encounter memory, shared on meeting.
  // The destination itself always wins; then whoever met the destination
  // most recently; then whoever we have seen most recently. The sender
  // keeps one copy back for direct delivery, hence the copies-1 limit.
  function pickCarriers(env, candidates, nowMs = Date.now()) {
    const rank = (c) => {
      if (c.id === env.to) return [0, 0];
      const met = c.summary && c.summary[env.to] ? Date.parse(c.summary[env.to]) : NaN;
      if (Number.isFinite(met)) return [1, nowMs - met];
      const seen = c.lastSeen ? Date.parse(c.lastSeen) : NaN;
      return [2, Number.isFinite(seen) ? nowMs - seen : 0];
    };
    const limit = Math.max(0, (Number(env.copies) || 1) - 1);
    return [...candidates].sort((a, b) => {
      const [ta, va] = rank(a), [tb, vb] = rank(b);
      return ta - tb || va - vb;
    }).slice(0, limit).map((c) => c.id);
  }

  // A signed identity card: the presenting phone claims a display name and
  // handle under its own key. Verification proves the claim matches the
  // key, but the receiving phone still decides its own saved label for
  // this device (see setLabel): a claimed name never overwrites the
  // receiver's address book, so a stranger cannot spoof a friend's name.
  async function verifyIdentityCard(card) {
    try {
      const fields = { v: card.v, deviceId: card.deviceId, pubHex: card.pubHex, name: card.name, issuedAt: card.issuedAt };
      if (!card || card.v !== 1 || (await fingerprint(card.pubHex)) !== card.deviceId) return false;
      const pub = await crypto.subtle.importKey("raw", unhex(card.pubHex), { name: "Ed25519" }, false, ["verify"]);
      return await crypto.subtle.verify("Ed25519", pub, unhex(card.sig), new TextEncoder().encode(canon(fields)));
    } catch { return false; }
  }

  function create(opts = {}) {
    const store = opts.storage || memStorage();
    const now = opts.now || (() => Date.now());
    let me = null; // { deviceId, pubHex, priv }
    const load = async (k, dflt) => (await store.get(k)) ?? dflt;
    const save = async (k, v) => { await store.set(k, v); };
    const iso = (ms) => new Date(ms).toISOString();

    async function identity() {
      if (me) return me;
      const saved = await load("bc:id", null);
      if (saved) {
        const priv = await crypto.subtle.importKey("jwk", saved.privJwk, { name: "Ed25519" }, true, ["sign"]);
        me = { deviceId: saved.deviceId, pubHex: saved.pubHex, priv };
        return me;
      }
      const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
      const pubHex = hex(await crypto.subtle.exportKey("raw", pair.publicKey));
      me = { deviceId: await fingerprint(pubHex), pubHex, priv: pair.privateKey };
      await save("bc:id", { deviceId: me.deviceId, pubHex: me.pubHex, privJwk: await crypto.subtle.exportKey("jwk", pair.privateKey) });
      return me;
    }
    const deviceId = async () => (await identity()).deviceId;

    // Encounter memory: who we have met, when, how often, and whether an
    // envelope handed to them was for them (a completed delivery).
    async function peers() { return (await load("bc:peers", {})) || {}; }
    async function noteEncounter(peerId, { at = now(), delivered = false } = {}) {
      if (!peerId || peerId === (await deviceId())) return;
      const all = await peers();
      const p = all[peerId] || { meets: 0 };
      p.meets += 1;
      p.lastSeen = iso(at);
      if (delivered) p.delivered = iso(at);
      all[peerId] = p;
      await save("bc:peers", all);
    }
    // The local address book: each phone saves its own label for a peer
    // (trimmed, capped, empty clears). Labels are never transmitted and
    // never advertised; they live only in this phone's encounter memory,
    // so both sides can remember the same connection under different
    // names and recognize it again by device id on the next meeting.
    async function setLabel(peerId, label) {
      const name = String(label || "").trim().slice(0, 40);
      const all = await peers();
      if (!all[peerId]) all[peerId] = { meets: 0, lastSeen: iso(now()) };
      if (name) all[peerId].label = name; else delete all[peerId].label;
      await save("bc:peers", all);
      return all[peerId];
    }
    // Present this phone's signed identity card under a chosen display name.
    async function identityCard(name) {
      const self = await identity();
      const card = { v: 1, deviceId: self.deviceId, pubHex: self.pubHex, name: String(name || "").slice(0, 60), issuedAt: iso(now()) };
      card.sig = hex(await crypto.subtle.sign("Ed25519", me.priv, new TextEncoder().encode(canon(card))));
      return card;
    }

    // What this phone advertises on meeting someone: its encounter recency,
    // so the other side can judge it as a carrier for its destinations.
    async function encounterSummary() {
      const all = await peers();
      return Object.fromEntries(Object.entries(all).map(([id, p]) => [id, p.lastSeen]));
    }

    async function outbox() { return (await load("bc:outbox", [])) || []; }
    async function inbox() { return (await load("bc:inbox", [])) || []; }
    async function seenMap() { return (await load("bc:seen", {})) || {}; }
    async function markSeen(id) {
      const s = await seenMap();
      s[id] = iso(now());
      const ids = Object.keys(s);
      if (ids.length > 1000) for (const k of ids.slice(0, ids.length - 1000)) delete s[k];
      await save("bc:seen", s);
    }

    async function sign(env) {
      const sig = await crypto.subtle.sign("Ed25519", me.priv, new TextEncoder().encode(canon(signable(env))));
      return hex(sig);
    }
    async function verify(env) {
      try {
        if ((await fingerprint(env.fromPub)) !== env.from) return false;
        const pub = await crypto.subtle.importKey("raw", unhex(env.fromPub), { name: "Ed25519" }, false, ["verify"]);
        return await crypto.subtle.verify("Ed25519", pub, unhex(env.sig), new TextEncoder().encode(canon(signable(env))));
      } catch { return false; }
    }

    // Addressed to a phone met before: unknown destinations are refused,
    // so envelopes only ever target paired devices.
    async function send(to, kind, body, { ttl, copies } = {}) {
      const self = await identity();
      if (!to || to === self.deviceId) throw new Error("BlueChat: no destination for this envelope.");
      if (!((await peers())[to])) throw new Error("BlueChat: connect with that phone first.");
      const k = String(kind || "chat");
      // Mail is built for long hauls: through a shutdown it may hop carrier
      // to carrier for days, so it lives longer and travels in more copies
      // than chat. Callers can still override either figure.
      const env = {
        v: 1, id: randHex(16), to, from: self.deviceId, fromPub: self.pubHex,
        kind: k, body: String(body ?? ""), nonce: randHex(8),
        createdAt: iso(now()), ttl: ttl ?? (k === "email" ? 14 : 7), copies: copies ?? (k === "email" ? 8 : 4), hops: [],
      };
      env.sig = await sign(env);
      const box = await outbox();
      box.push(env);
      await save("bc:outbox", box);
      return env;
    }

    // A receipt hops home like any envelope: kind "receipt", body
    // "<delivered|expired>:<envelope id>", addressed to the original
    // sender. It is the only way the sender learns an outcome while off
    // the internet; without one, the envelope is honestly just "held".
    async function sendReceipt(env, state) {
      try { await send(env.from, "receipt", `${state}:${env.id}`, { ttl: 7, copies: 2 }); } catch {}
    }
    async function receipts() { return (await load("bc:receipts", {})) || {}; }

    // One receiving step, whatever the transport: check the seal, drop
    // duplicates, deliver here if addressed to us, else queue one hop
    // closer (ttl spent, trail appended; the signature still verifies).
    async function receive(env) {
      const self = await identity();
      if (!env || env.v !== 1 || !env.id || !env.to || !env.from || !env.sig) return { action: "invalid" };
      if ((await seenMap())[env.id]) return { action: "duplicate" };
      if (!(await verify(env))) return { action: "invalid" };
      await markSeen(env.id);
      await noteEncounter(env.from);
      if (env.kind === "receipt") {
        const [stateRaw, forId] = String(env.body || "").split(":");
        const state = stateRaw === "expired" ? "expired" : "delivered";
        const rec = await receipts();
        if (forId) rec[forId] = { state, at: iso(now()), from: env.from };
        await save("bc:receipts", rec);
        const kept = (await outbox()).filter((e) => e.id !== forId);
        await save("bc:outbox", kept);
        return { action: "receipt", forId, state };
      }
      if (env.to === self.deviceId) {
        const box = await inbox();
        box.push(env);
        await save("bc:inbox", box);
        await sendReceipt(env, "delivered");
        return { action: "delivered", envelope: env };
      }
      if (!(Number(env.ttl) > 0)) {
        await sendReceipt(env, "expired");
        return { action: "expired" };
      }
      const fwd = { ...env, ttl: env.ttl - 1, hops: [...(env.hops || []), { by: self.deviceId, at: iso(now()) }] };
      const box = await outbox();
      box.push(fwd);
      await save("bc:outbox", box);
      return { action: "queued", envelope: fwd };
    }

    // Hand one held copy to a nearby carrier. Spray-and-wait: while copies
    // remain above one, a copy may leave for a carrier; the last copy is
    // kept for direct delivery only. Handing to the destination finishes it.
    async function handOff(envId, peerId) {
      const box = await outbox();
      const i = box.findIndex((e) => e.id === envId);
      if (i < 0 || !peerId) return null;
      const env = box[i];
      if (peerId === env.to) {
        box.splice(i, 1);
        await save("bc:outbox", box);
        await noteEncounter(peerId, { delivered: true });
        return env;
      }
      if (!(Number(env.copies) > 1)) return null;
      env.copies -= 1;
      await save("bc:outbox", box);
      await noteEncounter(peerId);
      return { ...env, copies: 1 };
    }

    // The sender's delivery tracker for one envelope: where its held copy
    // stands (hop life and copies left, age, carriers met since sending),
    // the settled outcome once a receipt hops home, and a plain next step.
    // When nobody nearby has come close, the suggestion says so and points
    // at connecting to the internet to hand the envelope (or settle its
    // payment promise) over now, instead of waiting on hops that may
    // never come.
    async function track(envId, { staleMs = 3600000 } = {}) {
      const rec = (await receipts())[envId];
      if (rec) return {
        id: envId, state: rec.state, at: rec.at,
        suggestion: rec.state === "delivered"
          ? "Delivered. Nothing left to do."
          : "This copy ran out of hops. Send again, or connect to the internet to hand it over now.",
      };
      const env = (await outbox()).find((e) => e.id === envId);
      if (!env) return { id: envId, state: "unknown", suggestion: "No copy of this envelope is held here." };
      const createdMs = Date.parse(env.createdAt);
      const ageMs = Math.max(0, now() - createdMs);
      const all = await peers();
      const encountersSinceSend = Object.values(all).filter((p) => Date.parse(p.lastSeen) > createdMs).length;
      let suggestion;
      if (Number(env.copies) <= 1) suggestion = "On its last copy. If nobody close receives it soon, connect to the internet to send it now.";
      else if (ageMs > staleMs && encountersSinceSend === 0) suggestion = "No carrier has come close yet. Connect to the internet to send this now, or leave it hopping.";
      else suggestion = "Hopping. It keeps moving as nearby phones meet.";
      return {
        id: envId, state: "held", kind: env.kind, to: env.to, label: all[env.to]?.label || null,
        createdAt: env.createdAt, ageMs, ttlLeft: env.ttl, hopsUsed: (env.hops || []).length,
        copiesLeft: env.copies, encountersSinceSend, suggestion,
      };
    }
    async function tracked() {
      return Promise.all((await outbox()).map((e) => track(e.id)));
    }

    // Sync handshake data: destination device ids we currently hold
    // envelopes for (ids only; contents stay sealed with the destination).
    async function heldFor() {
      return [...new Set((await outbox()).map((e) => e.to))];
    }

    return { identity, deviceId, send, receive, handOff, pickCarriers, noteEncounter, encounterSummary, peers, setLabel, identityCard, outbox, inbox, heldFor, track, tracked, receipts };
  }

  return { create, pickCarriers, fingerprint, verifyIdentityCard };
})();

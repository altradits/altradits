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
      const fields = { v: card.v, deviceId: card.deviceId, pubHex: card.pubHex, boxPubHex: card.boxPubHex, name: card.name, issuedAt: card.issuedAt };
      if (!card || card.v !== 1 || (await fingerprint(card.pubHex)) !== card.deviceId) return false;
      const pub = await crypto.subtle.importKey("raw", unhex(card.pubHex), { name: "Ed25519" }, false, ["verify"]);
      return await crypto.subtle.verify("Ed25519", pub, unhex(card.sig), new TextEncoder().encode(canon(fields)));
    } catch { return false; }
  }

  // --- Fragmentation (Principle 8): split a text payload into transport
  // frames of at most chunkBytes of raw data each (default fits a BLE link
  // near the ~469-byte budget bitchat uses) and reassemble per receiving
  // node with a bounded assembly table. Frames carry no meaning alone;
  // the transport relays them blind, like the envelopes inside.
  const b64enc = (bytes) => {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const b64dec = (s) => {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  function fragmentText(text, chunkBytes = 440) {
    const size = Math.max(16, Math.min(16000, Math.floor(chunkBytes) || 440));
    const bytes = new TextEncoder().encode(String(text));
    const fid = randHex(8);
    const total = Math.max(1, Math.ceil(bytes.length / size));
    const frames = [];
    for (let seq = 0; seq < total; seq++) frames.push({ v: 1, fid, seq, total, data: b64enc(bytes.subarray(seq * size, (seq + 1) * size)) });
    return frames;
  }
  function createAssembler(maxAssemblies = 128) {
    const cap = Math.max(1, Math.floor(maxAssemblies) || 128);
    const box = new Map();
    return {
      add(frame) {
        if (!frame || frame.v !== 1 || !frame.fid || !Number.isInteger(frame.seq) || !Number.isInteger(frame.total) || typeof frame.data !== "string") return null;
        let a = box.get(frame.fid);
        if (!a) {
          if (box.size >= cap) box.delete(box.keys().next().value);
          a = { total: frame.total, parts: new Map() };
          box.set(frame.fid, a);
        }
        if (frame.seq < 0 || frame.seq >= a.total || a.parts.has(frame.seq)) return null;
        let bytes;
        try { bytes = b64dec(frame.data); } catch { return null; }
        a.parts.set(frame.seq, bytes);
        if (a.parts.size < a.total) return null;
        box.delete(frame.fid);
        let len = 0;
        for (const part of a.parts.values()) len += part.length;
        const all = new Uint8Array(len);
        let off = 0;
        for (let i = 0; i < a.total; i++) { all.set(a.parts.get(i), off); off += a.parts.get(i).length; }
        return new TextDecoder().decode(all);
      },
      pending: () => box.size,
    };
  }

  // --- Compact envelope encoding (Principle 8): short-key JSON with a BC1
  // prefix, sized for QR codes and narrow links. Smaller than the verbose
  // JSON a store keeps; an SMS gateway would carry a reference, not this.
  const SHORT = { v: "v", id: "i", to: "t", from: "f", fromPub: "p", kind: "k", body: "b", nonce: "n", createdAt: "c", ttl: "l", copies: "y", hops: "h", sig: "s" };
  const LONG = Object.fromEntries(Object.entries(SHORT).map(([long, short]) => [short, long]));
  function compactEncode(env) {
    const o = {};
    for (const [long, short] of Object.entries(SHORT)) if (env[long] !== undefined) o[short] = env[long];
    return "BC1." + JSON.stringify(o);
  }
  function compactDecode(text) {
    if (typeof text !== "string" || !text.startsWith("BC1.")) throw new Error("BlueChat: not a compact envelope.");
    const o = JSON.parse(text.slice(4));
    const env = {};
    for (const [short, long] of Object.entries(LONG)) if (o[short] !== undefined) env[long] = o[short];
    if (env.v !== 1 || !env.id || !env.to || !env.from || !env.sig) throw new Error("BlueChat: compact envelope incomplete.");
    return env;
  }

  // --- Discovery backoff (Principle 11): how long a phone waits between
  // discovery attempts as failures accumulate. Radio duty-cycling itself
  // belongs to the transport; this policy state is transport-agnostic.
  function discoveryBackoffMs(attempt) {
    const a = Math.max(0, Math.floor(Number(attempt) || 0));
    return Math.min(300000, 5000 * 2 ** a);
  }

  function create(opts = {}) {
    const store = opts.storage || memStorage();
    const now = opts.now || (() => Date.now());
    let me = null; // { deviceId, pubHex, priv }
    const load = async (k, dflt) => (await store.get(k)) ?? dflt;
    const save = async (k, v) => { await store.set(k, v); };
    const iso = (ms) => new Date(ms).toISOString();

    async function mintBoxKeys() {
      // Sealing keys (X25519) beside the signing keys: cards carry the
      // public half so senders can seal bodies only the destination opens.
      try {
        const pair = await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
        return { boxPubHex: hex(await crypto.subtle.exportKey("raw", pair.publicKey)), boxPrivJwk: await crypto.subtle.exportKey("jwk", pair.privateKey) };
      } catch { return { boxPubHex: "", boxPrivJwk: null }; }
    }
    // Single-flight: concurrent first calls must mint ONE identity.
    // Two racing mints could leave the saved card, the cached me, and
    // callers holding different device ids, so a peer recorded under
    // one id is later addressed under another and send() refuses it.
    let identityPromise = null;
    async function identity() {
      if (me) return me;
      identityPromise ??= mintIdentity();
      return identityPromise;
    }
    async function mintIdentity() {
      const saved = await load("bc:id", null);
      if (saved) {
        const priv = await crypto.subtle.importKey("jwk", saved.privJwk, { name: "Ed25519" }, true, ["sign"]);
        me = { deviceId: saved.deviceId, pubHex: saved.pubHex, priv, boxPubHex: saved.boxPubHex || "", boxPriv: null };
        if (saved.boxPrivJwk) {
          try { me.boxPriv = await crypto.subtle.importKey("jwk", saved.boxPrivJwk, { name: "X25519" }, true, ["deriveBits"]); } catch { me.boxPriv = null; }
        }
        if (!me.boxPubHex || !me.boxPriv) {
          const minted = await mintBoxKeys();
          me.boxPubHex = minted.boxPubHex;
          if (minted.boxPrivJwk) {
            try { me.boxPriv = await crypto.subtle.importKey("jwk", minted.boxPrivJwk, { name: "X25519" }, true, ["deriveBits"]); } catch { me.boxPriv = null; }
          }
          await save("bc:id", { deviceId: me.deviceId, pubHex: me.pubHex, privJwk: saved.privJwk, ...minted });
        }
        return me;
      }
      const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
      const pubHex = hex(await crypto.subtle.exportKey("raw", pair.publicKey));
      const minted = await mintBoxKeys();
      me = { deviceId: await fingerprint(pubHex), pubHex, priv: pair.privateKey, boxPubHex: minted.boxPubHex, boxPriv: null };
      if (minted.boxPrivJwk) {
        try { me.boxPriv = await crypto.subtle.importKey("jwk", minted.boxPrivJwk, { name: "X25519" }, true, ["deriveBits"]); } catch { me.boxPriv = null; }
      }
      await save("bc:id", { deviceId: me.deviceId, pubHex: me.pubHex, privJwk: await crypto.subtle.exportKey("jwk", pair.privateKey), ...minted });
      return me;
    }

    // Sealed body: ephemeral X25519 to the destination's card key, HKDF to
    // AES-GCM. Only the destination opens it; relays carry ciphertext.
    async function sealFor(peerPubHex, plain) {
      const self = await identity();
      if (!self.boxPriv) throw new Error("BlueChat: sealing is not available on this device.");
      const peerPub = await crypto.subtle.importKey("raw", unhex(peerPubHex), { name: "X25519" }, false, []);
      const eph = await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
      const ephPub = hex(await crypto.subtle.exportKey("raw", eph.publicKey));
      const bits = await crypto.subtle.deriveBits({ name: "X25519", public: peerPub }, eph.privateKey, 256);
      const km = await crypto.subtle.importKey("raw", bits, { name: "HKDF" }, false, ["deriveKey"]);
      const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: unhex(ephPub), info: new TextEncoder().encode("bluechat-seal-v1") }, km, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
      return JSON.stringify({ sealed: 1, eph: ephPub, iv: hex(iv.buffer), ct: hex(ct) });
    }
    async function openedBody(env) {
      let parsed = null;
      try { parsed = JSON.parse(String(env.body || "")); } catch { return String(env.body ?? ""); }
      if (!parsed || parsed.sealed !== 1) return String(env.body ?? "");
      const self = await identity();
      if (!self.boxPriv) throw new Error("BlueChat: sealed message cannot be opened here.");
      const ephPub = await crypto.subtle.importKey("raw", unhex(String(parsed.eph || "")), { name: "X25519" }, false, []);
      const bits = await crypto.subtle.deriveBits({ name: "X25519", public: ephPub }, self.boxPriv, 256);
      const km = await crypto.subtle.importKey("raw", bits, { name: "HKDF" }, false, ["deriveKey"]);
      const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: unhex(String(parsed.eph || "")), info: new TextEncoder().encode("bluechat-seal-v1") }, km, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unhex(String(parsed.iv || "")) }, key, unhex(String(parsed.ct || "")));
      return new TextDecoder().decode(pt);
    }
    const deviceId = async () => (await identity()).deviceId;

    // Encounter memory: who we have met, when, how often, and whether an
    // envelope handed to them was for them (a completed delivery).
    async function peers() { return (await load("bc:peers", {})) || {}; }
    // Peer-map writes are load-mutate-save, and packet handlers run
    // concurrently: an interleaved save can overwrite a peer another
    // handler just recorded, after which send() refuses a handshake
    // peer with "connect with that phone first". Serialize the writes.
    let peersChain = Promise.resolve();
    function withPeers(fn) {
      const run = peersChain.then(fn, fn);
      peersChain = run.then(() => {}, () => {});
      return run;
    }
    async function noteEncounter(peerId, { at = now(), delivered = false, pub = null } = {}) {
      return withPeers(async () => {
        if (!peerId || peerId === (await deviceId())) return;
        const all = await peers();
        const p = all[peerId] || { meets: 0 };
        p.meets += 1;
        p.lastSeen = iso(at);
        if (pub && /^[0-9a-f]{64}$/i.test(String(pub))) p.pub = String(pub).toLowerCase();
        if (delivered) p.delivered = iso(at);
        all[peerId] = p;
        await save("bc:peers", all);
      });
    }
    // The local address book: each phone saves its own label for a peer
    // (trimmed, capped, empty clears). Labels are never transmitted and
    // never advertised; they live only in this phone's encounter memory,
    // so both sides can remember the same connection under different
    // names and recognize it again by device id on the next meeting.
    async function setLabel(peerId, label) {
      return withPeers(async () => {
        const name = String(label || "").trim().slice(0, 40);
        const all = await peers();
        if (!all[peerId]) all[peerId] = { meets: 0, lastSeen: iso(now()) };
        if (name) all[peerId].label = name; else delete all[peerId].label;
        await save("bc:peers", all);
        return all[peerId];
      });
    }
    // Present this phone's signed identity card under a chosen display name.
    async function identityCard(name) {
      const self = await identity();
      const card = { v: 1, deviceId: self.deviceId, pubHex: self.pubHex, boxPubHex: self.boxPubHex || "", name: String(name || "").slice(0, 60), issuedAt: iso(now()) };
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
      if (String(body ?? "").length > 16384) throw new Error("BlueChat: envelope body too large.");
      const k = String(kind || "chat");
      // Mail is built for long hauls: through a shutdown it may hop carrier
      // to carrier for days, so it lives longer and travels in more copies
      // than chat. Callers can still override either figure.
      const plain = String(body ?? "");
      const peer = (await peers())[to];
      const wire = peer && peer.pub ? await sealFor(peer.pub, plain) : plain;
      const env = {
        v: 1, id: randHex(16), to, from: self.deviceId, fromPub: self.pubHex,
        kind: k, body: wire, nonce: randHex(8),
        createdAt: iso(now()), ttl: ttl ?? (k === "email" ? 14 : 7), copies: copies ?? (k === "email" ? 8 : 4), hops: [],
      };
      env.sig = await sign(env);
      const box = await outbox();
      box.push(env);
      await save("bc:outbox", box);
      // The sender's own log keeps the plaintext it wrote (this device
      // only; the sealed body is what travels), settled by receipts.
      const hist = await load("bc:history", []);
      hist.push({ id: env.id, kind: k, body: plain, to, from: self.deviceId, state: "held", at: env.createdAt });
      while (hist.length > 200) hist.shift();
      await save("bc:history", hist);
      return env;
    }

    // Typed offline payment promise (Principle 10): a signed obligation
    // carried like any envelope. Settlement stays online in the wallets;
    // this only shapes and validates the record both sides carry offline.
    async function sendPromise(to, { sats, kes = null, invoiceRef = "", memo = "", expiresAt = null } = {}) {
      const amt = Number(sats);
      if (!Number.isInteger(amt) || amt <= 0) throw new Error("BlueChat: promise needs whole sats above zero.");
      const body = JSON.stringify({ type: "promise", sats: amt, kes: kes == null ? null : Number(kes), invoiceRef: String(invoiceRef).slice(0, 80), memo: String(memo).slice(0, 120), expiresAt: expiresAt ? String(expiresAt) : null });
      return send(to, "promise", body);
    }
    function parsePromise(env) {
      try {
        if (!env || env.kind !== "promise") return null;
        const p = JSON.parse(env.body);
        if (p.type !== "promise" || !Number.isInteger(p.sats) || p.sats <= 0) return null;
        if (p.expiresAt && Date.parse(p.expiresAt) < now()) return null;
        return p;
      } catch { return null; }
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
      if (env.kind === "receipt" && env.to === self.deviceId) {
        let rbody;
        try { rbody = await openedBody(env); } catch { return { action: "invalid" }; }
        const [stateRaw, forId] = String(rbody || "").split(":");
        const state = stateRaw === "expired" ? "expired" : "delivered";
        const boxNow = await outbox();
        const held = boxNow.find((e) => e.id === forId);
        // Only the destination itself can prove delivery: a delivered
        // receipt from anyone else settles nothing. Expiry may be
        // reported by any carrier that spent the last hop.
        if (held && state === "delivered" && env.from !== held.to) return { action: "ignored-receipt", forId, state };
        const rec = await receipts();
        if (forId) rec[forId] = { state, at: iso(now()), from: env.from };
        await save("bc:receipts", rec);
        const hist = await load("bc:history", []);
        let changed = false;
        for (const h of hist) if (h.id === forId) { h.state = state; h.stateAt = iso(now()); changed = true; }
        if (changed) await save("bc:history", hist);
        const kept = boxNow.filter((e) => e.id !== forId);
        await save("bc:outbox", kept);
        return { action: "receipt", forId, state };
      }
      if (env.to === self.deviceId) {
        let plain;
        try { plain = await openedBody(env); } catch { return { action: "invalid" }; }
        const opened = { ...env, body: plain };
        const box = await inbox();
        box.push(opened);
        await save("bc:inbox", box);
        await sendReceipt(env, "delivered");
        return { action: "delivered", envelope: opened };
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
        const hist = await load("bc:history", []);
        for (const h of hist) if (h.id === env.id) { h.state = "delivered"; h.stateAt = iso(now()); }
        await save("bc:history", hist);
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

    return { identity, deviceId, send, receive, handOff, pickCarriers, noteEncounter, encounterSummary, peers, setLabel, identityCard, outbox, inbox, history: async () => (await load("bc:history", [])) || [], heldFor, track, tracked, receipts, sendPromise, parsePromise };
  }

  return { create, pickCarriers, fingerprint, verifyIdentityCard, fragmentText, createAssembler, compactEncode, compactDecode, discoveryBackoffMs };
})();

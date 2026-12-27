/* BlueChat Bluetooth Mesh SDK (bluechat/sdk.js)
   Real Web Bluetooth LE GATT transport, binary MTU framing, automatic
   signed-card handshake, encounter-memory carrier selection, controlled
   multi-hop relay with split horizon, and store-carry-forward delivery
   receipts on top of assets/bluechat-core.js.

   Protocol design borrows controlled flooding, fragmentation and courier
   store-and-forward concepts from bitchat by Jack Dorsey and its
   contributors (permissionlesstech, Unlicense, commit
   85699cd646a61dc074ebaaf881fa3d6b8fa81824). No code was copied.

   Classic browser script (no imports) exposing window.BlueChatSDK, and
   also loadable in Node vm/CommonJS contexts for tests and companion tools.

   Honest browser boundary (Web Bluetooth):
   Browsers run as BLE GATT Central only (Chromium on Android, macOS,
   Windows, Linux, ChromeOS; not Safari/iOS). A browser tab connects to
   nearby BLE peripherals advertising the BlueChat Mesh Service UUID (or
   Nordic UART Service fallback), and can bridge/relay between multiple
   connected BLE peers simultaneously. Phone-to-phone BLE advertising needs
   a native companion or ESP32 relay node; QR/code fallback carries the
   exact same sealed envelopes when no BLE peripheral is nearby. */
"use strict";
window.BlueChatSDK = (() => {
  const GATT = Object.freeze({
    // Dedicated BlueChat Mesh GATT service (128-bit UUIDs).
    SERVICE_UUID: "bc000001-54a7-4b10-9c2a-a172ad175001",
    TX_CHAR_UUID: "bc000002-54a7-4b10-9c2a-a172ad175001", // Peripheral -> Central (notify)
    RX_CHAR_UUID: "bc000003-54a7-4b10-9c2a-a172ad175001", // Central -> Peripheral (write)
    // Nordic UART Service (NUS) fallback for ESP32 / nRF52 BLE UART nodes.
    NUS_SERVICE_UUID: "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
    NUS_RX_CHAR_UUID: "6e400002-b5a3-f393-e0a9-e50e24dcca9e", // Central -> Peripheral (write)
    NUS_TX_CHAR_UUID: "6e400003-b5a3-f393-e0a9-e50e24dcca9e", // Peripheral -> Central (notify)
    DEFAULT_MTU: 180,
    MIN_MTU: 20,
    MAX_MTU: 512,
  });

  const PACKET_TYPES = Object.freeze({
    HELLO: 1,
    ENVELOPE: 2,
    ACK: 3,
    PING: 4,
  });

  const WIRE_MAGIC = 0xbc;
  const WIRE_VERSION = 1;
  const HEADER_BYTES = 12;
  const MAX_MESSAGE_BYTES = 32768;

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function randUint32() {
    const b = new Uint32Array(1);
    crypto.getRandomValues(b);
    return b[0] >>> 0;
  }

  function randInt(max) {
    if (max <= 0) return 0;
    return randUint32() % (max + 1);
  }

  function toBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    return enc.encode(String(input ?? ""));
  }

  // --- Binary MTU Wire Framing ---
  // Header layout (12 bytes, big-endian):
  //   0: magic (0xBC)
  //   1: version (0x01)
  //   2: packet type (HELLO=1, ENVELOPE=2, ACK=3, PING=4)
  //   3: flags (0x00)
  //   4..7: msgId (uint32)
  //   8..9: seq (uint16, 0-based)
  //   10..11: total (uint16, >= 1)
  //   12..: payload chunk (up to mtu - 12 bytes)
  function encodeFrames(type, payload, { mtu = GATT.DEFAULT_MTU, msgId = randUint32(), flags = 0 } = {}) {
    const bytes = toBytes(payload);
    if (bytes.length > MAX_MESSAGE_BYTES) {
      throw new Error(`BlueChatSDK: payload exceeds ${MAX_MESSAGE_BYTES} byte cap.`);
    }
    const safeMtu = Math.max(GATT.MIN_MTU, Math.min(GATT.MAX_MTU, Math.floor(Number(mtu) || GATT.DEFAULT_MTU)));
    const chunkSize = safeMtu - HEADER_BYTES;
    const total = Math.max(1, Math.ceil(bytes.length / chunkSize));
    if (total > 0xffff) throw new Error("BlueChatSDK: payload needs too many frames.");
    const frames = [];
    for (let seq = 0; seq < total; seq++) {
      const start = seq * chunkSize;
      const slice = bytes.subarray(start, Math.min(bytes.length, start + chunkSize));
      const frame = new Uint8Array(HEADER_BYTES + slice.length);
      const view = new DataView(frame.buffer);
      frame[0] = WIRE_MAGIC;
      frame[1] = WIRE_VERSION;
      frame[2] = type & 0xff;
      frame[3] = flags & 0xff;
      view.setUint32(4, msgId >>> 0, false);
      view.setUint16(8, seq, false);
      view.setUint16(10, total, false);
      frame.set(slice, HEADER_BYTES);
      frames.push(frame);
    }
    return frames;
  }

  function decodeFrame(raw) {
    const bytes = toBytes(raw);
    if (bytes.length < HEADER_BYTES) return null;
    if (bytes[0] !== WIRE_MAGIC || bytes[1] !== WIRE_VERSION) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const type = bytes[2];
    const flags = bytes[3];
    const msgId = view.getUint32(4, false);
    const seq = view.getUint16(8, false);
    const total = view.getUint16(10, false);
    if (total < 1 || seq >= total) return null;
    return { type, flags, msgId, seq, total, payload: bytes.subarray(HEADER_BYTES) };
  }

  function createBinaryAssembler({ maxAssemblies = 128, maxBytes = MAX_MESSAGE_BYTES, timeoutMs = 30000, now = () => Date.now() } = {}) {
    const cap = Math.max(1, Math.floor(maxAssemblies) || 128);
    const box = new Map();
    const completed = new Map(); // recently finished `${linkKey}:${msgId}` -> timestamp (ignores late duplicate final chunks)

    function prune(t) {
      for (const [k, a] of box) {
        if (t - a.createdAt > timeoutMs) box.delete(k);
      }
      for (const [k, at] of completed) {
        if (t - at > timeoutMs) completed.delete(k);
      }
    }

    return {
      add(linkKey, rawFrame) {
        const frame = decodeFrame(rawFrame);
        if (!frame) return null;
        const t = now();
        prune(t);
        const key = `${linkKey}:${frame.msgId}`;
        if (completed.has(key)) return null;
        let a = box.get(key);
        if (!a) {
          if (box.size >= cap) box.delete(box.keys().next().value);
          a = { type: frame.type, flags: frame.flags, msgId: frame.msgId, total: frame.total, parts: new Map(), bytes: 0, createdAt: t };
          box.set(key, a);
        }
        if (a.type !== frame.type || a.total !== frame.total || a.parts.has(frame.seq)) return null;
        if (a.bytes + frame.payload.length > maxBytes) {
          box.delete(key);
          return null;
        }
        const copy = new Uint8Array(frame.payload.length);
        copy.set(frame.payload);
        a.parts.set(frame.seq, copy);
        a.bytes += copy.length;
        if (a.parts.size < a.total) return null;
        box.delete(key);
        if (completed.size >= cap * 2) completed.delete(completed.keys().next().value);
        completed.set(key, t);
        const out = new Uint8Array(a.bytes);
        let off = 0;
        for (let i = 0; i < a.total; i++) {
          const part = a.parts.get(i);
          out.set(part, off);
          off += part.length;
        }
        return { type: a.type, flags: a.flags, msgId: a.msgId, payload: out, text: () => dec.decode(out) };
      },
      pending: () => box.size,
      clearLink(linkKey) {
        const prefix = `${linkKey}:`;
        for (const k of box.keys()) if (k.startsWith(prefix)) box.delete(k);
        for (const k of completed.keys()) if (k.startsWith(prefix)) completed.delete(k);
      },
    };
  }

  const Wire = Object.freeze({
    MAGIC: WIRE_MAGIC,
    VERSION: WIRE_VERSION,
    HEADER_BYTES,
    MAX_MESSAGE_BYTES,
    PACKET_TYPES,
    encodeFrames,
    decodeFrame,
    createAssembler: createBinaryAssembler,
  });

  // --- Real Web Bluetooth LE GATT Transport ---
  function createBleTransport(opts = {}) {
    const bt = opts.bluetooth !== undefined ? opts.bluetooth : (typeof navigator !== "undefined" ? navigator.bluetooth : null);
    const serviceUuid = String(opts.serviceUuid || GATT.SERVICE_UUID).toLowerCase();
    const txUuid = String(opts.txUuid || GATT.TX_CHAR_UUID).toLowerCase();
    const rxUuid = String(opts.rxUuid || GATT.RX_CHAR_UUID).toLowerCase();
    const autoReconnect = opts.autoReconnect !== false;
    const maxReconnectAttempts = Math.max(0, Math.floor(opts.maxReconnectAttempts ?? 5));
    const backoffFn = opts.backoffMs || ((n) => (window.BlueChat ? window.BlueChat.discoveryBackoffMs(n) : Math.min(300000, 5000 * 2 ** n)));

    const sessions = new Map(); // linkId -> session
    const chunkListeners = new Set();
    const linkListeners = new Set();
    const disconnectListeners = new Set();
    const errorListeners = new Set();

    const emitChunk = (linkId, bytes) => { for (const fn of chunkListeners) fn(linkId, bytes); };
    const emitLink = (info) => { for (const fn of linkListeners) fn(info); };
    const emitDisconnect = (linkId, reason) => { for (const fn of disconnectListeners) fn(linkId, reason); };
    const emitError = (err) => { for (const fn of errorListeners) fn(err); };

    function isSupported() {
      return Boolean(bt && typeof bt.requestDevice === "function");
    }

    async function resolveCharacteristics(server) {
      try {
        const svc = await server.getPrimaryService(serviceUuid);
        const [tx, rx] = await Promise.all([svc.getCharacteristic(txUuid), svc.getCharacteristic(rxUuid)]);
        return { profile: "bluechat", tx, rx };
      } catch {
        const nus = await server.getPrimaryService(GATT.NUS_SERVICE_UUID);
        const [tx, rx] = await Promise.all([
          nus.getCharacteristic(GATT.NUS_TX_CHAR_UUID),
          nus.getCharacteristic(GATT.NUS_RX_CHAR_UUID),
        ]);
        return { profile: "nus", tx, rx };
      }
    }

    async function attachDevice(device) {
      const linkId = String(device.id || `ble-${randUint32().toString(16)}`);
      const existing = sessions.get(linkId);
      if (existing && existing.connected) {
        return { linkId, name: existing.name, profile: existing.profile };
      }
      if (existing && existing.reconnectTimer) {
        clearTimeout(existing.reconnectTimer);
        existing.reconnectTimer = null;
      }

      const server = await device.gatt.connect();
      const { profile, tx, rx } = await resolveCharacteristics(server);

      const session = {
        linkId,
        device,
        name: String(device.name || "BlueChat node"),
        profile,
        server,
        tx,
        rx,
        connected: true,
        manualClose: false,
        reconnectAttempts: 0,
        reconnectTimer: null,
        writeChain: Promise.resolve(),
        onNotify: null,
        onDisconnected: null,
      };

      session.onNotify = (ev) => {
        const val = ev && ev.target ? ev.target.value : null;
        if (!val) return;
        const bytes = new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
        const copy = new Uint8Array(bytes.length);
        copy.set(bytes);
        emitChunk(linkId, copy);
      };

      session.onDisconnected = () => {
        if (!session.connected) return;
        session.connected = false;
        try { tx.removeEventListener("characteristicvaluechanged", session.onNotify); } catch {}
        emitDisconnect(linkId, session.manualClose ? "manual" : "disconnected");
        if (!session.manualClose && autoReconnect && session.reconnectAttempts < maxReconnectAttempts) {
          const delay = backoffFn(session.reconnectAttempts);
          session.reconnectAttempts += 1;
          session.reconnectTimer = setTimeout(() => {
            if (session.manualClose) return;
            attachDevice(device).catch((err) => emitError(err));
          }, delay);
        }
      };

      tx.addEventListener("characteristicvaluechanged", session.onNotify);
      await tx.startNotifications();
      if (existing && existing.onDisconnected) {
        try { device.removeEventListener("gattserverdisconnected", existing.onDisconnected); } catch {}
      }
      device.addEventListener("gattserverdisconnected", session.onDisconnected);

      sessions.set(linkId, session);
      const info = { linkId, name: session.name, profile: session.profile, transport: "ble" };
      emitLink(info);
      return info;
    }

    async function connect({ acceptAll = false } = {}) {
      if (!isSupported()) {
        throw new Error("Web Bluetooth is not available in this browser. Open BlueChat in Chrome on Android or desktop, or use QR offline.");
      }
      const reqOpts = acceptAll
        ? { acceptAllDevices: true, optionalServices: [serviceUuid, GATT.NUS_SERVICE_UUID] }
        : {
          filters: [{ services: [serviceUuid] }, { services: [GATT.NUS_SERVICE_UUID] }],
          optionalServices: [serviceUuid, GATT.NUS_SERVICE_UUID],
        };
      const device = await bt.requestDevice(reqOpts);
      return attachDevice(device);
    }

    async function reconnectKnown() {
      if (!bt || typeof bt.getDevices !== "function") return [];
      const devices = await bt.getDevices();
      const connected = [];
      for (const dev of devices) {
        try {
          connected.push(await attachDevice(dev));
        } catch { /* device currently out of range */ }
      }
      return connected;
    }

    // Serialized write queue per GATT link: Web Bluetooth throws
    // NetworkError if two writes overlap on the same characteristic.
    function send(linkId, bytes) {
      const session = sessions.get(linkId);
      if (!session || !session.connected) {
        return Promise.reject(new Error("BlueChatSDK: Bluetooth link is not connected."));
      }
      const payload = toBytes(bytes);
      const run = () => {
        if (!session.connected) throw new Error("BlueChatSDK: Bluetooth link closed before write.");
        const rx = session.rx;
        if (typeof rx.writeValueWithoutResponse === "function" && (!rx.properties || rx.properties.writeWithoutResponse !== false)) {
          return rx.writeValueWithoutResponse(payload);
        }
        if (typeof rx.writeValueWithResponse === "function") {
          return rx.writeValueWithResponse(payload);
        }
        return rx.writeValue(payload);
      };
      const next = session.writeChain.then(run, run);
      session.writeChain = next.catch(() => {});
      return next;
    }

    async function disconnect(linkId) {
      const session = sessions.get(linkId);
      if (!session) return;
      session.manualClose = true;
      if (session.reconnectTimer) {
        clearTimeout(session.reconnectTimer);
        session.reconnectTimer = null;
      }
      const wasConnected = session.connected;
      session.connected = false;
      try { session.tx.removeEventListener("characteristicvaluechanged", session.onNotify); } catch {}
      try { await session.tx.stopNotifications(); } catch {}
      try { session.device.removeEventListener("gattserverdisconnected", session.onDisconnected); } catch {}
      try { if (session.device.gatt && session.device.gatt.connected) session.device.gatt.disconnect(); } catch {}
      sessions.delete(linkId);
      if (wasConnected) emitDisconnect(linkId, "manual");
    }

    async function disconnectAll() {
      for (const id of [...sessions.keys()]) await disconnect(id);
    }

    function links() {
      const out = [];
      for (const s of sessions.values()) {
        if (s.connected) out.push({ linkId: s.linkId, name: s.name, profile: s.profile, transport: "ble" });
      }
      return out;
    }

    return {
      id: "ble",
      isSupported,
      connect,
      reconnectKnown,
      attachDevice,
      send,
      disconnect,
      disconnectAll,
      links,
      onChunk: (fn) => { chunkListeners.add(fn); return () => chunkListeners.delete(fn); },
      onLink: (fn) => { linkListeners.add(fn); return () => linkListeners.delete(fn); },
      onDisconnect: (fn) => { disconnectListeners.add(fn); return () => disconnectListeners.delete(fn); },
      onError: (fn) => { errorListeners.add(fn); return () => errorListeners.delete(fn); },
    };
  }

  // --- Virtual Mesh Bus (deterministic multi-hop test & loopback transport) ---
  function createMemoryBus() {
    const endpoints = new Map();
    const edges = new Map(); // endpointId -> Set<peerEndpointId>

    function pairKey(a, b) { return `${a}<->${b}`; }

    function createEndpoint(name = "") {
      const epId = `mem-${randUint32().toString(16)}`;
      const chunkListeners = new Set();
      const linkListeners = new Set();
      const disconnectListeners = new Set();
      const ep = {
        id: `mem-${epId}`,
        epId,
        name: name || epId,
        activeLinks: new Map(), // linkId -> targetEpId
        emitChunk: (linkId, bytes) => { for (const fn of chunkListeners) fn(linkId, bytes); },
        emitLink: (info) => { for (const fn of linkListeners) fn(info); },
        emitDisconnect: (linkId, reason) => { for (const fn of disconnectListeners) fn(linkId, reason); },
        transport: {
          id: "memory",
          isSupported: () => true,
          async send(linkId, bytes) {
            const targetId = ep.activeLinks.get(linkId);
            const target = targetId ? endpoints.get(targetId) : null;
            if (!target) throw new Error("BlueChatSDK: virtual link not connected.");
            const copy = new Uint8Array(bytes.length);
            copy.set(bytes);
            const reverseLink = pairKey(targetId, epId);
            queueMicrotask(() => {
              if (target.activeLinks.has(reverseLink)) target.emitChunk(reverseLink, copy);
            });
          },
          links() {
            return [...ep.activeLinks.entries()].map(([linkId, tid]) => ({
              linkId,
              name: endpoints.get(tid)?.name || tid,
              transport: "memory",
            }));
          },
          async disconnect(linkId) {
            const targetId = ep.activeLinks.get(linkId);
            if (targetId) unlink(epId, targetId);
          },
          onChunk: (fn) => { chunkListeners.add(fn); return () => chunkListeners.delete(fn); },
          onLink: (fn) => { linkListeners.add(fn); return () => linkListeners.delete(fn); },
          onDisconnect: (fn) => { disconnectListeners.add(fn); return () => disconnectListeners.delete(fn); },
        },
      };
      endpoints.set(epId, ep);
      edges.set(epId, new Set());
      return { epId, transport: ep.transport };
    }

    function link(epIdA, epIdB) {
      const a = endpoints.get(epIdA), b = endpoints.get(epIdB);
      if (!a || !b || epIdA === epIdB) return;
      if (edges.get(epIdA).has(epIdB)) return;
      edges.get(epIdA).add(epIdB);
      edges.get(epIdB).add(epIdA);
      const linkAB = pairKey(epIdA, epIdB);
      const linkBA = pairKey(epIdB, epIdA);
      a.activeLinks.set(linkAB, epIdB);
      b.activeLinks.set(linkBA, epIdA);
      a.emitLink({ linkId: linkAB, name: b.name, transport: "memory" });
      b.emitLink({ linkId: linkBA, name: a.name, transport: "memory" });
    }

    function unlink(epIdA, epIdB) {
      const a = endpoints.get(epIdA), b = endpoints.get(epIdB);
      if (!a || !b) return;
      if (!edges.get(epIdA).has(epIdB)) return;
      edges.get(epIdA).delete(epIdB);
      edges.get(epIdB).delete(epIdA);
      const linkAB = pairKey(epIdA, epIdB);
      const linkBA = pairKey(epIdB, epIdA);
      a.activeLinks.delete(linkAB);
      b.activeLinks.delete(linkBA);
      a.emitDisconnect(linkAB, "unlinked");
      b.emitDisconnect(linkBA, "unlinked");
    }

    return { createEndpoint, link, unlink };
  }

  // --- BlueChat Mesh Node (SDK entry point) ---
  // --- Online Relay Transport (presence + sealed-frame mailboxes) ---
  // Browsers cannot advertise over Bluetooth, so two installed web apps
  // can never pair radio-to-radio. This transport rendezvouses through
  // the server's ephemeral presence/mailbox endpoints (/api/bluechat):
  // apps register their public device id while open, discover peers, and
  // exchange the same binary mesh frames (signed HELLO cards, sealed
  // envelopes, ACKs). The server only carries ciphertext and public
  // cards; every record expires in minutes and nothing is stored.
  const relayB64encode = (bytes) => {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const relayB64decode = (text) => {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };

  function createRelayTransport(opts = {}) {
    const base = String(opts.endpoint || "/api/bluechat").replace(/\/+$/, "");
    const fetchImpl = opts.fetch !== undefined ? opts.fetch : (typeof fetch === "function" ? fetch : null);
    const getDeviceId = opts.getDeviceId || (async () => null);
    const pollMs = Math.max(200, Math.floor(opts.pollMs || 2500));
    const presenceMs = Math.max(1000, Math.floor(opts.presenceMs || 15000));
    const chunkListeners = new Set();
    const linkListeners = new Set();
    const disconnectListeners = new Set();
    const errorListeners = new Set();
    const peerLinks = new Map(); // peerId -> linkId
    const linkPeers = new Map(); // linkId -> peerId
    let selfId = null;
    let started = false;
    let stopped = false;
    let failing = false;
    let presenceTimer = null;
    let pollTimer = null;
    const emitChunk = (linkId, bytes) => { for (const fn of chunkListeners) fn(linkId, bytes); };
    const emitLink = (info) => { for (const fn of linkListeners) fn(info); };
    const emitDisconnect = (linkId, reason) => { for (const fn of disconnectListeners) fn(linkId, reason); };
    const emitError = (err) => { for (const fn of errorListeners) fn(err); };
    function failOnce(err) { if (!failing) { failing = true; emitError(err); } }
    function isSupported() { return Boolean(fetchImpl); }
    async function call(path, init) {
      const r = await fetchImpl(base + path, init);
      if (!r.ok) throw new Error(`BlueChat relay answered ${r.status}.`);
      return r.json();
    }
    function ensureLink(peerId) {
      if (!peerId || peerId === selfId || peerLinks.has(peerId)) return;
      const linkId = `relay-${peerId}`;
      peerLinks.set(peerId, linkId);
      linkPeers.set(linkId, peerId);
      emitLink({ linkId, name: "BlueChat peer", profile: "relay", transport: "relay" });
    }
    async function register() {
      if (!selfId) { try { selfId = await getDeviceId(); } catch { selfId = null; } }
      if (!selfId || stopped) return;
      const data = await call("/presence", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: selfId }) });
      failing = false;
      for (const peer of (data && data.peers) || []) ensureLink(String(peer));
    }
    async function poll() {
      await register(); // presence rides the fast poll loop: peers appear within seconds, not a presence interval
      if (!selfId || stopped) return;
      const data = await call(`/frames?id=${encodeURIComponent(selfId)}`);
      failing = false;
      for (const f of (data && data.frames) || []) {
        const from = String(f.from || "");
        if (!from || from === selfId) continue;
        ensureLink(from);
        try { emitChunk(peerLinks.get(from), relayB64decode(String(f.frame || ""))); } catch {}
      }
    }
    async function loopPresence() {
      if (stopped) return;
      try { await register(); } catch (e) { failOnce(e); }
      if (!stopped) presenceTimer = setTimeout(loopPresence, presenceMs);
    }
    async function loopPoll() {
      if (stopped) return;
      try { await poll(); } catch (e) { failOnce(e); }
      if (!stopped) pollTimer = setTimeout(loopPoll, pollMs);
    }
    function start() {
      if (started || !fetchImpl) return;
      started = true;
      stopped = false;
      loopPresence();
      loopPoll();
    }
    async function stop() {
      stopped = true;
      started = false;
      if (presenceTimer) clearTimeout(presenceTimer);
      if (pollTimer) clearTimeout(pollTimer);
      presenceTimer = pollTimer = null;
      if (selfId && fetchImpl) {
        try { await fetchImpl(`${base}/presence?id=${encodeURIComponent(selfId)}`, { method: "DELETE" }); } catch {}
      }
    }
    async function send(linkId, bytes) {
      const peerId = linkPeers.get(linkId);
      if (!peerId || !selfId) throw new Error("BlueChatSDK: relay link is not connected.");
      await call("/frame", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: selfId, to: peerId, frame: relayB64encode(toBytes(bytes)) }) });
      failing = false;
    }
    async function disconnect(linkId) {
      const peerId = linkPeers.get(linkId);
      if (!peerId) return;
      linkPeers.delete(linkId);
      peerLinks.delete(peerId);
      emitDisconnect(linkId, "manual");
    }
    async function disconnectAll() {
      for (const id of [...linkPeers.keys()]) await disconnect(id);
      await stop();
    }
    function links() {
      return [...linkPeers.entries()].map(([linkId]) => ({ linkId, name: "BlueChat peer", profile: "relay", transport: "relay" }));
    }
    return {
      id: "relay",
      isSupported,
      start,
      stop,
      send,
      disconnect,
      disconnectAll,
      links,
      onChunk: (fn) => { chunkListeners.add(fn); return () => chunkListeners.delete(fn); },
      onLink: (fn) => { linkListeners.add(fn); return () => linkListeners.delete(fn); },
      onDisconnect: (fn) => { disconnectListeners.add(fn); return () => disconnectListeners.delete(fn); },
      onError: (fn) => { errorListeners.add(fn); return () => errorListeners.delete(fn); },
    };
  }

  function createMeshNode(opts = {}) {
    const BC = window.BlueChat;
    if (!BC) throw new Error("BlueChatSDK requires assets/bluechat-core.js to be loaded first.");
    const core = opts.core || BC.create({ storage: opts.storage, now: opts.now });
    const now = opts.now || (() => Date.now());
    const mtu = Math.max(GATT.MIN_MTU, Math.min(GATT.MAX_MTU, Math.floor(Number(opts.mtu) || GATT.DEFAULT_MTU)));
    const relayJitterMs = Math.max(0, Math.floor(opts.relayJitterMs ?? 30));

    let displayName = String(opts.displayName || "").trim().slice(0, 60);
    const transports = new Map(); // transportKey -> transport
    const links = new Map(); // linkKey -> peerLinkState
    const sentToLink = new Map(); // linkKey -> Set<envId>
    const pendingDirect = new Map(); // `${linkKey}:${envId}` -> true
    const assembler = createBinaryAssembler({ now });
    const listeners = new Map();
    const relayTimers = new Set();
    let relayedCount = 0;

    function on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => off(event, fn);
    }

    function off(event, fn) {
      listeners.get(event)?.delete(fn);
    }

    function emit(event, payload) {
      const set = listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        try { fn(payload); } catch { /* isolate listener failures */ }
      }
    }

    function markSent(linkKey, envId) {
      let s = sentToLink.get(linkKey);
      if (!s) {
        s = new Set();
        sentToLink.set(linkKey, s);
      }
      s.add(envId);
      if (s.size > 1000) {
        const first = s.values().next().value;
        s.delete(first);
      }
    }

    function wasSent(linkKey, envId) {
      return Boolean(sentToLink.get(linkKey)?.has(envId));
    }

    function isLengthError(err) {
      const name = String(err?.name || "");
      const msg = String(err?.message || err || "");
      return name === "InvalidModificationError" || /length|mtu|too long|exceed|invalid attribute/i.test(msg);
    }

    async function sendPacket(linkKey, type, payloadText) {
      const link = links.get(linkKey);
      if (!link) throw new Error("BlueChatSDK: link not connected.");
      const steps = [link.mtu, 64, GATT.MIN_MTU].filter((v, i, arr) => v >= GATT.MIN_MTU && v <= link.mtu && arr.indexOf(v) === i);
      let lastErr = null;
      for (const tryMtu of steps) {
        const frames = encodeFrames(type, payloadText, { mtu: tryMtu });
        try {
          for (const frame of frames) {
            await link.transport.send(link.linkId, frame);
            link.txFrames += 1;
          }
          if (tryMtu !== link.mtu) {
            link.mtu = tryMtu;
            emit("link:mtu", { linkKey, mtu: tryMtu });
          }
          return;
        } catch (err) {
          lastErr = err;
          if (!isLengthError(err) || tryMtu === GATT.MIN_MTU) throw err;
        }
      }
      if (lastErr) throw lastErr;
    }

    async function sendHello(linkKey, { reply = false } = {}) {
      const [card, summary, heldFor] = await Promise.all([
        core.identityCard(displayName),
        core.encounterSummary(),
        core.heldFor(),
      ]);
      await sendPacket(linkKey, PACKET_TYPES.HELLO, JSON.stringify({ card, summary, heldFor, reply: Boolean(reply) }));
    }

    async function transmitEnvelope(linkKey, env, { direct = false, targetDeviceId = null } = {}) {
      const link = links.get(linkKey);
      if (!link || link.peers.size === 0) return false;
      if (wasSent(linkKey, env.id)) return false;
      markSent(linkKey, env.id);
      const compact = BC.compactEncode(env);
      const destId = targetDeviceId || link.deviceId;
      if (direct && destId) pendingDirect.set(`${linkKey}:${env.id}`, destId);
      try {
        await sendPacket(linkKey, PACKET_TYPES.ENVELOPE, compact);
        emit("envelope:sent", { envId: env.id, to: env.to, linkKey, peerDeviceId: destId, direct });
        return true;
      } catch (err) {
        sentToLink.get(linkKey)?.delete(env.id);
        pendingDirect.delete(`${linkKey}:${env.id}`);
        emit("error", err);
        return false;
      }
    }

    // Flush held outbox envelopes across connected mesh links.
    // Supports both 1-to-1 BLE peer links and multi-phone BLE hub peripherals
    // (each link tracks all verified peer deviceIds heard over that link).
    async function flushOutbox({ excludeLink = null, onlyLink = null, onlyEnvId = null } = {}) {
      const myId = await core.deviceId();
      const box = await core.outbox();
      if (!box.length) return 0;

      const activeLinks = [...links.entries()]
        .filter(([k, l]) => l.peers.size > 0 && k !== excludeLink && (!onlyLink || k === onlyLink));
      if (!activeLinks.length) return 0;

      let sent = 0;
      for (const env of box) {
        if (onlyEnvId && env.id !== onlyEnvId) continue;

        // Direct delivery to destination if currently reachable on any link (1-to-1 or via hub).
        const directEntry = activeLinks.find(([, l]) => l.peers.has(env.to));
        if (directEntry) {
          const [dKey] = directEntry;
          if (await transmitEnvelope(dKey, env, { direct: true, targetDeviceId: env.to })) sent += 1;
          continue;
        }

        // Otherwise choose relay carriers (one candidate per reachable verified peer).
        const candidates = [];
        for (const [k, l] of activeLinks) {
          if (wasSent(k, env.id)) continue;
          for (const [pid, pinfo] of l.peers) {
            if (pid === env.from) continue;
            candidates.push({ id: pid, linkKey: k, summary: pinfo.summary || {}, lastSeen: pinfo.seenAt || l.connectedAt });
          }
        }
        if (!candidates.length) continue;

        const isOriginator = env.from === myId;
        if (isOriginator && Number(env.copies) > 1) {
          const pickedIds = BC.pickCarriers(env, candidates, now());
          for (const pid of pickedIds) {
            const cand = candidates.find((c) => c.id === pid);
            if (!cand) continue;
            const copy = { ...env, copies: 1 };
            const ok = await transmitEnvelope(cand.linkKey, copy, { direct: false, targetDeviceId: pid });
            if (ok) {
              await core.handOff(env.id, pid);
              sent += 1;
            }
          }
        } else if (!isOriginator && Number(env.ttl) > 0) {
          // Controlled flooding relay: prefer carriers who met the destination,
          // fan out up to 3 connected peers per hop (split horizon already applied).
          const ranked = BC.pickCarriers({ to: env.to, copies: Math.min(4, candidates.length + 1) }, candidates, now());
          for (const pid of ranked) {
            const cand = candidates.find((c) => c.id === pid);
            if (!cand) continue;
            if (await transmitEnvelope(cand.linkKey, env, { direct: false, targetDeviceId: pid })) sent += 1;
          }
        }
      }
      return sent;
    }

    function scheduleRelay(excludeLink, envId) {
      const delay = relayJitterMs > 0 ? randInt(relayJitterMs) : 0;
      if (delay === 0) {
        flushOutbox({ excludeLink, onlyEnvId: envId }).catch((err) => emit("error", err));
        return;
      }
      const timer = setTimeout(() => {
        relayTimers.delete(timer);
        flushOutbox({ excludeLink, onlyEnvId: envId }).catch((err) => emit("error", err));
      }, delay);
      relayTimers.add(timer);
    }

    async function handlePacket(linkKey, pkt) {
      const link = links.get(linkKey);
      if (!link) return;
      const myId = await core.deviceId();

      if (pkt.type === PACKET_TYPES.PING) {
        await sendPacket(linkKey, PACKET_TYPES.ACK, JSON.stringify({ pong: true, at: now() }));
        return;
      }

      if (pkt.type === PACKET_TYPES.HELLO) {
        let hello;
        try { hello = JSON.parse(pkt.text()); } catch { return; }
        const card = hello && hello.card;
        if (!card || card.deviceId === myId) return;
        const valid = await BC.verifyIdentityCard(card);
        if (!valid) {
          emit("error", new Error("BlueChatSDK: rejected peer with invalid identity card."));
          return;
        }
        const alreadyKnown = link.peers.has(card.deviceId);
        link.deviceId = card.deviceId;
        link.card = card;
        const summary = (hello.summary && typeof hello.summary === "object") ? hello.summary : {};
        const heldFor = Array.isArray(hello.heldFor) ? hello.heldFor.map(String) : [];
        link.summary = summary;
        link.heldFor = heldFor;
        link.peers.set(card.deviceId, { card, summary, heldFor, seenAt: new Date(now()).toISOString() });
        await core.noteEncounter(card.deviceId, { pub: card.boxPubHex || null });
        emit("peer:handshake", {
          linkKey,
          deviceId: card.deviceId,
          name: card.name || link.bleName,
          bleName: link.bleName,
          transport: link.transport.id,
        });
        // If a newly joined peer announces over a shared BLE relay hub, reply once
        // with our own signed card so they immediately discover us too (reply:true stops loops).
        if (!hello.reply && !alreadyKnown) {
          await sendHello(linkKey, { reply: true }).catch(() => {});
        }
        await flushOutbox({ onlyLink: linkKey });
        return;
      }

      if (pkt.type === PACKET_TYPES.ENVELOPE) {
        let env;
        try { env = BC.compactDecode(pkt.text()); } catch { return; }
        markSent(linkKey, env.id); // split horizon: never bounce back on incoming link
        const res = await core.receive(env);
        await sendPacket(linkKey, PACKET_TYPES.ACK, JSON.stringify({ id: env.id, action: res.action, by: myId })).catch(() => {});

        if (res.action === "delivered") {
          emit("message:received", { envelope: res.envelope, linkKey });
          // Push the newly queued delivery receipt back over active links immediately.
          await flushOutbox();
        } else if (res.action === "receipt") {
          emit("receipt:received", { forId: res.forId, state: res.state, linkKey });
        } else if (res.action === "queued") {
          relayedCount += 1;
          emit("message:relayed", { envelope: res.envelope, linkKey, relayedCount });
          scheduleRelay(linkKey, res.envelope.id);
        } else if (res.action === "expired") {
          await flushOutbox();
        }
        return;
      }

      if (pkt.type === PACKET_TYPES.ACK) {
        let ack;
        try { ack = JSON.parse(pkt.text()); } catch { return; }
        if (!ack || !ack.id) return;
        const pKey = `${linkKey}:${ack.id}`;
        const expectedDest = pendingDirect.get(pKey);
        const ackedByDest = expectedDest && (ack.by ? ack.by === expectedDest : link.peers.has(expectedDest));
        if (ackedByDest && (ack.action === "delivered" || ack.action === "duplicate")) {
          pendingDirect.delete(pKey);
          // Relays retire their held copy once the destination ACKs direct delivery.
          // Original senders keep their outbox entry until the destination's signed
          // Ed25519 receipt envelope arrives and settles both receipts and history.
          const held = (await core.outbox()).find((e) => e.id === ack.id);
          if (held && held.from !== myId) {
            await core.handOff(ack.id, expectedDest);
          }
        }
      }
    }

    function addTransport(transport) {
      const tKey = `${transport.id}-${transports.size}`;
      const unsubs = [];

      unsubs.push(transport.onLink((info) => {
        const linkKey = `${tKey}:${info.linkId}`;
        links.set(linkKey, {
          linkKey,
          linkId: info.linkId,
          transport,
          bleName: info.name || "BlueChat node",
          profile: info.profile || transport.id,
          mtu,
          deviceId: null,
          card: null,
          summary: {},
          heldFor: [],
          peers: new Map(), // deviceId -> { card, summary, heldFor, seenAt }
          connectedAt: new Date(now()).toISOString(),
          rxFrames: 0,
          txFrames: 0,
        });
        emit("peer:connected", { linkKey, name: info.name || "BlueChat node", transport: transport.id });
        sendHello(linkKey).catch((err) => emit("error", err));
      }));

      unsubs.push(transport.onChunk((linkId, bytes) => {
        const linkKey = `${tKey}:${linkId}`;
        const link = links.get(linkKey);
        if (!link) return;
        link.rxFrames += 1;
        const pkt = assembler.add(linkKey, bytes);
        if (pkt) handlePacket(linkKey, pkt).catch((err) => emit("error", err));
      }));

      unsubs.push(transport.onDisconnect((linkId, reason) => {
        const linkKey = `${tKey}:${linkId}`;
        const prev = links.get(linkKey);
        links.delete(linkKey);
        sentToLink.delete(linkKey);
        assembler.clearLink(linkKey);
        for (const k of [...pendingDirect.keys()]) {
          if (k.startsWith(`${linkKey}:`)) pendingDirect.delete(k);
        }
        emit("peer:disconnected", { linkKey, deviceId: prev?.deviceId || null, name: prev?.bleName || "", reason });
      }));

      if (typeof transport.onError === "function") {
        unsubs.push(transport.onError((err) => emit("error", err)));
      }

      transports.set(tKey, { transport, unsubs });
      return () => {
        for (const u of unsubs) u();
        transports.delete(tKey);
      };
    }

    let bleTransport = null;
    for (const t of (opts.transports || [])) {
      addTransport(t);
      if (t.id === "ble" && !bleTransport) bleTransport = t;
    }
    if (!opts.transports) {
      bleTransport = createBleTransport({ bluetooth: opts.bluetooth, mtu });
      addTransport(bleTransport);
    }
    let relayTransport = null;
    if (opts.relay) {
      relayTransport = createRelayTransport({
        endpoint: opts.relayEndpoint,
        fetch: opts.relayFetch,
        pollMs: opts.relayPollMs,
        presenceMs: opts.relayPresenceMs,
        getDeviceId: () => core.deviceId(),
      });
      addTransport(relayTransport);
      relayTransport.start();
    }

    async function sendMessage(peerId, body, { kind = "chat", ttl, copies } = {}) {
      const env = await core.send(peerId, kind, body, { ttl, copies });
      emit("message:queued", { envelope: env });
      await flushOutbox({ onlyEnvId: env.id });
      return env;
    }

    async function sendPromise(peerId, promiseOpts) {
      const env = await core.sendPromise(peerId, promiseOpts);
      emit("message:queued", { envelope: env });
      await flushOutbox({ onlyEnvId: env.id });
      return env;
    }

    async function exportCard(name) {
      const chosen = name !== undefined ? name : displayName;
      return JSON.stringify(await core.identityCard(chosen));
    }

    async function importPeer(input, label = "") {
      const t = String(input || "").trim();
      if (!t) throw new Error("Paste a phone ID or BlueChat card.");
      const myId = await core.deviceId();
      if (/^[0-9a-f]{32}$/i.test(t)) {
        const id = t.toLowerCase();
        if (id === myId) throw new Error("That is this device.");
        await core.noteEncounter(id);
        if (label) await core.setLabel(id, label);
        return { deviceId: id, name: "", sealed: false };
      }
      let card = null;
      try { card = JSON.parse(t); } catch { card = null; }
      if (!card || !card.deviceId || !card.pubHex) throw new Error("Paste a phone ID or BlueChat card.");
      if (!(await BC.verifyIdentityCard(card))) throw new Error("That card did not pass its seal.");
      if (card.deviceId === myId) throw new Error("That is this device.");
      await core.noteEncounter(card.deviceId, { pub: card.boxPubHex || null });
      const chosenLabel = String(label || card.name || "").trim();
      if (chosenLabel) await core.setLabel(card.deviceId, chosenLabel);
      return { deviceId: card.deviceId, name: String(card.name || ""), sealed: Boolean(card.boxPubHex) };
    }

    async function importEnvelopeCode(codeText) {
      const t = String(codeText || "").trim();
      if (!t) throw new Error("Paste or scan a message code first.");
      const env = t.startsWith("BC1.") ? BC.compactDecode(t) : JSON.parse(t);
      const res = await core.receive(env);
      if (res.action === "delivered") {
        emit("message:received", { envelope: res.envelope, linkKey: "offline" });
        await flushOutbox();
      } else if (res.action === "receipt") {
        emit("receipt:received", { forId: res.forId, state: res.state, linkKey: "offline" });
      } else if (res.action === "queued") {
        relayedCount += 1;
        emit("message:relayed", { envelope: res.envelope, linkKey: "offline", relayedCount });
        scheduleRelay("offline", res.envelope.id);
      }
      return res;
    }

    function connectedPeers() {
      const out = [];
      for (const l of links.values()) {
        if (l.peers.size === 0) {
          out.push({
            linkKey: l.linkKey,
            linkId: l.linkId,
            deviceId: null,
            name: l.bleName,
            bleName: l.bleName,
            transport: l.transport.id,
            profile: l.profile,
            mtu: l.mtu,
            connectedAt: l.connectedAt,
            rxFrames: l.rxFrames,
            txFrames: l.txFrames,
          });
          continue;
        }
        for (const [deviceId, p] of l.peers) {
          out.push({
            linkKey: l.linkKey,
            linkId: l.linkId,
            deviceId,
            name: p.card?.name || l.bleName,
            bleName: l.bleName,
            transport: l.transport.id,
            profile: l.profile,
            mtu: l.mtu,
            connectedAt: l.connectedAt,
            rxFrames: l.rxFrames,
            txFrames: l.txFrames,
          });
        }
      }
      return out;
    }

    async function disconnectPeer(linkKey) {
      const l = links.get(linkKey);
      if (l && typeof l.transport.disconnect === "function") {
        await l.transport.disconnect(l.linkId);
      }
    }

    function setDisplayName(name) {
      displayName = String(name || "").trim().slice(0, 60);
    }

    async function destroy() {
      for (const timer of relayTimers) clearTimeout(timer);
      relayTimers.clear();
      for (const { transport, unsubs } of transports.values()) {
        for (const u of unsubs) u();
        if (typeof transport.disconnectAll === "function") await transport.disconnectAll();
      }
      transports.clear();
      links.clear();
      sentToLink.clear();
      pendingDirect.clear();
    }

    return {
      core,
      ble: bleTransport,
      relay: relayTransport,
      isBluetoothSupported: () => Boolean(bleTransport && bleTransport.isSupported()),
      isRelaySupported: () => Boolean(relayTransport && relayTransport.isSupported()),
      connectBluetooth: (o) => {
        if (!bleTransport) throw new Error("BlueChatSDK: no Bluetooth transport configured.");
        return bleTransport.connect(o);
      },
      reconnectBluetooth: () => (bleTransport ? bleTransport.reconnectKnown() : Promise.resolve([])),
      addTransport,
      setDisplayName,
      getDisplayName: () => displayName,
      sendMessage,
      sendPromise,
      flushOutbox,
      exportCard,
      importPeer,
      importEnvelopeCode,
      connectedPeers,
      disconnectPeer,
      stats: () => {
        const verified = new Set();
        for (const l of links.values()) for (const pid of l.peers.keys()) verified.add(pid);
        return {
          connectedLinks: links.size,
          verifiedPeers: verified.size,
          relayedCount,
          pendingAssemblies: assembler.pending(),
        };
      },
      on,
      off,
      destroy,
    };
  }

  return Object.freeze({
    GATT,
    PACKET_TYPES,
    Wire,
    createBleTransport,
    createRelayTransport,
    createMemoryBus,
    createMeshNode,
  });
})();

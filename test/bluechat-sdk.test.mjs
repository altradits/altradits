// BlueChat Bluetooth Mesh SDK tests (bluechat/sdk.js):
// - Binary MTU framing & out-of-order reassembly (down to BLE 4.0 20-byte MTU)
// - Real Web Bluetooth GATT Central transport (BlueChat service + NUS fallback,
//   serialized GATT write queue, notifications, reconnectKnown, clean disconnect)
// - Automatic signed-card HELLO handshake and X25519 sealing-key exchange over BLE
// - Multi-hop Bluetooth mesh relay (A -> B -> C -> D) with split horizon and
//   automatic delivery receipt hopping home (D -> C -> B -> A)
// - Offline store-carry-forward courier mobility across disconnects
// - Signed payment promises over Bluetooth mesh
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

globalThis.window = globalThis;
const read = (p) => fs.readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
vm.runInThisContext(read("assets/bluechat-core.js"));
vm.runInThisContext(read("bluechat/sdk.js"));

const BC = window.BlueChat;
const SDK = window.BlueChatSDK;

const mem = () => {
  const m = new Map();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
};

const settle = async (ms = 25) => new Promise((r) => setTimeout(r, ms));
const waitFor = (node, event, pred = () => true, timeoutMs = 4000) => {
  let timer = null;
  let off = () => {};
  const p = new Promise((resolve, reject) => {
    timer = setTimeout(() => { off(); reject(new Error(`Timed out waiting for ${event}`)); }, timeoutMs);
    off = node.on(event, (ev) => {
      if (!pred(ev)) return;
      clearTimeout(timer);
      off();
      resolve(ev);
    });
  });
  // Tests cancel pending waits on failure so a timed-out wait cannot
  // reject after the test ended and fail it a second time.
  p.cancel = () => { if (timer) clearTimeout(timer); off(); };
  return p;
};

// Spec-accurate mock Web Bluetooth GATT peripheral for testing createBleTransport.
function makeMockBleDevice({ id = "ble-node-1", name = "ESP32-Till", useNus = false, writeDelayMs = 2 } = {}) {
  const deviceListeners = new Map();
  const txListeners = new Set();
  const writes = [];
  let inFlightWrites = 0;
  let maxConcurrentWrites = 0;
  let notifying = false;
  let connected = false;

  const txChar = {
    addEventListener: (ev, fn) => { if (ev === "characteristicvaluechanged") txListeners.add(fn); },
    removeEventListener: (ev, fn) => { if (ev === "characteristicvaluechanged") txListeners.delete(fn); },
    startNotifications: async () => { notifying = true; return txChar; },
    stopNotifications: async () => { notifying = false; return txChar; },
  };

  const rxChar = {
    properties: { writeWithoutResponse: true, write: true },
    writeValueWithoutResponse: async (bytes) => {
      inFlightWrites += 1;
      maxConcurrentWrites = Math.max(maxConcurrentWrites, inFlightWrites);
      if (inFlightWrites > 1) throw new Error("NetworkError: GATT operation already in progress");
      await settle(writeDelayMs);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      writes.push(copy);
      inFlightWrites -= 1;
    },
  };

  const serviceUuid = useNus ? SDK.GATT.NUS_SERVICE_UUID : SDK.GATT.SERVICE_UUID;
  const txUuid = useNus ? SDK.GATT.NUS_TX_CHAR_UUID : SDK.GATT.TX_CHAR_UUID;
  const rxUuid = useNus ? SDK.GATT.NUS_RX_CHAR_UUID : SDK.GATT.RX_CHAR_UUID;

  const gattServer = {
    connected: false,
    async getPrimaryService(uuid) {
      if (String(uuid).toLowerCase() !== serviceUuid) throw new Error("NotFoundError");
      return {
        async getCharacteristic(cUuid) {
          const u = String(cUuid).toLowerCase();
          if (u === txUuid) return txChar;
          if (u === rxUuid) return rxChar;
          throw new Error("NotFoundError");
        },
      };
    },
  };

  const device = {
    id,
    name,
    gatt: {
      get connected() { return connected; },
      async connect() { connected = true; gattServer.connected = true; return gattServer; },
      disconnect() {
        if (!connected) return;
        connected = false;
        gattServer.connected = false;
        for (const fn of (deviceListeners.get("gattserverdisconnected") || [])) fn({ target: device });
      },
    },
    addEventListener(ev, fn) {
      if (!deviceListeners.has(ev)) deviceListeners.set(ev, new Set());
      deviceListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      deviceListeners.get(ev)?.delete(fn);
    },
  };

  function pushNotify(bytes) {
    if (!notifying) return;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    for (const fn of txListeners) fn({ target: { value: dv } });
  }

  return {
    device,
    writes,
    pushNotify,
    get maxConcurrentWrites() { return maxConcurrentWrites; },
    get notifying() { return notifying; },
  };
}

test("binary MTU wire framing splits down to 20-byte BLE 4.0 chunks, reassembles out of order, and caps memory", () => {
  const payload = "BlueChat sealed mesh payload: " + "kTown-order-".repeat(25);
  const frames = SDK.Wire.encodeFrames(SDK.PACKET_TYPES.ENVELOPE, payload, { mtu: 20 });
  assert.ok(frames.length > 20, "strict 20-byte MTU produces many small chunks");
  for (const f of frames) assert.ok(f.length <= 20, `chunk fits inside 20-byte BLE MTU (got ${f.length})`);

  const asm = SDK.Wire.createAssembler();
  // Feed in reverse order plus duplicates and junk.
  assert.equal(asm.add("link1", new Uint8Array([0x00, 0x01, 0x02])), null, "bad magic ignored");
  let assembled = null;
  for (const f of [...frames].reverse()) {
    const out = asm.add("link1", f);
    if (out) assembled = out;
    assert.equal(asm.add("link1", f), null, "duplicate chunk ignored");
  }
  assert.ok(assembled, "message reassembled");
  assert.equal(assembled.type, SDK.PACKET_TYPES.ENVELOPE);
  assert.equal(assembled.text(), payload);
  assert.equal(asm.pending(), 0, "completed assembly cleared");

  // Enforce max message size cap.
  assert.throws(() => SDK.Wire.encodeFrames(SDK.PACKET_TYPES.ENVELOPE, "a".repeat(40000)), /exceeds/);
});

test("Web Bluetooth GATT transport connects primary BlueChat service, falls back to NUS, serializes writes, and reconnects known devices", async () => {
  const primary = makeMockBleDevice({ id: "dev-bc", name: "Till-Node", useNus: false, writeDelayMs: 5 });
  const nusDev = makeMockBleDevice({ id: "dev-nus", name: "ESP32-NUS", useNus: true, writeDelayMs: 2 });
  let pick = primary.device;
  const mockBluetooth = {
    async requestDevice() { return pick; },
    async getDevices() { return [nusDev.device]; },
  };

  const ble = SDK.createBleTransport({ bluetooth: mockBluetooth, autoReconnect: false });
  assert.equal(ble.isSupported(), true);

  const rxChunks = [];
  ble.onChunk((linkId, bytes) => rxChunks.push({ linkId, bytes }));

  const info1 = await ble.connect();
  assert.equal(info1.profile, "bluechat");
  assert.equal(info1.name, "Till-Node");
  assert.equal(primary.notifying, true);

  // Fire 5 concurrent writes: serialized write queue must never overlap GATT ops.
  await Promise.all([1, 2, 3, 4, 5].map((n) => ble.send(info1.linkId, new Uint8Array([0xbc, n]))));
  assert.equal(primary.writes.length, 5);
  assert.equal(primary.maxConcurrentWrites, 1, "GATT writes strictly serialized");
  assert.deepEqual(primary.writes.map((w) => w[1]), [1, 2, 3, 4, 5], "writes preserve exact order");

  // Peripheral notification arrives as raw Uint8Array chunk.
  primary.pushNotify(new Uint8Array([0xbc, 0x01, 0x04, 0x00]));
  assert.equal(rxChunks.length, 1);
  assert.equal(rxChunks[0].linkId, "dev-bc");

  // Reconnect previously granted NUS peripheral without prompting.
  const known = await ble.reconnectKnown();
  assert.equal(known.length, 1);
  assert.equal(known[0].profile, "nus", "Nordic UART Service fallback discovered");
  assert.equal(ble.links().length, 2, "two simultaneous BLE peripherals connected");

  await ble.disconnectAll();
  assert.equal(ble.links().length, 0);
  assert.equal(primary.notifying, false);
});

test("real BLE GATT link performs signed-card handshake, sends X25519 sealed message, and returns delivery receipt", async () => {
  // Bridge two MeshNodes through two paired BLE GATT transports so every byte
  // crosses createBleTransport's real GATT characteristic write/notify path.
  function makeBleBridgePair() {
    const aMock = makeMockBleDevice({ id: "ble-peer-b", name: "Rider-BLE", writeDelayMs: 1 });
    const bMock = makeMockBleDevice({ id: "ble-peer-a", name: "Shop-BLE", writeDelayMs: 1 });

    // Wrap getPrimaryService so writes on aMock notify bMock, and vice versa.
    function hookWrites(mock, notifyOther) {
      const realConnect = mock.device.gatt.connect.bind(mock.device.gatt);
      mock.device.gatt.connect = async () => {
        const srv = await realConnect();
        const realGetSvc = srv.getPrimaryService.bind(srv);
        srv.getPrimaryService = async (uuid) => {
          const svc = await realGetSvc(uuid);
          const realGetChar = svc.getCharacteristic.bind(svc);
          svc.getCharacteristic = async (cUuid) => {
            const ch = await realGetChar(cUuid);
            if (typeof ch.writeValueWithoutResponse === "function") {
              const realWrite = ch.writeValueWithoutResponse.bind(ch);
              ch.writeValueWithoutResponse = async (bytes) => {
                await realWrite(bytes);
                queueMicrotask(() => notifyOther(bytes));
              };
            }
            return ch;
          };
          return svc;
        };
        return srv;
      };
    }

    hookWrites(aMock, (b) => bMock.pushNotify(b));
    hookWrites(bMock, (b) => aMock.pushNotify(b));

    const btA = { requestDevice: async () => aMock.device };
    const btB = { requestDevice: async () => bMock.device };
    return { btA, btB };
  }

  const { btA, btB } = makeBleBridgePair();
  const shop = SDK.createMeshNode({ storage: mem(), bluetooth: btA, displayName: "Shop Till", mtu: 64, relayJitterMs: 0 });
  const rider = SDK.createMeshNode({ storage: mem(), bluetooth: btB, displayName: "Rider One", mtu: 64, relayJitterMs: 0 });

  const bothHandshakes = Promise.all([waitFor(shop, "peer:handshake"), waitFor(rider, "peer:handshake")]);
  await Promise.all([shop.connectBluetooth(), rider.connectBluetooth()]);
  await bothHandshakes;

  // Automatic HELLO handshake paired both sides with their X25519 sealing keys.
  const riderId = await rider.core.deviceId();
  const shopId = await shop.core.deviceId();
  assert.ok((await shop.core.peers())[riderId]?.pub, "shop learned rider X25519 sealing key over BLE");
  assert.ok((await rider.core.peers())[shopId]?.pub, "rider learned shop X25519 sealing key over BLE");

  // Send sealed message over Bluetooth GATT (fragmented across 64-byte MTU).
  const gotMsgP = waitFor(rider, "message:received");
  const gotReceiptP = waitFor(shop, "receipt:received", (r) => r.state === "delivered");
  const env = await shop.sendMessage(riderId, "Order #19 ready at counter");
  assert.match(env.body, /"sealed":1/, "wire envelope is X25519+AES-GCM sealed");

  const [gotMsg, gotReceipt] = await Promise.all([gotMsgP, gotReceiptP]);
  assert.equal(gotMsg.envelope.body, "Order #19 ready at counter");
  assert.equal(gotReceipt.forId, env.id);
  assert.equal((await shop.core.track(env.id)).state, "delivered");
  assert.deepEqual(await shop.core.heldFor(), []);

  await shop.destroy();
  await rider.destroy();
});

test("4-node multi-hop Bluetooth mesh (A -> B -> C -> D) relays ciphertext and hops delivery receipt home", async () => {
  const bus = SDK.createMemoryBus();
  const epA = bus.createEndpoint("Alice");
  const epB = bus.createEndpoint("Relay-B");
  const epC = bus.createEndpoint("Relay-C");
  const epD = bus.createEndpoint("Dave");

  // Strict small MTU (40 bytes) forces multi-frame fragmentation on every hop!
  const A = SDK.createMeshNode({ storage: mem(), transports: [epA.transport], displayName: "Alice", mtu: 40, relayJitterMs: 0 });
  const B = SDK.createMeshNode({ storage: mem(), transports: [epB.transport], displayName: "Relay-B", mtu: 40, relayJitterMs: 0 });
  const C = SDK.createMeshNode({ storage: mem(), transports: [epC.transport], displayName: "Relay-C", mtu: 40, relayJitterMs: 0 });
  const D = SDK.createMeshNode({ storage: mem(), transports: [epD.transport], displayName: "Dave", mtu: 40, relayJitterMs: 0 });

  // Alice and Dave paired earlier (exchanged signed cards with X25519 keys).
  await A.importPeer(await D.exportCard("Dave"), "Dave");
  await D.importPeer(await A.exportCard("Alice"), "Alice");

  // Chain topology: A <-> B <-> C <-> D (A has NO direct link to C or D!).
  const handshakes = Promise.all([
    waitFor(A, "peer:handshake"),
    waitFor(D, "peer:handshake"),
  ]);
  bus.link(epA.epId, epB.epId);
  bus.link(epB.epId, epC.epId);
  bus.link(epC.epId, epD.epId);
  await handshakes;

  const relayedByB = [];
  const relayedByC = [];
  B.on("message:relayed", (ev) => relayedByB.push(ev.envelope));
  C.on("message:relayed", (ev) => relayedByC.push(ev.envelope));

  const daveGotP = waitFor(D, "message:received");
  const aliceReceiptP = waitFor(A, "receipt:received", (r) => r.state === "delivered");

  const daveId = await D.core.deviceId();
  const env = await A.sendMessage(daveId, "Meet at river stage at 4pm");
  const [daveGot] = await Promise.all([daveGotP, aliceReceiptP]);

  // Dave decrypted the sealed message after 2 relay hops (B and C).
  assert.equal(daveGot.envelope.body, "Meet at river stage at 4pm");
  assert.equal(daveGot.envelope.ttl, 5, "TTL spent across relays B and C (7 -> 6 -> 5)");
  assert.deepEqual(daveGot.envelope.hops.map((h) => h.by), [await B.core.deviceId(), await C.core.deviceId()]);

  // Relays B and C only ever saw sealed ciphertext, never plaintext!
  assert.ok(relayedByB.length >= 1 && !relayedByB[0].body.includes("river stage"), "Relay B never sees plaintext");
  assert.ok(relayedByC.length >= 1 && !relayedByC[0].body.includes("river stage"), "Relay C never sees plaintext");
  assert.equal((await B.core.inbox()).length, 0, "Relay B inbox stays clean");
  assert.equal((await C.core.inbox()).length, 0, "Relay C inbox stays clean");

  // Dave's signed delivery receipt hopped back D -> C -> B -> A and settled Alice's message!
  assert.equal((await A.core.track(env.id)).state, "delivered", "delivery receipt hopped all the way home to Alice");
  assert.equal((await A.core.history())[0].state, "delivered");

  await Promise.all([A.destroy(), B.destroy(), C.destroy(), D.destroy()]);
});

test("store-carry-forward courier mobility: offline destination receives when courier walks over, receipt rides back", async () => {
  const bus = SDK.createMemoryBus();
  const epShop = bus.createEndpoint("Shop");
  const epRider = bus.createEndpoint("Rider");
  const epCust = bus.createEndpoint("Customer");

  const shop = SDK.createMeshNode({ storage: mem(), transports: [epShop.transport], displayName: "Shop", relayJitterMs: 0 });
  const rider = SDK.createMeshNode({ storage: mem(), transports: [epRider.transport], displayName: "Rider", relayJitterMs: 0 });
  const cust = SDK.createMeshNode({ storage: mem(), transports: [epCust.transport], displayName: "Customer", relayJitterMs: 0 });

  await shop.importPeer(await cust.exportCard("Customer"), "Customer");
  await cust.importPeer(await shop.exportCard("Shop"), "Shop");

  // Step 1: Shop sends while Customer is completely offline; Rider is near Shop.
  const h1 = Promise.all([waitFor(shop, "peer:handshake"), waitFor(rider, "peer:handshake")]);
  bus.link(epShop.epId, epRider.epId);
  await h1;

  const riderPickedUp = waitFor(rider, "message:relayed");
  const env = await shop.sendPromise(await cust.core.deviceId(), { sats: 2500, memo: "2kg unga" });
  await riderPickedUp;
  assert.equal((await shop.core.track(env.id)).state, "held", "still held while customer is offline");
  assert.equal((await rider.core.outbox()).length, 1, "rider picked up sealed copy to carry");

  // Step 2: Rider leaves Shop and walks into Bluetooth range of Customer.
  bus.unlink(epShop.epId, epRider.epId);
  const custReceived = waitFor(cust, "message:received");
  const riderGotReceipt = waitFor(rider, "message:relayed", (ev) => ev.envelope.kind === "receipt");
  bus.link(epRider.epId, epCust.epId);
  await Promise.all([custReceived, riderGotReceipt]);

  const custMsgs = await cust.core.inbox();
  assert.equal(custMsgs.length, 1, "customer received promise when rider arrived");
  const parsed = cust.core.parsePromise(custMsgs[0]);
  assert.equal(parsed.sats, 2500);
  assert.equal(parsed.memo, "2kg unga");

  // Step 3: Rider walks back to Shop carrying Customer's signed delivery receipt.
  bus.unlink(epRider.epId, epCust.epId);
  const shopSettled = waitFor(shop, "receipt:received", (r) => r.forId === env.id && r.state === "delivered");
  bus.link(epRider.epId, epShop.epId);
  await shopSettled;

  assert.equal((await shop.core.track(env.id)).state, "delivered", "receipt settled shop's held copy when rider returned");

  await Promise.all([shop.destroy(), rider.destroy(), cust.destroy()]);
});

test("forged HELLO identity card over Bluetooth is rejected and never paired", async () => {
  const bus = SDK.createMemoryBus();
  const epGood = bus.createEndpoint("Good");
  const epEvil = bus.createEndpoint("Evil");
  const good = SDK.createMeshNode({ storage: mem(), transports: [epGood.transport], displayName: "Good", relayJitterMs: 0 });
  const victim = BC.create({ storage: mem() });

  const errors = [];
  good.on("error", (e) => errors.push(String(e?.message || e)));

  bus.link(epGood.epId, epEvil.epId);
  for (let i = 0; i < 200 && epEvil.transport.links().length === 0; i++) await settle(5);

  // Forge a card by altering the claimed name after signing.
  const realCard = await victim.identityCard("Real Name");
  const forged = { ...realCard, name: "Impostor" };
  const linkId = epEvil.transport.links()[0].linkId;
  for (const frame of SDK.Wire.encodeFrames(SDK.PACKET_TYPES.HELLO, JSON.stringify({ card: forged, summary: {}, heldFor: [] }))) {
    await epEvil.transport.send(linkId, frame);
  }
  for (let i = 0; i < 200 && !errors.some((e) => /invalid identity card/i.test(e)); i++) await settle(10);

  assert.equal(Object.keys(await good.core.peers()).length, 0, "forged peer never added to peers");
  assert.ok(errors.some((e) => /invalid identity card/i.test(e)), "forged card rejection reported");
  await good.destroy();
});

test("adaptive MTU fallback automatically steps down from 180 to 20 bytes on strict BLE 4.0 peripherals", async () => {
  // Simulate two peers connected over a strict BLE 4.0 link (max 20-byte GATT writes).
  const listenersA = { chunk: new Set(), link: new Set(), disc: new Set() };
  const listenersB = { chunk: new Set(), link: new Set(), disc: new Set() };
  const makeStrictTransport = (mine, other) => ({
    id: "ble",
    isSupported: () => true,
    async send(linkId, bytes) {
      if (bytes.length > 20) {
        const err = new Error("GATT Error: Invalid attribute value length");
        err.name = "InvalidModificationError";
        throw err;
      }
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      queueMicrotask(() => { for (const fn of other.chunk) fn(linkId, copy); });
    },
    links: () => [{ linkId: "strict-1", name: "BLE4-Node", transport: "ble" }],
    onChunk: (fn) => { mine.chunk.add(fn); return () => mine.chunk.delete(fn); },
    onLink: (fn) => { mine.link.add(fn); return () => mine.link.delete(fn); },
    onDisconnect: (fn) => { mine.disc.add(fn); return () => mine.disc.delete(fn); },
  });

  const tA = makeStrictTransport(listenersA, listenersB);
  const tB = makeStrictTransport(listenersB, listenersA);
  // Start both nodes at default 180-byte MTU (far above the 20-byte BLE 4.0 limit!).
  const nodeA = SDK.createMeshNode({ storage: mem(), transports: [tA], displayName: "Phone-A", mtu: 180, relayJitterMs: 0 });
  const nodeB = SDK.createMeshNode({ storage: mem(), transports: [tB], displayName: "Phone-B", mtu: 180, relayJitterMs: 0 });

  const mtuEvents = [];
  nodeA.on("link:mtu", (e) => mtuEvents.push(e.mtu));
  const hsA = waitFor(nodeA, "peer:handshake");
  const hsB = waitFor(nodeB, "peer:handshake");
  const handshakes = Promise.all([hsA, hsB]);
  let gotMsg = null;
  let gotReceipt = null;
  try {
    for (const fn of listenersA.link) fn({ linkId: "strict-1", name: "BLE4-Node", transport: "ble" });
    for (const fn of listenersB.link) fn({ linkId: "strict-1", name: "BLE4-Node", transport: "ble" });
    await handshakes;

    assert.ok(mtuEvents.includes(20), "link stepped down automatically to 20-byte BLE 4.0 MTU");
    gotMsg = waitFor(nodeB, "message:received");
    gotReceipt = waitFor(nodeA, "receipt:received", (r) => r.state === "delivered");
    const env = await nodeA.sendMessage(await nodeB.core.deviceId(), "Works even on 20-byte BLE 4.0 MTU!");
    const [msg] = await Promise.all([gotMsg, gotReceipt]);
    assert.equal(msg.envelope.body, "Works even on 20-byte BLE 4.0 MTU!");
    assert.equal((await nodeA.core.track(env.id)).state, "delivered");

    await Promise.all([nodeA.destroy(), nodeB.destroy()]);
  } finally {
    hsA.cancel();
    hsB.cancel();
    if (gotMsg) gotMsg.cancel();
    if (gotReceipt) gotReceipt.cancel();
  }
});

test("multi-phone ESP32 BLE relay hub: late-joining phones discover earlier phones via HELLO reply and chat end-to-end sealed", async () => {
  // Simulate docs/bluechat-esp32-relay.ino: a dumb BLE peripheral hub that
  // forwards raw 0xBC frames to every OTHER connected phone (split horizon).
  const hubClients = new Map();
  const makeHubTransport = (clientName) => {
    const chunkListeners = new Set();
    const linkListeners = new Set();
    const discListeners = new Set();
    let connected = false;
    let sentCount = 0;
    const entry = {
      name: clientName,
      sentCount: () => sentCount,
      emitChunk: (bytes) => { for (const fn of chunkListeners) fn("esp32-hub", bytes); },
    };
    const transport = {
      id: "ble",
      isSupported: () => true,
      async send(_linkId, bytes) {
        if (!connected) throw new Error("not connected");
        sentCount += 1;
        // Hub validates magic+version only, forwards blind to all OTHER connected phones.
        if (bytes.length < 12 || bytes[0] !== 0xbc || bytes[1] !== 0x01) return;
        for (const [k, peer] of hubClients) {
          if (k === clientName) continue;
          const copy = new Uint8Array(bytes.length);
          copy.set(bytes);
          queueMicrotask(() => peer.emitChunk(copy));
        }
      },
      links: () => (connected ? [{ linkId: "esp32-hub", name: "BlueChat-Relay", transport: "ble" }] : []),
      onChunk: (fn) => { chunkListeners.add(fn); return () => chunkListeners.delete(fn); },
      onLink: (fn) => { linkListeners.add(fn); return () => linkListeners.delete(fn); },
      onDisconnect: (fn) => { discListeners.add(fn); return () => discListeners.delete(fn); },
    };
    return {
      transport,
      entry,
      connect() {
        connected = true;
        hubClients.set(clientName, entry);
        for (const fn of linkListeners) fn({ linkId: "esp32-hub", name: "BlueChat-Relay", transport: "ble" });
      },
    };
  };

  const hB = makeHubTransport("Phone-B");
  const hA = makeHubTransport("Phone-A");
  const hC = makeHubTransport("Phone-C");

  const phoneB = SDK.createMeshNode({ storage: mem(), transports: [hB.transport], displayName: "Phone-B", relayJitterMs: 0 });
  const phoneA = SDK.createMeshNode({ storage: mem(), transports: [hA.transport], displayName: "Phone-A", relayJitterMs: 0 });
  const phoneC = SDK.createMeshNode({ storage: mem(), transports: [hC.transport], displayName: "Phone-C", relayJitterMs: 0 });

  // Phone B joins the ESP32 hub first (alone; its initial HELLO goes to nobody).
  hB.connect();
  for (let i = 0; i < 200 && hB.entry.sentCount() === 0; i++) await settle(5);

  // Later, Phone A and Phone C join the same ESP32 hub.
  const bId = await phoneB.core.deviceId();
  const cId = await phoneC.core.deviceId();
  const aSawB = waitFor(phoneA, "peer:handshake", (p) => p.deviceId === bId);
  const aSawC = waitFor(phoneA, "peer:handshake", (p) => p.deviceId === cId);
  hA.connect();
  await aSawB; // Phone B replied with its signed card!
  hC.connect();
  await aSawC; // Phone A now tracks BOTH Phone B and Phone C on the same hub link!

  assert.equal(phoneA.stats().verifiedPeers, 2, "Phone A discovered both B and C on one ESP32 hub link");

  // Phone A sends sealed messages to BOTH Phone B and Phone C through the hub.
  const bGot = waitFor(phoneB, "message:received");
  const cGot = waitFor(phoneC, "message:received");
  const aRecB = waitFor(phoneA, "receipt:received", (r) => r.state === "delivered");
  const envB = await phoneA.sendMessage(bId, "Secret for B");
  const envC = await phoneA.sendMessage(cId, "Secret for C");
  const [msgB, msgC] = await Promise.all([bGot, cGot, aRecB]);

  assert.equal(msgB.envelope.body, "Secret for B");
  assert.equal(msgC.envelope.body, "Secret for C");
  assert.equal((await phoneB.core.inbox()).length, 1, "Phone B only opens its own message");
  assert.equal((await phoneC.core.inbox()).length, 1, "Phone C only opens its own message");
  assert.equal((await phoneA.core.track(envB.id)).state, "delivered");
  await waitFor(phoneA, "receipt:received", (r) => r.forId === envC.id && r.state === "delivered").catch(() => {});
  assert.equal((await phoneA.core.track(envC.id)).state, "delivered");

  await Promise.all([phoneA.destroy(), phoneB.destroy(), phoneC.destroy()]);
});

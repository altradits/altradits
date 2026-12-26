# BlueChat Bluetooth Mesh SDK and BLE GATT Protocol

BlueChat ships a standalone, zero-dependency JavaScript SDK at `bluechat/sdk.js`
built on the Ed25519 + X25519 sealed-envelope core (`assets/bluechat-core.js`).

## 1. BLE GATT Service Profile

Any BLE peripheral (ESP32 till node, nRF52 relay, Raspberry Pi bridge, or
native Android/iOS companion) advertising either of the following GATT
services connects directly to the BlueChat installable web app over Web
Bluetooth:

### Primary BlueChat Mesh Service

| Role | UUID | Properties |
|---|---|---|
| Service | `bc000001-54a7-4b10-9c2a-a172ad175001` | Primary |
| TX (Peripheral -> Central) | `bc000002-54a7-4b10-9c2a-a172ad175001` | Notify |
| RX (Central -> Peripheral) | `bc000003-54a7-4b10-9c2a-a172ad175001` | Write, Write Without Response |

### Nordic UART Service (NUS) Fallback

| Role | UUID | Properties |
|---|---|---|
| Service | `6e400001-b5a3-f393-e0a9-e50e24dcca9e` | Primary |
| RX (Central -> Peripheral) | `6e400002-b5a3-f393-e0a9-e50e24dcca9e` | Write, Write Without Response |
| TX (Peripheral -> Central) | `6e400003-b5a3-f393-e0a9-e50e24dcca9e` | Notify |

## 2. Binary MTU Wire Framing

Every GATT notification or write carries one binary frame with a 12-byte
big-endian header:

| Offset | Size | Field | Value |
|---|---|---|---|
| 0 | 1 | `magic` | `0xBC` |
| 1 | 1 | `version` | `0x01` |
| 2 | 1 | `type` | `1` HELLO, `2` ENVELOPE, `3` ACK, `4` PING |
| 3 | 1 | `flags` | `0x00` |
| 4 | 4 | `msgId` | Random uint32 grouping all chunks of one packet |
| 8 | 2 | `seq` | 0-based chunk index |
| 10 | 2 | `total` | Total chunks (`>= 1`) |
| 12 | N | `payload` | Raw UTF-8 chunk bytes (`<= mtu - 12`, default MTU 180, min 20) |

Reassembly is bounded (128 active assemblies, 32 KiB max packet, 30s expiry),
handles out-of-order frames, and ignores duplicate sequence numbers.

## 3. Mesh Handshake and Multi-Hop Sync

1. On GATT connect, both peers send `HELLO` (`type=1`) carrying their signed
   `identityCard` (Ed25519 identity + X25519 sealing key), encounter recency
   summary (no local contact names), and held destination device IDs.
2. Each side verifies the peer's card signature before recording the encounter
   and sealing key. Forged cards are rejected.
3. Outbox sync runs immediately:
   - Direct match (`env.to === peer.deviceId`): transmits compact `BC1.`
     envelope (`type=2`), waits for authenticated `ACK` (`type=3`) or signed
     delivery receipt before retiring the held copy.
   - Carrier spray-and-wait (`from === self`, `copies > 1`): selects best
     connected carriers via `BlueChat.pickCarriers`, hands off 1-copy
     envelopes while keeping the last copy for direct delivery.
   - Controlled multi-hop relay (`from !== self`, `ttl > 0`): verifies
     Ed25519 signature, decrements TTL, appends hop record, suppresses
     duplicates, excludes the incoming link (split horizon), and relays to
     other connected BLE peers after short random jitter.
4. When a destination opens an envelope, `bluechat-core.js` queues a signed
   delivery receipt addressed to the original sender, which hops home over the
   same mesh links.

## 4. Browser Reality and Ready-to-Flash ESP32 Relay

Web Bluetooth is Central-only and available in Chromium browsers (Android
Chrome, macOS/Windows/Linux Chrome and Edge). Browsers cannot advertise as BLE
peripherals. BlueChat therefore connects to nearby BLE peripherals (ESP32 till
nodes, Raspberry Pi bridges, or native companions) and bridges between multiple
simultaneously connected peers. Where Web Bluetooth is unavailable (for example
iOS Safari or Firefox), the exact same sealed envelopes move offline by QR code
and camera scan.

- **Adaptive MTU fallback**: the SDK automatically steps down packet MTU per
  link (`180 -> 64 -> 20` bytes) if a BLE 4.0/4.2 peripheral rejects larger
  GATT writes.
- **Multi-phone BLE relay hub**: when multiple phones connect to one ESP32
  relay peripheral, each newly connected phone sends `HELLO`, and connected
  phones reply once (`reply: true`) so all phones automatically exchange
  verified X25519 sealing keys and chat end-to-end encrypted through the hub.
- **ESP32 reference firmware**: flash `docs/bluechat-esp32-relay.ino`
  (NimBLE-Arduino) onto an ESP32/ESP32-S3/ESP32-C3 to bring up an instant
  multi-phone BlueChat BLE mesh relay.

## 5. Online Relay Transport (installed web apps)

Two installed web apps cannot pair over Bluetooth: Web Bluetooth is
central-only, so a browser (installed PWA on a phone, Chrome on a
laptop) can scan for peripherals but can never advertise itself as
one. Neither app will ever appear in the other's device picker.

`createRelayTransport` in `bluechat/sdk.js` closes that gap through
the server endpoints in `api/bluechat.js` (`POST /api/bluechat/presence`,
`POST /api/bluechat/frame`, `GET /api/bluechat/frames`): each open app
registers its public device id, discovers peers registered in the last
45 seconds, and exchanges the same binary mesh frames (signed HELLO
cards, sealed envelopes, ACKs) through per-peer in-memory mailboxes
that expire within minutes. The server carries ciphertext and public
identity cards only; envelope bodies stay sealed end to end, verified
by the same card-signature handshake as BLE. Apps enable it with
`createMeshNode({ relay: true })`; the BlueChat web app does so by
default. Bluetooth remains the transport for peripherals (ESP32 till
nodes, native companions) and works alongside the relay.

Groups and invites (app layer): the BlueChat web app keeps groups in
local storage (`bc:groups:v1`: name, member device ids, messages). A
group message is a JSON wrap `{bcg:1, g, gn, t}` sealed individually to
each member with the normal 1:1 envelope sender, so group traffic gets
the same authenticity and per-hop receipts as direct messages; the\ninviting wrap `{bcg:1, g, gn, inv:true}` creates the group on the\ninvitee's device. Friend invites travel as the existing pairing card\ninside a `#invite=` link the app copies for sharing; opening one\nimports the card through the normal sealed-card path. One-click\nConnect in the app reconnects known peripherals, falls back to a\nsingle accept-all scan, syncs the outbox, and lands on Chats.

## 6. Quick SDK Usage

```js
const mesh = window.BlueChatSDK.createMeshNode({
  storage: myStorageAdapter,
  displayName: "Shop Till",
});
mesh.on("peer:handshake", (peer) => console.log("Connected:", peer.name));
mesh.on("message:received", ({ envelope }) => console.log("New message:", envelope.body));
mesh.on("receipt:received", ({ forId, state }) => console.log("Status:", forId, state));

// Pair with a nearby BlueChat BLE node/device:
await mesh.connectBluetooth();

// Send a sealed message (transmits immediately over BLE, or holds in outbox):
await mesh.sendMessage(peerDeviceId, "Order #42 is ready");
```

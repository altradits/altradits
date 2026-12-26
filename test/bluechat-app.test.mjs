// BlueChat installable PWA (bluechat/index.html + bluechat/app.js + bluechat/sdk.js):
// standalone mobile-first chat app (not a marketing web page) wired to the
// real Web Bluetooth GATT mesh SDK and sealed-envelope core.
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
vm.runInThisContext(read("bluechat/app.js"));
const BC = window.BlueChat;
const App = window.BlueChatApp;

const mem = () => {
  const m = new Map();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
};
const phone = () => BC.create({ storage: mem() });

test("BlueChat is an installable standalone app, not a marketing web page", () => {
  const html = read("bluechat/index.html");
  const man = JSON.parse(read("bluechat/manifest.webmanifest"));
  const sw = read("bluechat/sw.js");
  assert.equal(man.display, "standalone", "manifest installs as standalone app");
  assert.equal(man.start_url, "/bluechat/", "manifest start_url is inside SW scope");
  assert.equal(man.scope, "/bluechat/", "manifest scope is /bluechat/");
  assert.match(html, /rel="manifest" href="\/bluechat\/manifest\.webmanifest"/, "app links its manifest");
  assert.match(html, /src="\/assets\/bluechat-core\.js"/, "app loads sealed-envelope core");
  assert.match(html, /src="\/bluechat\/sdk\.js"/, "app loads Bluetooth mesh SDK");
  assert.match(html, /src="\/bluechat\/app\.js"/, "app loads PWA controller");
  assert.match(html, /src="\/ktown\/qrcode-generator-1\.4\.4\.js"/, "app loads QR vendor for offline pairing");
  assert.doesNotMatch(html, /<footer class="sitefoot"/, "no site marketing footer in the app");
  assert.doesNotMatch(html, /How BlueChat works/, "no marketing article copy in the app");
  assert.doesNotMatch(html, /class="topnav"/, "no website navigation bar in the app");
  assert.match(sw, /"\/bluechat\/sdk\.js"/, "service worker precaches the mesh SDK for offline boot");
  assert.match(sw, /"\/bluechat\/app\.js"/, "service worker precaches the app controller");
  assert.match(sw, /"\/assets\/bluechat-core\.js"/, "service worker precaches the crypto core");
});

test("every DOM id referenced by bluechat/app.js exists in bluechat/index.html", () => {
  const html = read("bluechat/index.html");
  const app = read("bluechat/app.js");
  const ids = [...app.matchAll(/\$\("([A-Za-z0-9_-]+)"\)/g)].map((m) => m[1]);
  assert.ok(ids.length >= 30, "app binds its UI controls");
  for (const id of ids) {
    assert.ok(html.includes(`id="${id}"`), `bluechat/index.html carries #${id}`);
  }
});

test("two phones run the app helpers journey: signed card add, send code, receive, delivery note home", async () => {
  const a = phone(), b = phone();
  const bid = await b.deviceId();
  const card = await b.identityCard("Rider");
  const added = await App.parsePeerInput(JSON.stringify(card));
  assert.equal(added.deviceId, bid);
  assert.equal(added.name, "Rider");
  assert.equal(added.pub, (await b.identity()).boxPubHex, "card carries X25519 sealing key");
  await assert.rejects(() => App.parsePeerInput(JSON.stringify({ ...card, name: "Not Rider" })), /did not pass its seal/);
  await a.noteEncounter(added.deviceId, { pub: added.pub });
  await b.noteEncounter(await a.deviceId(), { pub: (await a.identity()).boxPubHex });
  assert.equal((await App.parsePeerInput(bid.toUpperCase())).deviceId, bid);
  await assert.rejects(() => App.parsePeerInput("not a phone"), /Paste a phone ID/);
  const env = await a.send(bid, "chat", "Your order is ready");
  const code = BC.compactEncode(env);
  const got = await b.receive(App.decodeAnyEnvelope(code));
  assert.equal(got.action, "delivered");
  assert.equal((await b.inbox())[0].body, "Your order is ready");
  const [receipt] = (await b.outbox()).filter((e) => e.kind === "receipt");
  assert.ok(receipt, "receiver queued a delivery note");
  const back = await a.receive(App.decodeAnyEnvelope(BC.compactEncode(receipt)));
  assert.equal(back.action, "receipt");
  assert.equal(back.state, "delivered");
  assert.equal((await a.track(env.id)).state, "delivered");
  assert.deepEqual(await a.heldFor(), []);
});

test("app wiring drives Bluetooth mesh SDK, offline worker, install prompt, and safe text rendering", () => {
  const src = read("bluechat/app.js");
  assert.match(src, /SDK\(\)\.createMeshNode\(/, "boots via BlueChatSDK.createMeshNode");
  assert.match(src, /mesh\.connectBluetooth\(/, "wires real Bluetooth connect action");
  assert.match(src, /mesh\.reconnectBluetooth\(/, "wires reconnect for known BLE peripherals");
  assert.match(src, /mesh\.flushOutbox\(/, "wires manual mesh sync");
  assert.match(src, /mesh\.sendMessage\(selected/, "sends messages through mesh SDK");
  assert.match(src, /mesh\.sendPromise\(selected/, "sends payment promises through mesh SDK");
  assert.match(src, /beforeinstallprompt/, "handles PWA install prompt");
  assert.match(src, /navigator\.serviceWorker\.register\("\/bluechat\/sw\.js"/, "registers offline service worker");
  const adapterAt = src.indexOf("localStorageAdapter");
  assert.doesNotMatch(src.slice(adapterAt, src.indexOf("if (typeof document", adapterAt)), /catch/, "storage failures are never swallowed");
  assert.doesNotMatch(src, /\.innerHTML\s*=/, "message bodies render as text, never HTML");
});

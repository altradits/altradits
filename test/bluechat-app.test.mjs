// BlueChat app screen (assets/bluechat-app.js on bluechat.html): the tool
// a visitor actually uses. Two phones run the whole journey through the
// app's own helpers: add by signed card, send, carry the compact code,
// receive, and the delivery note settles the sender's held copy.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

globalThis.window = globalThis;
const read = (p) => fs.readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
vm.runInThisContext(read("assets/bluechat-core.js"));
vm.runInThisContext(read("assets/bluechat-app.js"));
const BC = window.BlueChat;
const App = window.BlueChatApp;

const mem = () => {
  const m = new Map();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
};
const phone = () => BC.create({ storage: mem() });

test("page opens the tool: app first, core and app scripts loaded, honest transport", () => {
  const page = read("bluechat.html");
  assert.match(page, /<section id="bc-app"/, "BlueChat app section is on the page");
  assert.ok(page.indexOf('id="bc-app"') < page.indexOf('id="how-h"'), "tool comes before the story");
  assert.ok(page.indexOf('id="bc-app"') < page.indexOf('<header class="hero"'), "chat opens before any story on the page");
  assert.doesNotMatch(page, /Your message travels as a sealed code/, "no explanation inside the chat itself");
  assert.match(page, /src="\/assets\/bluechat-core\.js"/, "page loads the sealed-envelope core");
  assert.match(page, /src="\/assets\/bluechat-app\.js\?v=2"/, "page loads the app wiring");
  assert.match(page, /src="\/ktown\/qrcode-generator-1\.4\.4\.js"/, "page loads the QR vendor for card and code QRs");
  assert.match(page, /href="#bc-app"/, "hero button lands on the tool");
  assert.match(page, /The app above works now/, "status says the app works today");
  assert.doesNotMatch(page, /Phones in the shop connect over Bluetooth\./, "no present-tense Bluetooth claim");
  for (const id of ["bcMyShort", "bcCopyId", "bcName", "bcCardBtn", "bcMyCard", "bcPeerInput", "bcAddBtn", "bcPeers", "bcText", "bcSendBtn", "bcOutbox", "bcIncoming", "bcReceiveBtn", "bcInbox", "bcKind", "bcPromiseAmt", "bcPromiseMemo", "bcPromiseBtn", "bcFrames", "bcFramesBtn", "bcScanCard", "bcScanCode", "bcScanBox"]) {
    assert.ok(page.includes(`id="${id}"`), `page carries #${id}`);
  }
});

test("two phones run the app journey: card add, send code, receive, delivery note home", async () => {
  const a = phone(), b = phone();
  const bid = await b.deviceId();
  // Add by signed card: the claim must verify before the id is accepted.
  const card = await b.identityCard("Rider");
  const added = await App.parsePeerInput(JSON.stringify(card));
  assert.equal(added.deviceId, bid);
  assert.equal(added.name, "Rider");
  assert.equal(added.pub, (await b.identity()).boxPubHex, "the card carries the sealing key for sealed sends");
  await assert.rejects(() => App.parsePeerInput(JSON.stringify({ ...card, name: "Not Rider" })), /did not pass its seal/);
  await a.noteEncounter(added.deviceId);
  await b.noteEncounter(await a.deviceId());
  // Bare ids parse too, junk does not.
  assert.equal((await App.parsePeerInput(bid.toUpperCase())).deviceId, bid);
  await assert.rejects(() => App.parsePeerInput("not a phone"), /Paste a phone ID/);
  // Send, carry the compact code, receive on the other phone.
  const env = await a.send(bid, "chat", "Your order is ready");
  const code = BC.compactEncode(env);
  const got = await b.receive(App.decodeAnyEnvelope(code));
  assert.equal(got.action, "delivered");
  assert.equal((await b.inbox())[0].body, "Your order is ready");
  // The delivery note rides home the same way and settles the held copy.
  const [receipt] = (await b.outbox()).filter((e) => e.kind === "receipt");
  assert.ok(receipt, "receiver queued a delivery note");
  const back = await a.receive(App.decodeAnyEnvelope(BC.compactEncode(receipt)));
  assert.equal(back.action, "receipt");
  assert.equal(back.state, "delivered");
  assert.equal((await a.track(env.id)).state, "delivered");
  assert.deepEqual(await a.heldFor(), []);
});

test("app wiring sends and receives through the core and never builds HTML from message text", () => {
  const src = read("assets/bluechat-app.js");
  assert.match(src, /bc\.send\(selected, els\.kind\.value/, "send carries the composer's chosen kind");
  assert.match(src, /Pair by card first so this message stays sealed/, "unsealed sends are refused until card pairing");
  assert.match(src, /bc\.sendPromise\(selected/, "promises send from the composer");
  assert.match(src, /bc\.handOff\(env\.id, giveSel\.value\)/, "held copies hand off from the tracker");
  assert.match(src, /fragmentText\(code\.value\)/, "long codes copy as frames");
  assert.match(src, /createAssembler\(\)/, "frames reassemble on receive");
  assert.match(src, /BarcodeDetector/, "camera scan is offered where supported");
  assert.match(src, /bc\.history\(\)/, "threads read the sender history log");
  const adapterAt = src.indexOf("localStorageAdapter");
  assert.doesNotMatch(src.slice(adapterAt, src.indexOf("if (typeof document", adapterAt)), /catch/, "storage failures are never swallowed by the adapter");
  assert.match(src, /bc\.receive\(env\)/, "receive goes through the core");
  assert.match(src, /compactEncode\(env\)/, "held copies offer the compact code");
  assert.match(src, /parsePeerInput\(els\.peerInput\.value\)/, "add-a-phone verifies cards first");
  assert.doesNotMatch(src, /\.innerHTML\s*=/, "message bodies render as text, never HTML");
});

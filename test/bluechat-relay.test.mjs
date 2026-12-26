// BlueChat online relay tests:
// - api/bluechat.js presence + frame mailboxes (ephemeral, capped, drained once)
// - base64 frames survive verbatim (no clean() corruption on a leading +)
// - two mesh nodes (phone app + laptop web app) discover each other through
//   the relay alone and deliver a sealed message with its receipt, no BLE
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bc-relay-"));
globalThis.window = globalThis;
const read = (p) => fs.readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
vm.runInThisContext(read("assets/bluechat-core.js"));
vm.runInThisContext(read("bluechat/sdk.js"));
const api = await import(`${path.join(import.meta.dirname, "..", "api/bluechat.js")}`);

const SDK = window.BlueChatSDK;
const mem = () => {
  const m = new Map();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
};
const waitFor = (node, event, pred = () => true, timeoutMs = 8000) => {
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
  p.cancel = () => { if (timer) clearTimeout(timer); off(); };
  return p;
};
const fakeFetch = async (url, init = {}) => {
  const u = new URL(url, "https://relay.test");
  const req = new Request(u.toString(), { method: init.method || "GET", body: init.body, headers: init.headers });
  if ((init.method || "GET") === "POST") return api.POST(req);
  if ((init.method || "GET") === "DELETE") return api.DELETE(req);
  return api.GET(req);
};
const post = (pathName, body) => api.POST(new Request(`https://relay.test/api/bluechat/${pathName}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const getFrames = (id) => api.GET(new Request(`https://relay.test/api/bluechat/frames?id=${id}`));

test("relay endpoints: presence discovery, one-time frame drain, validation, frame verbatim", async () => {
  const a = "a".repeat(32), b = "b".repeat(32);
  let r = await (await post("presence", { id: a })).json();
  assert.deepEqual(r.peers, [], "first app registers alone");
  r = await (await post("presence", { id: b })).json();
  assert.deepEqual(r.peers, [a], "second app discovers the first");

  const bad = await post("presence", { id: "x" });
  assert.equal(bad.status, 400, "short ids are refused");

  const frame = "+leading-plus-frame==";
  const q = await post("frame", { from: a, to: b, frame });
  assert.equal(q.status, 200);
  const drained = await (await getFrames(b)).json();
  assert.equal(drained.frames.length, 1);
  assert.equal(drained.frames[0].frame, frame, "base64 frame survives verbatim, leading + intact");
  assert.equal(drained.frames[0].from, a);
  const again = await (await getFrames(b)).json();
  assert.equal(again.frames.length, 0, "mailbox drains once");

  const big = await post("frame", { from: a, to: b, frame: "x".repeat(65_537) });
  assert.equal(big.status, 413, "oversized frames are refused");
});

test("two mesh nodes find each other through the relay and deliver sealed mail", async () => {
  const phone = SDK.createMeshNode({ storage: mem(), displayName: "Phone", relay: true, relayFetch: fakeFetch, relayPollMs: 20, relayPresenceMs: 50 });
  const laptop = SDK.createMeshNode({ storage: mem(), displayName: "Laptop", relay: true, relayFetch: fakeFetch, relayPollMs: 20, relayPresenceMs: 50 });
  const waits = [];
  try {
    assert.equal(phone.isRelaySupported(), true);
    const phoneId = await phone.core.deviceId();
    const laptopId = await laptop.core.deviceId();
    const hsPhone = waitFor(phone, "peer:handshake", (e) => e.deviceId === laptopId); waits.push(hsPhone);
    const hsLaptop = waitFor(laptop, "peer:handshake", (e) => e.deviceId === phoneId); waits.push(hsLaptop);
    await Promise.all([hsPhone, hsLaptop]);

    const got = waitFor(laptop, "message:received", (e) => e.envelope.body === "hello from the phone app"); waits.push(got);
    const receipt = waitFor(phone, "receipt:received", (e) => e.state === "delivered"); waits.push(receipt);
    await phone.sendMessage(laptopId, "hello from the phone app");
    const msg = await got;
    assert.equal(msg.envelope.body, "hello from the phone app");
    assert.equal(msg.envelope.from, phoneId);
    await receipt;
  } finally {
    for (const w of waits) w.cancel();
    await phone.destroy().catch(() => {});
    await laptop.destroy().catch(() => {});
  }
});

test("relay stays off unless opted in", async () => {
  const plain = SDK.createMeshNode({ storage: mem(), displayName: "Plain" });
  try {
    assert.equal(plain.isRelaySupported(), false);
    assert.equal(plain.relay, null);
  } finally {
    await plain.destroy().catch(() => {});
  }
});

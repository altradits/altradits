// The till hears money land: while a payment is pending it asks every few
// seconds, and a pending payment turning completed dings and buzzes once.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

test("pending watch dings once when a payment lands, never for old completions", async () => {
  const vibrate = [];
  const audio = { started: 0 };
  class FakeAudio {
    constructor() { this.state = "running"; this.currentTime = 0; this.destination = {}; }
    createOscillator() { return { type: "", frequency: { value: 0 }, connect() {}, start() { audio.started++; }, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  }
  const store = new Map();
  const realInterval = globalThis.setInterval;
  globalThis.window = globalThis;
  globalThis.AudioContext = FakeAudio;
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true, vibrate: (p) => vibrate.push(p) }, configurable: true });
  globalThis.document = { visibilityState: "visible", addEventListener() {}, getElementById: () => null, querySelector: () => null };
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  globalThis.setInterval = () => ({ unref() {} });
  try {
    const code = fs.readFileSync(path.join(import.meta.dirname, "..", "assets", "till-core.js"), "utf8");
    vm.runInThisContext(code);
    const at = new Date().toISOString();
    store.set("hist", JSON.stringify([{ id: "p1", status: "pending", at }]));
    store.set("sess", "s");
    let view = [{ id: "p1", status: "pending", at }];
    const watch = window.Till.startPendingWatch({
      historyKey: "hist", sessionKey: "sess", merchantKey: "merch",
      getMerchant: () => ({ verified: true, claimed: true }),
      takeMerchant() {}, renderAll() {}, onEntries() {},
      check: async () => ({ entries: view }),
      onAuthDead() { assert.fail("auth dead must not fire"); },
    });
    // Still pending: silence.
    await watch.checkPending();
    assert.equal(vibrate.length, 0);
    assert.equal(audio.started, 0);
    // Lands: one ding and one buzz.
    view = [{ id: "p1", status: "completed", at }];
    await watch.checkPending();
    assert.equal(vibrate.length, 1);
    assert.equal(audio.started, 1);
    // Asked again: already completed before, no second ding.
    await watch.checkPending();
    assert.equal(vibrate.length, 1);
    assert.equal(audio.started, 1);
  } finally {
    globalThis.setInterval = realInterval;
  }
});

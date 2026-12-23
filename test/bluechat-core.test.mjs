// BlueChat proximity core: sealed envelopes to previously connected
// phones, TTL hops with duplicate suppression, encounter-memory carrier
// choice, spray-and-wait copies. Money never settles here.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(import.meta.dirname, "..", "assets", "bluechat-core.js"), "utf8"));
const BC = window.BlueChat;

const mem = () => {
  const m = new Map();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
};
const phone = () => BC.create({ storage: mem() });
const pair = async (a, b) => {
  await a.noteEncounter(await b.deviceId());
  await b.noteEncounter(await a.deviceId());
};

test("identity is stable from storage and the id fingerprints the public key", async () => {
  const store = mem();
  const one = BC.create({ storage: store });
  const id1 = await one.deviceId();
  const { pubHex } = await one.identity();
  assert.equal(id1, await BC.fingerprint(pubHex));
  const two = BC.create({ storage: store });
  assert.equal(await two.deviceId(), id1);
});

test("send refuses an unknown destination; paired phones exchange directly, once", async () => {
  const a = phone(), b = phone();
  const bid = await b.deviceId();
  await assert.rejects(() => a.send(bid, "chat", "hi"), /connect with that phone first/);
  await pair(a, b);
  const env = await a.send(bid, "chat", "hello b");
  assert.equal(env.ttl, 7);
  assert.equal(env.copies, 4);
  assert.ok(env.sig.length >= 64);
  const got = await b.receive(env);
  assert.equal(got.action, "delivered");
  assert.equal((await b.inbox())[0].body, "hello b");
  // The same envelope again: duplicate, never delivered twice.
  assert.equal((await b.receive(env)).action, "duplicate");
  assert.equal((await b.inbox()).length, 1);
});

test("relays spend TTL and append the trail; a tampered body never verifies", async () => {
  const a = phone(), b = phone(), d = phone();
  await pair(a, b); await pair(a, d); await pair(b, d);
  const env = await a.send(await d.deviceId(), "order", "2kg unga");
  const relayed = await b.receive(env);
  assert.equal(relayed.action, "queued");
  assert.equal(relayed.envelope.ttl, 6);
  assert.deepEqual(relayed.envelope.hops.map((h) => h.by), [await b.deviceId()]);
  const tampered = { ...relayed.envelope, body: "20kg unga" };
  assert.equal((await d.receive(tampered)).action, "invalid");
  assert.equal((await d.inbox()).length, 0);
  // The honest copy still verifies at the destination despite ttl and hops.
  const got = await d.receive(relayed.envelope);
  assert.equal(got.action, "delivered");
  assert.equal(got.envelope.body, "2kg unga");
});

test("a TTL-spent envelope expires at relays but still delivers to its destination", async () => {
  const a = phone(), b = phone(), c = phone(), d = phone();
  await pair(a, b); await pair(a, d);
  const env = await a.send(await d.deviceId(), "chat", "last hop", { ttl: 1 });
  const r1 = await b.receive(env);
  assert.equal(r1.action, "queued");
  assert.equal(r1.envelope.ttl, 0);
  assert.equal((await c.receive(r1.envelope)).action, "expired");
  assert.equal((await d.receive(r1.envelope)).action, "delivered");
});

test("encounter memory counts meetings and advertises recency for carrier choice", async () => {
  const a = phone(), b = phone();
  const bid = await b.deviceId();
  await pair(a, b);
  await a.noteEncounter(bid);
  const peers = await a.peers();
  assert.equal(peers[bid].meets, 2);
  assert.ok(peers[bid].lastSeen);
  assert.equal((await a.encounterSummary())[bid], peers[bid].lastSeen);
});

test("pickCarriers prefers the destination, then whoever met it most recently", async () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const env = { to: "dest", copies: 4 };
  const recent = new Date(now - 3600e3).toISOString();
  const older = new Date(now - 864e5).toISOString();
  const picked = BC.pickCarriers(env, [
    { id: "never-met", lastSeen: new Date(now - 60e3).toISOString() },
    { id: "stale", summary: { dest: older } },
    { id: "fresh", summary: { dest: recent } },
    { id: "dest" },
  ], now);
  // Sender keeps one copy back: at most copies-1 carriers are chosen.
  assert.deepEqual(picked, ["dest", "fresh", "stale"]);
  assert.deepEqual(BC.pickCarriers({ to: "dest", copies: 1 }, [{ id: "dest" }], now), []);
});

test("handOff sprays copies within budget and finishes on direct delivery", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const bid = await b.deviceId();
  const env = await a.send(bid, "chat", "budgeted");
  assert.deepEqual(await a.heldFor(), [bid]);
  const c1 = await a.handOff(env.id, "carrier-1");
  assert.equal(c1.copies, 1);
  assert.equal((await a.outbox())[0].copies, 3);
  await a.handOff(env.id, "carrier-2");
  await a.handOff(env.id, "carrier-3");
  assert.equal((await a.outbox())[0].copies, 1);
  // Last copy is kept for the destination itself.
  assert.equal(await a.handOff(env.id, "carrier-4"), null);
  const done = await a.handOff(env.id, bid);
  assert.equal(done.id, env.id);
  assert.deepEqual(await a.heldFor(), []);
  assert.ok((await a.peers())[bid].delivered);
});

test("contact labels are local-only: each side saves its own name for a connection", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const aid = await a.deviceId(), bid = await b.deviceId();
  await a.setLabel(bid, "Mama mboga");
  await b.setLabel(aid, "Stan");
  assert.equal((await a.peers())[bid].label, "Mama mboga");
  assert.equal((await b.peers())[aid].label, "Stan");
  // Labels never travel: summaries carry recency only, and the other
  // phone's address book is untouched by what we saved.
  assert.ok(!JSON.stringify(await a.encounterSummary()).includes("Mama mboga"));
  assert.equal((await b.peers())[aid].label, "Stan");
  // Clearing a label forgets the name but keeps the connection.
  await a.setLabel(bid, "");
  assert.equal((await a.peers())[bid].label, undefined);
  assert.equal((await a.peers())[bid].meets >= 1, true);
});

test("a signed identity card proves its claim, but the receiver's saved label wins", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const aid = await a.deviceId();
  const card = await a.identityCard("Stan");
  assert.equal(await BC.verifyIdentityCard(card), true);
  assert.equal(await BC.verifyIdentityCard({ ...card, name: "Not Stan" }), false);
  const other = await phone();
  assert.equal(await BC.verifyIdentityCard({ ...card, pubHex: (await other.identity()).pubHex }), false);
  // Receiver decides. Even a valid card claiming "Stan" is saved
  // under whatever label the receiver chooses for this device id.
  await b.setLabel(aid, "My customer");
  assert.equal((await b.peers())[aid].label, "My customer");
});

test("an email-kind envelope reaches a paired phone sealed (external mail is a transport, later)", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const env = await a.send(await b.deviceId(), "email", "Subject: karibu\nYour order is ready.");
  const got = await b.receive(env);
  assert.equal(got.action, "delivered");
  assert.equal(got.envelope.kind, "email");
  assert.match(got.envelope.body, /order is ready/);
});

test("email envelopes are built for long hauls: more hops and copies by default", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const bid = await b.deviceId();
  const mail = await a.send(bid, "email", "For when the network returns.");
  assert.equal(mail.ttl, 14);
  assert.equal(mail.copies, 8);
  const chat = await a.send(bid, "chat", "quick one");
  assert.equal(chat.ttl, 7);
  assert.equal(chat.copies, 4);
  const custom = await a.send(bid, "email", "short leash", { ttl: 3, copies: 2 });
  assert.equal(custom.ttl, 3);
  assert.equal(custom.copies, 2);
});

test("a delivered receipt hops home and the tracker settles the sender's copy", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const env = await a.send(await b.deviceId(), "chat", "track me");
  assert.equal((await b.receive(env)).action, "delivered");
  const [receipt] = (await b.outbox()).filter((e) => e.kind === "receipt");
  assert.ok(receipt, "destination queued a receipt envelope home");
  assert.equal(receipt.to, await a.deviceId());
  const held = await a.track(env.id);
  assert.equal(held.state, "held");
  assert.equal(held.ttlLeft, 7);
  assert.equal(held.copiesLeft, 4);
  const back = await a.receive(receipt);
  assert.equal(back.action, "receipt");
  assert.equal(back.state, "delivered");
  assert.equal(back.forId, env.id);
  assert.deepEqual(await a.heldFor(), []);
  const settled = await a.track(env.id);
  assert.equal(settled.state, "delivered");
  assert.match(settled.suggestion, /Delivered/);
});

test("an expired receipt tells the sender to resend or use the internet", async () => {
  const a = phone(), b = phone(), c = phone(), d = phone();
  await pair(a, b); await pair(a, d);
  const env = await a.send(await d.deviceId(), "chat", "dying hops", { ttl: 1 });
  const relayed = await b.receive(env);
  assert.equal((await c.receive(relayed.envelope)).action, "expired");
  const [receipt] = (await c.outbox()).filter((e) => e.kind === "receipt");
  assert.ok(receipt, "the relay queued an expired receipt home");
  const back = await a.receive(receipt);
  assert.equal(back.state, "expired");
  const t = await a.track(env.id);
  assert.equal(t.state, "expired");
  assert.match(t.suggestion, /connect to the internet/i);
});

test("tracker urges internet when no carrier came close, and on the last copy", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const bid = await b.deviceId();
  const env = await a.send(bid, "chat", "anybody there?");
  const fresh = await a.track(env.id);
  assert.match(fresh.suggestion, /Hopping/);
  const stale = await a.track(env.id, { staleMs: -1 });
  assert.equal(stale.encountersSinceSend, 0);
  assert.match(stale.suggestion, /Connect to the internet/);
  await a.handOff(env.id, "carrier-1");
  await a.handOff(env.id, "carrier-2");
  await a.handOff(env.id, "carrier-3");
  const last = await a.track(env.id);
  assert.equal(last.copiesLeft, 1);
  assert.match(last.suggestion, /last copy/);
  assert.equal((await a.tracked()).length, 1);
});

test("fragmentation reassembles out of order and ignores duplicate frames (Principle 8)", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const env = await a.send(await b.deviceId(), "chat", "x".repeat(1500));
  const wire = JSON.stringify(env);
  const frames = BC.fragmentText(wire, 440);
  assert.ok(frames.length >= 4, "long envelope splits into several frames");
  const asm = BC.createAssembler();
  let out = null;
  for (const frame of [...frames].reverse()) {
    const done = asm.add(frame);
    if (done !== null) out = done;
  }
  assert.equal(out, wire);
  assert.equal(asm.pending(), 0);
  // A duplicate frame after completion starts nothing harmful.
  assert.equal(asm.add(frames[0]), null);
});

test("compact BC1 encoding round-trips smaller than verbose JSON and rejects junk", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const env = await a.send(await b.deviceId(), "order", "2kg unga, 1l milk");
  const compact = BC.compactEncode(env);
  assert.ok(compact.startsWith("BC1."));
  assert.ok(compact.length < JSON.stringify(env).length, "short keys beat verbose JSON");
  const back = BC.compactDecode(compact);
  assert.equal(back.id, env.id);
  assert.equal(back.sig, env.sig);
  assert.equal(back.body, env.body);
  assert.equal(back.ttl, env.ttl);
  assert.throws(() => BC.compactDecode("hello"), /not a compact envelope/);
  assert.throws(() => BC.compactDecode('BC1.{"v":1}'), /incomplete/);
  // The compact form still verifies through the normal receiving step.
  assert.equal((await b.receive(back)).action, "delivered");
});

test("typed payment promises validate shape, amount and expiry (Principle 10)", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const bid = await b.deviceId();
  await assert.rejects(() => a.sendPromise(bid, { sats: 0 }), /whole sats/);
  await assert.rejects(() => a.sendPromise(bid, { sats: 12.5 }), /whole sats/);
  const env = await a.sendPromise(bid, { sats: 1500, kes: 195, invoiceRef: "inv-9", memo: "unga" });
  assert.equal(env.kind, "promise");
  const got = await b.receive(env);
  assert.equal(got.action, "delivered");
  const p = b.parsePromise(got.envelope);
  assert.equal(p.sats, 1500);
  assert.equal(p.kes, 195);
  assert.equal(p.invoiceRef, "inv-9");
  assert.equal(b.parsePromise({ kind: "chat", body: "{}" }), null);
  const stale = await a.sendPromise(bid, { sats: 10, expiresAt: new Date(Date.now() - 1000).toISOString() });
  assert.equal(a.parsePromise(stale), null);
});

test("backoff caps at five minutes; state survives restart; oversized bodies refused (Principles 9, 11)", async () => {
  assert.equal(BC.discoveryBackoffMs(0), 5000);
  assert.equal(BC.discoveryBackoffMs(1), 10000);
  assert.equal(BC.discoveryBackoffMs(3), 40000);
  assert.equal(BC.discoveryBackoffMs(20), 300000);
  assert.equal(BC.discoveryBackoffMs(-2), 5000);
  const store = mem();
  const a1 = BC.create({ storage: store });
  const b = phone();
  await pair(a1, b);
  const env = await a1.send(await b.deviceId(), "chat", "survive restart");
  const bid2 = await b.deviceId();
  await assert.rejects(() => a1.send(bid2, "chat", "y".repeat(17000)), /too large/);
  const a2 = BC.create({ storage: store });
  assert.equal(await a2.deviceId(), await a1.deviceId());
  assert.equal((await a2.outbox()).length, 1);
  assert.equal((await a2.track(env.id)).state, "held");
});

test("sealed bodies hide plaintext from relays and open only at the destination", async () => {
  const a = phone(), b = phone(), c = phone();
  const bid = await b.deviceId();
  await a.noteEncounter(bid, { pub: (await b.identity()).boxPubHex });
  await b.noteEncounter(await a.deviceId(), { pub: (await a.identity()).boxPubHex });
  const env = await a.send(bid, "chat", "secret supper plans");
  assert.ok(!env.body.includes("secret"), "the wire body carries no plaintext");
  assert.match(env.body, /"sealed":1/);
  const relayed = await c.receive(env);
  assert.equal(relayed.action, "queued");
  assert.ok(!relayed.envelope.body.includes("secret"), "relays carry ciphertext only");
  const got = await b.receive(relayed.envelope);
  assert.equal(got.action, "delivered");
  assert.equal((await b.inbox())[0].body, "secret supper plans");
  // A peer met by bare id has no sealing key: the core stays plaintext
  // there (the app refuses that path; transports may still carry it).
  const d = phone();
  await pair(a, d);
  const plain = await a.send(await d.deviceId(), "chat", "open words");
  assert.equal(plain.body, "open words");
});

test("a delivered receipt from anyone but the destination settles nothing", async () => {
  const a = phone(), b = phone(), c = phone();
  await pair(a, b); await pair(a, c);
  const env = await a.send(await b.deviceId(), "chat", "for the rider");
  const forged = await c.send(await a.deviceId(), "receipt", `delivered:${env.id}`);
  const r = await a.receive(forged);
  assert.equal(r.action, "ignored-receipt");
  assert.equal((await a.track(env.id)).state, "held");
  assert.ok((await a.outbox()).some((e) => e.id === env.id), "the held copy survives the forgery");
  const got = await b.receive(env);
  assert.equal(got.action, "delivered");
  const [receipt] = (await b.outbox()).filter((e) => e.kind === "receipt");
  assert.equal((await a.receive(receipt)).action, "receipt");
  assert.equal((await a.track(env.id)).state, "delivered");
});

test("sent history keeps the sender's words and settles with the receipt", async () => {
  const a = phone(), b = phone();
  await pair(a, b);
  const env = await a.send(await b.deviceId(), "chat", "history hello");
  let h = await a.history();
  assert.equal(h.length, 1);
  assert.equal(h[0].state, "held");
  assert.equal(h[0].body, "history hello");
  await b.receive(env);
  const [receipt] = (await b.outbox()).filter((e) => e.kind === "receipt");
  await a.receive(receipt);
  h = await a.history();
  assert.equal(h[0].state, "delivered");
  assert.ok(h[0].stateAt);
});

test("identity cards carry the sealing key and tampering with it fails the seal", async () => {
  const b = phone();
  const card = await b.identityCard("Rider");
  assert.equal(card.boxPubHex, (await b.identity()).boxPubHex);
  assert.equal(await BC.verifyIdentityCard(card), true);
  assert.equal(await BC.verifyIdentityCard({ ...card, boxPubHex: "00".repeat(32) }), false);
  assert.equal(await BC.verifyIdentityCard({ ...card, name: "Impostor" }), false);
});

test("storage failure is loud, never a silent fresh identity", async () => {
  const quota = BC.create({ storage: { get: () => null, set: () => { throw new Error("QuotaExceeded"); } } });
  await assert.rejects(() => quota.deviceId(), /QuotaExceeded/);
  const blocked = BC.create({ storage: { get: () => { throw new Error("SecurityError"); }, set: () => {} } });
  await assert.rejects(() => blocked.deviceId(), /SecurityError/);
});

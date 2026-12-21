// Sealed relay pairing: hosted page drives a local bridge through the
// dumb relay without the relay ever seeing plaintext or keys.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function waitPort(proc) {
  return new Promise((resolve) => {
    let out = "";
    const timer = setTimeout(() => resolve(null), 8000);
    proc.stdout.on("data", (d) => {
      out += d;
      const m = out.match(/PORT (\d+)/);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    proc.on("exit", () => { clearTimeout(timer); resolve(null); });
  });
}

function bootChild(dir, name, code, env) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, code);
  const proc = spawn("node", [file], { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  return proc;
}

const relayCode = (modulePath) => `
import http from "node:http";
const mod = await import(${JSON.stringify(modulePath)});
const srv = http.createServer((req, res) => {
  mod.handleRelay(req, res, new URL(req.url, "http://127.0.0.1").pathname)
    .catch(() => { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end("{}"); });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
console.log("PORT " + srv.address().port);
`;

const bridgeCode = (modulePath) => `
import http from "node:http";
const mod = await import(${JSON.stringify(modulePath)});
const srv = http.createServer((req, res) => {
  mod.handleBridge(req, res, new URL(req.url, "http://127.0.0.1").pathname)
    .catch(() => { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end("{}"); });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
console.log("PORT " + srv.address().port);
`;

function keys(secret) {
  return {
    encKey: crypto.createHash("sha256").update(`ye-relay-enc:${secret}`).digest(),
    auth: crypto.createHash("sha256").update(`ye-relay-auth:${secret}`).digest("hex"),
  };
}
function seal(encKey, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return Buffer.concat([iv, ct, c.getAuthTag()]).toString("base64");
}
function unseal(encKey, payload) {
  const buf = Buffer.from(payload, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", encKey, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(buf.length - 16));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]).toString("utf8"));
}

async function bootPair(t, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-relay-test-"));
  const fake = path.join(dir, "wavecli-fake.mjs");
  fs.writeFileSync(fake, `#!/usr/bin/env node
const a = process.argv.slice(2).join(" ");
if (a.includes("getinfo")) console.log(JSON.stringify({ wallet_state: "WALLET_STATE_READY", network: "signet", block_height: 1 }));
else console.log("{}");
`);
  fs.chmodSync(fake, 0o755);
  const relayProc = bootChild(dir, "serve-relay.mjs", relayCode(path.join(root, "lib", "relay.mjs")), { RELAY: "1", RELAY_STATE_FILE: path.join(dir, "relay-state.json"), ...(opts.relayEnv || {}) });
  const relayPort = await waitPort(relayProc);
  assert.ok(relayPort, "relay child came up");
  const bridgeProc = bootChild(dir, "serve-bridge.mjs", bridgeCode(path.join(root, "lib", "yebente-bridge.mjs")), {
    YEBENTE_BRIDGE: "1", WAVE_CLI: fake, JOBS_ALLOW_LOCAL: "1",
    RELAY_URL: `http://127.0.0.1:${relayPort}`, RELAY_POLL_MS: "100",
    ...(opts.bridgeEnv || {}),
  });
  const bridgePort = await waitPort(bridgeProc);
  assert.ok(bridgePort, "bridge child came up");
  t.after(() => {
    bridgeProc.kill("SIGTERM"); relayProc.kill("SIGTERM");
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { relayPort, bridgePort, dir, relayProc, bridgeProc };
}

async function pair(relayPort, bridgePort) {
  const base = `http://127.0.0.1:${bridgePort}`;
  const { token } = await (await fetch(`${base}/bridge/session`)).json();
  assert.ok(token, "bridge session token issued");
  const r = await fetch(`${base}/bridge/relay-pair`, { method: "POST", headers: { "x-ye-bridge-token": token, "Content-Type": "application/json" }, body: "{}" });
  assert.equal(r.status, 200, "pairing succeeds");
  const { pairing } = await r.json();
  const parts = pairing.split(":");
  assert.equal(parts[0], "ye-relay1");
  return { mailbox: parts[1], secret: parts[2] };
}

test("sealed status request round-trips page -> relay -> bridge -> page", async (t) => {
  const { relayPort, bridgePort } = await bootPair(t);
  const { mailbox, secret } = await pair(relayPort, bridgePort);
  const { encKey, auth } = keys(secret);
  const relayBase = `http://127.0.0.1:${relayPort}`;
  const sent = await fetch(`${relayBase}/relay/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-relay-auth": auth },
    body: JSON.stringify({ mailbox, box: "bridge", payload: seal(encKey, { id: "t1", method: "GET", path: "/bridge/status" }) }),
  });
  assert.equal(sent.status, 202);
  let msg = null;
  for (let i = 0; i < 40 && !msg; i++) {
    const pr = await fetch(`${relayBase}/relay/poll?mailbox=${mailbox}&box=page&after=0`, { headers: { "x-relay-auth": auth } });
    assert.equal(pr.status, 200);
    const data = await pr.json();
    for (const ev of data.events || []) {
      try { const m = unseal(encKey, ev.payload); if (m.id === "t1") msg = m; } catch { /* not ours */ }
    }
    if (!msg) await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(msg, "sealed response came back through the relay");
  assert.equal(msg.status, 200);
  assert.equal(msg.body.wallets[0].ready, true);
});

test("a stranger's sealed payload is dropped, never executed", async (t) => {
  const { relayPort, bridgePort } = await bootPair(t);
  const { mailbox, secret } = await pair(relayPort, bridgePort);
  const wrong = keys("0".repeat(64));
  const right = keys(secret);
  const relayBase = `http://127.0.0.1:${relayPort}`;
  // Wrong-key envelope: the bridge cannot open it and must not answer.
  await fetch(`${relayBase}/relay/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-relay-auth": right.auth },
    body: JSON.stringify({ mailbox, box: "bridge", payload: seal(wrong.encKey, { id: "evil", method: "GET", path: "/bridge/status" }) }),
  });
  await new Promise((r) => setTimeout(r, 1200));
  const pr = await fetch(`${relayBase}/relay/poll?mailbox=${mailbox}&box=page&after=0`, { headers: { "x-relay-auth": right.auth } });
  const data = await pr.json();
  assert.equal((data.events || []).length, 0, "no response was produced for the forged envelope");
});

test("relay rejects wrong auth and stays off without RELAY=1", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-relay-off-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const off = bootChild(dir, "serve-relay.mjs", relayCode(path.join(root, "lib", "relay.mjs")), {});
  const offPort = await waitPort(off);
  t.after(() => off.kill("SIGTERM"));
  assert.ok(offPort, "relay child came up (routes 404 while off)");
  const refused = await fetch(`http://127.0.0.1:${offPort}/relay/create`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mailbox: "a".repeat(32), auth: "b".repeat(64) }) });
  assert.equal(refused.status, 404, "relay answers 404 unless RELAY=1");

  const { relayPort, bridgePort } = await bootPair(t);
  const { mailbox } = await pair(relayPort, bridgePort);
  const bad = await fetch(`http://127.0.0.1:${relayPort}/relay/poll?mailbox=${mailbox}&box=page&after=0`, { headers: { "x-relay-auth": "0".repeat(64) } });
  assert.equal(bad.status, 403, "wrong relay auth is forbidden");
});


function relayCodeAt(modulePath, port) {
  return `
import http from "node:http";
const mod = await import(${JSON.stringify(modulePath)});
const srv = http.createServer((req, res) => {
  mod.handleRelay(req, res, new URL(req.url, "http://127.0.0.1").pathname)
    .catch(() => { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end("{}"); });
});
await new Promise((r) => srv.listen(${port}, "127.0.0.1", r));
console.log("PORT " + srv.address().port);
`;
}

async function sealedRoundTrip(relayPort, mailbox, secret, id) {
  const { encKey, auth } = keys(secret);
  const base = `http://127.0.0.1:${relayPort}`;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const sent = await fetch(`${base}/relay/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-relay-auth": auth },
      body: JSON.stringify({ mailbox, box: "bridge", payload: seal(encKey, { id, method: "GET", path: "/bridge/status" }) }),
    }).catch(() => null);
    if (sent && sent.status === 202) {
      const pr = await fetch(`${base}/relay/poll?mailbox=${mailbox}&box=page&after=0`, { headers: { "x-relay-auth": auth } }).catch(() => null);
      if (pr && pr.ok) {
        const data = await pr.json().catch(() => ({}));
        for (const ev of data.events || []) {
          try { const m = unseal(encKey, ev.payload); if (m.id === id) return m; } catch { /* not ours */ }
        }
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

function waitExit(proc) {
  if (proc.exitCode !== null) return Promise.resolve();
  return new Promise((r) => proc.once("exit", r));
}

test("relay registry persists across a relay restart", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-relay-persist-"));
  const stateFile = path.join(dir, "mailboxes.json");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { RELAY: "1", RELAY_STATE_FILE: stateFile };
  const code = relayCode(path.join(root, "lib", "relay.mjs"));
  const first = bootChild(dir, "serve-relay.mjs", code, env);
  const port1 = await waitPort(first);
  assert.ok(port1, "first relay came up");
  const mailbox = "a".repeat(32);
  const auth = "b".repeat(64);
  const headers = { "Content-Type": "application/json", "x-relay-auth": auth };
  const created = await fetch(`http://127.0.0.1:${port1}/relay/create`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mailbox, auth }) });
  assert.equal(created.status, 201);
  const sent = await fetch(`http://127.0.0.1:${port1}/relay/send`, { method: "POST", headers, body: JSON.stringify({ mailbox, box: "bridge", payload: "sealed-1" }) });
  assert.equal(sent.status, 202);
  const exited = waitExit(first);
  first.kill("SIGTERM");
  await exited;
  const second = bootChild(dir, "serve-relay.mjs", code, env);
  t.after(() => second.kill("SIGTERM"));
  const port2 = await waitPort(second);
  assert.ok(port2, "second relay came up");
  const poll = await fetch(`http://127.0.0.1:${port2}/relay/poll?mailbox=${mailbox}&box=bridge&after=0`, { headers: { "x-relay-auth": auth } });
  assert.equal(poll.status, 200, "mailbox survived the relay restart");
  const data = await poll.json();
  assert.equal(data.latest, 1, "sequence counter persisted too");
  const again = await fetch(`http://127.0.0.1:${port2}/relay/create`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mailbox, auth }) });
  assert.equal(again.status, 201, "same mailbox and auth re-register is idempotent");
});

test("bridge re-registers its mailbox after the relay loses it", async (t) => {
  const stateFile = path.join(os.tmpdir(), `ye-relay-state-${process.pid}-${Date.now()}.json`);
  t.after(() => fs.rmSync(stateFile, { force: true }));
  const { relayPort, bridgePort, dir, relayProc } = await bootPair(t, { relayEnv: { RELAY_STATE_FILE: stateFile } });
  const { mailbox, secret } = await pair(relayPort, bridgePort);
  const before = await sealedRoundTrip(relayPort, mailbox, secret, "wipe-before");
  assert.ok(before && before.status === 200, "round trip works before the wipe");
  const exited = waitExit(relayProc);
  relayProc.kill("SIGTERM");
  await exited;
  fs.rmSync(stateFile, { force: true });
  const relay2 = bootChild(dir, "serve-relay2.mjs", relayCodeAt(path.join(root, "lib", "relay.mjs"), relayPort), { RELAY: "1", RELAY_STATE_FILE: stateFile });
  t.after(() => relay2.kill("SIGTERM"));
  const port2 = await waitPort(relay2);
  assert.equal(port2, relayPort, "relay is back on the same port");
  const after = await sealedRoundTrip(relayPort, mailbox, secret, "wipe-after");
  assert.ok(after && after.status === 200, "same pairing works after the relay forgot everything");
  assert.equal(after.body.wallets[0].ready, true);
});

test("bridge reloads its pairing from RELAY_PAIR_FILE after a bridge restart", async (t) => {
  const stamp = `${process.pid}-${Date.now()}`;
  const pairFile = path.join(os.tmpdir(), `ye-relay-pair-${stamp}.txt`);
  const stateFile = path.join(os.tmpdir(), `ye-relay-state2-${stamp}.json`);
  t.after(() => { fs.rmSync(pairFile, { force: true }); fs.rmSync(stateFile, { force: true }); });
  const { relayPort, bridgePort, dir, bridgeProc } = await bootPair(t, {
    relayEnv: { RELAY_STATE_FILE: stateFile },
    bridgeEnv: { RELAY_PAIR_FILE: pairFile },
  });
  const { mailbox, secret } = await pair(relayPort, bridgePort);
  assert.ok(fs.existsSync(pairFile), "minting saved the pairing file");
  assert.equal(fs.statSync(pairFile).mode & 0o777, 0o600, "pairing file is mode 600");
  const before = await sealedRoundTrip(relayPort, mailbox, secret, "file-before");
  assert.ok(before && before.status === 200);
  const exited = waitExit(bridgeProc);
  bridgeProc.kill("SIGTERM");
  await exited;
  const bridge2 = bootChild(dir, "serve-bridge2.mjs", bridgeCode(path.join(root, "lib", "yebente-bridge.mjs")), {
    YEBENTE_BRIDGE: "1", WAVE_CLI: path.join(dir, "wavecli-fake.mjs"), JOBS_ALLOW_LOCAL: "1",
    RELAY_URL: `http://127.0.0.1:${relayPort}`, RELAY_POLL_MS: "100",
    RELAY_PAIR_FILE: pairFile,
  });
  t.after(() => bridge2.kill("SIGTERM"));
  const bridge2Port = await waitPort(bridge2);
  assert.ok(bridge2Port, "second bridge came up");
  const after = await sealedRoundTrip(relayPort, mailbox, secret, "file-after");
  assert.ok(after && after.status === 200, "same pairing works after the bridge restart, no re-mint");
});

function bootPairCounting(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-relay-dedupe-"));
  const countFile = path.join(dir, "recv-count.txt");
  const fake = path.join(dir, "wavecli-fake.mjs");
  fs.writeFileSync(fake, `#!/usr/bin/env node
import fs from "node:fs";
const a = process.argv.slice(2).join(" ");
if (a.includes("getinfo")) console.log(JSON.stringify({ wallet_state: "WALLET_STATE_READY", network: "signet", block_height: 1 }));
else if (a.includes("recv")) { fs.appendFileSync(${JSON.stringify(countFile)}, "x\\n"); console.log(JSON.stringify({ invoice: "lnbc1fake" })); }
else console.log("{}");
`);
  fs.chmodSync(fake, 0o755);
  const relayProc = bootChild(dir, "serve-relay.mjs", relayCode(path.join(root, "lib", "relay.mjs")), { RELAY: "1", RELAY_STATE_FILE: path.join(dir, "relay-state.json") });
  return waitPort(relayProc).then(async (relayPort) => {
    assert.ok(relayPort, "relay child came up");
    const bridgeProc = bootChild(dir, "serve-bridge.mjs", bridgeCode(path.join(root, "lib", "yebente-bridge.mjs")), {
      YEBENTE_BRIDGE: "1", WAVE_CLI: fake, JOBS_ALLOW_LOCAL: "1",
      RELAY_URL: `http://127.0.0.1:${relayPort}`, RELAY_POLL_MS: "100",
    });
    const bridgePort = await waitPort(bridgeProc);
    assert.ok(bridgePort, "bridge child came up");
    t.after(() => {
      bridgeProc.kill("SIGTERM"); relayProc.kill("SIGTERM");
      fs.rmSync(dir, { recursive: true, force: true });
    });
    return { relayPort, bridgePort, countFile };
  });
}

async function sendSealed(relayPort, mailbox, secret, obj) {
  const { encKey, auth } = keys(secret);
  const r = await fetch(`http://127.0.0.1:${relayPort}/relay/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-relay-auth": auth },
    body: JSON.stringify({ mailbox, box: "bridge", payload: seal(encKey, obj) }),
  });
  assert.equal(r.status, 202);
}

async function sealedReplies(relayPort, mailbox, secret, id, want) {
  const { encKey, auth } = keys(secret);
  const base = `http://127.0.0.1:${relayPort}`;
  const found = [];
  const seenSeq = new Set();
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && found.length < want) {
    const pr = await fetch(`${base}/relay/poll?mailbox=${mailbox}&box=page&after=0`, { headers: { "x-relay-auth": auth } }).catch(() => null);
    if (pr && pr.ok) {
      const data = await pr.json().catch(() => ({}));
      for (const ev of data.events || []) {
        if (seenSeq.has(ev.seq)) continue;
        seenSeq.add(ev.seq);
        try { const m = unseal(encKey, ev.payload); if (m.id === id) found.push(m); } catch { /* not ours */ }
      }
    }
    if (found.length < want) await new Promise((r) => setTimeout(r, 200));
  }
  return found;
}

function recvRuns(countFile) {
  if (!fs.existsSync(countFile)) return 0;
  return fs.readFileSync(countFile, "utf8").trim().split("\n").filter(Boolean).length;
}

test("duplicate sealed recv envelope executes once and returns the cached result", async (t) => {
  const { relayPort, bridgePort, countFile } = await bootPairCounting(t);
  const { mailbox, secret } = await pair(relayPort, bridgePort);
  const env = { id: "dup-1", ts: Date.now(), nonce: "ab".repeat(16), method: "POST", path: "/bridge/wallet1/recv", body: { amt: 21 } };
  await sendSealed(relayPort, mailbox, secret, env);
  const first = await sealedReplies(relayPort, mailbox, secret, "dup-1", 1);
  assert.equal(first.length, 1, "first envelope answered");
  assert.equal(first[0].status, 200);
  await sendSealed(relayPort, mailbox, secret, env);
  const both = await sealedReplies(relayPort, mailbox, secret, "dup-1", 2);
  assert.equal(both.length, 2, "duplicate envelope answered from the cache");
  assert.equal(both[1].status, 200);
  assert.deepEqual(both[1].body, both[0].body);
  assert.equal(recvRuns(countFile), 1, "wavecli recv ran exactly once for two copies");
});

test("stale sealed envelope is rejected without executing", async (t) => {
  const { relayPort, bridgePort, countFile } = await bootPairCounting(t);
  const { mailbox, secret } = await pair(relayPort, bridgePort);
  await sendSealed(relayPort, mailbox, secret, { id: "stale-1", ts: Date.now() - 200000, nonce: "cd".repeat(16), method: "POST", path: "/bridge/wallet1/recv", body: { amt: 21 } });
  const replies = await sealedReplies(relayPort, mailbox, secret, "stale-1", 1);
  assert.equal(replies.length, 1, "stale envelope got a sealed answer");
  assert.equal(replies[0].status, 408);
  assert.equal(recvRuns(countFile), 0, "wavecli recv never ran for the stale envelope");
});

test("page relay client serializes calls, uses per-path deadlines, and stamps envelopes", () => {
  const page = fs.readFileSync(path.join(root, "selfcustody", "index.html"), "utf8");
  assert.match(page, /relayState\.chain/, "relay calls are serialized on one chain");
  assert.match(page, /340000/, "send deadline covers the 330s bridge send");
  assert.match(page, /135000/, "recv deadline covers the 120s bridge invoice wait");
  assert.match(page, /90000/, "unlock deadline covers the bridge unlock wait");
  assert.match(page, /ts: Date\.now\(\)/, "sealed requests carry a timestamp");
  assert.match(page, /new Uint8Array\(16\)/, "sealed requests carry a 16-byte nonce");
  assert.equal((page.match(/sendUnknown:/g) || []).length, 3, "send-unknown copy exists in all three locales");
  assert.match(page, /t\("sendUnknown"\)/, "send timeouts surface the do-not-retry message");
});

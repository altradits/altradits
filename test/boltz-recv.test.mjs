// Boltz Lightning receive: unit layer over lib/boltz.mjs with a recording
// stub transport, plus a bridge integration layer that boots the real
// bridge child against a fake wavecli and a recording mock Boltz API.
// No live Boltz calls: BOLTZ_API always points at the local mock here.
// Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOLTZ_API, createReverseSwap, generateReverseKeyMaterial, getReverseLimits, getSwapStatus, normalizeBaseUrl, schnorrSign, schnorrVerify } from "../lib/boltz.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIMITS_BODY = { BTC: { BTC: { hash: "aa5ed454859f25f067b6a7e8eee65bf860e4098c116584238fc020ebdbd4d85b", rate: 1, limits: { minimal: 25000, maximal: 25000000 }, fees: { percentage: 1, minerFees: { claim: 111, lockup: 154 } } } } };
const MOCK_INVOICE = "lnbc1" + "q".repeat(35);
const BOARDING_BC = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const EVIL_BC = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const BOARDING_TB = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";

function stubRes(status, body, rawText = false) {
  const text = rawText ? String(body) : JSON.stringify(body);
  return { status, ok: status >= 200 && status < 300, text: async () => text, json: async () => JSON.parse(text) };
}

test("unit: createReverseSwap posts the exact reverse body and returns the swap", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    return stubRes(201, { id: "swap-unit-1", invoice: MOCK_INVOICE, onchainAmount: 49346, timeoutBlockHeight: 981100 });
  };
  const out = await createReverseSwap({
    baseUrl: "http://boltz.test", fetchImpl, invoiceAmountSat: 50000,
    claimPublicKeyHex: "02" + "ab".repeat(32), preimageHashHex: "cd".repeat(32),
    pairHash: "aa5ed454", destinationAddress: BOARDING_BC, addressSignatureHex: "ef".repeat(71),
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://boltz.test/v2/swap/reverse");
  assert.equal(calls[0].opts.method, "POST");
  const body = JSON.parse(calls[0].opts.body);
  assert.deepEqual(Object.keys(body).sort(), ["address", "addressSignature", "claimPublicKey", "from", "invoiceAmount", "pairHash", "preimageHash", "to"]);
  assert.equal(body.invoiceAmount, 50000);
  assert.equal(body.from, "BTC");
  assert.equal(body.to, "BTC");
  assert.equal(body.address, BOARDING_BC);
  assert.equal(body.pairHash, "aa5ed454");
  assert.deepEqual(out, { id: "swap-unit-1", invoice: MOCK_INVOICE, onchainAmount: 49346, timeoutBlockHeight: 981100 });
});

test("unit: createReverseSwap rejects bad shapes and non-2xx", async () => {
  const base = { baseUrl: "http://boltz.test", invoiceAmountSat: 50000, claimPublicKeyHex: "02" + "ab".repeat(32), preimageHashHex: "cd".repeat(32), pairHash: "h", destinationAddress: BOARDING_BC, addressSignatureHex: "ef".repeat(71) };
  await assert.rejects(createReverseSwap({ ...base, fetchImpl: async () => stubRes(201, { id: "x", invoice: "garbage" }) }));
  await assert.rejects(createReverseSwap({ ...base, fetchImpl: async () => stubRes(201, { invoice: MOCK_INVOICE }) }));
  await assert.rejects(createReverseSwap({ ...base, fetchImpl: async () => stubRes(500, { error: "boom" }) }));
  await assert.rejects(createReverseSwap({ ...base, fetchImpl: async () => stubRes(200, "not json{", true) }));
});

test("unit: getReverseLimits parses BTC/BTC and rejects malformed replies", async () => {
  const ok = await getReverseLimits({ baseUrl: "http://boltz.test", fetchImpl: async () => stubRes(200, LIMITS_BODY) });
  assert.equal(ok.minimal, 25000);
  assert.equal(ok.maximal, 25000000);
  assert.equal(ok.percentage, 1);
  assert.equal(ok.minerFees.lockup, 154);
  assert.equal(ok.minerFees.claim, 111);
  assert.equal(ok.rate, 1);
  assert.match(ok.hash, /^[0-9a-f]{64}$/);
  await assert.rejects(getReverseLimits({ baseUrl: "http://boltz.test", fetchImpl: async () => stubRes(200, {}) }));
  await assert.rejects(getReverseLimits({ baseUrl: "http://boltz.test", fetchImpl: async () => stubRes(200, "nope{", true) }));
  await assert.rejects(getReverseLimits({ baseUrl: "http://boltz.test", fetchImpl: async () => stubRes(503, { error: "down" }) }));
  const status = await getSwapStatus({ baseUrl: "http://boltz.test", id: "swap1", fetchImpl: async (url) => { assert.equal(url, "http://boltz.test/v2/swap/swap1"); return stubRes(200, { status: "invoice.settled" }); } });
  assert.equal(status, "invoice.settled");
});

test("unit: base URL trailing slashes are normalized", async () => {
  assert.equal(normalizeBaseUrl("https://api.boltz.exchange///"), "https://api.boltz.exchange");
  assert.equal(normalizeBaseUrl("http://127.0.0.1:9999/"), "http://127.0.0.1:9999");
  assert.equal(BOLTZ_API, (process.env.BOLTZ_API || "https://api.boltz.exchange").replace(/\/+$/, ""));
  let seenUrl = "";
  await getReverseLimits({ baseUrl: "http://boltz.test/", fetchImpl: async (url) => { seenUrl = url; return stubRes(200, LIMITS_BODY); } });
  assert.equal(seenUrl, "http://boltz.test/v2/swap/reverse");
});

test("unit: generated key material schnorr-signs sha256(address) under the claim public key", async () => {
  const mat = generateReverseKeyMaterial(BOARDING_BC);
  assert.match(mat.preimageHex, /^[0-9a-f]{64}$/);
  assert.equal(mat.preimageHashHex, crypto.createHash("sha256").update(Buffer.from(mat.preimageHex, "hex")).digest("hex"));
  assert.match(mat.claimPublicKeyHex, /^(02|03)[0-9a-f]{64}$/);
  assert.match(mat.claimPrivHex, /^[0-9a-f]{64}$/);
  assert.match(mat.refundPrivHex, /^[0-9a-f]{64}$/);
  assert.equal(mat.addressSignatureHex.length, 128, "BIP340 signature is 64 bytes");
  const digest = crypto.createHash("sha256").update(BOARDING_BC, "utf8").digest();
  assert.equal(schnorrVerify(mat.claimPublicKeyHex, digest, Buffer.from(mat.addressSignatureHex, "hex")), true);
  const other = crypto.createHash("sha256").update(EVIL_BC, "utf8").digest();
  assert.equal(schnorrVerify(mat.claimPublicKeyHex, other, Buffer.from(mat.addressSignatureHex, "hex")), false);
  // Official BIP340 test vector 0 pins the scheme independently.
  const vecPub = "f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9";
  const vecMsg = Buffer.alloc(32);
  const vecSig = Buffer.from("e907831f80848d1069a5371b402410364bdf1c5f8307b0084c55f1ce2dca821525f66a4a85ea8b71e482a74f382d2ce5ebeee8fdb2172f477df4900d310536c0", "hex");
  assert.equal(schnorrVerify(vecPub, vecMsg, vecSig), true);
  const ownSig = schnorrSign(Buffer.concat([Buffer.alloc(31), Buffer.from([3])]), vecMsg);
  assert.equal(schnorrVerify(vecPub, vecMsg, ownSig), true);
});

// --- Bridge integration layer: recording mock Boltz + fake wavecli ---

let mockMode = "ok";
let mockLog = [];
let mockPort;
const mock = http.createServer((req, res) => {
  let data = "";
  req.on("data", (c) => { data += c; });
  req.on("end", () => {
    let body = null;
    try { body = data ? JSON.parse(data) : null; } catch { body = null; }
    mockLog.push({ method: req.method, url: req.url, body });
    const send = (status, obj, raw = false) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(raw ? String(obj) : JSON.stringify(obj));
    };
    if (req.method === "GET" && req.url === "/v2/swap/reverse") return send(200, LIMITS_BODY);
    if (req.method === "POST" && req.url === "/v2/swap/reverse") {
      if (mockMode === "500") return send(500, { error: "boom" });
      if (mockMode === "hang") return; // never answers: the 8s client timeout must fire
      if (mockMode === "badjson") return send(200, "not json{", true);
      if (mockMode === "garbage") return send(201, { id: "swapx", invoice: "garbage", onchainAmount: 1, timeoutBlockHeight: 5 });
      if (mockMode === "noid") return send(201, { invoice: MOCK_INVOICE, onchainAmount: 49346, timeoutBlockHeight: 981100 });
      return send(201, { id: "swap-activity-1", invoice: MOCK_INVOICE, onchainAmount: 49346, timeoutBlockHeight: 981100 });
    }
    if (req.method === "GET" && req.url.startsWith("/v2/swap/")) return send(200, { status: "swap.created" });
    return send(404, { error: "nope" });
  });
});

let dir, waveFile, waveLog, fakePath, mainChild, signetChild, mainBase, signetBase, mainToken, signetToken, mainStateFile;
let happyRaw = "";

function setWaveMode(mode) { fs.writeFileSync(waveFile, JSON.stringify({ mode })); }
function waveLines() { try { return fs.readFileSync(waveLog, "utf8").split("\n").filter(Boolean).length; } catch { return 0; } }
function boltzCounts() {
  return {
    gets: mockLog.filter((e) => e.method === "GET" && e.url === "/v2/swap/reverse").length,
    posts: mockLog.filter((e) => e.method === "POST" && e.url === "/v2/swap/reverse").length,
    total: mockLog.length,
  };
}

async function bootBridgeChild(name, env) {
  const child = path.join(dir, name);
  fs.writeFileSync(child, `
import http from "node:http";
const mod = await import(${JSON.stringify(path.join(root, "lib", "yebente-bridge.mjs"))});
const srv = http.createServer((req, res) => {
  mod.handleBridge(req, res, new URL(req.url, "http://127.0.0.1").pathname)
    .catch(() => { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end("{}"); });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
console.log("PORT " + srv.address().port);
`);
  const proc = spawn("node", [child], {
    cwd: root,
    env: { ...process.env, YEBENTE_BRIDGE: "1", WAVE_CLI: fakePath, JOBS_ALLOW_LOCAL: "1", BOLTZ_API: `http://127.0.0.1:${mockPort}`, FAKE_WAVE_FILE: waveFile, FAKE_WAVE_LOG: waveLog, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const port = await new Promise((resolve) => {
    let out = "";
    const timer = setTimeout(() => resolve(null), 10000);
    proc.stdout.on("data", (d) => {
      out += d;
      const m = out.match(/PORT (\d+)/);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    proc.on("exit", () => { clearTimeout(timer); resolve(null); });
  });
  assert.ok(port, `bridge child ${name} came up`);
  const base = `http://127.0.0.1:${port}`;
  const token = (await (await fetch(`${base}/bridge/session`)).json()).token;
  assert.ok(token, `session token for ${name}`);
  return { proc, base, token };
}

async function postRecv(base, token, body) {
  const r = await fetch(`${base}/bridge/wallet1/recv`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-ye-bridge-token": token },
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  let parsed = {};
  try { parsed = JSON.parse(raw); } catch { parsed = {}; }
  return { status: r.status, body: parsed, raw };
}

before(async () => {
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  mockPort = mock.address().port;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-boltz-test-"));
  waveFile = path.join(dir, "wave-mode.json");
  waveLog = path.join(dir, "wave.log");
  setWaveMode("ok");
  fakePath = path.join(dir, "wavecli-fake.mjs");
  fs.writeFileSync(fakePath, `#!/usr/bin/env node
import fs from "node:fs";
const a = process.argv.slice(2).join(" ");
try { fs.appendFileSync(process.env.FAKE_WAVE_LOG, a + "\\n"); } catch {}
let mode = "ok";
try { mode = JSON.parse(fs.readFileSync(process.env.FAKE_WAVE_FILE, "utf8")).mode || "ok"; } catch {}
if (a.includes("recv") && a.includes("--onchain")) {
  if (mode === "fail") console.log(JSON.stringify({ error: { message: "wallet locked" } }));
  else console.log(JSON.stringify({ address: mode === "tb" ? "${BOARDING_TB}" : "${BOARDING_BC}" }));
} else console.log("{}");
`);
  fs.chmodSync(fakePath, 0o755);
  mainStateFile = path.join(dir, "boltz-state.json");
  mainChild = await bootBridgeChild("serve-mainnet.mjs", {
    BRIDGE_NETWORK: "mainnet", YEBENTE_BRIDGE_MAINNET: "1", BOLTZ_STATE_FILE: mainStateFile,
  });
  mainBase = mainChild.base; mainToken = mainChild.token;
  signetChild = await bootBridgeChild("serve-signet.mjs", {
    BRIDGE_NETWORK: "signet", BOLTZ_STATE_FILE: path.join(dir, "boltz-signet.json"),
  });
  signetBase = signetChild.base; signetToken = signetChild.token;
});

after(() => {
  for (const c of [mainChild, signetChild]) { try { c?.proc.kill("SIGTERM"); } catch {} }
  try { mock.closeAllConnections?.(); } catch {}
  mock.close();
  if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
});

test("integration happy: daemon boarding is the only destination, evil client address nowhere", async () => {
  mockMode = "ok"; setWaveMode("ok");
  const beforeCounts = boltzCounts();
  const r = await postRecv(mainBase, mainToken, { boltz: true, amt: 50000, address: EVIL_BC });
  happyRaw = r.raw;
  assert.equal(r.status, 200);
  assert.equal(r.body.invoice, MOCK_INVOICE);
  assert.equal(r.body.amountSat, 50000);
  assert.equal(r.body.onchainAmount, 49346);
  assert.equal(r.body.expectedOnchainAmount, 49346);
  assert.equal(r.body.id, "swap-activity-1");
  assert.equal(r.body.address, BOARDING_BC);
  assert.equal(r.body.timeoutBlockHeight, 981100);
  assert.ok(!r.body.fallback);
  const afterCounts = boltzCounts();
  assert.equal(afterCounts.gets, beforeCounts.gets + 1);
  assert.equal(afterCounts.posts, beforeCounts.posts + 1);
  const post = mockLog.filter((e) => e.method === "POST").at(-1);
  assert.equal(post.body.address, BOARDING_BC);
  assert.equal(post.body.invoiceAmount, 50000);
  assert.equal(post.body.from, "BTC");
  assert.equal(post.body.to, "BTC");
  assert.deepEqual(Object.keys(post.body).sort(), ["address", "addressSignature", "claimPublicKey", "from", "invoiceAmount", "pairHash", "preimageHash", "to"]);
  assert.ok(!JSON.stringify(post.body).includes(EVIL_BC), "client-supplied address never reaches Boltz");
});

test("integration persisted: 0600 record keyed by swap id, no secret in the response", async () => {
  const stat = fs.statSync(mainStateFile);
  assert.equal(stat.mode & 0o777, 0o600);
  const records = JSON.parse(fs.readFileSync(mainStateFile, "utf8"));
  const rec = records["swap-activity-1"];
  assert.ok(rec, "record keyed by swap id");
  assert.equal(rec.destinationAddress, BOARDING_BC);
  assert.equal(rec.invoiceAmount, 50000);
  assert.equal(rec.onchainAmount, 49346);
  assert.match(rec.preimageHex, /^[0-9a-f]{64}$/);
  assert.match(rec.claimPrivHex, /^[0-9a-f]{64}$/);
  assert.match(rec.refundPrivHex, /^[0-9a-f]{64}$/);
  assert.ok(!happyRaw.includes(rec.preimageHex), "preimage never returned");
  assert.ok(!happyRaw.includes(rec.claimPrivHex), "claim key never returned");
  assert.ok(!happyRaw.includes(rec.refundPrivHex), "refund key never returned");
});

test("integration bad amt: 400 with zero wave and zero Boltz calls", async () => {
  mockMode = "ok"; setWaveMode("ok");
  const w0 = waveLines(), c0 = boltzCounts();
  for (const body of [{ boltz: true, amt: 0 }, { boltz: true, amt: -5 }, { boltz: true, amt: 1.5 }, { boltz: true, amt: "abc" }, { boltz: true, amt: null }, { boltz: true }]) {
    const r = await postRecv(mainBase, mainToken, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error, "amt must be a whole number of sats");
  }
  assert.equal(waveLines(), w0);
  assert.deepEqual(boltzCounts(), c0);
});

test("integration out of limits: fallback 200, limits GET only, zero POST", async () => {
  mockMode = "ok"; setWaveMode("ok");
  for (const amt of [5000, 30000000]) {
    const c0 = boltzCounts();
    const r = await postRecv(mainBase, mainToken, { boltz: true, amt });
    assert.equal(r.status, 200);
    assert.equal(r.body.fallback, true);
    assert.equal(r.body.address, BOARDING_BC);
    assert.equal(r.body.amountSat, amt);
    assert.equal(r.body.id, null);
    assert.equal(r.body.invoice, null);
    assert.equal(r.body.onchainAmount, null);
    const c1 = boltzCounts();
    assert.equal(c1.gets, c0.gets + 1);
    assert.equal(c1.posts, c0.posts);
  }
});

test("integration Boltz failures: always 200 fallback, never 502", async () => {
  setWaveMode("ok");
  for (const mode of ["500", "badjson", "garbage", "noid"]) {
    mockMode = mode;
    const r = await postRecv(mainBase, mainToken, { boltz: true, amt: 50000 });
    assert.equal(r.status, 200, mode);
    assert.equal(r.body.fallback, true, mode);
    assert.equal(r.body.address, BOARDING_BC, mode);
  }
  mockMode = "hang";
  const hung = await postRecv(mainBase, mainToken, { boltz: true, amt: 50000 });
  assert.equal(hung.status, 200);
  assert.equal(hung.body.fallback, true);
  mockMode = "ok";
});

test("integration boarding derivation failure: 502, zero Boltz calls", async () => {
  mockMode = "ok"; setWaveMode("fail");
  const c0 = boltzCounts();
  const r = await postRecv(mainBase, mainToken, { boltz: true, amt: 50000 });
  setWaveMode("ok");
  assert.equal(r.status, 502);
  assert.equal(r.body.error, "boarding address failed");
  assert.deepEqual(boltzCounts(), c0);
});

test("integration qr: mocked BOLT11 encodes to an svg", async () => {
  const r = await fetch(`${mainBase}/bridge/qr`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-ye-bridge-token": mainToken },
    body: JSON.stringify({ text: MOCK_INVOICE }),
  });
  const body = await r.json().catch(() => ({}));
  assert.equal(r.status, 200);
  assert.equal(typeof body.svg, "string");
  assert.ok(body.svg.startsWith("<svg"), "svg returned for the invoice text");
});

test("integration signet: immediate fallback, zero Boltz calls", async () => {
  mockMode = "ok"; setWaveMode("tb");
  const c0 = boltzCounts();
  const r = await postRecv(signetBase, signetToken, { boltz: true, amt: 50000 });
  setWaveMode("ok");
  assert.equal(r.status, 200);
  assert.equal(r.body.fallback, true);
  assert.equal(r.body.address, BOARDING_TB);
  assert.equal(r.body.amountSat, 50000);
  assert.deepEqual(boltzCounts(), c0);
});

test("integration unwritable state file: fallback, zero POST (persist-before-create gate)", async () => {
  mockMode = "ok"; setWaveMode("ok");
  const child = await bootBridgeChild("serve-blocked.mjs", {
    BRIDGE_NETWORK: "mainnet", YEBENTE_BRIDGE_MAINNET: "1", BOLTZ_STATE_FILE: dir,
  });
  try {
    const c0 = boltzCounts();
    const r = await postRecv(child.base, child.token, { boltz: true, amt: 50000 });
    assert.equal(r.status, 200);
    assert.equal(r.body.fallback, true);
    assert.equal(r.body.address, BOARDING_BC);
    assert.equal(boltzCounts().posts, c0.posts);
  } finally {
    child.proc.kill("SIGTERM");
  }
});

// Self-Custody bridge network guard: Signet by default, mainnet only
// behind both switches. One network per bridge instance.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const bridgeModule = path.join(root, "lib", "yebente-bridge.mjs");

async function bootBridge(extraEnv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-mainnet-test-"));
  const fake = path.join(dir, "wavecli-fake.mjs");
  fs.writeFileSync(fake, `#!/usr/bin/env node
const a = process.argv.slice(2).join(" ");
if (a.includes("getinfo")) console.log(JSON.stringify({ wallet_state: "WALLET_STATE_READY", network: a.includes("--network=mainnet") ? "mainnet" : "signet", block_height: 1 }));
else console.log("{}");
`);
  fs.chmodSync(fake, 0o755);
  const child = path.join(dir, "serve-bridge.mjs");
  fs.writeFileSync(child, `
import http from "node:http";
const bridge = await import(${JSON.stringify(bridgeModule)});
const srv = http.createServer((req, res) => {
  bridge.handleBridge(req, res, new URL(req.url, "http://127.0.0.1").pathname)
    .catch(() => { if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }).end("{}"); });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
console.log("PORT " + srv.address().port);
`);
  const proc = spawn("node", [child], {
    cwd: root,
    env: { ...process.env, YEBENTE_BRIDGE: "1", WAVE_CLI: fake, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const started = await new Promise((resolve) => {
    let out = "";
    const timer = setTimeout(() => resolve(null), 8000);
    proc.stdout.on("data", (d) => {
      out += d;
      const m = out.match(/PORT (\d+)/);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    proc.on("exit", () => { clearTimeout(timer); resolve(null); });
  });
  return { proc, dir, port: started };
}

async function statusOf(port) {
  const base = `http://127.0.0.1:${port}`;
  const { token } = await (await fetch(`${base}/bridge/session`)).json();
  assert.ok(token, "session issues the per-start token");
  return (await fetch(`${base}/bridge/status`, { headers: { "x-ye-bridge-token": token } })).json();
}

test("bridge defaults to Signet", async () => {
  const { proc, dir, port } = await bootBridge({});
  try {
    assert.ok(port, "bridge child came up");
    const st = await statusOf(port);
    assert.equal(st.network, "signet");
    assert.equal(st.wallets[0].network, "signet");
  } finally { proc.kill("SIGTERM"); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("mainnet without the explicit opt-in never starts", async () => {
  const { proc, dir, port } = await bootBridge({ BRIDGE_NETWORK: "mainnet" });
  try { assert.equal(port, null, "bridge refuses mainnet without YEBENTE_BRIDGE_MAINNET=1"); }
  finally { proc.kill("SIGTERM"); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("mainnet with both switches serves mainnet wallets", async () => {
  const { proc, dir, port } = await bootBridge({ BRIDGE_NETWORK: "mainnet", YEBENTE_BRIDGE_MAINNET: "1" });
  try {
    assert.ok(port, "bridge child came up");
    const st = await statusOf(port);
    assert.equal(st.network, "mainnet");
    assert.equal(st.wallets[0].network, "mainnet");
  } finally { proc.kill("SIGTERM"); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("an unknown network never starts", async () => {
  const { proc, dir, port } = await bootBridge({ BRIDGE_NETWORK: "regtest", YEBENTE_BRIDGE_MAINNET: "1" });
  try { assert.equal(port, null, "only signet and mainnet are accepted"); }
  finally { proc.kill("SIGTERM"); fs.rmSync(dir, { recursive: true, force: true }); }
});

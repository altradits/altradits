// Bridge wallet list: BRIDGE_WALLETS names every wallet served.
// Unset keeps the default wallet1 alone; naming wallet3 serves only
// wallet3, with no phantom default slot behind it.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

async function bootBridge(extraEnv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-wallets-test-"));
  const fake = path.join(dir, "wavecli-fake.mjs");
  fs.writeFileSync(fake, `#!/usr/bin/env node
const a = process.argv.slice(2).join(" ");
if (a.includes("getinfo")) console.log(JSON.stringify({ wallet_state: "WALLET_STATE_READY", network: "signet", block_height: 1 }));
else console.log("{}");
`);
  fs.chmodSync(fake, 0o755);
  const child = path.join(dir, "serve-bridge.mjs");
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
    env: { ...process.env, YEBENTE_BRIDGE: "1", WAVE_CLI: fake, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const port = await new Promise((resolve) => {
    let out = "";
    const timer = setTimeout(() => resolve(null), 8000);
    proc.stdout.on("data", (d) => {
      out += d;
      const m = out.match(/PORT (\d+)/);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    proc.on("exit", () => { clearTimeout(timer); resolve(null); });
  });
  return { proc, dir, port };
}

async function walletIds(port) {
  const base = `http://127.0.0.1:${port}`;
  const { token } = await (await fetch(`${base}/bridge/session`)).json();
  assert.ok(token, "session token issued");
  const st = await (await fetch(`${base}/bridge/status`, { headers: { "x-ye-bridge-token": token } })).json();
  return (st.wallets || []).map((w) => w.id);
}

test("unset BRIDGE_WALLETS keeps the default wallet1 alone", async () => {
  const env = { ...process.env };
  delete env.BRIDGE_WALLETS;
  const { proc, dir, port } = await bootBridge({});
  try {
    assert.ok(port, "bridge child came up");
    assert.deepEqual(await walletIds(port), ["wallet1"]);
  } finally { proc.kill("SIGTERM"); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("BRIDGE_WALLETS=wallet3 serves only wallet3", async () => {
  const { proc, dir, port } = await bootBridge({ BRIDGE_WALLETS: "wallet3" });
  try {
    assert.ok(port, "bridge child came up");
    assert.deepEqual(await walletIds(port), ["wallet3"]);
  } finally { proc.kill("SIGTERM"); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("BRIDGE_WALLETS can still name wallet1 explicitly alongside others", async () => {
  const { proc, dir, port } = await bootBridge({ BRIDGE_WALLETS: "wallet1,wallet3" });
  try {
    assert.ok(port, "bridge child came up");
    assert.deepEqual(await walletIds(port), ["wallet1", "wallet3"]);
  } finally { proc.send ? null : null; proc.kill("SIGTERM"); fs.rmSync(dir, { recursive: true, force: true }); }
});

// Bridge LNURL resolve (/bridge/resolve): user-supplied endpoints are fetched
// hop by hop through guardedUrl, and non-loopback hops go through the shared
// public fetch. Private and loopback https targets must be refused before any
// connection; loopback http stays available for local development endpoints.
// Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let proc, base, token, mockPort;
const mock = http.createServer((req, res) => {
  const port = mock.address().port;
  if (req.url.startsWith("/redir")) {
    res.writeHead(302, { Location: "https://192.168.1.10/evil" });
    return res.end();
  }
  if (req.url.startsWith("/meta")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({
      tag: "payRequest",
      callback: `http://127.0.0.1:${port}/cb`,
      minSendable: 1000, maxSendable: 100000000,
      metadata: JSON.stringify([["text/plain", "local test"]]),
    }));
  }
  if (req.url.startsWith("/cb")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ pr: "lnbc1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq" }));
  }
  res.writeHead(404); res.end();
});

async function bootBridge(dir) {
  const fake = path.join(dir, "wavecli-fake.mjs");
  fs.writeFileSync(fake, `#!/usr/bin/env node\nconsole.log("{}");\n`);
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
  const childProc = spawn("node", [child], {
    cwd: root,
    env: { ...process.env, YEBENTE_BRIDGE: "1", WAVE_CLI: fake, JOBS_ALLOW_LOCAL: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const port = await new Promise((resolve) => {
    let out = "";
    const timer = setTimeout(() => resolve(null), 8000);
    childProc.stdout.on("data", (d) => {
      out += d;
      const m = out.match(/PORT (\d+)/);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    childProc.on("exit", () => { clearTimeout(timer); resolve(null); });
  });
  return { childProc, port };
}

before(async () => {
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  mockPort = mock.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-lnurl-test-"));
  const booted = await bootBridge(dir);
  proc = booted.childProc;
  assert.ok(booted.port, "bridge child came up");
  base = `http://127.0.0.1:${booted.port}`;
  token = (await (await fetch(`${base}/bridge/session`)).json()).token;
  assert.ok(token, "session token issued");
});

after(() => {
  if (proc) proc.kill("SIGTERM");
  mock.close();
});

async function resolve(input, amt) {
  const body = amt === undefined ? { input } : { input, amt };
  const r = await fetch(`${base}/bridge/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-ye-bridge-token": token },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

test("https to a private IP literal is refused before any connection", async () => {
  const r = await resolve("https://192.168.1.10/.well-known/lnurlp/bob");
  assert.equal(r.status, 400);
});

test("https to loopback is refused (loopback stays http-only, for local dev)", async () => {
  const r = await resolve(`https://127.0.0.1:${mockPort}/meta`);
  assert.equal(r.status, 400);
});

test("a redirect onto a private address is refused hop by hop", async () => {
  const r = await resolve(`http://127.0.0.1:${mockPort}/redir`);
  assert.equal(r.status, 502);
  assert.match(r.body.error || "", /redirected somewhere unsafe/);
});

test("loopback http metadata and callback still resolve end to end", async () => {
  const meta = await resolve(`http://127.0.0.1:${mockPort}/meta`);
  assert.equal(meta.status, 200);
  assert.equal(meta.body.kind, "metadata");
  const inv = await resolve(`http://127.0.0.1:${mockPort}/meta`, 1000);
  assert.equal(inv.status, 200);
  assert.match(inv.body.invoice || "", /^lnbc1/);
  assert.equal(inv.body.amountSat, 1000);
});

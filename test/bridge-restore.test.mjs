// Bridge Wavelength restore: the localhost token endpoint creates the
// wallet from a mnemonic file via wavecli create --recover, with the
// password on stdin only, and never echoes words or password back.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const sha = (s) => createHash("sha256").update(s).digest("hex");

const FAKE = `#!/usr/bin/env node
import fs from "node:fs";
import { createHash } from "node:crypto";
let input = "";
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  const a = process.argv.slice(2);
  const joined = a.join(" ");
  const rec = process.env.FAKE_RECORD;
  if (joined.includes("getinfo")) {
    console.log(JSON.stringify({ wallet_state: fs.existsSync(rec) ? "WALLET_STATE_READY" : "WALLET_STATE_NOT_CREATED", network: "signet" }));
    return;
  }
  if (joined.includes("create")) {
    const i = a.indexOf("--mnemonic-file");
    const mf = i >= 0 ? a[i + 1] : "";
    const words = mf && fs.existsSync(mf) ? fs.readFileSync(mf, "utf8") : "";
    fs.writeFileSync(rec, JSON.stringify({
      argv: a,
      stdinHash: createHash("sha256").update(input).digest("hex"),
      wordsHash: createHash("sha256").update(words).digest("hex"),
      wordsFile: mf,
      wordsExisted: !!words,
    }));
    console.log(JSON.stringify({ ok: true }));
    return;
  }
  console.log("{}");
});
`;

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ye-restore-test-"));
  const fake = path.join(dir, "wavecli-fake.mjs");
  fs.writeFileSync(fake, FAKE);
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
  const record = path.join(dir, "record.json");
  const pwFile = path.join(dir, "w1.pass");
  fs.writeFileSync(pwFile, "oldpassword1\n", { mode: 0o600 });
  const proc = spawn("node", [child], {
    cwd: root,
    env: { ...process.env, YEBENTE_BRIDGE: "1", WAVE_CLI: fake, BRIDGE_WALLETS: "wallet1",
      BRIDGE_W1_DATADIR: path.join(dir, "w1"), BRIDGE_W1_PASSWORD_FILE: pwFile, FAKE_RECORD: record },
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
  });
  assert.ok(port, "bridge booted");
  return { dir, record, pwFile, proc, base: `http://127.0.0.1:${port}` };
}

const WORDS = Array(24).fill("alpha").join(" ");
const PW = "correct horse battery";

test("restore requires the session token, 24 words and an 8+ character password", async (t) => {
  const b = await boot();
  t.after(() => { try { b.proc.kill("SIGKILL"); } catch { /* gone */ } });
  const noTok = await fetch(b.base + "/bridge/wallet1/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mnemonic: WORDS, password: PW }) });
  assert.equal(noTok.status, 401, "no token, no restore");
  const sess = await (await fetch(b.base + "/bridge/session")).json();
  assert.ok(sess.token, "session token issued to loopback");
  const post = (body) => fetch(b.base + "/bridge/wallet1/restore", { method: "POST", headers: { "Content-Type": "application/json", "x-ye-bridge-token": sess.token }, body: JSON.stringify(body) });
  assert.equal((await post({ mnemonic: "alpha alpha alpha", password: PW })).status, 400, "short mnemonic refused");
  assert.equal((await post({ mnemonic: WORDS, password: "short" })).status, 400, "short password refused");
  assert.ok(!fs.existsSync(b.record), "wavecli create never ran for invalid input");
});

test("restore runs wavecli create with mnemonic file and stdin password, echoes neither", async (t) => {
  const b = await boot();
  t.after(() => { try { b.proc.kill("SIGKILL"); } catch { /* gone */ } });
  const sess = await (await fetch(b.base + "/bridge/session")).json();
  const res = await fetch(b.base + "/bridge/wallet1/restore", { method: "POST", headers: { "Content-Type": "application/json", "x-ye-bridge-token": sess.token }, body: JSON.stringify({ mnemonic: WORDS, password: PW }) });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  assert.ok(!text.includes("alpha"), "response never echoes the mnemonic");
  assert.ok(!text.includes(PW), "response never echoes the password");
  const rec = JSON.parse(fs.readFileSync(b.record, "utf8"));
  assert.ok(rec.argv.includes("--recover") && rec.argv.includes("--password-stdin") && rec.argv.includes("--mnemonic-file") && rec.argv.includes("--timeout=0"), "create runs with recover, mnemonic file, stdin password and no RPC deadline");
  assert.ok(!rec.argv.join(" ").includes(PW), "password never in argv");
  assert.ok(!rec.argv.join(" ").includes("alpha"), "mnemonic never in argv");
  assert.equal(rec.stdinHash, sha(PW + "\n"), "password delivered on stdin");
  assert.equal(rec.wordsHash, sha(WORDS + "\n"), "mnemonic file carried the words");
  assert.ok(rec.wordsExisted, "temp words file existed during create");
  assert.ok(!fs.existsSync(rec.wordsFile), "temp words file deleted after restore");
  assert.equal(fs.readFileSync(b.pwFile, "utf8").trim(), PW, "operator password file updated to the new password");
});

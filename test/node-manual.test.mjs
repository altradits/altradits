// deploy/node-manual.sh: the hand-run wrapper pins. The script unloads the
// agent first (no data-lock fight), stops gracefully, probes with the
// read-only key only, runs LND in the foreground, and puts supervision back
// on every exit path. Run: node --test test/node-manual.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.join(import.meta.dirname, "..");
const sh = fs.readFileSync(path.join(root, "deploy/node-manual.sh"), "utf8");
const code = sh.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");

test("node-manual.sh parses", () => {
  execFileSync("sh", ["-n", path.join(root, "deploy/node-manual.sh")]);
});

test("supervision goes off before LND starts by hand", () => {
  assert.ok(sh.indexOf("launchctl bootout") !== -1, "unloads the agent");
  assert.ok(sh.indexOf("launchctl bootout") < sh.indexOf('"$LND_BIN"'), "unload comes before the hand start");
});

test("every exit path puts supervision back", () => {
  assert.ok(sh.includes("trap back_to_supervised EXIT"), "EXIT trap restores supervision");
  assert.ok(sh.includes("trap 'back_to_supervised; exit 0' INT TERM HUP"), "interrupt, terminate and hangup restore it too");
  assert.ok(sh.includes('launchctl bootstrap "gui/$IDN" "$PLIST"'), "restore path bootstraps the agent");
});

test("stops are graceful and probes read-only", () => {
  assert.ok(sh.includes('lncli --lnddir="$LNDDIR" --network=mainnet stop'), "graceful stop carries the node directory");
  assert.ok(sh.includes('--macaroonpath="$RO_MAC" getinfo'), "liveness probe uses the read-only key");
  assert.doesNotMatch(code, /kill -9|pkill|killall/, "never force-kills");
  assert.doesNotMatch(code, /admin\.macaroon/, "never touches the admin macaroon");
});

test("settings stay overridable for tests", () => {
  for (const v of ["LNDDIR", "LABEL", "PLIST", "LND_BIN"]) assert.ok(sh.includes(`${v}="\${${v}:-`), `${v} keeps its default override`);
});

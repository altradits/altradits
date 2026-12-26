// deploy/prune-branches.sh (#750): dry-run lists gone-remote branches and
// stashes without deleting; --delete takes explicit names and refuses
// anything unmerged, current, worktree-bound, or still tracked.
// Run: node --test test/prune-branches.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "deploy/prune-branches.sh");
const git = (args, cwd) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
const run = (args, cwd) => {
  try { return { status: 0, out: execFileSync("sh", [script, ...args], { cwd, encoding: "utf8" }) }; }
  catch (err) { return { status: err.status ?? 1, out: `${err.stdout || ""}${err.stderr || ""}` }; }
};
const branches = (cwd) => git(["branch", "--format=%(refname:short)"], cwd).split("\n").map((s) => s.trim()).filter(Boolean);

// A fixture repo: main plus one merged gone-remote branch, one unmerged
// gone-remote branch, and a stash.
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "altradits-prune-"));
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "altradits-prune-remote-"));
  git(["init", "-b", "main", "."], dir);
  git(["init", "--bare", "."], bare);
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  git(["add", "a.txt"], dir);
  git(["commit", "-m", "base"], dir);
  git(["remote", "add", "origin", bare], dir);
  git(["push", "-u", "origin", "main"], dir);
  for (const b of ["gone-merged", "gone-wip"]) {
    git(["checkout", "-b", b], dir);
    fs.writeFileSync(path.join(dir, `${b}.txt`), "x\n");
    git(["add", "."], dir);
    git(["commit", "-m", b], dir);
    git(["push", "-u", "origin", b], dir);
  }
  git(["checkout", "-q", "main"], dir);
  git(["merge", "--ff-only", "gone-merged"], dir);
  git(["push", "origin", "--delete", "gone-merged", "gone-wip"], dir);
  git(["fetch", "--prune", "origin"], dir);
  fs.writeFileSync(path.join(dir, "a.txt"), "a\nmore\n");
  git(["stash", "push", "-m", "wip-stash"], dir);
  return dir;
}

test("dry run lists candidates and stashes, deletes nothing", () => {
  const dir = fixture();
  const r = run([], dir);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /gone-merged gone merged/, "merged candidate listed");
  assert.match(r.out, /gone-wip gone unmerged/, "unmerged candidate flagged, not offered");
  assert.match(r.out, /wip-stash/, "stash reported, never deleted");
  assert.deepEqual(branches(dir).sort(), ["gone-merged", "gone-wip", "main"], "nothing deleted");
});

test("--delete removes a verified branch, refuses the rest", () => {
  const dir = fixture();
  assert.equal(run(["--delete"], dir).status, 2, "no names: refused");
  assert.equal(run(["--delete", "gone-wip"], dir).status, 1, "unmerged: refused");
  assert.equal(run(["--delete", "main"], dir).status, 1, "main: refused");
  assert.equal(run(["--delete", "nope"], dir).status, 1, "unknown: refused");
  assert.ok(branches(dir).includes("gone-wip"), "refused branch stays");
  const ok = run(["--delete", "gone-merged"], dir);
  assert.equal(ok.status, 0, ok.out);
  assert.ok(!branches(dir).includes("gone-merged"), "verified branch gone");
});

test("--delete refuses the checked-out and worktree-bound branches", () => {
  const dir = fixture();
  git(["checkout", "-q", "gone-wip"], dir);
  assert.match(run(["--delete", "gone-wip"], dir).out, /checked-out/, "current branch refused");
  git(["checkout", "-q", "main"], dir);
  const wt = path.join(path.dirname(dir), `${path.basename(dir)}-wt`);
  git(["worktree", "add", wt, "-b", "wt-branch"], dir);
  assert.match(run(["--delete", "wt-branch"], dir).out, /worktree-bound/, "worktree branch refused");
  assert.ok(branches(dir).includes("wt-branch"), "worktree branch stays");
});

test("outside a git repository it exits 2", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "altradits-prune-norepo-"));
  assert.equal(run([], dir).status, 2);
});

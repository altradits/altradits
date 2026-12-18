// Refresh loop: live merge state lands as factual followup lines, the inbox
// shows only new replies, and seen state survives reruns. GitHub is fully
// mocked: a fixture fetcher answers per endpoint, so no test touches the
// network. The inbox file schema is pinned here.
// Run: node --test test/refresh.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-refresh-")));
for (const k of ["GITHUB_TOKEN", "UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR"]) delete process.env[k];
const { VERSION } = await import("../services/tracker/lib/tracker.js");
const R = await import("../lib/refresh.js");
const { refreshStates, applyEdits, buildInbox } = await import("../lib/reviewlog.js");

const entry = (over = {}) => ({
  repo: "octo/demo", number: 1, kind: "review", date: "2026-12-01", commit: "abc1234",
  title: "fix: thing", claim: "It works.", author: "octocat", pain: "Broke.",
  before: "Red.", after: "Green.", ran: [{ run: "t", saw: "s", why: "w" }],
  note: "N.", lesson: "L.", gap: "G.", followup: null, mergedBy: null,
  comment: "https://github.com/octo/demo/pull/1#issuecomment-1", ...over,
});

test("tracker cache shape unchanged", () => {
  assert.equal(VERSION, 11, "bump only when the cached result shape changes");
});

test("pairs collapse repeats and keep the latest day", () => {
  const pairs = R.pairsFromReviews([
    entry({ number: 1, kind: "review", date: "2026-12-01" }),
    entry({ number: 1, kind: "review", date: "2026-12-03" }),
    entry({ number: 2, kind: "research", date: "2026-12-02" }),
  ]);
  assert.equal(pairs.length, 2);
  assert.deepEqual(pairs[0], { repo: "octo/demo", number: 1, isPR: true, since: "2026-12-03" });
  assert.deepEqual(pairs[1], { repo: "octo/demo", number: 2, isPR: false, since: "2026-12-02" });
});

test("live fetch maps merged, open and closed fixtures", async () => {
  const calls = [];
  const gh = async (p) => {
    calls.push(p);
    if (p === "/repos/octo/demo/pulls/1") return { state: "closed", merged_at: "2026-12-10T10:00:00Z", merged_by: { login: "boss" }, closed_at: "2026-12-10T10:00:00Z" };
    if (p === "/repos/octo/demo/pulls/2") return { state: "open", merged_at: null, merged_by: null, closed_at: null };
    if (p === "/repos/octo/demo/issues/3") return { state: "closed", closed_at: "2026-12-09T10:00:00Z" };
    throw new Error(`unexpected ${p}`);
  };
  const live = await R.fetchLive(gh, [
    { repo: "octo/demo", number: 1, isPR: true },
    { repo: "octo/demo", number: 2, isPR: true },
    { repo: "octo/demo", number: 3, isPR: false },
  ]);
  assert.deepEqual(live.get("octo/demo#1"), { mergedAt: "2026-12-10T10:00:00Z", mergedBy: "boss", state: "closed", closedAt: "2026-12-10T10:00:00Z" });
  assert.equal(live.get("octo/demo#2").mergedAt, null);
  assert.equal(live.get("octo/demo#3").state, "closed");
  assert.ok(!calls.some((c) => c.includes("/pulls/3/")), "issue pairs never hit the pulls endpoint");
});

test("a failing pair skips with onError, throws without", async () => {
  const gh = async () => { throw new Error("GitHub 500"); };
  const pairs = [{ repo: "octo/demo", number: 1, isPR: true }];
  await assert.rejects(R.fetchLive(gh, pairs), /GitHub 500/);
  const warned = [];
  const live = await R.fetchLive(gh, pairs, (p, e) => warned.push([p.number, e.message]));
  assert.equal(live.size, 0);
  assert.deepEqual(warned, [[1, "GitHub 500"]]);
});

test("merged and closed land as factual lines; current entries untouched", () => {
  const live = new Map([
    ["octo/demo#1", { mergedAt: "2026-12-10T10:00:00Z", mergedBy: "boss", state: "closed", closedAt: "2026-12-10T10:00:00Z" }],
    ["octo/demo#2", { mergedAt: null, mergedBy: null, state: "open", closedAt: null }],
    ["octo/demo#3", { mergedAt: null, mergedBy: null, state: "closed", closedAt: "2026-12-09T10:00:00Z" }],
    ["octo/demo#4", { mergedAt: "2026-12-10T10:00:00Z", mergedBy: "boss", state: "closed", closedAt: "2026-12-10T10:00:00Z" }],
  ]);
  const reviews = [
    entry({ number: 1 }),
    entry({ number: 2 }),
    entry({ number: 3, kind: "research", commit: null, comment: "https://github.com/octo/demo/issues/3#issuecomment-3" }),
    entry({ number: 4, followup: "Merged Dec 10; verified.", mergedBy: "boss", comment: "https://github.com/octo/demo/pull/4#issuecomment-4" }),
  ];
  const { edits, hints } = refreshStates(reviews, live);
  assert.equal(edits.length, 2, "open and already-marked stay untouched");
  const merged = edits.find((e) => e.comment.includes("/pull/1#"));
  assert.equal(merged.followup, "Merged Dec 10.");
  assert.equal(merged.mergedBy, "boss");
  const closed = edits.find((e) => e.comment.includes("/issues/3#"));
  assert.equal(closed.followup, "Closed unmerged Dec 9.");
  assert.equal(hints.length, 1, "closed lines ask a human for the cause");
});

test("applyEdits rewrites only the followup lines", async () => {
  const { renderEntry } = await import("../lib/reviewlog.js");
  const a = entry({ number: 1 });
  const b = entry({ number: 2, comment: "https://github.com/octo/demo/pull/2#issuecomment-2" });
  const src = `export const REVIEWS = [\n${renderEntry(a)}\n${renderEntry(b)}\n];\n`;
  const out = applyEdits(src, [{ comment: a.comment, followup: "Merged Dec 10.", mergedBy: "boss" }]);
  assert.ok(out.includes('followup: "Merged Dec 10.", mergedBy: "boss",'));
  assert.ok(out.includes("followup: null, mergedBy: null,"), "the other entry untouched");
  assert.equal(out.split("followup:").length - 1, 2, "no lines added or lost");
  assert.throws(() => applyEdits(src, [{ comment: "https://github.com/x/y/pull/9#issuecomment-9", followup: "z", mergedBy: null }]), /comment not found/);
});

test("mentions keep replies, drop own and old, newest first", async () => {
  const calls = [];
  const gh = async (p) => {
    calls.push(p);
    if (p.endsWith("/issues/1/comments?per_page=100")) {
      return [
        { id: 11, html_url: "https://github.com/octo/demo/pull/1#issuecomment-11", user: { login: "altradits" }, body: "my report", created_at: "2026-12-01T10:00:00Z" },
        { id: 12, html_url: "https://github.com/octo/demo/pull/1#issuecomment-12", user: { login: "friend" }, body: "@altradits thanks, landed", created_at: "2026-12-03T10:00:00Z" },
        { id: 10, html_url: "https://github.com/octo/demo/pull/1#issuecomment-10", user: { login: "old" }, body: "@altradits early", created_at: "2026-11-30T10:00:00Z" },
      ];
    }
    if (p.endsWith("/pulls/1/reviews?per_page=100")) {
      return [{ id: 21, html_url: "https://github.com/octo/demo/pull/1#pullrequestreview-21", user: { login: "rev" }, body: "@altradits approved", submitted_at: "2026-12-04T10:00:00Z" }];
    }
    throw new Error(`unexpected ${p}`);
  };
  const items = await R.fetchMentions(gh, [{ repo: "octo/demo", number: 1, isPR: true, since: "2026-12-01" }]);
  assert.deepEqual(items.map((i) => i.author), ["rev", "friend"], "own and pre-review rows gone, newest first");
  assert.ok(items.every((i) => i.url && i.at && i.body));
});

test("inbox shows only unseen, then suppresses repeats", () => {
  const items = [
    { url: "https://github.com/octo/demo/pull/1#issuecomment-12", author: "friend", body: "@altradits thanks", repo: "octo/demo", number: 1, at: "2026-12-03T10:00:00Z" },
    { url: "https://github.com/octo/demo/pull/1#issuecomment-13", author: "me", body: "mine", repo: "octo/demo", number: 1, at: "2026-12-04T10:00:00Z" },
  ];
  const first = buildInbox(items, [], "altradits");
  assert.equal(first.fresh.length, 1, "unmentioned and own rows never surface");
  assert.equal(first.fresh[0].author, "friend");
  assert.ok(first.fresh[0].excerpt.length <= 160);
  const again = buildInbox(items, first.urls, "altradits");
  assert.equal(again.fresh.length, 0, "second run shows nothing new");
});

test("inbox file schema pins version, time and seen urls", () => {
  const text = R.writeSeen(["https://github.com/x#1", "https://github.com/x#1"], "2026-12-11T10:00:00Z");
  const d = JSON.parse(text);
  assert.equal(d.version, 1);
  assert.equal(d.updatedAt, "2026-12-11T10:00:00Z");
  assert.deepEqual(d.seen, ["https://github.com/x#1"], "deduped");
  assert.deepEqual(R.readSeen(text), ["https://github.com/x#1"]);
  assert.deepEqual(R.readSeen(""), []);
  assert.deepEqual(R.readSeen("{broken"), []);
  assert.deepEqual(R.readSeen('{"version":2,"seen":[]}'), [], "unknown versions restart clean");
});

test("refresh command plans and writes through fixtures, then goes quiet", async () => {
  const cli = await import("../bin/log-review.mjs");
  const { renderEntry } = await import("../lib/reviewlog.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "altradits-refresh-e2e-"));
  fs.mkdirSync(path.join(dir, "services/tracker/data"), { recursive: true });
  fs.mkdirSync(path.join(dir, "data"));
  const a = entry({ number: 1 });
  fs.writeFileSync(path.join(dir, "services/tracker/data/reviews.js"), `export const REVIEWS = [\n${renderEntry(a)}\n];\n`);
  const gh = async (p) => {
    if (p === "/repos/octo/demo/pulls/1") return { state: "closed", merged_at: "2026-12-10T10:00:00Z", merged_by: { login: "boss" }, closed_at: "2026-12-10T10:00:00Z" };
    if (p.endsWith("/comments?per_page=100")) return [];
    if (p.endsWith("/reviews?per_page=100")) return [];
    throw new Error(`unexpected ${p}`);
  };
  await cli.cmdRefresh({ dryRun: true, root: dir }, gh);
  assert.ok(!fs.existsSync(path.join(dir, "data/inbox.json")), "dry run writes nothing");
  await cli.cmdRefresh({ dryRun: false, root: dir }, gh);
  const after = fs.readFileSync(path.join(dir, "services/tracker/data/reviews.js"), "utf8");
  assert.ok(after.includes('followup: "Merged Dec 10.", mergedBy: "boss",'));
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, "data/inbox.json"), "utf8")).version === 1);
});

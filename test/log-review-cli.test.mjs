// Review log CLI: validation rejects each bad field, inserts are byte-stable
// apart from the added lines, legends add idempotently, and the guide update
// keeps what T10 asserts. The end-to-end test logs a fixture entry through
// the real binary into a temp copy, then checks the temp files against the
// same rules test/reviews.test.mjs, test/legends.test.mjs and T10 enforce.
// Run: node --test test/log-review-cli.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-log-review-")));
for (const k of ["GITHUB_TOKEN", "UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR"]) delete process.env[k];
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const cli = await import("../bin/log-review.mjs");
const { VERSION } = await import("../services/tracker/lib/tracker.js");

const good = () => ({
  repo: "lightningnetwork/lnd", number: 99999, kind: "review", date: "2026-12-11",
  commit: "abc1234", title: "test: fixture entry", claim: "It passes.",
  author: "newbot", pain: "Hand edits drift.", before: "Slow.",
  after: "Fast.", ran: [{ run: "echo hi", saw: "hi", why: "Prove it." }],
  note: "Fine.", lesson: "Automate it.", gap: "Checked twice.",
  comment: "https://github.com/lightningnetwork/lnd/pull/99999#issuecomment-9",
});

test("tracker cache shape unchanged", () => {
  assert.equal(VERSION, 11, "bump only when the cached result shape changes");
});

test("validation accepts a good entry and names every bad field", () => {
  assert.ok(cli.checkEntry(good()).entry, "good entry passes");
  const bad = (patch) => cli.checkEntry({ ...good(), ...patch }).errors.join(" | ");
  assert.match(bad({ repo: "nope" }), /repo:/);
  assert.match(bad({ number: 0 }), /number:/);
  assert.match(bad({ number: 1.5 }), /number:/);
  assert.match(bad({ kind: "maybe" }), /kind:/);
  assert.match(bad({ date: "11-12-2026" }), /date:/);
  assert.match(bad({ date: "2026-02-30" }), /date:/);
  assert.match(bad({ commit: "xyz" }), /commit:/);
  assert.match(bad({ commit: "ABC1234" }), /commit:/);
  assert.match(bad({ kind: "research", commit: "abc1234" }), /commit:/);
  for (const k of ["title", "claim", "pain", "before", "after", "note", "lesson", "gap"]) {
    assert.match(bad({ [k]: "  " }), new RegExp(`^${k}:`), `${k} blank refused`);
    assert.match(bad({ [k]: "a < b" }), new RegExp(`^${k}:`), `${k} angle brackets refused`);
    assert.match(bad({ [k]: "fish & chips" }), new RegExp(`^${k}:`), `${k} ampersand refused`);
  }
  assert.match(bad({ author: "not a login!" }), /author:/);
  assert.match(bad({ ran: [] }), /ran:/);
  assert.match(bad({ ran: [{ run: "x", saw: "y" }] }), /ran\[0\]\.why/);
  assert.match(bad({ comment: "https://example.com/x" }), /comment:/);
  assert.match(bad({ comment: "https://github.com/lightningnetwork/lnd/pull/1#issuecomment-1" }), /comment: that page is not/);
  assert.match(bad({ mergedBy: "not a login!" }), /mergedBy:/);
});

test("research entries skip the commit; em-dashes become commas", () => {
  const r = { ...good(), kind: "research", commit: null, comment: "https://github.com/lightningnetwork/lnd/issues/99999#issuecomment-9" };
  const { entry, errors } = cli.checkEntry(r);
  assert.ok(entry && !errors, "research without commit passes");
  assert.equal(entry.commit, null);
  const d = cli.checkEntry({ ...good(), note: "slow — no, instant" });
  assert.equal(d.entry.note, "slow, no, instant");
});

test("insertion appends one block and touches nothing else", async () => {
  const { renderEntry } = await import("../lib/reviewlog.js");
  const src = `export const REVIEWS = [\n${renderEntry(cli.checkEntry(good()).entry)}\n];\n`;
  const second = { ...good(), number: 100000, comment: "https://github.com/lightningnetwork/lnd/pull/100000#issuecomment-10" };
  const block = renderEntry(cli.checkEntry(second).entry);
  const out = cli.insertBeforeEnd(src, block, "t");
  assert.equal(out, `${src.slice(0, -3)}${block}];\n`, "old bytes intact, block spliced before the anchor");
  assert.ok(out.includes("number: 99999") && out.includes("number: 100000"));
  assert.throws(() => cli.insertBeforeEnd("no anchor here", "x", "t"), /not unique/);
  assert.throws(() => cli.insertBeforeEnd("a\n];\nb\n];\n", "x", "t"), /not unique/);
});

test("legend add is idempotent", async () => {
  const { ensureLegend } = await import("../lib/reviewlog.js");
  const src = `export const LEGENDS = [\n  { login: "octocat", name: null, project: "lnd", x: null },\n];\n`;
  const first = ensureLegend(src, { login: "newbot", name: null, project: "lnd" });
  assert.equal(first.added, true);
  assert.ok(first.src.includes('login: "newbot"'));
  const again = ensureLegend(first.src, { login: "newbot", name: "New Bot", project: "lnd" });
  assert.equal(again.added, false, "second add changes nothing");
  assert.equal(again.src, first.src);
  const existing = ensureLegend(src, { login: "octocat", name: "X", project: "lnd" });
  assert.equal(existing.added, false);
});

const GUIDE = `<p class="lead">The method behind 2 tested reviews. Borrow it for your first one.</p>
<p class="intro">This method comes from the <a href="/tracker">public review log</a>: 2 reviews, 2026-12-01 to 2026-12-02, each tested on a real machine.</p>
<h2>2 lessons from the log</h2>
<ol class="check">
<li><b>Test first..</b> fix: thing<br><small>2026-12-01 · octo/demo #1</small><br><small><a href="https://altradits.com/tracker#review-octo-demo-1">Review entry</a> · <a href="https://github.com/octo/demo/pull/1#issuecomment-1">Proof on GitHub</a></small></li>
<li><b>Look first..</b> triage: other thing<br><small>2026-12-02 · octo/demo #2</small><br><small><a href="https://altradits.com/tracker#review-octo-demo-2">Review entry</a> · <a href="https://github.com/octo/demo/issues/2#issuecomment-2">Proof on GitHub</a></small></li>
</ol>
<h2>Small rules that held up</h2>`;

test("guide update keeps count, span and one citation per entry (T10 shape)", () => {
  const reviews = [
    { date: "2026-12-01" },
    { date: "2026-12-02" },
  ];
  const entry = { repo: "octo/demo", number: 3, date: "2026-12-03", title: "feat: third", lesson: "Ship third.",
    comment: "https://github.com/octo/demo/pull/3#issuecomment-3" };
  const { out, count, span } = cli.guideEdits(GUIDE, entry, reviews);
  assert.equal(count, 3);
  assert.equal(span, "2026-12-01 to 2026-12-03");
  assert.ok(out.includes("The method behind 3 tested reviews."));
  assert.ok(out.includes("3 reviews, 2026-12-01 to 2026-12-03, each tested"));
  assert.ok(out.includes("<h2>3 lessons from the log</h2>"));
  assert.ok(out.includes('<b>Ship third..</b> feat: third<br><small>2026-12-03 · octo/demo #3</small>'));
  assert.ok(out.includes("tracker#review-octo-demo-3"));
  assert.ok(out.includes("https://github.com/octo/demo/pull/3#issuecomment-3"));
  const proofs = [...out.matchAll(/href="(https:\/\/github\.com\/[^"]+#(?:issuecomment|pullrequestreview)-[^"]+)"/g)];
  assert.equal(proofs.length, 3, "one proof per entry, as T10 requires");
  assert.throws(() => cli.guideEdits(GUIDE, entry, [{ date: "2026-12-01" }]), /fix the guide first/);
});

test("arg parsing: commands, flags, errors", () => {
  assert.equal(cli.parseArgs([]).command, "log");
  assert.equal(cli.parseArgs(["refresh"]).command, "refresh");
  assert.equal(cli.parseArgs(["--refresh"]).command, "refresh");
  assert.equal(cli.parseArgs(["--json"]).json, true);
  assert.equal(cli.parseArgs(["refresh", "--dry-run"]).dryRun, true);
  assert.ok(cli.parseArgs(["--root", "/tmp/x"]).root.endsWith("x"));
  assert.throws(() => cli.parseArgs(["--bogus"]), /unknown argument/);
  assert.throws(() => cli.parseArgs(["refresh", "--json"]), /--json only logs/);
  assert.throws(() => cli.parseArgs(["--root"]), /needs a directory/);
});

test("end to end: the binary logs a fixture entry into a temp copy", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "altradits-log-e2e-"));
  fs.mkdirSync(path.join(dir, "services/tracker/data"), { recursive: true });
  fs.mkdirSync(path.join(dir, "data"));
  const body = (await import("../lib/reviewlog.js")).renderEntry;
  const r1 = { repo: "octo/demo", number: 1, kind: "review", date: "2026-12-01", commit: "abc1234", title: "fix: thing",
    claim: "It works.", author: "octocat", pain: "It broke.", before: "Red.", after: "Green.",
    ran: [{ run: "make test", saw: "ok", why: "Run it." }], note: "Good.", lesson: "Test first.", gap: "Full suite.",
    followup: null, mergedBy: null, comment: "https://github.com/octo/demo/pull/1#issuecomment-1" };
  fs.writeFileSync(path.join(dir, "services/tracker/data/reviews.js"), `export const REVIEWS = [\n${body(r1)}];\n`);
  fs.writeFileSync(path.join(dir, "services/tracker/data/legends.js"), `export const LEGENDS = [\n  { login: "octocat", name: null, project: "lnd", x: null },\n];\n`);
  fs.writeFileSync(path.join(dir, "lnd-review-guide.html"), GUIDE.replace("2 tested reviews", "1 tested reviews")
    .replace("2 reviews, 2026-12-01 to 2026-12-02", "1 reviews, 2026-12-01 to 2026-12-01")
    .replace("<h2>2 lessons from the log</h2>", "<h2>1 lessons from the log</h2>")
    .replace(/<li><b>Look first\..*?<\/li>\n/s, ""));
  const entry = { repo: "lightningnetwork/lnd", number: 99999, kind: "review", date: "2026-12-11", commit: "abc1234",
    title: "test: e2e entry", claim: "It logs.", author: "newbot", pain: "Hand edits.", before: "Slow.", after: "Fast.",
    ran: [{ run: "run it", saw: "saw it", why: "Prove it." }], note: "Noted.", lesson: "Log everything.", gap: "E2E gap.",
    comment: "https://github.com/lightningnetwork/lnd/pull/99999#issuecomment-9" };
  const bin = path.join(ROOT, "bin/log-review.mjs");
  const env = { ...process.env };
  delete env.GITHUB_TOKEN;
  const out = execFileSync(process.execPath, [bin, "--json", "--root", dir], { input: JSON.stringify(entry), env, encoding: "utf8" });
  assert.match(out, /now 2/, "entry appended");
  // The temp files satisfy the real rule sets (mirrors reviews.test.mjs test 1).
  const { REVIEWS } = await import(`${pathToFileURL(path.join(dir, "services/tracker/data/reviews.js")).href}?t=e2e`);
  assert.equal(REVIEWS.length, 2);
  for (const r of REVIEWS) {
    assert.match(r.repo, /^[\w-]+\/[\w.-]+$/);
    assert.ok(Number.isInteger(r.number) && r.number > 0);
    assert.ok(["review", "research"].includes(r.kind));
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.title.length > 0 && r.claim.length > 0 && r.pain.length > 0);
    assert.ok(r.before.length > 0 && r.after.length > 0 && r.note.length > 0);
    assert.ok(r.lesson.length > 0 && typeof r.gap === "string" && r.gap.length > 0);
    assert.match(r.author, /^[\w-]+$/);
    assert.ok(r.ran.length > 0 && r.ran.every((t) => t.run && t.saw && t.why));
    assert.match(r.comment, /^https:\/\/github\.com\//);
    if (r.kind === "review") assert.match(r.commit, /^[0-9a-f]{7,40}$/);
    assert.ok(!JSON.stringify(r).includes("\u2014"), "no em-dashes in generated data");
  }
  // Legends rules (mirrors legends.test.mjs test 1).
  const { LEGENDS } = await import(`${pathToFileURL(path.join(dir, "services/tracker/data/legends.js")).href}?t=e2e`);
  assert.equal(LEGENDS.length, 2, "new author added once");
  for (const l of LEGENDS) {
    assert.match(l.login, /^[\w-]+$/);
    assert.ok(l.name === null || l.name.length > 0);
    assert.ok(["lnd", "minmo"].includes(l.project));
    assert.ok(l.x === null || /^[\w]+$/.test(l.x));
  }
  // T10 predicates on the temp guide.
  const html = fs.readFileSync(path.join(dir, "lnd-review-guide.html"), "utf8");
  assert.ok(html.includes(`${REVIEWS.length} reviews`), "count matches");
  const dates = REVIEWS.map((r) => r.date).sort();
  assert.ok(html.includes(`${dates[0]} to ${dates[dates.length - 1]}`), "span matches");
  const proofs = [...html.matchAll(/href="(https:\/\/github\.com\/[^"]+#(?:issuecomment|pullrequestreview)-[^"]+)"/g)].map((m) => m[1]);
  assert.equal(proofs.length, REVIEWS.length, "one proof per entry");
  for (const r of REVIEWS) {
    assert.ok(html.includes(`tracker#review-${r.repo.replace(/[^a-z0-9]+/gi, "-")}-${r.number}`), "anchor linked");
    assert.ok(html.includes(r.lesson), "lesson quoted");
  }
});

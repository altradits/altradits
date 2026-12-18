// Log CLI: validation, rendering, insertion, guide, refresh, and inbox.
// Run: node --test test/log-review.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import {
  validateEntry, sanitize, renderEntry, insertEntry, ensureLegend,
  citation, updateGuide, refreshStates, applyEdits, buildInbox, shortDay,
} from "../lib/reviewlog.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const good = () => ({
  repo: "lightningnetwork/lnd", number: 1, kind: "review", date: "2026-12-11",
  commit: "abc1234", title: "t", claim: "c", author: "someone", pain: "p",
  before: "b", after: "a", ran: [{ run: "r", saw: "s", why: "w" }],
  note: "n", lesson: "l", gap: "g", followup: null, mergedBy: null,
  comment: "https://github.com/lightningnetwork/lnd/pull/1#c",
});

test("sanitize strips em-dashes and trims", () => {
  assert.equal(sanitize("a\u2014b"), "a,b");
  assert.equal(sanitize("  x  "), "x");
});

test("validateEntry accepts a good entry, rejects each bad field", () => {
  assert.deepEqual(validateEntry(good()), []);
  const cases = [
    ["repo", { repo: "nope" }], ["number", { number: 0 }], ["number", { number: 1.5 }],
    ["kind", { kind: "nope" }], ["date", { date: "2026-13-99" }], ["date", { date: "11/12/2026" }],
    ["commit", { commit: "xyz" }], ["commit", { kind: "research", commit: "abc1234" }],
    ["title", { title: "" }], ["claim", { claim: "" }], ["pain", { pain: "" }],
    ["before", { before: "" }], ["after", { after: "" }], ["note", { note: "" }],
    ["lesson", { lesson: "" }], ["gap", { gap: "" }], ["author", { author: "not a login!" }],
    ["ran", { ran: [] }], ["ran", { ran: [{ run: "r", saw: "", why: "w" }] }],
    ["followup", { followup: "" }], ["mergedBy", { mergedBy: "no!" }],
    ["comment", { comment: "https://example.com/x" }],
  ];
  for (const [field, patch] of cases) {
    const bad = validateEntry({ ...good(), ...patch });
    assert.ok(bad.length > 0, `${field} must fail`);
  }
  const dash = good();
  dash.title = "a\u2014b";
  assert.ok(validateEntry(dash).length > 0, "em-dash must fail");
});

test("renderEntry pins the file format exactly", () => {
  const e = {
    repo: "x/y", number: 7, kind: "review", date: "2026-11-22", commit: "abc1234",
    title: "t", claim: "c", author: "zed", pain: "p", before: "b", after: "a",
    ran: [{ run: "r1", saw: "s1", why: "w1" }, { run: "r2", saw: "s2", why: "w2" }],
    note: "n", lesson: "l", gap: "g", followup: null, mergedBy: null,
    comment: "https://github.com/x/y/pull/7#c",
  };
  assert.equal(renderEntry(e), [
    "  {",
    '    repo: "x/y", number: 7, kind: "review",',
    '    date: "2026-11-22", commit: "abc1234",',
    '    title: "t",',
    '    claim: "c",',
    '    author: "zed",',
    '    pain: "p",',
    '    before: "b",',
    '    after: "a",',
    "    ran: [",
    '      { run: "r1", saw: "s1", why: "w1" },',
    '      { run: "r2", saw: "s2", why: "w2" },',
    "    ],",
    '    note: "n",',
    '    lesson: "l",',
    '    gap: "g",',
    "    followup: null, mergedBy: null,",
    '    comment: "https://github.com/x/y/pull/7#c",',
    "  },",
    "",
  ].join("\n"));
  const research = { ...good(), kind: "research", commit: null };
  assert.ok(renderEntry(research).includes("commit: null,"));
});

test("insertEntry appends at the end anchor only", () => {
  assert.equal(insertEntry("export const X = [\n];\n", "  {a},\n"), "export const X = [\n  {a},\n];\n");
  assert.equal(insertEntry("export const X = [\n];", "  {a},\n"), "export const X = [\n  {a},\n];");
  assert.throws(() => insertEntry("no anchor here", "  {a},\n"), /anchor/);
});

test("ensureLegend adds once and skips repeats", () => {
  const empty = "export const LEGENDS = [\n];\n";
  const first = ensureLegend(empty, { login: "zed", name: null, project: "lnd" });
  assert.equal(first.added, true);
  assert.ok(first.src.includes('  { login: "zed", name: null, project: "lnd", x: null },\n'));
  const again = ensureLegend(first.src, { login: "zed", name: null, project: "lnd" });
  assert.equal(again.added, false);
  assert.equal(again.src, first.src);
  assert.throws(() => ensureLegend(empty, { login: "no!", name: null, project: "lnd" }), /login/);
  assert.throws(() => ensureLegend(empty, { login: "zed", name: null, project: "nope" }), /project/);
});

test("citation matches the guide format with escaped text", () => {
  const M = "·";
  assert.equal(
    citation({ repo: "x/y", number: 7, date: "2026-11-22", title: "T & <s>", lesson: "L", comment: "https://github.com/x/y/pull/7#c" }),
    `<li><b>L.</b> T &amp; &lt;s&gt;<br><small>2026-11-22 ${M} x/y #7</small><br><small><a href="https://altradits.com/tracker#review-x-y-7">Review entry</a> ${M} <a href="https://github.com/x/y/pull/7#c">Proof on GitHub</a></small></li>`);
});

test("updateGuide bumps count, span, and citations", () => {
  const src = '<meta content="from 1 tested reviews."><p>log: 1 reviews, 2026-11-22 to 2026-11-22.</p><a href="https://github.com/x/y/pull/7#c0">Proof on GitHub</a></small></li>';
  const out = updateGuide(src, {
    prevCount: 1, count: 2, prevSpan: "2026-11-22 to 2026-11-22", span: "2026-11-22 to 2026-12-11",
    citation: "<li>NEW</li>", prevProof: "https://github.com/x/y/pull/7#c0",
  });
  assert.ok(out.includes("2 tested reviews"));
  assert.ok(out.includes("2 reviews, 2026-11-22 to 2026-12-11"));
  assert.ok(out.endsWith("</li>\n<li>NEW</li>"));
  assert.throws(() => updateGuide("nothing here", { prevCount: 1, count: 2, prevSpan: "a", span: "b", citation: "c", prevProof: "p" }), /count/);
});

test("shortDay renders Nairobi month and day", () => {
  assert.equal(shortDay("2026-12-10T01:06:23Z"), "Dec 10");
  assert.equal(shortDay("2026-11-27T00:53:53Z"), "Nov 27");
});

test("refreshStates fills only what is missing", () => {
  const reviews = [
    { repo: "a/b", number: 1, comment: "c1", followup: null, mergedBy: null },
    { repo: "a/b", number: 2, comment: "c2", followup: "kept", mergedBy: null },
    { repo: "a/b", number: 3, comment: "c3", followup: null, mergedBy: null },
    { repo: "a/b", number: 4, comment: "c4", followup: null, mergedBy: null },
    { repo: "a/b", number: 5, comment: "c5", followup: null, mergedBy: null },
  ];
  const live = new Map([
    ["a/b#1", { state: "closed", mergedAt: "2026-12-10T01:06:23Z", mergedBy: "m1", closedAt: "2026-12-10T01:06:23Z" }],
    ["a/b#2", { state: "closed", mergedAt: "2026-12-02T22:15:37Z", mergedBy: "m2", closedAt: "2026-12-02T22:15:37Z" }],
    ["a/b#3", { state: "closed", mergedAt: null, mergedBy: null, closedAt: "2026-12-10T02:18:06Z" }],
    ["a/b#4", { state: "open", mergedAt: null, mergedBy: null, closedAt: null }],
  ]);
  const { edits, hints } = refreshStates(reviews, live);
  assert.deepEqual(edits, [
    { comment: "c1", followup: "Merged Dec 10.", mergedBy: "m1" },
    { comment: "c2", followup: "kept", mergedBy: "m2" },
    { comment: "c3", followup: "Closed unmerged Dec 10.", mergedBy: null },
  ]);
  assert.equal(hints.length, 1);
  assert.ok(hints[0].includes("#3"));
});

test("applyEdits rewrites the followup line by comment", () => {
  const src = '  {\n    followup: null, mergedBy: null,\n    comment: "c1",\n  },\n];\n';
  const out = applyEdits(src, [{ comment: "c1", followup: "Merged Dec 10.", mergedBy: "m1" }]);
  assert.ok(out.includes('    followup: "Merged Dec 10.", mergedBy: "m1",\n    comment: "c1",'));
  assert.throws(() => applyEdits(src, [{ comment: "nope", followup: "x", mergedBy: null }]), /not found/);
});

test("buildInbox keeps fresh mentions only", () => {
  const items = [
    { repo: "a/b", number: 1, url: "u1", author: "altradits", at: "t", body: "my own words" },
    { repo: "a/b", number: 1, url: "u2", author: "zed", at: "t", body: "nothing for you" },
    { repo: "a/b", number: 1, url: "u3", author: "zed", at: "t", body: "hi @Altradits, see this" },
    { repo: "a/b", number: 2, url: "u4", author: "zed", at: "t", body: "x".repeat(200) + " altradits" },
  ];
  const { fresh, urls } = buildInbox(items, ["u3"], "altradits");
  assert.deepEqual(fresh.map((f) => f.url), ["u4"]);
  assert.ok(fresh[0].excerpt.length <= 160);
  assert.ok(!fresh[0].excerpt.includes("\n"));
  assert.deepEqual([...urls].sort(), ["u2", "u3", "u4"]);
});

test("CLI --help exits clean", () => {
  const out = execFileSync("node", [path.join(ROOT, "bin/log-review.mjs"), "--help"], { encoding: "utf8" });
  assert.ok(out.includes("log-review"));
});

test("CLI --json logs end to end on a scratch root", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "log-review-"));
  fs.mkdirSync(path.join(tmp, "services/tracker/data"), { recursive: true });
  const seed = { ...good(), number: 7, date: "2026-11-22", author: "seed", comment: "https://github.com/lightningnetwork/lnd/pull/7#issuecomment-0" };
  const { renderEntry: render } = await import("../lib/reviewlog.js");
  fs.writeFileSync(path.join(tmp, "services/tracker/data/reviews.js"), `export const REVIEWS = [\n${render(seed)}];\n`);
  fs.writeFileSync(path.join(tmp, "services/tracker/data/legends.js"), "export const LEGENDS = [\n];\n");
  fs.writeFileSync(path.join(tmp, "lnd-review-guide.html"),
    '<meta content="The method behind 1 tested reviews."><p>log <a href="/tracker">public review log</a>: 1 reviews, 2026-11-22 to 2026-11-22, each tested.</p><h2>1 lessons from the log</h2><a href="https://github.com/lightningnetwork/lnd/pull/7#issuecomment-0">Proof on GitHub</a></small></li>');
  const entry = { ...good(), number: 8, author: "newdev", comment: "https://github.com/lightningnetwork/lnd/pull/8#issuecomment-1" };
  execFileSync("node", [path.join(ROOT, "bin/log-review.mjs"), "--root", tmp, "--json", "--no-test"], { input: JSON.stringify(entry) });
  const mod = await import(pathToFileURL(path.join(tmp, "services/tracker/data/reviews.js")).href);
  assert.equal(mod.REVIEWS.length, 2);
  for (const r of mod.REVIEWS) assert.deepEqual(validateEntry(r), []);
  const guide = fs.readFileSync(path.join(tmp, "lnd-review-guide.html"), "utf8");
  assert.ok(guide.includes("2 tested reviews"));
  assert.ok(guide.includes("2 reviews, 2026-11-22 to 2026-12-11"));
  assert.ok(guide.includes("https://github.com/lightningnetwork/lnd/pull/8#issuecomment-1"));
  const legends = fs.readFileSync(path.join(tmp, "services/tracker/data/legends.js"), "utf8");
  assert.ok(legends.includes('login: "newdev"'));
  fs.rmSync(tmp, { recursive: true, force: true });
});

// Review log: curated test facts stay valid, and the live GitHub join maps
// each entry to merged/open/closed without new API calls.
// Run: node --test test/reviews.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REVIEWS } from "../services/tracker/data/reviews.js";
import { buildReviews } from "../services/tracker/lib/tracker.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const page = fs.readFileSync(path.join(root, "tracker.html"), "utf8") + fs.readFileSync(path.join(root, "assets/tracker.js"), "utf8");

test("every review entry is complete and links to GitHub", () => {
  assert.ok(REVIEWS.length > 0, "the log is backfilled");
  for (const r of REVIEWS) {
    assert.match(r.repo, /^[\w-]+\/[\w.-]+$/, "owner/name");
    assert.equal(typeof r.number, "number");
    assert.ok(r.number > 0);
    assert.ok(["review", "research"].includes(r.kind));
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/, "Nairobi day");
    assert.ok(r.title.length > 0);
    assert.ok(r.claim.length > 0, "the claim under test");
    assert.match(r.author, /^[\w-]+$/, "idea owner's login");
    assert.ok(r.pain.length > 0, "the pain point");
    assert.ok(r.before.length > 0 && r.after.length > 0, "before and after merge");
    assert.ok(r.followup === null || r.followup.length > 0, "followup or null");
    assert.ok(r.mergedBy === null || /^[\w-]+$/.test(r.mergedBy), "merger login or null");
    assert.ok(Array.isArray(r.ran) && r.ran.length > 0, "at least one run");
    for (const t of r.ran) {
      assert.ok(t.run.length > 0 && t.saw.length > 0, "run and saw");
      assert.ok(t.why.length > 0, "why this command");
    }
    assert.ok(r.lesson.length > 0, "one lesson");
    assert.ok(typeof r.gap === "string" && r.gap.length > 0, "the check beyond the PR's own steps");
    assert.match(r.comment, /^https:\/\/github\.com\//, "proof link");
    if (r.kind === "review") assert.match(r.commit, /^[0-9a-f]{7,40}$/, "tested commit");
  }
});

test("live state joins by repo and number; newest first", () => {
  const row = (repo, number, extra = {}) => ({ repo, number, ...extra });
  const out = buildReviews({
    reviewed: [row("lightningnetwork/lnd", 11429, { merged: true, mergedAt: "2026-11-27T00:00:00Z", open: false })],
    commented: [row("minmoto/payment-channels", 56, { merged: false, open: true })],
    issues: [],
  });
  const first = out.filter((r) => r.number === 11429);
  assert.equal(first.length, 2, "both 11429 entries join");
  assert.ok(first.every((r) => r.status === "merged" && r.mergedAt === "2026-11-27T00:00:00Z"));
  assert.equal(out.find((r) => r.number === 56).status, "open");
  assert.equal(out.find((r) => r.number === 11591).status, "unknown", "absent rows stay unknown");
  assert.deepEqual(out.map((r) => r.date), [...out.map((r) => r.date)].sort().reverse(), "newest first");
  assert.ok(out.every((r) => Array.isArray(r.ran) && r.comment && r.gap), "facts and the gap survive the join");
});

test("Detail view header: state badge, title, repo and number, author, commit, date", () => {
  assert.ok(page.includes('const PCLS = { merged: "rpill-merged", open: "rpill-open", closed: "rpill-closed", unknown: "rpill-unknown" }'), "one badge class per state");
  assert.ok(page.includes(".rpill-open{background:#0B7A5F}.rpill-merged{background:#6f42c1}.rpill-closed{background:#B3352B}"), "Open green, Merged purple, Closed red");
  assert.ok(page.includes('<span class="rpill ${PCLS[r.status]'), "badge renders from live state");
  assert.ok(page.includes("${esc(r.repo)}#${r.number}"), "repo and number shown");
  assert.ok(page.includes("reviewed ${esc(r.date)}"), "review date shown");
  assert.ok(page.includes("tested <code>${esc(r.commit)}</code>"), "tested commit shown");
  assert.ok(page.includes('Idea by <a href="https://github.com/${esc(r.author)}"'), "idea author linked");
});

test("Detail view sections run in newbie order with before/after panels", () => {
  const order = ["1. What the PR does", "2. Why it matters", "3. Tests run", "4. What the PR was missing", "5. How the review helped the merge"];
  let at = -1;
  for (const h of order) {
    const i = page.indexOf(`<h4>${h}</h4>`);
    assert.ok(i > at, `${h} renders in order`);
    at = i;
  }
  assert.ok(page.includes('<div class="oldnew">'), "old-vs-new panels");
  assert.ok(page.includes("<h5>Before</h5>") && page.includes("<h5>After merge</h5>"), "before and after labelled");
  assert.ok(page.includes(".oldnew{display:grid"), "panels sit side by side");
  assert.ok(page.includes("${r.gap ? `<h4>4. What the PR was missing</h4>"), "the missing section renders from the gap field");
});

test("Detail view timeline: reviewed date, comment link, merged or closed ending", () => {
  assert.ok(page.includes("const timeline = (r) =>"), "one timeline builder");
  assert.ok(page.includes('<ol class="timeline">'), "timeline renders as a list");
  assert.ok(page.includes("Reviewed ${esc(r.date)}"), "reviewed date first");
  assert.ok(page.includes('<a href="${esc(r.comment)}">the review comment</a>'), "comment linked");
  assert.ok(page.includes("Merged${r.mergedAt"), "merged date from the live join");
  assert.ok(page.includes("https://github.com/${esc(r.mergedBy)}"), "merger linked");
  assert.ok(page.includes("Closed without merging."), "closed fallback");
  assert.ok(page.includes("Still open, waiting for a merge."), "open state named");
});

test("Detail view expands one review at a time with named toggles", () => {
  assert.ok(page.includes('data-detail="${ri}"'), "one toggle per review");
  assert.ok(page.includes('aria-label="Show detail: ${esc(r.title)}"'), "toggle named per review");
  assert.ok(page.includes('aria-controls="${rid(r)}-detail-${ri}"'), "toggle controls its own panel");
  assert.ok(page.includes("const setDetail = (btn, show) =>"), "one toggle path");
  assert.ok(page.includes('t.querySelector("button[data-detail]")'), "deep links open the target review");
});

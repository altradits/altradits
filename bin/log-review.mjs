#!/usr/bin/env node
// Review loop CLI: log a review without hand-editing data files, and refresh
// live merge state plus the mentions inbox. Pure text work lives in
// lib/reviewlog.js and lib/refresh.js; this file only prompts, reads stdin,
// writes files, and runs the gates (CSP tag, then the test suite).
//
//   node bin/log-review.mjs                 log one entry, prompted
//   node bin/log-review.mjs --json < e.json log one entry from stdin
//   node bin/log-review.mjs refresh        live state plus inbox
//   ... --dry-run                          print the change, write nothing
//   ... --root <dir>                       operate on a copy (tests)
// Run: npm run log-review | npm run refresh
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateEntry, renderEntry, insertEntry, ensureLegend, citation, updateGuide } from "../lib/reviewlog.js";
import { ghFetch, pairsFromReviews, fetchLive, fetchMentions, readSeen, writeSeen, formatInbox, refreshStates, applyEdits, buildInbox } from "../lib/refresh.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_ROOT = path.join(HERE, "..");
const SELF = "altradits";

// Em-dashes never reach generated text (suite bans them): each becomes a
// comma, then whitespace folds. Uses the real U+2014 code point.
export const stripDashes = (s) => String(s ?? "").replace(/\s*\u2014\s*/g, ", ").replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();

const REPO_RE = /^[\w-]+\/[\w.-]+$/;
const LOGIN_RE = /^[\w-]+$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHA_RE = /^[0-9a-f]{7,40}$/;
const PROOF_RE = /^https:\/\/github\.com\/([\w-]+)\/([\w.-]+)\/(pull|issues)\/(\d+)#(issuecomment|pullrequestreview)-[A-Za-z0-9_-]+$/;

const isDay = (d) => DAY_RE.test(d || "") && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;

// One-line text rules shared by every free field: non-empty, no line breaks,
// no angle brackets or ampersands (the guide quotes these raw, so T10 needs
// them clean; tracker.html escapes them anyway).
const textErr = (v) => {
  if (!v) return "needs words, got blank";
  if (/[\n]/.test(v)) return "one line only, no line breaks";
  if (/[<>]/.test(v)) return "no < or > (the guide quotes this raw)";
  if (/&/.test(v)) return 'no & (write "and"; the guide quotes this raw)';
  return null;
};

const INT_FIELDS = ["title", "claim", "pain", "before", "after", "note", "lesson", "gap"];

// Per-field checks used by the prompts; the peer validator re-checks the
// whole entry before anything is written, so drift fails loudly, never slyly.
export const fieldErr = {
  repo: (v) => (!REPO_RE.test(v) ? "owner/name on GitHub, e.g. lightningnetwork/lnd" : null),
  number: (v) => (!/^\d+$/.test(v) || Number(v) <= 0 ? "a pull request or issue number above 0" : null),
  kind: (v) => {
    const k = v.toLowerCase();
    return k !== "review" && k !== "research" ? '"review" (tested a PR) or "research" (issue research step)' : null;
  },
  date: (v) => (!isDay(v) ? "the Nairobi day posted, YYYY-MM-DD, a real calendar day" : null),
  commit: (v, ctx) => {
    if (ctx.kind !== "review") return null;
    return !SHA_RE.test(v) ? "the tested head commit, 7 to 40 lowercase hex" : null;
  },
  author: (v) => (!LOGIN_RE.test(v) ? "the idea owner's GitHub login" : null),
  comment: (v) => (!PROOF_RE.test(v) ? "the posted GitHub comment URL, ending #issuecomment-... or #pullrequestreview-..." : null),
  followup: (v) => (v === "" ? null : textErr(v)),
  mergedBy: (v) => (v === "" ? null : !LOGIN_RE.test(v) ? "a GitHub login or blank" : null),
};
for (const k of INT_FIELDS) fieldErr[k] = (v) => textErr(v);
fieldErr["ran.run"] = (v) => textErr(v);
fieldErr["ran.saw"] = (v) => textErr(v);
fieldErr["ran.why"] = (v) => textErr(v);

// The comment must prove THIS entry, not just any GitHub page.
export function crossCheck(e) {
  const m = PROOF_RE.exec(e.comment);
  const [owner, name] = e.repo.split("/");
  if (!m || m[1].toLowerCase() !== owner.toLowerCase() || m[2].toLowerCase() !== name.toLowerCase() || Number(m[4]) !== e.number) {
    return `comment: that page is not ${e.repo}#${e.number}`;
  }
  return null;
}

const coerce = (raw) => {
  const v = { ...(raw || {}) };
  const s = (k) => (v[k] === undefined || v[k] === null ? "" : stripDashes(v[k]));
  const out = {
    repo: s("repo"),
    number: /^\d+$/.test(s("number")) ? Number(s("number")) : v.number,
    kind: s("kind").toLowerCase(),
    date: s("date"),
    title: s("title"), claim: s("claim"), author: s("author"),
    pain: s("pain"), before: s("before"), after: s("after"),
    note: s("note"), lesson: s("lesson"), gap: s("gap"),
    comment: s("comment"),
    followup: s("followup") === "" ? null : s("followup"),
    mergedBy: s("mergedBy") === "" ? null : s("mergedBy"),
  };
  out.commit = s("commit") === "" ? null : s("commit");
  out.ran = Array.isArray(v.ran) ? v.ran.map((t) => ({
    run: stripDashes(t?.run ?? ""), saw: stripDashes(t?.saw ?? ""), why: stripDashes(t?.why ?? ""),
  })) : [];
  return out;
};

// Every rule in one place: per-field checks, the repo/number cross-check,
// then the shared validator as backstop. Returns { entry } or { errors }.
export function checkEntry(raw) {
  const e = coerce(raw);
  const errors = [];
  for (const k of ["repo", "number", "kind", "date", "title", "claim", "author", "pain", "before", "after", "note", "lesson", "gap", "comment", "followup", "mergedBy"]) {
    const err = fieldErr[k](k === "number" ? String(e.number ?? "") : k === "kind" ? e.kind : e[k] ?? "", e);
    if (err) errors.push(`${k}: ${err}`);
  }
  if (e.kind === "review") {
    const err = fieldErr.commit(e.commit ?? "", e);
    if (err) errors.push(`commit: ${err}`);
  } else if (e.commit !== null) {
    errors.push("commit: research entries carry no commit (leave it blank)");
  }
  if (!e.ran.length) errors.push("ran: at least one { run, saw, why } triple");
  e.ran.forEach((t, i) => {
    for (const k of ["run", "saw", "why"]) {
      const err = textErr(t[k]);
      if (err) errors.push(`ran[${i}].${k}: ${err}`);
    }
  });
  if (!errors.length) {
    const cross = crossCheck(e);
    if (cross) errors.push(cross);
  }
  if (!errors.length) {
    for (const b of validateEntry(e)) errors.push(`log: ${b}`);
  }
  return errors.length ? { errors } : { entry: e };
}

const usage = () => `review loop: log without hand edits, refresh without stale state
  node bin/log-review.mjs                 log one entry, prompted
  node bin/log-review.mjs --json < e.json log one entry from stdin
  node bin/log-review.mjs refresh         live merge state plus mentions inbox
  flags: --dry-run (print, write nothing)  --root <dir> (operate on a copy)
  --no-test skips the test run (scratch roots only need it)
  (--refresh also refreshes, for the npm script form)`;

// ---- prompting (interactive log)

async function ask(rl, label, optional = false) {
  const v = stripDashes(await rl.question(`${label}${optional ? " (blank skips)" : ""}: `));
  return v;
}

async function askField(rl, key, label, ctx, optional = false) {
  for (;;) {
    const v = await ask(rl, label, optional);
    if (optional && v === "") return "";
    const err = fieldErr[key](v, ctx);
    if (!err) return v;
    output.write(`  ${key}: ${err}\n`);
  }
}

async function promptEntry() {
  const rl = readline.createInterface({ input, output });
  try {
    const raw = {};
    raw.repo = await askField(rl, "repo", "repo owner/name");
    raw.number = await askField(rl, "number", "pull request or issue number");
    raw.kind = (await askField(rl, "kind", 'kind ("review" or "research")')).toLowerCase();
    raw.date = await askField(rl, "date", "Nairobi day posted (YYYY-MM-DD)");
    raw.commit = raw.kind === "review" ? await askField(rl, "commit", "tested head commit", raw) : null;
    for (const k of ["title", "claim", "author", "pain", "before", "after"]) {
      raw[k] = await askField(rl, k, k);
    }
    raw.ran = [];
    for (let i = 0; ; i++) {
      output.write(i === 0 ? "First run (all three needed):\n" : "Another run, or blank to stop:\n");
      const run = await ask(rl, "  run");
      if (run === "") {
        if (!raw.ran.length) {
          output.write("  ran: at least one { run, saw, why } triple\n");
          continue;
        }
        break;
      }
      const runErr = textErr(run);
      if (runErr) {
        output.write(`  ran.run: ${runErr}\n`);
        continue;
      }
      const triple = { run };
      for (const k of ["saw", "why"]) triple[k] = await askField(rl, `ran.${k}`, `  ${k}`);
      raw.ran.push(triple);
    }
    for (const k of ["note", "lesson", "gap"]) raw[k] = await askField(rl, k, k);
    raw.comment = await askField(rl, "comment", "posted GitHub comment URL");
    raw.followup = await askField(rl, "followup", "followup", raw, true);
    raw.mergedBy = await askField(rl, "mergedBy", "merger login", raw, true);
    return raw;
  } finally {
    rl.close();
  }
}

// ---- writes (log)

// Anchor insert that refuses unless the end anchor is unique: the file is
// otherwise byte-identical, never reformatted.
export function insertBeforeEnd(src, block, what) {
  const n = src.split("\n];").length - 1;
  if (n !== 1) throw new Error(`${what}: the end anchor is not unique, refusing to write`);
  return insertEntry(src, block);
}

const lastProofInGuide = (html) => {
  const m = [...html.matchAll(/href="(https:\/\/github\.com\/[^"]+#(?:issuecomment|pullrequestreview)-[^"]+)"/g)];
  if (!m.length) throw new Error("guide: no citation to append after");
  return m[m.length - 1][1];
};

const countOf = (html, re, what) => {
  const n = (html.match(re) || []).length;
  if (n !== 1) throw new Error(`guide: ${what} is not unique, refusing to write`);
};

export function guideEdits(html, entry, reviews) {
  const all = [...reviews, entry];
  const dates = all.map((r) => r.date).sort();
  const count = all.length;
  const span = `${dates[0]} to ${dates[dates.length - 1]}`;
  const li = citation(entry);
  const SPAN_LINE = /public review log<\/a>: (\d+) reviews, (\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}), each tested/g;
  countOf(html, /The method behind \d+ tested reviews\./g, "lead count");
  countOf(html, SPAN_LINE, "count and span line");
  const prev = SPAN_LINE.exec(html);
  if (Number(prev[1]) !== reviews.length) {
    throw new Error(`guide: count says ${prev[1]} but the log holds ${reviews.length}; fix the guide first`);
  }
  const out = updateGuide(html, { prevCount: reviews.length, count, prevSpan: prev[2], span, citation: li, prevProof: lastProofInGuide(html) });
  const lessons = (out.match(/Proof on GitHub<\/a><\/small><\/li>/g) || []).length;
  countOf(out, /<h2>\d+ lessons from the log<\/h2>/g, "lessons heading");
  return { out: out.replace(/<h2>\d+ lessons from the log<\/h2>/, `<h2>${lessons} lessons from the log</h2>`), count, span, li };
}

// Public name for a new legend: fresh from GitHub when a token exists, else
// null. X stays null always: handles come from their GitHub profile by hand.
export async function legendName(login, gh = ghFetch) {
  if (!process.env.GITHUB_TOKEN) return null;
  try {
    const u = await gh(`/users/${login}`);
    const name = typeof u?.name === "string" ? u.name.trim() : "";
    return name || null;
  } catch (err) {
    output.write(`warning: GitHub user lookup failed (${err.message}); name left null\n`);
    return null;
  }
}

const deriveProject = (repo) => {
  const owner = String(repo).split("/")[0].toLowerCase();
  if (owner === "lightningnetwork") return "lnd";
  if (owner === "minmoto") return "minmo";
  return null;
};

function runCSP(root) {
  if (root !== REAL_ROOT) return "(skipped: temp root)";
  execFileSync(process.execPath, [path.join(REAL_ROOT, "deploy/page-csp.mjs")], { stdio: "pipe" });
  return "page policies rewritten";
}

function runTests(files) {
  // files: null runs the full suite; else the named test files. Reports counts
  // even when tests fail (node exits 1; the counts still print).
  const all = files || fs.readdirSync(path.join(REAL_ROOT, "test")).filter((f) => f.endsWith(".test.mjs")).map((f) => `test/${f}`);
  let out;
  try {
    out = execFileSync(process.execPath, ["--test", ...all], { cwd: REAL_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    out = typeof e.stdout === "string" ? e.stdout : "";
  }
  const m = out.match(/ℹ tests (\d+)\nℹ suites \d+\nℹ pass (\d+)\nℹ fail (\d+)/);
  if (!m) throw new Error("could not read test counts");
  return { text: out, tests: Number(m[1]), pass: Number(m[2]), fail: Number(m[3]) };
}

function reportTests() {
  const first = runTests(["test/reviews.test.mjs", "test/legends.test.mjs", "test/seo-ai.test.mjs"]);
  output.write(`gates: ${first.pass}/${first.tests} pass, ${first.fail} fail\n`);
  if (first.fail) throw new Error("gate tests failed; full suite skipped");
  const all = runTests(null);
  output.write(`suite: ${all.pass}/${all.tests} pass, ${all.fail} fail\n`);
  if (all.fail) throw new Error("full suite failed");
}

async function readStdin() {
  let s = "";
  for await (const c of input) s += c;
  return s;
}

async function cmdLog({ json, dryRun, root, noTest }) {
  const raw = json
    ? JSON.parse(await readStdin())
    : input.isTTY
      ? await promptEntry()
      : (() => { throw new Error("no prompt here; pipe JSON with --json"); })();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("one entry object, not a list");
  const { entry, errors } = checkEntry(raw);
  if (!entry) {
    for (const e of errors) output.write(`bad ${e}\n`);
    throw new Error("entry refused");
  }
  const rPath = path.join(root, "services/tracker/data/reviews.js");
  const lPath = path.join(root, "services/tracker/data/legends.js");
  const gPath = path.join(root, "lnd-review-guide.html");
  const rSrc = fs.readFileSync(rPath, "utf8");
  const lSrc = fs.readFileSync(lPath, "utf8");
  const gSrc = fs.readFileSync(gPath, "utf8");
  // Cache-busted: repeated calls in one process must see fresh writes.
  const { REVIEWS } = await import(`${pathToFileURL(rPath).href}?t=${Date.now()}${Math.random()}`);
  const block = renderEntry(entry);
  const rOut = insertBeforeEnd(rSrc, block, "reviews.js");
  let project = deriveProject(entry.repo);
  if (project === null) {
    if (json || !input.isTTY) throw new Error(`project: no legend project known for ${entry.repo} (extend the schema first)`);
    const rl = readline.createInterface({ input, output });
    try {
      for (;;) {
        const p = stripDashes(await rl.question("legend project (lnd or minmo): "));
        if (p === "lnd" || p === "minmo") {
          project = p;
          break;
        }
        output.write("  project: lnd or minmo only (the legend schema knows those two)\n");
      }
    } finally {
      rl.close();
    }
  }
  const name = await legendName(entry.author);
  const legend = ensureLegend(lSrc, { login: entry.author, name, project });
  const guide = guideEdits(gSrc, entry, REVIEWS);
  if (dryRun) {
    output.write(`--- services/tracker/data/reviews.js: append 1 entry (now ${REVIEWS.length + 1})\n${block}\n`);
    output.write(legend.added ? `--- services/tracker/data/legends.js: add ${entry.author}\n` : `--- services/tracker/data/legends.js: ${entry.author} already listed\n`);
    output.write(`--- lnd-review-guide.html: ${guide.count} reviews, ${guide.span}\n${guide.li}\n`);
    return;
  }
  fs.writeFileSync(rPath, rOut);
  if (legend.added) fs.writeFileSync(lPath, legend.src);
  fs.writeFileSync(gPath, guide.out);
  output.write(`wrote reviews.js (+1, now ${REVIEWS.length + 1}), guide (${guide.count} reviews, ${guide.span})${legend.added ? `, legends.js (+${entry.author})` : ""}\n`);
  output.write(`${runCSP(root)}\n`);
  if (root === REAL_ROOT && !noTest) reportTests();
}

// ---- refresh: live state plus inbox

async function cmdRefresh({ dryRun, root }, gh = ghFetch) {
  const rPath = path.join(root, "services/tracker/data/reviews.js");
  const iPath = path.join(root, "data/inbox.json");
  const { REVIEWS } = await import(`${pathToFileURL(rPath).href}?t=${Date.now()}`);
  const pairs = pairsFromReviews(REVIEWS);
  const warn = (p, err) => output.write(`warning: ${p.repo}#${p.number}: ${err.message}; skipped\n`);
  const live = await fetchLive(gh, pairs, warn);
  const { edits, hints } = refreshStates(REVIEWS, live);
  const rSrc = fs.readFileSync(rPath, "utf8");
  const items = await fetchMentions(gh, pairs, warn);
  let seen = [];
  try {
    seen = readSeen(fs.readFileSync(iPath, "utf8"));
  } catch { /* first run: nothing seen yet */ }
  const { fresh, urls } = buildInbox(items, seen, SELF);
  const freshDesc = [...fresh].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (dryRun) {
    output.write(edits.length ? `--- services/tracker/data/reviews.js: ${edits.length} followup edit(s)\n` : "--- services/tracker/data/reviews.js: already current\n");
    for (const e of edits) output.write(`  ${e.comment}\n    followup: ${e.followup === null ? "null" : JSON.stringify(e.followup)}  mergedBy: ${e.mergedBy === null ? "null" : e.mergedBy}\n`);
    for (const h of hints) output.write(`hint: ${h}\n`);
    output.write(`${formatInbox(freshDesc)}\n`);
    output.write(`--- data/inbox.json: ${urls.length} seen (unwritten)\n`);
    return;
  }
  if (edits.length) {
    fs.writeFileSync(rPath, applyEdits(rSrc, edits));
    output.write(`wrote reviews.js (${edits.length} followup edit${edits.length === 1 ? "" : "s"})\n`);
  } else {
    output.write("reviews.js already current\n");
  }
  for (const h of hints) output.write(`hint: ${h}\n`);
  fs.writeFileSync(iPath, writeSeen(urls, new Date().toISOString()));
  output.write(`${formatInbox(freshDesc)}\n`);
  if (root === REAL_ROOT) {
    const gate = runTests(["test/reviews.test.mjs"]);
    output.write(`gates: ${gate.pass}/${gate.tests} pass, ${gate.fail} fail\n`);
    if (gate.fail) throw new Error("reviews test failed after refresh");
  }
}

// ---- entry

export function parseArgs(argv) {
  const args = [...argv];
  let command = "log";
  if (args[0] === "refresh" || args[0] === "log") command = args.shift();
  const flags = { json: false, dryRun: false, root: REAL_ROOT, help: false, noTest: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--json") flags.json = true;
    else if (a === "--refresh") command = "refresh";
    else if (a === "--no-test") flags.noTest = true;
    else if (a === "--dry-run") flags.dryRun = true;
    else if (a === "--help" || a === "-h") flags.help = true;
    else if (a === "--root") {
      const v = args[++i];
      if (!v || v.startsWith("--")) throw new Error(`--root needs a directory\n${usage()}`);
      flags.root = path.resolve(v);
    } else if (a.startsWith("--root=")) flags.root = path.resolve(a.slice("--root=".length));
    else throw new Error(`unknown argument: ${a}\n${usage()}`);
  }
  if (flags.json && command !== "log") throw new Error("--json only logs; refresh takes no stdin");
  return { command, ...flags };
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    output.write(`${usage()}\n`);
    return;
  }
  if (opts.command === "refresh") return cmdRefresh(opts);
  return cmdLog(opts);
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  main(process.argv.slice(2)).catch((err) => {
    output.write(`log-review: ${err.message}\n`);
    process.exitCode = 1;
  });
}

export { cmdLog, cmdRefresh, REAL_ROOT };


// Review log tooling: validate, render, insert, and refresh entries
// without hand-editing data files. Pure functions only: no filesystem
// or network access here, so every test runs offline.

const LOGIN = /^[\w-]+$/;
const REPO = /^[\w-]+\/[\w.-]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SHA = /^[0-9a-f]{7,40}$/;
const GITHUB = /^https:\/\/github\.com\//;
const EM_DASH = /\u2014/g;

export const sanitize = (s) => String(s ?? "").replace(EM_DASH, ",").trim();

const nonEmpty = (v) => typeof v === "string" && v.length > 0;
const isDay = (d) => {
  if (!DAY.test(d || "")) return false;
  const t = new Date(`${d}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

export function validateEntry(e) {
  const bad = [];
  if (!e || typeof e !== "object") return ["entry must be an object"];
  if (!REPO.test(e.repo || "")) bad.push("repo must read owner/name");
  if (!Number.isInteger(e.number) || e.number <= 0) bad.push("number must be a positive integer");
  if (!["review", "research"].includes(e.kind)) bad.push("kind must be review or research");
  if (!isDay(e.date)) bad.push("date must be a real YYYY-MM-DD day");
  if (e.kind === "review" ? !SHA.test(e.commit || "") : e.commit !== null) {
    bad.push("a review needs a hex commit, research needs null");
  }
  for (const k of ["title", "claim", "pain", "before", "after", "note", "lesson", "gap"]) {
    if (!nonEmpty(e[k])) bad.push(`${k} must be a non-empty string`);
  }
  if (!LOGIN.test(e.author || "")) bad.push("author must be a GitHub login");
  if (!Array.isArray(e.ran) || !e.ran.length) bad.push("ran needs at least one run");
  else {
    e.ran.forEach((t, i) => {
      if (!t || !nonEmpty(t.run) || !nonEmpty(t.saw) || !nonEmpty(t.why)) {
        bad.push(`ran[${i}] needs run, saw and why`);
      }
    });
  }
  if (!(e.followup === null || nonEmpty(e.followup))) bad.push("followup must be null or text");
  if (!(e.mergedBy === null || LOGIN.test(e.mergedBy || ""))) bad.push("mergedBy must be null or a login");
  if (!GITHUB.test(e.comment || "")) bad.push("comment must be a github.com URL");
  if (JSON.stringify(e).includes("\u2014")) bad.push("no em-dashes anywhere");
  return bad;
}

const q = (s) => JSON.stringify(s);

export function renderEntry(e) {
  const ran = e.ran
    .map((t) => `      { run: ${q(t.run)}, saw: ${q(t.saw)}, why: ${q(t.why)} },`)
    .join("\n");
  const commit = e.commit === null ? "null" : q(e.commit);
  const followup = e.followup === null ? "null" : q(e.followup);
  const mergedBy = e.mergedBy === null ? "null" : q(e.mergedBy);
  return [
    "  {",
    `    repo: ${q(e.repo)}, number: ${e.number}, kind: ${q(e.kind)},`,
    `    date: ${q(e.date)}, commit: ${commit},`,
    `    title: ${q(e.title)},`,
    `    claim: ${q(e.claim)},`,
    `    author: ${q(e.author)},`,
    `    pain: ${q(e.pain)},`,
    `    before: ${q(e.before)},`,
    `    after: ${q(e.after)},`,
    "    ran: [",
    ran,
    "    ],",
    `    note: ${q(e.note)},`,
    `    lesson: ${q(e.lesson)},`,
    `    gap: ${q(e.gap)},`,
    `    followup: ${followup}, mergedBy: ${mergedBy},`,
    `    comment: ${q(e.comment)},`,
    "  },",
  ].join("\n") + "\n";
}

export function insertEntry(src, block) {
  const at = src.lastIndexOf("];");
  if (at < 0) throw new Error("entry anchor not found");
  const rest = src.slice(at + 2);
  if (rest !== "" && rest !== "\n") throw new Error("entry anchor is not the file end");
  return `${src.slice(0, at)}${block}];${rest}`;
}

export function ensureLegend(src, { login, name, project }) {
  if (!LOGIN.test(login || "")) throw new Error("legend login must be a GitHub login");
  if (!(name === null || nonEmpty(name))) throw new Error("legend name must be null or text");
  if (!["lnd", "minmo"].includes(project)) throw new Error("legend project must be lnd or minmo");
  if (src.includes(`login: ${q(login)}`)) return { src, added: false };
  const line = `  { login: ${q(login)}, name: ${name === null ? "null" : q(name)}, project: ${q(project)}, x: null },\n`;
  return { src: insertEntry(src, line), added: true };
}

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const rid = (r) => `review-${String(r.repo).replace(/[^a-z0-9]+/gi, "-")}-${r.number}`;

export function citation(r) {
  return `<li><b>${esc(r.lesson)}.</b> ${esc(r.title)}<br><small>${esc(r.date)} · ${esc(r.repo)} #${r.number}</small><br><small><a href="https://altradits.com/tracker#${rid(r)}">Review entry</a> · <a href="${esc(r.comment)}">Proof on GitHub</a></small></li>`;
}

export function updateGuide(src, { prevCount, count, prevSpan, span, citation: li, prevProof }) {
  const from = `${prevCount} tested reviews`;
  if (!src.includes(from)) throw new Error("guide count line not found");
  let out = src.split(from).join(`${count} tested reviews`);
  const sFrom = `${prevCount} reviews, ${prevSpan}`;
  if (out.indexOf(sFrom) < 0 || out.indexOf(sFrom) !== out.lastIndexOf(sFrom)) {
    throw new Error("guide span line is not unique");
  }
  out = out.replace(sFrom, `${count} reviews, ${span}`);
  const anchor = `${prevProof}">Proof on GitHub</a></small></li>`;
  if (out.indexOf(anchor) < 0 || out.indexOf(anchor) !== out.lastIndexOf(anchor)) {
    throw new Error("guide citation anchor is not unique");
  }
  return out.replace(anchor, `${anchor}\n${li}`);
}

const MONTH_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Nairobi", month: "short", day: "numeric" });
export const shortDay = (iso) => MONTH_DAY.format(new Date(iso));

export function refreshStates(reviews, live) {
  const edits = [], hints = [];
  for (const r of reviews) {
    const x = live.get(`${String(r.repo).toLowerCase()}#${r.number}`);
    if (!x) continue;
    if (x.mergedAt) {
      const edit = { comment: r.comment, followup: r.followup, mergedBy: r.mergedBy };
      if (r.mergedBy === null && x.mergedBy) edit.mergedBy = x.mergedBy;
      if (r.followup === null) edit.followup = `Merged ${shortDay(x.mergedAt)}.`;
      if (edit.followup !== r.followup || edit.mergedBy !== r.mergedBy) edits.push(edit);
    } else if (x.state === "closed" && x.closedAt) {
      if (r.followup === null) {
        edits.push({ comment: r.comment, followup: `Closed unmerged ${shortDay(x.closedAt)}.`, mergedBy: r.mergedBy });
        hints.push(`#${r.number}: say why it closed; the closer line needs a human cause.`);
      }
    }
  }
  return { edits, hints };
}

export function applyEdits(src, edits) {
  const lines = src.split("\n");
  for (const e of edits) {
    const at = lines.findIndex((l) => l.includes(`comment: ${q(e.comment)},`));
    if (at <= 0 || !lines[at - 1].startsWith("    followup:")) {
      throw new Error(`comment not found: ${e.comment}`);
    }
    const followup = e.followup === null ? "null" : q(e.followup);
    const mergedBy = e.mergedBy === null ? "null" : q(e.mergedBy);
    lines[at - 1] = `    followup: ${followup}, mergedBy: ${mergedBy},`;
  }
  return lines.join("\n");
}

const RX_ESCAPE = /[.*+?^${}()|[\]\\]/g;

export function buildInbox(items, seen, self) {
  const mentioned = new RegExp(String(self).replace(RX_ESCAPE, "\\$&"), "i");
  const fresh = [], urls = new Set(seen);
  for (const x of items || []) {
    if (!x || !x.url) continue;
    if ((x.author || "").toLowerCase() === String(self).toLowerCase()) continue;
    const seenBefore = urls.has(x.url);
    urls.add(x.url);
    if (!mentioned.test(x.body || "")) continue;
    if (!seenBefore) {
      fresh.push({
        repo: x.repo, number: x.number, url: x.url, author: x.author, at: x.at,
        excerpt: String(x.body || "").replace(/\s+/g, " ").trim().slice(0, 160),
      });
    }
  }
  return { fresh, urls: [...urls] };
}

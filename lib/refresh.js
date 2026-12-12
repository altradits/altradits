// Refresh loop: live GitHub state into the review log, plus a mentions
// inbox. Fetching is injected, so tests run offline on fixtures; the CLI
// passes the real api.github.com fetcher. Pure text edits reuse
// lib/reviewlog.js, so logged facts keep one shape everywhere.
import { refreshStates, applyEdits, buildInbox, shortDay } from "./reviewlog.js";

const SELF = "altradits";

// Same headers the tracker uses: public data, token only raises the limit.
export const ghFetch = async (path) => {
  const res = await fetch(`https://api.github.com${path}`, { signal: AbortSignal.timeout(10000),
    headers: { Accept: "application/vnd.github+json", "User-Agent": "altradits-tracker",
      ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) } });
  if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
  return res.json();
};

// One row per logged repo+number: whether any logged entry tested it as a PR,
// and the latest logged day (replies must be newer than the review itself).
export function pairsFromReviews(reviews) {
  const map = new Map();
  for (const r of reviews || []) {
    const key = `${String(r.repo).toLowerCase()}#${r.number}`;
    const prev = map.get(key);
    map.set(key, {
      repo: r.repo, number: r.number,
      isPR: Boolean(prev?.isPR || r.kind === "review"),
      since: !prev || String(r.date) > prev.since ? r.date : prev.since,
    });
  }
  return [...map.values()];
}

// End of the logged Nairobi day: anything newer can answer the review.
const cutoffOf = (day) => Date.parse(`${day}T23:59:59+03:00`);

// Live state per pair, keyed like refreshStates expects. PR pairs read the
// pulls endpoint (merge facts included); issue-only pairs read the issue.
// A failing pair calls onError and skips (one bad number never kills the
// whole refresh); without onError the first failure throws.
export async function fetchLive(gh, pairs, onError) {
  const live = new Map();
  for (const p of pairs) {
    const base = `/repos/${p.repo}/${p.isPR ? "pulls" : "issues"}/${p.number}`;
    let d;
    try {
      d = await gh(base);
    } catch (err) {
      if (!onError) throw err;
      onError(p, err);
      continue;
    }
    if (p.isPR) {
      live.set(`${String(p.repo).toLowerCase()}#${p.number}`, {
        mergedAt: d.merged_at || null,
        mergedBy: d.merged_by?.login || null,
        state: d.merged_at ? "closed" : d.state,
        closedAt: d.closed_at || null,
      });
    } else {
      live.set(`${String(p.repo).toLowerCase()}#${p.number}`, {
        mergedAt: null, mergedBy: null, state: d.state, closedAt: d.closed_at || null,
      });
    }
  }
  return live;
}

// Replies to self on logged PRs: issue comments plus, for PR pairs, reviews.
// Drops own words and anything older than the logged review day. Newest first.
export async function fetchMentions(gh, pairs, onError) {
  const items = [];
  for (const p of pairs) {
    const get = async (suffix) => {
      try {
        const r = await gh(`/repos/${p.repo}${suffix}`);
        return Array.isArray(r) ? r : [];
      } catch (err) {
        if (!onError) throw err;
        onError(p, err);
        return [];
      }
    };
    for (const c of await get(`/issues/${p.number}/comments?per_page=100`)) {
      items.push({ url: c.html_url, author: c.user?.login, body: c.body, repo: p.repo, number: p.number, at: c.created_at });
    }
    if (p.isPR) {
      for (const r of await get(`/pulls/${p.number}/reviews?per_page=100`)) {
        items.push({ url: r.html_url, author: r.user?.login, body: r.body, repo: p.repo, number: p.number, at: r.submitted_at });
      }
    }
  }
  const sinceOf = new Map(pairs.map((p) => [`${String(p.repo).toLowerCase()}#${p.number}`, cutoffOf(p.since)]));
  return items
    .filter((x) => x && x.url && (x.author || "").toLowerCase() !== SELF)
    .filter((x) => Date.parse(x.at || "") > (sinceOf.get(`${String(x.repo).toLowerCase()}#${x.number}`) ?? 0))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

// data/inbox.json: { version: 1, updatedAt: iso|null, seen: [url...] }.
// Forgiving read (missing or broken means nothing seen yet).
export function readSeen(text) {
  try {
    const d = JSON.parse(String(text || ""));
    if (d && d.version === 1 && Array.isArray(d.seen)) return d.seen.filter((u) => typeof u === "string");
  } catch { /* fall through to empty */ }
  return [];
}

export function writeSeen(urls, nowIso) {
  return JSON.stringify({ version: 1, updatedAt: nowIso, seen: [...new Set(urls)] }, null, 2) + "\n";
}

export function formatInbox(rows) {
  if (!rows.length) return "Mentions inbox: nothing new.";
  const lines = [`Mentions inbox (${rows.length} new):`];
  for (const r of rows) {
    const day = String(r.at || "").slice(0, 10);
    lines.push(`- ${day} ${r.repo}#${r.number} @${r.author}: ${r.excerpt} ${r.url}`);
  }
  return lines.join("\n");
}

export { refreshStates, applyEdits, buildInbox, shortDay };

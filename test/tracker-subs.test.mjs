// Tracker student access: email + GitHub username, 20 sats invoice, paid
// unlock, personalized tracker and daily reminders. The node and the
// tracker service are stubbed; no real mail, network or node is touched.
// Run: node --test test/tracker-subs.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-tracksub-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "NODE_ENV"]) delete process.env[k];
Object.assign(process.env, { SITE_URL: "https://altradits.test", BUILDER_REMINDER_HOURS: "0-23" });

const api = await import("../api/trackersub.js");
const email = await import("../lib/email.js");
const reminder = await import("../lib/builder-reminder.js");
const store = await import("../lib/store.js");
const svcTracker = await import("../services/tracker/lib/tracker.js");

const outbox = [];
email.setMailer({ sendMail: async (m) => { outbox.push(m); return { accepted: [m.to] }; } });

let paid = false;
api.setTracksubInvoicer({
  create: async ({ sats, github }) => ({ provider: "stub", bolt11: `lnbc${sats}n1stub-${github}`, paymentHash: "hash-student-1", qr: "<svg>qr</svg>", expiresAt: new Date(Date.now() + 3600e3).toISOString() }),
  paid: async () => paid,
});

// The tracker service hop, stubbed with one student's payload.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  if (u.hostname === "127.0.0.1" && u.port === "8642") {
    const user = u.searchParams.get("user");
    return new Response(JSON.stringify({ ok: true, student: true, user, updatedAt: new Date().toISOString(),
      builder: { repo: `${user}/builder-log`, streak: 3, phase: { name: "Foundations" }, deliverable: { title: "Git: branches", what: "Practice branches", verify: "Proven by days/<date>.md", resources: [] },
        counts: { done: 2, missed: 1, rest: 0 }, calendar: [] } }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return realFetch(url, init);
};

const sha = (s) => crypto.createHash("sha256").update(s.toLowerCase().trim()).digest("hex").slice(0, 32);
const post = async (body) => {
  const r = await api.POST(new Request("https://altradits.test/api/trackersub", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  return { status: r.status, json: await r.json() };
};
const get = async (qs) => {
  const r = await api.GET(new Request(`https://altradits.test/api/trackersub?${qs}`));
  return { status: r.status, json: await r.json() };
};

test("subscribe validates email and GitHub username, then issues the 20 sats invoice", async () => {
  assert.equal((await post({ email: "not-an-email", github: "student1" })).status, 400);
  assert.equal((await post({ email: "a@example.com", github: "bad name!" })).status, 400);
  assert.equal((await post({ email: "a@example.com", github: "-leadingdash" })).status, 400);
  const r = await post({ email: "Student@Example.com", github: "student1" });
  assert.equal(r.status, 200);
  assert.equal(r.json.status, "pending");
  assert.equal(r.json.sats, 20);
  assert.match(r.json.bolt11, /lnbc20n/);
  assert.equal(r.json.qr, "<svg>qr</svg>");
  assert.ok(r.json.token.length >= 12);
  const rec = await store.getJSON(`ts:${sha("student@example.com")}`);
  assert.equal(rec.status, "pending");
  assert.equal(rec.github, "student1");
  assert.equal(rec.paymentHash, "hash-student-1");
  assert.equal(outbox.length, 1);
  assert.match(outbox[0].text, /lnbc20n/);
});

test("only a paid invoice unlocks: confirm before and after payment", async () => {
  const rec = await store.getJSON(`ts:${sha("student@example.com")}`);
  const before = await post({ token: rec.token });
  assert.equal(before.json.status, "pending");
  assert.equal((await get(`view=1&token=${rec.token}`)).json.status, "pending");
  paid = true;
  const after = await post({ token: rec.token });
  assert.equal(after.json.status, "active");
  assert.equal(after.json.student.github, "student1");
  assert.equal(after.json.builder.builder.repo, "student1/builder-log");
  assert.equal((await store.getJSON(`ts:${sha("student@example.com")}`)).status, "active");
  const view = await get(`view=1&token=${rec.token}`);
  assert.equal(view.json.status, "active");
  assert.equal(view.json.builder.builder.streak, 3);
  const again = await post({ email: "student@example.com", github: "student1" });
  assert.equal(again.json.already, true);
});

test("daily reminder mails active students their task and standing; unsubscribe stops it", async () => {
  const sent = await reminder.maybeSendStudentReminders();
  assert.equal(sent.sent, 1);
  const mail = outbox.at(-1);
  assert.equal(mail.to, "student@example.com");
  assert.match(mail.text, /Today on the Builder Path:/);
  assert.match(mail.text, /Your streak: 3 days/);
  assert.match(mail.text, /Unsubscribe: https:\/\/altradits\.test\/api\/trackersub\?token=/);
  const again = await reminder.maybeSendStudentReminders();
  assert.equal(again.sent, 0, "once per day per student");
  const rec = await store.getJSON(`ts:${sha("student@example.com")}`);
  const off = await get(`token=${rec.token}&email=${encodeURIComponent(rec.email)}`);
  assert.equal(off.json.unsubscribed, true);
  rec.lastSentDate = null;
  await store.setJSON(`ts:${sha("student@example.com")}`, rec);
  assert.equal((await reminder.maybeSendStudentReminders()).sent, 0, "unsubscribed students get nothing");
});

test("wrong tokens match nothing", async () => {
  assert.equal((await get("view=1&token=wrong-token-12345")).status, 403);
  assert.equal((await post({ token: "wrong-token-12345" })).status, 403);
});

test("student reminder text names the task, the gain, and the unsubscribe", async () => {
  const { dayAt } = await import("../data/builder-path.js");
  const day = dayAt("2026-11-10");
  const text = reminder.studentReminderText(day, "https://altradits.test/u", "Tracker found today's proof: X. Your streak: 2 days.");
  assert.ok(text.includes(day.title));
  assert.match(text, /Tracker found today's proof/);
  assert.match(reminder.studentReminderText({ type: "rest" }, "https://x/u"), /rest day/);
  assert.match(reminder.studentReminderText(null, "https://x/u"), /window has closed/);
});

test("tracker service computes a student's own Builder Path from their public activity", async () => {
  svcTracker.setGitHubFetcher(async (p) => {
    if (p.startsWith("/users/")) return [];
    if (p.startsWith("/repos/")) return { private: false, visibility: "public" };
    return { items: [] };
  });
  const full = await svcTracker.trackerFor("student1", Date.parse("2026-11-16T10:00:00Z"));
  assert.equal(full.user, "student1");
  assert.equal(full.builder.repo, "student1/builder-log");
  const payload = svcTracker.studentPayload(full, "student1");
  const joined = `${payload.builder.deliverable?.what || ""} ${payload.builder.deliverable?.verify || ""}`;
  assert.doesNotMatch(joined, /altradits\/builder-log/, "student instructions name their own log repo");
  assert.equal(svcTracker.validGhUser("student1"), true);
  assert.equal(svcTracker.validGhUser("bad name"), false);
});

test("tracker page carries the student unlock UI", () => {
  const html = fs.readFileSync(new URL("../tracker.html", import.meta.url), "utf8");
  for (const id of ["tracksub", "tracksubEmail", "tracksubGithub", "payBox", "payQr", "payPaid", "myTracker", "stuToday", "stuCal"])
    assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /20 sats/);
  const js = fs.readFileSync(new URL("../assets/tracker.js", import.meta.url), "utf8");
  assert.ok(js.includes("/api/trackersub"));
  assert.ok(js.includes("renderStudent"));
});

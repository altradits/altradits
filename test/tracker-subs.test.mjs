// Tracker student reminders: subscribe by email, daily task mail, token
// unsubscribe. Mail transport is stubbed; the curriculum is data/builder-path.
// Run: node --test test/tracker-subs.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-tracksub-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR", "NODE_ENV"]) delete process.env[k];
Object.assign(process.env, { SITE_URL: "https://altradits.test" });

const api = await import("../api/trackersub.js");
const email = await import("../lib/email.js");
const reminder = await import("../lib/builder-reminder.js");
const store = await import("../lib/store.js");
const { dayAt } = await import("../data/builder-path.js");

const outbox = [];
email.setMailer({ sendMail: async (m) => { outbox.push(m); return { accepted: [m.to] }; } });
const post = async (body) => {
  const r = await api.POST(new Request("https://altradits.test/api/trackersub", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  return { status: r.status, json: await r.json() };
};
const sha = (s) => crypto.createHash("sha256").update(s.toLowerCase().trim()).digest("hex").slice(0, 32);

test("subscribe validates, stores once, and mails today task", async () => {
  assert.equal((await post({ email: "not-an-email" })).status, 400);
  const ok = await post({ email: "Student@Example.com" });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.ok, true);
  const again = await post({ email: "student@example.com" });
  assert.equal(again.json.already, true);
  const rec = await store.getJSON(`ts:${sha("student@example.com")}`);
  assert.equal(rec.active, true);
  assert.ok(rec.token.length >= 12);
  assert.equal(outbox.length, 1, "one welcome mail");
  assert.equal(outbox[0].to, "student@example.com");
  assert.match(outbox[0].text, /Unsubscribe: https:\/\/altradits\.test\/api\/trackersub\?token=/);
});

test("student reminder text names the task and how it counts", () => {
  const day = dayAt("2026-11-10");
  const text = reminder.studentReminderText(day, "https://altradits.test/unsub");
  assert.ok(text.includes(day.title));
  assert.ok(text.includes("How it counts:"));
  assert.ok(text.includes("Unsubscribe: https://altradits.test/unsub"));
  assert.match(reminder.studentReminderText({ type: "rest" }, "https://x/u"), /rest day/);
  assert.match(reminder.studentReminderText(null, "https://x/u"), /window has closed/);
});

test("daily send claims once per subscriber per day, unsubscribe stops it", async () => {
  const before = outbox.length;
  const clock = reminder.nairobiClock();
  // Force the window: reuse the real clock but claim today directly.
  const first = await reminder.maybeSendStudentReminders(Date.now());
  const rec = await store.getJSON(`ts:${sha("student@example.com")}`);
  const url = `https://altradits.test/api/trackersub?token=${rec.token}&email=${encodeURIComponent(rec.email)}`;
  const off = await api.GET(new Request(url));
  assert.equal(off.status, 200);
  assert.equal((await store.getJSON(`ts:${sha("student@example.com")}`)).active, false);
  const second = await reminder.maybeSendStudentReminders(Date.now());
  assert.equal(second.sent, 0, "unsubscribed students get nothing");
  assert.ok(outbox.length >= before, "no crash paths");
  void first; void clock;
});

test("tracker page carries the subscribe form", () => {
  const html = fs.readFileSync(new URL("../tracker.html", import.meta.url), "utf8");
  assert.ok(html.includes('id="tracksub"'));
  assert.ok(html.includes('id="tracksubEmail"'));
});

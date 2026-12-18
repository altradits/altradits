// Tracker student reminders: subscribe with an email, get today's Builder
// Path task by mail each morning, unsubscribe any time with the link in
// every mail. POST { email } subscribes. GET ?token=&email= unsubscribes.
import crypto from "node:crypto";
import { json, readBody, clean, newId, EMAIL_RE, clientIp } from "../lib/http.js";
import { getJSON, setJSON, pushId, hit } from "../lib/store.js";
import { sendEmail } from "../lib/email.js";
import { dayAt } from "../data/builder-path.js";
import { nairobiClock, studentReminderText } from "../lib/builder-reminder.js";

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 32);
const keyFor = (email) => `ts:${sha(email.toLowerCase().trim())}`;
export { keyFor };

const site = () => (process.env.SITE_URL || "https://altradits.com").replace(/\/$/, "");
export const unsubUrl = (rec) => `${site()}/api/trackersub?token=${encodeURIComponent(rec.token)}&email=${encodeURIComponent(rec.email)}`;

export async function POST(request) {
  if ((await hit(`rl:tracksub:${clientIp(request)}`, 3600)) > 10) return json({ error: "Too many tries. Try again in an hour." }, 429);
  const body = await readBody(request).catch(() => ({}));
  const email = clean(body.email, 254).toLowerCase();
  if (!EMAIL_RE.test(email)) return json({ error: "That email address does not look right." }, 400);
  const key = keyFor(email);
  let rec = await getJSON(key);
  if (rec && rec.active) return json({ ok: true, already: true });
  rec = { email, token: newId(12), createdAt: new Date().toISOString(), active: true, lastSentDate: null };
  await setJSON(key, rec);
  await pushId("tracksubs", key.slice(3));
  // Welcome mail carries today's task at once, so subscribing proves itself.
  const clock = nairobiClock();
  const day = dayAt(clock.date);
  await sendEmail({
    to: email, kind: "wallet", fromDept: "growth",
    subject: "Builder Path reminders: you're in",
    text: `You're subscribed. Every morning you'll get that day's Builder Path task here.\n\nStop any time: ${unsubUrl(rec)}` + (day ? `\n\n${studentReminderText(day, unsubUrl(rec))}` : ""),
    cta: { label: "Open the tracker", url: `${site()}/tracker` },
  }).catch(() => {});
  return json({ ok: true });
}

export async function GET(request) {
  const u = new URL(request.url);
  const email = clean(u.searchParams.get("email") || "", 254).toLowerCase();
  const token = clean(u.searchParams.get("token") || "", 64);
  if (!EMAIL_RE.test(email) || !token) return json({ error: "That unsubscribe link is incomplete." }, 400);
  const rec = await getJSON(keyFor(email));
  if (!rec || rec.token !== token) return json({ error: "That unsubscribe link does not match." }, 403);
  rec.active = false;
  rec.unsubscribedAt = new Date().toISOString();
  await setJSON(keyFor(email), rec);
  return json({ ok: true, unsubscribed: true });
}

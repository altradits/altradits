// BlueChat online relay: ephemeral presence plus sealed-frame mailboxes.
// Browsers cannot advertise over Bluetooth (Web Bluetooth is central-only),
// so two installed web apps could never discover each other by radio. This
// rendezvous lets them: each app registers its public device id while open
// and polls for frames addressed to it. Frames are the mesh binary packets
// (signed HELLO cards and sealed envelopes): the server only ever carries
// ciphertext and public identity cards, stores nothing durably, and every
// record expires in memory within minutes.
//
//   POST   /api/bluechat/presence {id}        -> { success, peers:[<id>] }
//   GET    /api/bluechat/presence?id=<id>     -> same (register + list)
//   POST   /api/bluechat/frame {from,to,frame} -> queued for the peer mailbox
//   GET    /api/bluechat/frames?id=<id>        -> { frames:[{from,frame}] } (drained)
//   DELETE /api/bluechat/presence?id=<id>      -> deregister now
import { json, readBody, clientIp } from "../lib/http.js";
import { hit } from "../lib/store.js";

const sub = (request) => decodeURIComponent(new URL(request.url).pathname.replace(/^\/api\/bluechat\/?/, ""));
const fail = (error, status = 400) => json({ success: false, error }, status);

const PRESENCE_TTL_MS = 45_000;
const FRAME_TTL_MS = 120_000;
const MAX_FRAME_CHARS = 65_536;
const MAX_MAILBOX = 200;

const presence = new Map(); // id -> expiresAt
const mailboxes = new Map(); // id -> [{ from, frame, at }]

const validId = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(s);

function purge(now) {
  for (const [id, until] of presence) if (until <= now) presence.delete(id);
  for (const [id, box] of mailboxes) {
    const live = box.filter((f) => f.at + FRAME_TTL_MS > now);
    if (live.length) mailboxes.set(id, live); else mailboxes.delete(id);
  }
}

function register(id) {
  const now = Date.now();
  purge(now);
  presence.set(id, now + PRESENCE_TTL_MS);
  return [...presence.keys()].filter((p) => p !== id);
}

async function tooMany(request, bucket, limit) {
  return (await hit(`rl:bc-${bucket}:${clientIp(request)}`, 60)) > limit;
}

export async function POST(request) {
  const path = sub(request);
  if (path === "presence") {
    if (await tooMany(request, "pres", 180)) return fail("Too many requests.", 429);
    const body = await readBody(request);
    const id = typeof body.id === "string" ? body.id : "";
    if (!validId(id)) return fail("Add a valid BlueChat id.");
    return json({ success: true, peers: register(id) });
  }
  if (path === "frame") {
    if (await tooMany(request, "frame", 600)) return fail("Too many requests.", 429);
    const body = await readBody(request);
    // Frame is base64 ciphertext: never run it through clean(), which
    // strips leading characters and would corrupt some valid frames.
    const from = typeof body.from === "string" ? body.from : "", to = typeof body.to === "string" ? body.to : "", frame = typeof body.frame === "string" ? body.frame : "";
    if (!validId(from) || !validId(to) || from === to) return fail("Add valid sender and recipient ids.");
    if (!frame || frame.length > MAX_FRAME_CHARS) return fail("Frame is empty or too large.", 413);
    purge(Date.now());
    const box = mailboxes.get(to) || [];
    box.push({ from, frame, at: Date.now() });
    while (box.length > MAX_MAILBOX) box.shift();
    mailboxes.set(to, box);
    return json({ success: true, queued: true });
  }
  return fail("Not found.", 404);
}

export async function GET(request) {
  const path = sub(request);
  const q = new URL(request.url).searchParams;
  if (path === "presence") {
    if (await tooMany(request, "pres", 180)) return fail("Too many requests.", 429);
    const id = q.get("id") || "";
    if (!validId(id)) return fail("Add a valid BlueChat id.");
    return json({ success: true, peers: register(id) });
  }
  if (path === "frames") {
    if (await tooMany(request, "poll", 900)) return fail("Too many requests.", 429);
    const id = q.get("id") || "";
    if (!validId(id)) return fail("Add a valid BlueChat id.");
    purge(Date.now());
    const box = mailboxes.get(id) || [];
    mailboxes.delete(id);
    return json({ success: true, frames: box.map((f) => ({ from: f.from, frame: f.frame })) });
  }
  return fail("Not found.", 404);
}

export async function DELETE(request) {
  const q = new URL(request.url).searchParams;
  const id = q.get("id") || "";
  if (validId(id)) presence.delete(id);
  return json({ success: true });
}

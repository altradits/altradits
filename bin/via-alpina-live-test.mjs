// Live test for the Via Alpina bitcoin booking, against a REAL node.
//
//   node bin/via-alpina-live-test.mjs [baseUrl] [--room double|twin] [--minutes 10]
//
// Run it against a server whose Lightning node is connected (production
// after deploy, or a local server started with the node env present),
// with the lodge wallet set up (bin/via-alpina-setup-wallet.mjs). For a
// cheap test, start that server with VIA_ALPINA_DOUBLE_KES=100 so one
// night prices at about 770 sats, then pay the printed invoice from any
// Lightning wallet (a YeBente wallet sending to the invoice works too).
// The sats settle into the lodge YeBente wallet. This script polls the
// booking until the node reports the invoice settled, then prints the
// VA receipt code.
// Exit codes: 0 confirmed, 1 refused or offline, 2 still unpaid at timeout.
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) || "http://127.0.0.1:4319").replace(/\/$/, "");
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const room = opt("--room", "double");
const minutes = Math.max(1, Number(opt("--minutes", "10")) || 10);

const day = (offset) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log(`Via Alpina live test against ${base} (room: ${room})`);
const roomsRes = await fetch(`${base}/api/via-alpina/rooms`).catch(() => null);
if (!roomsRes?.ok) { console.error("Rooms endpoint did not answer. Is the server running?"); process.exit(1); }
const rooms = await roomsRes.json();
const mine = (rooms.rooms || []).find((r) => r.id === room);
if (!mine) { console.error(`No such room. Server offers: ${(rooms.rooms || []).map((r) => r.id).join(", ")}`); process.exit(1); }
console.log(`${mine.name}: KSh ${mine.kesPerNight.toLocaleString("en-US")} per night`);

const bookRes = await fetch(`${base}/api/via-alpina/book`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    room, checkin: day(1), checkout: day(2), guests: 1,
    name: "Live payment test", contact: "live-test@example.com",
  }),
});
const book = await bookRes.json().catch(() => ({}));
if (!bookRes.ok || !book.success) {
  console.error(`Booking refused (${bookRes.status}): ${book.error || "no reason given"}`);
  console.error("If this says payments are offline, the server cannot reach its node. Run this where the node env is present.");
  process.exit(1);
}

console.log(`\nPay this invoice from any Lightning wallet:`);
console.log(`  KSh ${book.kes.toLocaleString("en-US")} = ${book.sats.toLocaleString("en-US")} sats, 1 night, ${book.checkin} to ${book.checkout}`);
console.log(`  Booking: ${book.bookingId}`);
console.log(`  Invoice: ${book.bolt11}`);
console.log(`  Expires: ${book.expiresAt}`);
console.log(`\nWaiting up to ${minutes} minute(s) for settlement…`);

const deadline = Date.now() + minutes * 60000;
while (Date.now() < deadline) {
  await sleep(5000);
  const r = await fetch(`${base}/api/via-alpina/book/${book.bookingId}?hash=${book.hash}`).catch(() => null);
  const data = r ? await r.json().catch(() => null) : null;
  if (!data?.success) continue;
  if (data.status === "confirmed") {
    console.log(`\nCONFIRMED. Receipt: ${data.receipt}`);
    console.log(`${data.room}, ${data.nights} night(s), ${data.checkin} to ${data.checkout}, KSh ${data.kes.toLocaleString("en-US")} paid in bitcoin.`);
    process.exit(0);
  }
  if (data.status === "expired") {
    console.error("\nInvoice expired unpaid. Nothing was taken. Re-run to try again.");
    process.exit(2);
  }
  process.stdout.write(".");
}
console.error("\nStill unpaid after the wait. The invoice may still be open until it expires; pay it and poll again later, or re-run.");
process.exit(2);

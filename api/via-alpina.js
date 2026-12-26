// Via Alpina Lodge Makuti online booking, paid in bitcoin over Lightning.
// Hosted at /via-alpina (see server.mjs); this API lives at
// /api/via-alpina/<path> (server.mjs passes the path on, like kTown).
//
//   GET  rooms                 -> { success, currency, rooms }
//   POST book {room, checkin, checkout, guests, name, contact}
//                              -> { bookingId, bolt11, qr, hash, sats, kes, ... }
//   GET  book/<id>?hash=<hash> -> { status: awaiting_payment|confirmed|expired, receipt? }
//
// Money settles into the lodge's own Ye₿ente wallet through the wallet
// receive path (lib/ywallet.js invoiceFor + settleInvoice): a node-only
// invoice on Altradits' node (invoice macaroon only, never the admin
// key), exact sats from the KES total at the live server-side rate. When
// a guest pays, settleInvoice credits the lodge wallet once and only
// then does the booking confirm. No settled invoice, no confirmed
// booking, and no manual payout step: the sats land in the lodge wallet.
// The lodge wallet is created once by bin/via-alpina-setup-wallet.mjs
// and pointed to by the va:lodge store record.
import { json, readBody, clean, clientIp } from "../lib/http.js";
import { hit, getJSON, setJSON, increment, locked } from "../lib/store.js";
import { qrSvg, btcKes } from "../lib/lightning.js";
import * as yw from "../lib/ywallet.js";
import { quote, publicRooms, CURRENCY } from "../lib/via-alpina.js";
import crypto from "node:crypto";

const sub = (request) => decodeURIComponent(new URL(request.url).pathname.replace(/^\/api\/via-alpina\/?/, ""));
const fail = (error, status = 400) => json({ success: false, error }, status);

// The public view of a booking: never the guest's name or contact.
function publicView(rec) {
  return {
    success: true,
    bookingId: rec.id,
    status: rec.status,
    room: rec.roomName,
    roomId: rec.roomId,
    checkin: rec.checkin,
    checkout: rec.checkout,
    nights: rec.nights,
    guests: rec.guests,
    kes: rec.kesTotal,
    sats: rec.sats,
    receipt: rec.receipt || null,
    expiresAt: rec.expiresAt,
  };
}

async function rooms() {
  // Lodge WhatsApp digits (international format, digits only) from env.
  // The site shows its WhatsApp buttons only when this is set, so an
  // unset or malformed number never renders a broken link.
  const wa = String(process.env.VIA_ALPINA_WHATSAPP || "").replace(/\D/g, "");
  return json({ success: true, currency: CURRENCY, rooms: publicRooms(), whatsapp: wa.length >= 7 && wa.length <= 15 ? wa : null });
}

async function book(request) {
  const body = await readBody(request);
  let q;
  try { q = quote(body); }
  catch (e) { return fail(e.message, e.status === 400 ? 400 : 500); }
  const name = clean(body.name, 80).replace(/\s+/g, " ").trim();
  const contact = clean(body.contact, 120).replace(/\s+/g, " ").trim();
  if (!name) return fail("Add the lead guest's name.");
  if (!contact || contact.length < 7) return fail("Add a phone number or email so the lodge can reach you.");
  // The lodge receives into its Ye₿ente wallet. Until that wallet is set
  // up (bin/via-alpina-setup-wallet.mjs), booking refuses honestly.
  const pointer = await getJSON("va:lodge");
  const wallet = pointer?.handle ? await yw.walletByHandle(pointer.handle) : null;
  if (!wallet) return fail("Online booking is not set up yet. Please contact the lodge.", 503);
  if ((await hit(`rl:va:book:${clientIp(request)}`, 3600)) > 20) return fail("Too many bookings just now. Try again in an hour.", 429);
  if ((await hit(`rl:va:book:all:${new Date().toISOString().slice(0, 13)}`, 3600)) > 200) return fail("Busy right now. Please try again in a few minutes.", 429);

  let sats;
  try { sats = Math.ceil((q.kesTotal / (await btcKes())) * 1e8); }
  catch { return fail("The bitcoin price didn't answer. Try again in a minute.", 503); }
  if (!(Number.isInteger(sats) && sats > 0)) return fail("That stay could not be priced in bitcoin. Try again in a minute.", 503);

  const id = crypto.randomUUID();
  const memo = `Via Alpina Lodge Makuti: ${q.roomName}, ${q.nights} night(s), ${q.checkin} to ${q.checkout}`.slice(0, 240);
  let inv;
  try { inv = await yw.invoiceFor(wallet, sats, { memo, expiry: 3600 }); }
  catch { return fail("Bitcoin payments are offline right now. Please try again later.", 503); }

  const rec = {
    id, roomId: q.roomId, roomName: q.roomName,
    checkin: q.checkin, checkout: q.checkout, nights: q.nights, guests: q.guests,
    kesTotal: q.kesTotal, sats, hash: inv.paymentHash, provider: "lnd",
    walletId: wallet.id, handle: wallet.handle,
    status: "awaiting_payment", name, contact,
    createdAt: new Date().toISOString(), expiresAt: inv.expiresAt,
  };
  await setJSON(`va:book:${id}`, rec);
  await setJSON(`va:hash:${inv.paymentHash}`, id);
  return json({
    success: true, bookingId: id, hash: inv.paymentHash,
    bolt11: inv.invoice, qr: await qrSvg(`lightning:${inv.invoice}`.toUpperCase()),
    sats, kes: q.kesTotal, nights: q.nights, room: q.roomName,
    checkin: q.checkin, checkout: q.checkout, expiresAt: inv.expiresAt,
  });
}

async function bookingStatus(request, id) {
  const hash = clean(new URL(request.url).searchParams.get("hash"), 64);
  if (!/^[0-9a-f]{64}$/.test(hash)) return fail("Unknown booking.", 404);
  if ((await hit(`rl:va:check:${clientIp(request)}`, 600)) > 300) return fail("Too many checks.", 429);
  // The hash is the capability: only the guest who was handed the invoice
  // can poll this booking, and a stranger's hash names nothing.
  if ((await getJSON(`va:hash:${hash}`)) !== id) return fail("Unknown booking.", 404);
  const rec = await getJSON(`va:book:${id}`);
  if (!rec) return fail("Unknown booking.", 404);
  if (rec.status === "confirmed") return json(publicView(rec));
  // Ask the wallet settle path: on a settled invoice it credits the lodge
  // wallet exactly once (ref = payment hash) and reports "settled". A
  // background sweep may have settled it already; settleInvoice then
  // just reports the stored state. Node unreachable: state stays null
  // and the booking reads as still awaiting, never as confirmed.
  let state = null;
  try { state = await yw.settleInvoice(rec.hash); } catch { state = null; }
  if (state === "settled") {
    // Serialize the mint per booking and re-read inside the lock: two
    // polls landing together must not mint two receipt numbers.
    return locked(`va-mint:${id}`, async () => {
      const fresh = (await getJSON(`va:book:${id}`)) || rec;
      if (fresh.status === "confirmed") return json(publicView(fresh));
      const paidAt = new Date().toISOString();
      const year = paidAt.slice(0, 4);
      const receipt = fresh.receipt || `VA-${year}-${String(await increment(`va:receipt:no:${year}`)).padStart(4, "0")}`;
      const next = { ...fresh, status: "confirmed", paidAt, receipt };
      await setJSON(`va:book:${id}`, next);
      return json(publicView(next));
    });
  }
  if (state === "expired") {
    const next = { ...rec, status: "expired" };
    await setJSON(`va:book:${id}`, next);
    return json(publicView(next));
  }
  if (rec.expiresAt && Date.now() > Date.parse(rec.expiresAt) + 60e3 && rec.status === "awaiting_payment") {
    const next = { ...rec, status: "expired" };
    await setJSON(`va:book:${id}`, next);
    return json(publicView(next));
  }
  return json(publicView(rec));
}

export async function GET(request) {
  const path = sub(request);
  try {
    if (path === "" || path === "rooms") return await rooms();
    const m = path.match(/^book\/([A-Za-z0-9-]{8,80})$/);
    if (m) return await bookingStatus(request, m[1]);
    return fail("Not found", 404);
  } catch (e) {
    console.error("via-alpina", path, e.message);
    return fail("Internal server error.", 500);
  }
}

export async function POST(request) {
  const path = sub(request);
  try {
    if (path === "book") return await book(request);
    return fail("Not found", 404);
  } catch (e) {
    console.error("via-alpina", path, e.message);
    return fail("Internal server error.", 500);
  }
}

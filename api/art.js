// Artist storefronts (artist face), served at /art. Same till engine as
// kTown (lib/ktown.js), pinned to studio sellers: nothing here holds money.
// Sellers settle to M-Pesa through Tando's 1% rail, or straight sats to
// their own Lightning address when they opt in. No ID is ever asked.
//
// Switched on with ART=on. Off: every route below refuses, except health and help.
//
//   GET  health                      always: {ok, on, full}
//   GET  help                        always: {help} (ART_HELP, else KTOWN_HELP, else null)
//   POST register {phone, shop, mpesaName, pin, agree, lang?, bio?, works?, settle?, lnaddr?} -> {merchant, session}
//   POST login {phone, pin} -> {merchant, session}
//   GET  me, history, savings        (Authorization: Bearer <session>)
//   POST settings {shop?, mpesaName?, currency?, lang?, bio?, works?, settle?, lnaddr?}  (signed in)
//   POST pin {pin}                   a new PIN (signed in: the session proves ownership)
//   POST lock                        sign out on this phone (signed in)
//   POST check                       this seller's own newest pending payments -> {merchant, entries}
//   GET  lnurlp/<id> (= /.well-known/lnurlp/a-<id>)  the seller as LNURL-pay
//   GET  lnurlp/<id>/cb?amount=&currency=&work=  invoice for exactly that amount
//   GET  receipt/<hash>              status for a recorded payment only
//   GET  rates                       KES into the display currencies (display only)
//   GET  works/<id>                  public works plus the seller's npub (buyer questions go there)
//   GET  studios                     public gallery: name, bio, works, pay link (no numbers, no keys, no paused studios)
//   GET  img/<studio>/<work>         one work photo (raster only, sniffing off)
//   POST img {work, data}             set a work photo (signed in; base64 PNG/JPEG/WebP under 2 MB, metadata stripped)
//   GET  dm/inbox                    the seller's buyer questions, decrypted (signed in)
//   POST dm/reply {to, text}         answer one buyer (signed in; to is the buyer's npub)
//   POST dm/rotate                   a new messaging identity (signed in; old mail stays unreadable)
import { json, readBody, clientIp } from "../lib/http.js";
import { hit } from "../lib/store.js";
import crypto from "node:crypto";

const env = (k) => String(process.env[k] || "").trim();
const site = () => (env("SITE_URL") || "https://altradits.com").replace(/\/$/, "");
const sub = (request) => decodeURIComponent(new URL(request.url).pathname.replace(/^\/api\/art\/?/, ""));
const ipKey = (request) => crypto.createHash("sha256").update(clientIp(request) || "").digest("hex").slice(0, 16);
const lnurlReply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });
function authOf(request) { return String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim(); }

async function me(request) {
  const { merchantForToken } = await import("../lib/ktown.js");
  const m = await merchantForToken(authOf(request));
  if (!m) throw Object.assign(new Error("Sign in again on the studio phone."), { status: 401 });
  return m;
}

async function suspended(m) {
  const { billingStatus } = await import("../lib/artbilling.js");
  return billingStatus(m.id);
}

async function lnurlPay(request, id) {
  const kt = await import("../lib/ktown.js");
  if (!kt.artOn()) return lnurlReply({ status: "ERROR", reason: "Studios aren't open yet." });
  if (!kt.ID_RE.test(id)) return lnurlReply({ status: "ERROR", reason: "Unknown QR code." }, 404);
  const { getJSON } = await import("../lib/store.js");
  const m = await getJSON(`kt:${id}`);
  if (!m) return lnurlReply({ status: "ERROR", reason: "Unknown QR code." }, 404);
  const bill = await suspended(m);
  if (!bill.ok) return lnurlReply({ status: "ERROR", reason: bill.reason });
  if ((await hit(`rl:art:lnurl:${m.id}`, 600)) > 120 || (await hit(`rl:art:lnurli:${ipKey(request)}`, 600)) > 60)
    return lnurlReply({ status: "ERROR", reason: "Too many requests." });
  try {
    const quote = m.settle === "sats" && m.lnaddr ? await kt.addressQuote(m.lnaddr) : await kt.tandoQuote(m.phone);
    return lnurlReply(kt.payRequestJson(site(), m, quote, "/api/art"));
  } catch (e) {
    return lnurlReply({ status: "ERROR", reason: e.status ? e.message : "The payout service isn't reachable right now. Try again in a minute." });
  }
}

async function lnurlCallback(request, id) {
  const kt = await import("../lib/ktown.js");
  if (!kt.artOn()) return lnurlReply({ status: "ERROR", reason: "Studios aren't open yet." });
  if (!kt.ID_RE.test(id)) return lnurlReply({ status: "ERROR", reason: "Unknown QR code." }, 404);
  const { getJSON } = await import("../lib/store.js");
  const m = await getJSON(`kt:${id}`);
  if (!m) return lnurlReply({ status: "ERROR", reason: "Unknown QR code." }, 404);
  const billcb = await suspended(m);
  if (!billcb.ok) return lnurlReply({ status: "ERROR", reason: billcb.reason });
  if ((await hit(`rl:art:cb:${m.id}`, 600)) > 60 || (await hit(`rl:art:cbi:${ipKey(request)}`, 600)) > 30)
    return lnurlReply({ status: "ERROR", reason: "Too many requests." });
  const q = new URL(request.url).searchParams;
  try {
    const { invoice } = await kt.invoiceFor(m, { amount: q.get("amount"), currency: q.get("currency"), work: q.get("work") });
    return lnurlReply(invoice);
  } catch (e) {
    return lnurlReply({ status: "ERROR", reason: e.status ? e.message : "The payout service isn't reachable right now. Try again in a minute." });
  }
}

async function receipt(request, hash) {
  const kt = await import("../lib/ktown.js");
  if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
  if ((await hit(`rl:art:rc:${ipKey(request)}`, 600)) > 300
    || (await hit(`rl:art:rch:${String(hash).toLowerCase()}`, 600)) > 100)
    return json({ success: false, error: "Too many checks. Try again later." }, 429);
  try {
    return json({ success: true, ...(await kt.confirmPayment(hash)) });
  } catch (e) {
    return e.status ? json({ success: false, error: e.message }, e.status)
      : json({ success: false, error: "Internal server error." }, 500);
  }
}

export async function GET(request) {
  const path = sub(request);
  if (path === "" || path === "health") {
    const { artOn, artFull } = await import("../lib/ktown.js");
    const on = artOn();
    return json({ ok: true, on, full: on ? await artFull() : false });
  }
  if (path === "help") {
    const { artHelp } = await import("../lib/ktown.js");
    return json({ success: true, help: artHelp() });
  }
  try {
    const lp = path.match(/^lnurlp\/([A-Za-z0-9_-]{1,80})$/);
    if (lp) return await lnurlPay(request, lp[1]);
    const cb = path.match(/^lnurlp\/([A-Za-z0-9_-]{1,80})\/cb$/);
    if (cb) return await lnurlCallback(request, cb[1]);
    const rc = path.match(/^receipt\/([0-9a-fA-F]{1,80})$/);
    if (rc) return await receipt(request, rc[1]);
    const im = path.match(/^img\/([A-Za-z0-9_-]{1,80})\/([A-Za-z0-9_-]{1,16})$/);
    if (im) {
      const kt = await import("../lib/ktown.js");
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      if ((await hit(`rl:art:img:${ipKey(request)}`, 600)) > 500) return json({ success: false, error: "Too many requests. Try again later." }, 429);
      const m = await kt.resolveStudio(im[1]);
      const work = m && Array.isArray(m.works) ? m.works.find((w) => w && w.id === im[2] && w.img) : null;
      if (!work) return json({ success: false, error: "No photo." }, 404);
      const { readArtImage } = await import("../lib/store.js");
      const pic = readArtImage(`${m.id}:${work.id}`);
      if (!pic) return json({ success: false, error: "No photo." }, 404);
      return new Response(pic.data, { status: 200, headers: { "Content-Type": pic.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300" } });
    }
    const wk = path.match(/^works\/([A-Za-z0-9_-]{1,80})$/);
    if (wk) {
      const kt = await import("../lib/ktown.js");
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      if ((await hit(`rl:art:w:${wk[1]}`, 600)) > 120 || (await hit(`rl:art:wi:${ipKey(request)}`, 600)) > 120)
        return json({ success: false, error: "Too many requests. Try again later." }, 429);
      const m = await kt.resolveStudio(wk[1]);
      if (!m) return json({ success: false, error: "Unknown studio." }, 404);
      const billw = await suspended(m);
      if (!billw.ok) return json({ success: false, error: billw.reason, suspended: true }, 402);
      return json({ success: true, shop: m.shop, bio: typeof m.bio === "string" ? m.bio : "",
        works: Array.isArray(m.works) ? m.works : [], settle: m.settle === "sats" ? "sats" : "mpesa",
        verified: Boolean(m.verified), npub: m.dm && typeof m.dm.npub === "string" ? m.dm.npub : "" });
    }
    if (path === "studios") {
      const kt = await import("../lib/ktown.js");
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      if ((await hit(`rl:art:g:${ipKey(request)}`, 600)) > 120) return json({ success: false, error: "Too many requests. Try again later." }, 429);
      const { getMany, listIds } = await import("../lib/store.js");
      const ids = await listIds("ktowns", kt.artMax() + 1);
      const all = await getMany("kt", ids);
      const open = [];
      for (const m of all) {
        if (!m || m.face !== "studio") continue;
        const billw = await suspended(m);
        if (!billw.ok) continue;
        open.push({ id: m.id, shop: m.shop, bio: typeof m.bio === "string" ? m.bio : "",
          works: Array.isArray(m.works) ? m.works : [], settle: m.settle === "sats" ? "sats" : "mpesa",
          verified: Boolean(m.verified), payUrl: `${site()}/a/${m.slug || m.id}` });
      }
      return json({ success: true, studios: open });
    }
    if (path === "rates") {
      const kt = await import("../lib/ktown.js");
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      if ((await hit(`rl:art:rates:${ipKey(request)}`, 600)) > 120) return json({ success: false, error: "Too many requests. Try again later." }, 429);
      try {
        const fiat = await kt.fiatRates();
        // Shillings per bitcoin for sats-settle display math (estimate only).
        let btcKes = null;
        try {
          const { btcKes: px } = await import("../lib/lightning.js");
          const v = await px();
          if (Number.isFinite(v) && v > 0) btcKes = v;
        } catch { /* display math degrades; M-Pesa path unaffected */ }
        return json({ success: true, ...fiat, btcKes });
      } catch (e) {
        return e.status ? json({ success: false, error: e.message }, e.status)
          : json({ success: false, error: "Internal server error." }, 500);
      }
    }
    if (path === "dm/inbox") {
      const kt = await import("../lib/ktown.js");
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const m = await me(request);
      if ((await hit(`rl:art:dmi:${m.id}`, 600)) > 60) return json({ success: false, error: "Too many requests. Try again later." }, 429);
      if (!m.dm || !m.dm.privHex) return json({ success: false, error: "This studio has no messaging identity yet." }, 409);
      try {
        const { readDms } = await import("../lib/dm.js");
        return json({ success: true, messages: await readDms({ privHex: m.dm.privHex }) });
      } catch (e) {
        return e.status ? json({ success: false, error: e.message }, e.status)
          : json({ success: false, error: "Internal server error." }, 500);
      }
    }
    if (path === "me" || path === "history" || path === "savings") {
      const kt = await import("../lib/ktown.js");
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const m = await me(request);
      if ((await hit(`rl:art:me:${m.id}`, 600)) > 120) return json({ success: false, error: "Too many requests. Try again later." }, 429);
      if (path === "me") return json({ success: true, merchant: kt.publicMerchant(m, site()) });
      if (path === "savings") return json({ success: true, ...(await kt.lifetimeKept(m.id)) });
      return json({ success: true, entries: await kt.history(m.id) });
    }
    if (path === "bill" || path === "bill/check" || path === "bill/address") {
      const kt = await import("../lib/ktown.js");
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const m = await me(request);
      if ((await hit(`rl:art:bill:${m.id}`, 600)) > 60) return json({ success: false, error: "Too many requests. Try again later." }, 429);
      const ab = await import("../lib/artbilling.js");
      if (path === "bill/address") {
        const { PAYMENTS } = await import("../lib/lightning.js");
        return json({ success: true, address: PAYMENTS.lightningAddress });
      }
      if (path === "bill/check") {
        const month = String(new URL(request.url).searchParams.get("month") || "");
        if (!/^\d{4}-\d{2}$/.test(month)) return json({ success: false, error: "Name the month YYYY-MM." }, 400);
        return json({ success: true, due: await ab.checkDue(m.id, month) });
      }
      const { getJSON } = await import("../lib/store.js");
      const credit = Number((await getJSON(`art:credit:${m.id}`))?.kes || 0);
      return json({ success: true, dues: await ab.listDues(m.id), creditKes: credit, status: await ab.billingStatus(m.id) });
    }
  } catch (e) {
    if (e.status) return json({ success: false, error: e.message }, e.status);
    console.error("art", path, e.message);
    return json({ success: false, error: "Internal server error." }, 500);
  }
  return json({ success: false, error: "Not found" }, 404);
}

export async function POST(request) {
  const path = sub(request);
  try {
    const kt = await import("../lib/ktown.js");
    if (path === "register") {
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const body = await readBody(request);
      let phoneKey = "bad";
      try { phoneKey = kt.normalizePhone(body.phone); } catch { /* counted below, refused by registerMerchant */ }
      if ((await hit(`rl:art:reg:${ipKey(request)}`, 3600)) > 10
        || (await hit(`rl:art:regp:${phoneKey}`, 3600)) > 5
        || (await hit(`rl:art:reg:all:${new Date().toISOString().slice(0, 13)}`, 3600)) > 100)
        return json({ success: false, error: "Too many sign-ups. Try again later." }, 429);
      const r = await kt.registerMerchant({ phone: body.phone, shop: body.shop, mpesaName: body.mpesaName, pin: body.pin,
        agree: body.agree, lang: body.lang, face: "studio", bio: body.bio, works: body.works, settle: body.settle, lnaddr: body.lnaddr });
      return json({ success: true, merchant: kt.publicMerchant(r.merchant, site()), session: r.session });
    }
    if (path === "login") {
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const body = await readBody(request);
      let phoneKey = "bad";
      try { phoneKey = kt.normalizePhone(body.phone); } catch { /* refused below */ }
      if ((await hit(`rl:art:login:${ipKey(request)}`, 3600)) > 30 || (await hit(`rl:art:loginp:${phoneKey}`, 600)) > 10)
        return json({ success: false, error: "Too many attempts. Try again in an hour." }, 429);
      const r = await kt.loginMerchant({ phone: body.phone, pin: body.pin });
      return json({ success: true, merchant: kt.publicMerchant(r.merchant, site()), session: r.session });
    }
    if (path === "settings" || path === "pin") {
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const m = await me(request);
      if ((await hit(`rl:art:set:${m.id}`, 600)) > 30) return json({ success: false, error: "Too many changes. Try again later." }, 429);
      const body = await readBody(request);
      const next = path === "settings"
        ? await kt.updateSettings(m, { shop: body.shop, mpesaName: body.mpesaName, currency: body.currency, lang: body.lang,
          bio: body.bio, works: body.works, settle: body.settle, lnaddr: body.lnaddr })
        : await kt.changePin(m, body.pin);
      return json({ success: true, merchant: kt.publicMerchant(next, site()) });
    }
    if (path === "check") {
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const m = await me(request);
      const ses = crypto.createHash("sha256").update(authOf(request)).digest("hex").slice(0, 32);
      if ((await hit(`rl:art:chk:${ses}`, 600)) > 40 || (await hit(`rl:art:chkm:${m.id}`, 600)) > 80)
        return json({ success: false, error: "Too many checks. Try again later." }, 429);
      const r = await kt.confirmPending(m.id, 5);
      const { getJSON } = await import("../lib/store.js");
      const fresh = (await getJSON(`kt:${m.id}`)) || m;
      return json({ success: true, checked: r.checked, merchant: kt.publicMerchant(fresh, site()), entries: await kt.history(m.id) });
    }
    if (path === "img") {
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const m = await me(request);
      if ((await hit(`rl:art:img:${m.id}`, 600)) > 20) return json({ success: false, error: "Too many uploads. Try again later." }, 429);
      const body = await readBody(request);
      const workId = String(body.work || "");
      const work = Array.isArray(m.works) ? m.works.find((w) => w && w.id === workId) : null;
      if (!work) return json({ success: false, error: "That work isn't on your list." }, 404);
      const raw = String(body.data || "");
      if (!raw || raw.length > 3 * 1024 * 1024) return json({ success: false, error: "That photo is too big. Keep it under 2 MB." }, 400);
      let bytes;
      try { bytes = Buffer.from(raw.replace(/^data:image\/\w+;base64,/, ""), "base64"); } catch { bytes = Buffer.alloc(0); }
      try {
        const { cleanImage } = await import("../lib/artimg.js");
        const { writeArtImage } = await import("../lib/store.js");
        const { getJSON, setJSON } = await import("../lib/store.js");
        const clean = cleanImage(bytes);
        writeArtImage(`${m.id}:${work.id}`, clean.data, clean.mime);
        const cur = await getJSON(`kt:${m.id}`);
        const mine = cur && Array.isArray(cur.works) ? cur.works.find((w) => w && w.id === work.id) : null;
        if (mine) { mine.img = true; await setJSON(`kt:${m.id}`, cur); }
        return json({ success: true, img: true });
      } catch (e) {
        return json({ success: false, error: e.message || "That file is not a photo." }, e.status || 400);
      }
    }
    if (path === "lock") {
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      await me(request);
      await kt.lockSession(authOf(request));
      return json({ success: true });
    }
    if (path === "dm/reply" || path === "dm/rotate") {
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const m = await me(request);
      const body = await readBody(request);
      if (path === "dm/rotate") {
        if ((await hit(`rl:art:dmr:${m.id}`, 3600)) > 5) return json({ success: false, error: "Too many rotations. Try again later." }, 429);
        const r = await kt.rotateDmKeys(m.id);
        return json({ success: true, npub: r.npub });
      }
      if ((await hit(`rl:art:dm:${m.id}`, 600)) > 20) return json({ success: false, error: "Too many replies. Try again later." }, 429);
      if (!m.dm || !m.dm.privHex) return json({ success: false, error: "This studio has no messaging identity yet." }, 409);
      try {
        const { sendDm, pubkeyOfNpub } = await import("../lib/dm.js");
        const to = pubkeyOfNpub(body.to);
        await sendDm({ fromPrivHex: m.dm.privHex, toPubHex: to, text: body.text });
        return json({ success: true });
      } catch (e) {
        return e.status ? json({ success: false, error: e.message }, e.status)
          : json({ success: false, error: "Internal server error." }, 500);
      }
    }
    if (path === "bill/pay" || path === "bill/claim") {
      if (!kt.artOn()) return json({ success: false, error: "Studios aren't open yet." }, 501);
      const m = await me(request);
      if ((await hit(`rl:art:billp:${m.id}`, 600)) > 20) return json({ success: false, error: "Too many tries. Try again later." }, 429);
      const body = await readBody(request);
      const ab = await import("../lib/artbilling.js");
      if (path === "bill/pay") {
        const month = String(body.month || "");
        if (!/^\d{4}-\d{2}$/.test(month)) return json({ success: false, error: "Name the month YYYY-MM." }, 400);
        try {
          return json({ success: true, due: await ab.payDue(m.id, month) });
        } catch (e) {
          if (e.status) return json({ success: false, error: e.message, ...(e.walletFallback ? { walletFallback: true } : {}) }, e.status);
          throw e;
        }
      }
      return json({ success: true, due: await ab.openClaim(m.id, String(body.month || ""), { hash: body.hash }) });
    }
    return json({ success: false, error: "Not found" }, 404);
  } catch (e) {
    if (e.status) return json({ success: false, error: e.message }, e.status);
    console.error("art", path, e.message);
    return json({ success: false, error: "Internal server error." }, 500);
  }
}

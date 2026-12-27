// Via Alpina booking page: load the room rates from the API, price the
// stay in the browser for display (the server recomputes and charges the
// exact total), create a bitcoin invoice, and poll until the node says
// the invoice settled. A booking shows confirmed only on that answer.
if (window.top !== window.self) { document.documentElement.innerHTML = ""; throw new Error("Not shown inside a frame."); }

const $ = (id) => document.getElementById(id);
const kes = (n) => `KSh ${Number(n).toLocaleString("en-US")}`;
const satsFmt = (n) => `${Number(n).toLocaleString("en-US")} sats`;
const rates = { double: 6500, twin: 6000 }; // defaults until the API answers
let btcKesRate = null; // KES per BTC, loaded from public price feeds

const roomSel = $("f-room"), guestsSel = $("f-guests"), inSel = $("f-checkin"), outSel = $("f-checkout");
const totalLine = $("total-line"), formError = $("form-error"), submitBtn = $("book-submit");
const summarySats = $("summary-sats");

function satsFor(kesAmt) {
  if (!btcKesRate || !Number.isFinite(btcKesRate) || btcKesRate <= 0) return null;
  const sats = Math.ceil((Number(kesAmt) / btcKesRate) * 1e8);
  return Number.isInteger(sats) && sats > 0 ? sats : null;
}

function renderSatsEstimates() {
  for (const room of ["double", "twin"]) {
    const at = document.querySelector(`[data-sats-for="${room}"]`);
    if (!at) continue;
    const sats = satsFor(rates[room]);
    if (sats) at.innerHTML = `About <strong>${satsFmt(sats)}</strong> per night at the live rate`;
    else at.textContent = "Bitcoin price comes with the invoice at booking.";
  }
  if (summarySats) {
    const n = nights(), rate = rates[roomSel.value];
    if (!n || !rate) {
      summarySats.textContent = btcKesRate ? "Pick dates to see the bitcoin estimate." : "Bitcoin price comes with the invoice at booking.";
      return;
    }
    const sats = satsFor(n * rate);
    summarySats.textContent = sats
      ? `About ${satsFmt(sats)} for ${n} night${n === 1 ? "" : "s"} at the live rate.`
      : "Bitcoin price comes with the invoice at booking.";
  }
}

function nights() {
  if (!inSel.value || !outSel.value) return 0;
  const d = (Date.parse(outSel.value) - Date.parse(inSel.value)) / 86400000;
  return Number.isInteger(d) && d > 0 ? d : 0;
}

function preview() {
  const n = nights(), rate = rates[roomSel.value];
  if (!n || !rate) { totalLine.textContent = "Choose dates to see your total."; renderSatsEstimates(); return; }
  totalLine.textContent = `${n} night${n === 1 ? "" : "s"} at ${kes(rate)}: ${kes(n * rate)} total.`;
  renderSatsEstimates();
}

function syncOutMin() {
  if (inSel.value) {
    const d = new Date(`${inSel.value}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    outSel.min = d.toISOString().slice(0, 10);
    if (outSel.value && outSel.value < outSel.min) outSel.value = outSel.min;
  }
}

function showError(text) {
  formError.textContent = text;
  formError.hidden = !text;
}

// Room rates and prices from the server, so the page never quotes a stale rate.
fetch("/api/via-alpina/rooms")
  .then((r) => r.json())
  .then((data) => {
    if (!data.success || !Array.isArray(data.rooms)) return;
    for (const room of data.rooms) {
      if (rates[room.id] !== undefined) rates[room.id] = room.kesPerNight;
      const at = document.querySelector(`[data-price-for="${room.id}"]`);
      if (at) at.textContent = kes(room.kesPerNight);
    }
    preview();
  })
  .catch(() => { /* hardcoded defaults stay on screen */ });

// Live KES per BTC for the display estimate. Uses public price feeds with
// CORS enabled. The exact sats are locked on the server at invoice time.
async function loadBtcKes() {
  const tryFeed = async (url, pick) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) return null;
      const v = pick(await r.json());
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch { return null; }
  };
  // 1) CoinGecko: one call gives both USD and KES.
  let v = await tryFeed(
    "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,kes",
    (j) => Number(j?.bitcoin?.kes),
  );
  if (v && v > 1000) return v;
  // 2) Coinbase BTC/USD times ER-API USD/KES.
  const usd = await tryFeed(
    "https://api.coinbase.com/v2/prices/BTC-USD/spot",
    (j) => Number(j?.data?.amount),
  );
  const kesPerUsd = await tryFeed(
    "https://open.er-api.com/v6/latest/USD",
    (j) => Number(j?.rates?.KES),
  );
  if (usd && kesPerUsd && usd > 1000 && kesPerUsd > 50 && kesPerUsd < 1000) return usd * kesPerUsd;
  // 3) Kraken BTC/USD times ER-API USD/KES.
  const kra = await tryFeed(
    "https://api.kraken.com/0/public/Ticker?pair=XBTUSD",
    (j) => {
      const first = Object.values(j?.result || {})[0];
      return Number(first?.c?.[0]);
    },
  );
  if (kra && kesPerUsd && kra > 1000 && kesPerUsd > 50 && kesPerUsd < 1000) return kra * kesPerUsd;
  return null;
}

loadBtcKes().then((v) => {
  if (v && Number.isFinite(v)) {
    btcKesRate = v;
    renderSatsEstimates();
  }
}).catch(() => { /* invoice still carries the exact sats */ });

const today = new Date().toISOString().slice(0, 10);
inSel.min = today;
for (const el of [roomSel, inSel, outSel]) el.addEventListener("change", () => { syncOutMin(); preview(); showError(""); });

document.querySelectorAll(".pick-room").forEach((btn) => {
  btn.addEventListener("click", () => {
    roomSel.value = btn.dataset.room;
    preview();
    $("book").scrollIntoView({ behavior: "smooth", block: "start" });
    inSel.focus({ preventScroll: true });
  });
});

let pollTimer = null;
function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

async function poll(bookingId, hash, expiresAt) {
  stopPoll();
  const check = async () => {
    let data;
    try {
      const r = await fetch(`/api/via-alpina/book/${encodeURIComponent(bookingId)}?hash=${encodeURIComponent(hash)}`);
      data = await r.json();
    } catch { return; }
    if (!data.success) return;
    if (data.status === "confirmed") {
      stopPoll();
      $("pay-status").textContent = "Payment confirmed. Your booking is confirmed below.";
      $("done-panel").hidden = false;
      $("done-receipt").textContent = data.receipt || "";
      $("done-summary").textContent = `${data.room}, ${data.nights} night${data.nights === 1 ? "" : "s"}, ${data.checkin} to ${data.checkout}, ${data.guests} guest${data.guests === 1 ? "" : "s"}. Total paid: ${kes(data.kes)}.`;
      $("done-panel").scrollIntoView({ behavior: "smooth", block: "center" });
      submitBtn.disabled = false;
      submitBtn.textContent = "Book another room";
    } else if (data.status === "expired") {
      stopPoll();
      $("pay-status").textContent = "This invoice expired before payment arrived. Nothing was taken. Book again above when ready.";
      submitBtn.disabled = false;
      submitBtn.textContent = "Book and pay with bitcoin";
    }
  };
  await check();
  pollTimer = setInterval(check, 5000);
  if (expiresAt) setTimeout(() => { check(); }, Math.max(0, Date.parse(expiresAt) - Date.now()) + 3000);
}

$("book-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("");
  stopPoll();
  $("pay-panel").hidden = true;
  $("done-panel").hidden = true;
  submitBtn.disabled = true;
  submitBtn.textContent = "Preparing your invoice…";
  let data;
  try {
    const r = await fetch("/api/via-alpina/book", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        room: roomSel.value, checkin: inSel.value, checkout: outSel.value,
        guests: Number(guestsSel.value), name: $("f-name").value, contact: $("f-contact").value,
      }),
    });
    data = await r.json();
    if (!r.ok || !data.success) throw new Error(data.error || "Booking failed. Try again.");
  } catch (e) {
    showError(e.message || "Booking failed. Try again.");
    submitBtn.disabled = false;
    submitBtn.textContent = "Book and pay with bitcoin";
    return;
  }
  $("pay-amount").textContent = `${kes(data.kes)} (${satsFmt(data.sats)}) for ${data.nights} night${data.nights === 1 ? "" : "s"}.`;
  $("pay-qr").innerHTML = data.qr; // QR picture made by our own server (lib/lightning.js qrSvg)
  $("pay-wallet").href = `lightning:${data.bolt11}`;
  $("pay-status").textContent = "Waiting for payment. Keep this page open.";
  $("pay-panel").hidden = false;
  $("pay-panel").scrollIntoView({ behavior: "smooth", block: "center" });
  submitBtn.textContent = "Waiting for payment…";
  poll(data.bookingId, data.hash, data.expiresAt);
});

$("pay-copy").addEventListener("click", async () => {
  const invoice = ($("pay-wallet").href || "").replace(/^lightning:/i, "");
  try {
    await navigator.clipboard.writeText(invoice);
    $("pay-copy").textContent = "Copied";
  } catch {
    const box = document.createElement("textarea");
    box.value = invoice;
    document.body.appendChild(box);
    box.select();
    document.execCommand("copy");
    box.remove();
    $("pay-copy").textContent = "Copied";
  }
  setTimeout(() => { $("pay-copy").textContent = "Copy invoice"; }, 2500);
});

preview();

// Via Alpina booking page: load the room rates from the API, price the
// stay in the browser for display (the server recomputes and charges the
// exact total), create a bitcoin invoice, and poll until the node says
// the invoice settled. A booking shows confirmed only on that answer.
if (window.top !== window.self) { document.documentElement.innerHTML = ""; throw new Error("Not shown inside a frame."); }

const $ = (id) => document.getElementById(id);
const kes = (n) => `KSh ${Number(n).toLocaleString("en-US")}`;
const satsFmt = (n) => `${Number(n).toLocaleString("en-US")} sats`;
const rates = { double: 6500, twin: 6000 }; // defaults until the API answers
let waNumber = null; // lodge WhatsApp digits from the API
let waState = "unknown"; // unknown | set | unset | error, from the rooms answer; clicks reveal the real state
let lastReceiptMsg = null; // built at confirmation so the receipt link arms whenever rooms resolves

const roomSel = $("f-room"), guestsSel = $("f-guests"), inSel = $("f-checkin"), outSel = $("f-checkout");
const totalLine = $("total-line"), formError = $("form-error"), submitBtn = $("book-submit");

function nights() {
  if (!inSel.value || !outSel.value) return 0;
  const d = (Date.parse(outSel.value) - Date.parse(inSel.value)) / 86400000;
  return Number.isInteger(d) && d > 0 ? d : 0;
}

function preview() {
  const n = nights(), rate = rates[roomSel.value];
  if (!n || !rate) { totalLine.textContent = "Choose dates to see your total."; return; }
  totalLine.textContent = `${n} night${n === 1 ? "" : "s"} at ${kes(rate)}: ${kes(n * rate)} total.`;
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
    if (/^\d{7,15}$/.test(data.whatsapp || "")) {
      waNumber = data.whatsapp;
      waState = "set";
      const float = $("wa-float");
      float.href = `https://wa.me/${waNumber}?text=${encodeURIComponent("Hello Via Alpina Lodge Makuti, I would like to ask about a stay.")}`;
      if (lastReceiptMsg) $("wa-receipt").href = `https://wa.me/${waNumber}?text=${encodeURIComponent(lastReceiptMsg)}`;
    } else {
      waState = "unset";
    }
    preview();
  })
  .catch(() => { waState = "error"; /* hardcoded defaults stay on screen */ });

// WhatsApp buttons always show; until the lodge number is configured a
// click answers with the real reason instead of opening an empty chat.
$("wa-float").addEventListener("click", (event) => {
  if (waState === "set") return;
  event.preventDefault();
  showError(waState === "unset"
    ? "WhatsApp chat is not set up yet. Use the booking form below or contact the lodge."
    : "WhatsApp chat is not available right now. Try again in a moment.");
  $("book").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("wa-receipt").addEventListener("click", (event) => {
  if (waState === "set") return;
  event.preventDefault();
  const err = $("wa-receipt-err");
  err.textContent = waState === "unset"
    ? "WhatsApp is not set up yet. Please contact the lodge with your receipt code."
    : "WhatsApp is not available right now. Keep your receipt code and contact the lodge.";
  err.hidden = false;
});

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
      lastReceiptMsg = `Hello Via Alpina Lodge Makuti, I just paid on altradits.com/via-alpina. Receipt ${data.receipt || ""}. ${data.room}, ${data.checkin} to ${data.checkout}, ${data.guests} guest${data.guests === 1 ? "" : "s"}.`;
      if (waNumber) $("wa-receipt").href = `https://wa.me/${waNumber}?text=${encodeURIComponent(lastReceiptMsg)}`;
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

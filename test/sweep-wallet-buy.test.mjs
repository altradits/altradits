// Sweep wallet-buy: an invoice made through a saved outside Lightning address
// is never watched for payment (no paymentHash), so the invoice screen must
// not spin forever. It shows a Done state instead. Buy and card top-up keep
// their recovery actions (no dead-end screens).
// Run: node --test test/sweep-wallet-buy.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const src = (f) => fs.readFileSync(path.join(import.meta.dirname, "..", "yebente", "src", "components", f), "utf8");
// Source between two markers (end marker excluded; rest of file when absent).
const block = (s, from, to) => {
  const start = s.indexOf(from);
  assert.ok(start >= 0, `marker present: ${from}`);
  const end = to ? s.indexOf(to, start + from.length) : -1;
  return end >= 0 ? s.slice(start, end) : s.slice(start);
};
const hasButton = (s, label) => new RegExp(`>\\s*${label}\\s*<`).test(s);

test("Receive: invoice screen watches payment only when our node tracks it", () => {
  const r = src("ReceiveBtcModal.tsx");
  assert.match(r, /const \[trackingPayment, setTrackingPayment\] = useState\(false\)/, "tracking flag starts off");
  assert.match(r, /setTrackingPayment\(Boolean\(res\.paymentHash\)\)/, "tracking follows the deposit hash");
  assert.match(r, /\{trackingPayment \? \(\s*<Loader2[^>]*aria-label="Waiting for payment"/, "spinner only while tracking");
  assert.ok(!r.includes("—"), "no em-dashes in copy");
});

test("Receive: untracked invoice gets a plain note and Done", () => {
  const r = src("ReceiveBtcModal.tsx");
  const inv = block(r, "step === 'invoice'", "step === 'success'");
  const note = "Pay this invoice from any wallet. This screen does not track the payment.";
  assert.ok(inv.includes(note), "plain untracked note on the invoice step");
  assert.ok(hasButton(inv, "Done"), "Done button on the invoice step");
  assert.match(r, /if \(step === 'invoice'\) \{ setTrackingPayment\(false\); setStep\('amount'\); \}/, "back from invoice stops tracking");
});

test("Receive: outside-address invoices stay untracked by construction", () => {
  const r = src("ReceiveBtcModal.tsx");
  const ext = block(r, "const externalInvoice = await createLightningInvoice(", "} else if (hasServerWallet())");
  assert.ok(!ext.includes("paymentHash"), "outside path yields no hash, so no polling");
  assert.match(r, /if \(res\.paymentHash\) \{\s*startPollingSettlement\(res\.paymentHash, numericSats\);\s*\}/, "polling only with a hash");
});

test("Buy and card top-up keep recovery actions on every end state", () => {
  const b = src("BuyBtcModal.tsx");
  assert.ok(hasButton(block(b, "step === 'error'"), "Retry"), "buy error offers Retry");
  assert.ok(hasButton(block(b, "step === 'success'", "step === 'error'"), "Done"), "buy success offers Done");
  const wait = block(b, "{step === 'awaiting_pin'", "{step === 'waiting_sats'");
  assert.ok(wait.includes("handleManualVerify") && wait.includes("Check Status Now"), "buy waiting offers manual check");
  const c = src("CardTopupModal.tsx");
  const cerr = block(c, "step === 'error'");
  assert.ok(hasButton(cerr, "Try again"), "card error offers Try again");
  assert.ok(hasButton(cerr, "Close"), "card error offers Close");
  assert.ok(hasButton(block(c, "step === 'success'", "step === 'error'"), "Done"), "card success offers Done");
  assert.ok(block(c, "step === 'waiting'", "step === 'success'").includes("Open secure payment"), "card waiting links the secure page");
});

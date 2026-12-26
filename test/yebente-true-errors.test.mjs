// Error messages that say what actually happened (21 Nov 2026): the node's
// real reason for a failed payment, and the app's words when the server gave
// none (offline, a timeout, a gateway page) instead of one catch-all line.
// Run: node --test test/yebente-true-errors.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const { paymentFailureText } = await import("../lib/lightning.js");

test("each node failure reason gets its own explanation", () => {
  const cases = {
    FAILURE_REASON_NO_ROUTE: /No path to the recipient/,
    FAILURE_REASON_INSUFFICIENT_BALANCE: /doesn't have enough sending power/,
    FAILURE_REASON_INCORRECT_PAYMENT_DETAILS: /refused this payment: the invoice may have expired/,
    FAILURE_REASON_TIMEOUT: /couldn't complete in time/,
    FAILURE_REASON_ERROR: /refused the payment/,
    "invoice expired. Valid until 2026-11-21 10:00:00": /has expired/,
    "invoice is already paid": /already paid/,
  };
  const seen = new Set();
  for (const [raw, want] of Object.entries(cases)) {
    const t = paymentFailureText(raw);
    assert.match(t, want, raw);
    assert.match(t, /Nothing was taken/, `${raw}: says the money is safe`);
    seen.add(t);
  }
  assert.equal(seen.size, Object.keys(cases).length, "no two causes share one message");
  assert.match(paymentFailureText("some_new_reason"), /\(some new reason|some_new_reason\)/, "an unknown reason is shown, not hidden");
});

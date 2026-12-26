// Vuka live trading engine tests: real pricing math, Daraja STK + B2C + B2B
// state transitions, LND SendPaymentV2 & hold invoice settle/cancel paths,
// D5 stkpushquery confirmation guard, amount mismatch protection, idempotency,
// order token isolation, and live API key validation.
// Run: node --test test/vuka-live.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const origCwd = process.cwd();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vuka-live-test-"));
process.chdir(tmpDir);

process.env.MPESA_ENVIRONMENT = "production";
process.env.VUKA_CALLBACK_SECRET = "test_vuka_stk_callback_secret_9876543210";
process.env.VUKA_B2C_CALLBACK_SECRET = "test_vuka_b2c_callback_secret_0123456789";
process.env.VUKA_API_KEYS = "rk_live_vuka_integrator_key_0123456789abcdef";
process.env.VUKA_MPESA_FLOAT_KES = "100000";

const vuka = await import("../lib/vuka.js");
const api = await import("../api/vuka.js");

const req = (method, p, { body, headers = {} } = {}) =>
  new Request(`https://altradits.com/api/vuka/${p}`, {
    method,
    headers: { "content-type": "application/json", "x-remote-addr": "203.0.113.10", ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

const idem = () => ({ "idempotency-key": `idem_${crypto.randomBytes(8).toString("hex")}` });

after(() => {
  vuka.setVukaDeps(null);
  process.chdir(origCwd);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("integer quote math matches sequential flooring with zero floating-point drift", () => {
  // At 12,000,000 KES/BTC (= 1,200,000,000 cents/BTC), KES 1,000 (100,000 cents):
  // mid = 8333, after 50bps spread = 8291, after 100bps fee = 8208, fee = 83
  const on = vuka.onrampMath(100_000, 1_200_000_000, 50, 100);
  assert.equal(on.net, 8208);
  assert.equal(on.feeSats, 83);
  assert.equal(on.net + on.feeSats, on.afterSpread);

  // Off-ramp 10,000 sats at 12,000,000 KES/BTC:
  // mid = 120000 cents, after spread = 119400, after fee = 118206 -> whole KES 118200, fee = 1200
  const off = vuka.offrampMath(10_000, 1_200_000_000, 50, 100);
  assert.equal(off.wholeNet, 118_200);
  assert.equal(off.feeKesCents, 1_200);
  assert.equal(off.wholeNet % 100, 0);
});

test("refuses sk_test_ keys and rejects quotes when live BTC/KES rate is unreachable", async () => {
  vuka.setVukaDeps({
    stkConfigured: () => true,
    b2cConfigured: () => true,
    lndMode: () => "lnd",
    lndCanPay: () => true,
    btcKes: async () => { throw new Error("feed down"); },
    outboundSats: async () => 1_000_000,
    inboundSats: async () => 1_000_000,
    deadmanActive: () => false,
  });

  const badKey = await api.POST(req("POST", "quotes", {
    headers: { "x-api-key": "sk_test_vuka_demo_0000000000000000", ...idem() },
    body: { direction: "onramp", kes_amount_cents: 100_000 },
  }));
  assert.equal(badKey.status, 401);
  assert.equal((await badKey.json()).error.code, "invalid_api_key");

  const noRate = await api.POST(req("POST", "quotes", {
    headers: idem(),
    body: { direction: "onramp", kes_amount_cents: 100_000 },
  }));
  assert.equal(noRate.status, 503);
  assert.equal((await noRate.json()).error.code, "rate_unavailable");
});

test("full on-ramp trade: live quote -> STK push -> D5 query confirm -> real LND payout -> settled", async () => {
  const calls = { stkPush: 0, queryStk: 0, lnInvoice: 0, payInvoice: 0 };
  let stkPaid = false;

  vuka.setVukaDeps({
    stkConfigured: () => true,
    b2cConfigured: () => true,
    lndMode: () => "lnd",
    lndCanPay: () => true,
    btcKes: async () => 12_000_000,
    outboundSats: async () => 2_000_000,
    inboundSats: async () => 2_000_000,
    deadmanActive: () => false,
    resolveLnAddress: async (a) => ({ address: a, minSendableSats: 1, maxSendableSats: 1_000_000 }),
    lnAddressInvoice: async (_a, sats) => {
      calls.lnInvoice++;
      return { pr: `lnbc${sats * 10}n1testinvoice` };
    },
    bolt11Msats: (pr) => {
      const m = /^lnbc(\d+)n1/.exec(pr);
      return m ? Number(m[1]) * 100 : null;
    },
    bolt11PaymentHash: () => "a".repeat(64),
    stkPush: async ({ phone, kes }) => {
      calls.stkPush++;
      assert.equal(phone, "254707172370");
      assert.equal(kes, 1000);
      return { checkoutRequestId: "ws_CO_LIVE_001", merchantRequestId: "mr_001" };
    },
    queryStk: async () => {
      calls.queryStk++;
      return stkPaid
        ? { ok: true, processing: false, resultCode: "0", resultDesc: "Success", receipt: "UBC1234567" }
        : { ok: true, processing: true, resultCode: "49", resultDesc: "Pending" };
    },
    payInvoice: async (_pr, feeLimit) => {
      calls.payInvoice++;
      assert.ok(feeLimit >= 10);
      return { status: "succeeded", feeSats: 4, preimage: "b".repeat(64) };
    },
  });

  // 1. Health reports live rails and live rate
  const hRes = await api.GET(req("GET", "health"));
  assert.equal(hRes.status, 200);
  const health = await hRes.json();
  assert.equal(health.mode, "production");
  assert.equal(health.live, true);
  assert.equal(health.rate_kes_per_btc, 12_000_000);
  assert.equal(health.rails.onramp.live, true);

  // 2. Create quote + verify idempotency replay and conflict
  const qHeaders = idem();
  const qRes = await api.POST(req("POST", "quotes", {
    headers: qHeaders,
    body: { direction: "onramp", kes_amount_cents: 100_000 },
  }));
  assert.equal(qRes.status, 201);
  const quote = await qRes.json();
  assert.equal(quote.sats_amount, 8208);
  assert.equal(quote.fee_sats, 83);

  const replay = await api.POST(req("POST", "quotes", {
    headers: qHeaders,
    body: { direction: "onramp", kes_amount_cents: 100_000 },
  }));
  assert.equal(replay.headers.get("idempotent-replay"), "true");
  assert.equal((await replay.json()).id, quote.id);

  const conflict = await api.POST(req("POST", "quotes", {
    headers: qHeaders,
    body: { direction: "onramp", kes_amount_cents: 200_000 },
  }));
  assert.equal(conflict.status, 409);

  // 3. Create order (fires STK push)
  const oRes = await api.POST(req("POST", "orders", {
    headers: idem(),
    body: { quote_id: quote.id, phone_number: "0707172370", lightning_address: "stan@altradits.com" },
  }));
  assert.equal(oRes.status, 201);
  const created = await oRes.json();
  assert.equal(created.state, "pending_payment");
  assert.ok(created.order_token);
  assert.equal(calls.stkPush, 1);

  // 4. Unauthorized poll without X-Order-Token is refused (404)
  const noAuthPoll = await api.GET(req("GET", `orders/${created.id}`));
  assert.equal(noAuthPoll.status, 404);

  // 5. Wrong callback secret is refused (403)
  const badCb = await api.POST(req("POST", "callbacks/daraja/stk/wrong_secret_1234567890", { body: {} }));
  assert.equal(badCb.status, 403);

  // 6. Safaricom STK callback with wrong amount does NOT settle (amount gate)
  stkPaid = true;
  await api.POST(req("POST", `callbacks/daraja/stk/${process.env.VUKA_CALLBACK_SECRET}`, {
    body: {
      Body: {
        stkCallback: {
          CheckoutRequestID: "ws_CO_LIVE_001",
          ResultCode: 0,
          ResultDesc: "Processed",
          CallbackMetadata: { Item: [{ Name: "Amount", Value: 500 }, { Name: "MpesaReceiptNumber", Value: "BADAMT" }] },
        },
      },
    },
  }));
  assert.equal(calls.payInvoice, 0, "amount mismatch must block payout");

  // 7. Safaricom STK callback with exact amount confirms via stkpushquery and pays LND
  await api.POST(req("POST", `callbacks/daraja/stk/${process.env.VUKA_CALLBACK_SECRET}`, {
    body: {
      Body: {
        stkCallback: {
          CheckoutRequestID: "ws_CO_LIVE_001",
          ResultCode: 0,
          ResultDesc: "Processed",
          CallbackMetadata: { Item: [{ Name: "Amount", Value: 1000 }, { Name: "MpesaReceiptNumber", Value: "UBC1234567" }] },
        },
      },
    },
  }));

  const settledRes = await api.GET(req("GET", `orders/${created.id}`, {
    headers: { "x-order-token": created.order_token },
  }));
  const settled = await settledRes.json();
  assert.equal(settled.state, "settled");
  assert.equal(settled.daraja_transaction_id, "UBC1234567");
  assert.equal(calls.queryStk, 1);
  assert.equal(calls.lnInvoice, 1);
  assert.equal(calls.payInvoice, 1);
});

test("on-ramp LND payout failure automatically triggers B2C refund and settles to refunded", async () => {
  let b2cOrig = "";
  vuka.setVukaDeps({
    stkConfigured: () => true,
    b2cConfigured: () => true,
    lndMode: () => "lnd",
    lndCanPay: () => true,
    btcKes: async () => 12_000_000,
    outboundSats: async () => 2_000_000,
    inboundSats: async () => 2_000_000,
    deadmanActive: () => false,
    resolveLnAddress: async (a) => ({ address: a, minSendableSats: 1, maxSendableSats: 1_000_000 }),
    lnAddressInvoice: async (_a, sats) => ({ pr: `lnbc${sats * 10}n1noroute` }),
    bolt11Msats: (pr) => Number(/^lnbc(\d+)n1/.exec(pr)[1]) * 100,
    bolt11PaymentHash: () => "c".repeat(64),
    stkPush: async () => ({ checkoutRequestId: "ws_CO_REFUND_1" }),
    queryStk: async () => ({ ok: true, processing: false, resultCode: "0", receipt: "UCR9999999" }),
    payInvoice: async () => ({ status: "failed", error: "No route found" }),
    b2cPay: async ({ originatorId, kes }) => {
      b2cOrig = originatorId;
      assert.equal(kes, 1000);
      return { originatorId, conversationId: "conv_ref_1" };
    },
  });

  const q = await (await api.POST(req("POST", "quotes", {
    headers: idem(),
    body: { direction: "onramp", kes_amount_cents: 100_000 },
  }))).json();
  const o = await (await api.POST(req("POST", "orders", {
    headers: idem(),
    body: { quote_id: q.id, phone_number: "0707172370", lightning_address: "stan@altradits.com" },
  }))).json();

  // Poll triggers STK query -> LND pay fails -> B2C refund dispatched
  const refunding = await (await api.GET(req("GET", `orders/${o.id}`, {
    headers: { "x-order-token": o.order_token },
  }))).json();
  assert.equal(refunding.state, "refunding");
  assert.ok(b2cOrig.startsWith("vkp_"));

  // B2C refund callback completes refund
  await api.POST(req("POST", `callbacks/daraja/b2c_result/${process.env.VUKA_B2C_CALLBACK_SECRET}`, {
    body: {
      Result: {
        ResultCode: 0,
        ResultDesc: "Refund complete",
        OriginatorConversationID: b2cOrig,
        TransactionID: "REF8888888",
        ResultParameters: { ResultParameter: [{ Key: "TransactionAmount", Value: 1000 }, { Key: "TransactionReceipt", Value: "REF8888888" }] },
      },
    },
  }));
  const refunded = await (await api.GET(req("GET", `orders/${o.id}`, {
    headers: { "x-order-token": o.order_token },
  }))).json();
  assert.equal(refunded.state, "refunded");
  assert.equal(refunded.daraja_transaction_id, "REF8888888");
});

test("full off-ramp trade (phone B2C + paybill B2B): hold invoice -> accepted -> Daraja disburse -> settleHoldInvoice", async () => {
  let holdState = "open";
  let settledPreimage = "";
  let b2cOrig = "";
  let b2bPayload = null;

  vuka.setVukaDeps({
    stkConfigured: () => true,
    b2cConfigured: () => true,
    lndMode: () => "lnd",
    lndCanPay: () => true,
    btcKes: async () => 12_000_000,
    outboundSats: async () => 2_000_000,
    inboundSats: async () => 2_000_000,
    deadmanActive: () => false,
    createHoldInvoice: async ({ sats, preimageHex }) => ({
      provider: "lnd",
      bolt11: `lnbc${sats * 10}n1holdinvoice`,
      paymentHash: crypto.createHash("sha256").update(Buffer.from(preimageHex, "hex")).digest("hex"),
      preimage: preimageHex,
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    }),
    qrSvg: async () => "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>",
    holdInvoiceState: async () => holdState,
    settleHoldInvoice: async (pre) => { settledPreimage = pre; return true; },
    cancelHoldInvoice: async () => true,
    b2cPay: async ({ originatorId, phone, kes }) => {
      b2cOrig = originatorId;
      assert.equal(phone, "254707172370");
      assert.equal(kes, 1182);
      return { originatorId, conversationId: "conv_off_1" };
    },
    b2bPay: async (args) => {
      b2bPayload = args;
      return { originatorId: args.originatorId, conversationId: "conv_b2b_1" };
    },
    queryTxStatus: async () => ({ ResponseCode: "0" }),
  });

  // Off-ramp to phone (via developer rk_live_ API key)
  const devHeaders = { "x-api-key": process.env.VUKA_API_KEYS };
  const q = await (await api.POST(req("POST", "quotes", {
    headers: { ...devHeaders, ...idem() },
    body: { direction: "offramp_phone", sats_amount: 10_000 },
  }))).json();
  assert.equal(q.kes_amount_cents, 118_200);

  const o = await (await api.POST(req("POST", "offramp", {
    headers: { ...devHeaders, ...idem() },
    body: { quote_id: q.id, phone_number: "0707172370" },
  }))).json();
  assert.equal(o.state, "pending_payment");
  assert.match(o.payment_request, /^lnbc/);
  assert.match(o.qr_svg, /^<svg/);
  assert.equal(o.preimage_box, undefined, "preimage never exposed");

  // User pays hold invoice -> LND reports ACCEPTED -> B2C dispatched
  holdState = "accepted";
  const settling = await (await api.GET(req("GET", `orders/${o.id}`, { headers: devHeaders }))).json();
  assert.equal(settling.state, "settling");
  assert.ok(b2cOrig.startsWith("vkp_"));

  // Timeout callback MUST NOT cancel the hold invoice
  await api.POST(req("POST", `callbacks/daraja/b2c_timeout/${process.env.VUKA_B2C_CALLBACK_SECRET}`, {
    body: { Result: { OriginatorConversationID: b2cOrig, ResultCode: 1, ResultDesc: "Timeout" } },
  }));
  const stillSettling = await (await api.GET(req("GET", `orders/${o.id}`, { headers: devHeaders }))).json();
  assert.equal(stillSettling.state, "settling");

  // Daraja B2C result confirms -> hold invoice settled with decrypted preimage
  await api.POST(req("POST", `callbacks/daraja/b2c_result/${process.env.VUKA_B2C_CALLBACK_SECRET}`, {
    body: {
      Result: {
        ResultCode: 0,
        ResultDesc: "Paid",
        OriginatorConversationID: b2cOrig,
        TransactionID: "B2C7777777",
        ResultParameters: {
          ResultParameter: [
            { Key: "TransactionAmount", Value: 1182 },
            { Key: "TransactionReceipt", Value: "B2C7777777" },
            { Key: "B2CUtilityAccountAvailableFunds", Value: 98818 },
          ],
        },
      },
    },
  }));
  const done = await (await api.GET(req("GET", `orders/${o.id}`, { headers: devHeaders }))).json();
  assert.equal(done.state, "settled");
  assert.equal(done.daraja_transaction_id, "B2C7777777");
  assert.match(settledPreimage, /^[0-9a-f]{64}$/);

  // Off-ramp to Paybill (B2B BusinessPayBill)
  holdState = "open";
  const q2 = await (await api.POST(req("POST", "quotes", {
    headers: { ...devHeaders, ...idem() },
    body: { direction: "offramp_paybill", sats_amount: 10_000 },
  }))).json();
  const o2 = await (await api.POST(req("POST", "orders", {
    headers: { ...devHeaders, ...idem() },
    body: { quote_id: q2.id, paybill_number: "400200", account_ref: "INV42" },
  }))).json();
  holdState = "accepted";
  await api.GET(req("GET", `orders/${o2.id}`, { headers: devHeaders }));
  assert.equal(b2bPayload.commandId, "BusinessPayBill");
  assert.equal(b2bPayload.partyB, "400200");
  assert.equal(b2bPayload.accountRef, "INV42");
});

test("off-ramp B2C definitive failure cancels hold invoice and refunds payer sats", async () => {
  let cancelledHash = "";
  let b2cOrig = "";
  vuka.setVukaDeps({
    stkConfigured: () => true,
    b2cConfigured: () => true,
    lndMode: () => "lnd",
    lndCanPay: () => true,
    btcKes: async () => 12_000_000,
    outboundSats: async () => 2_000_000,
    inboundSats: async () => 2_000_000,
    deadmanActive: () => false,
    createHoldInvoice: async ({ sats, preimageHex }) => ({
      provider: "lnd",
      bolt11: `lnbc${sats * 10}n1holdcancel`,
      paymentHash: crypto.createHash("sha256").update(Buffer.from(preimageHex, "hex")).digest("hex"),
      preimage: preimageHex,
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    }),
    qrSvg: async () => "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>",
    holdInvoiceState: async () => "accepted",
    cancelHoldInvoice: async (h) => { cancelledHash = h; return true; },
    b2cPay: async ({ originatorId }) => { b2cOrig = originatorId; return { originatorId }; },
  });

  const q = await (await api.POST(req("POST", "quotes", {
    headers: idem(),
    body: { direction: "offramp_phone", sats_amount: 10_000 },
  }))).json();
  const o = await (await api.POST(req("POST", "orders", {
    headers: idem(),
    body: { quote_id: q.id, phone_number: "0707172370" },
  }))).json();
  await api.GET(req("GET", `orders/${o.id}`, { headers: { "x-order-token": o.order_token } }));

  await api.POST(req("POST", `callbacks/daraja/b2c_result/${process.env.VUKA_B2C_CALLBACK_SECRET}`, {
    body: {
      Result: {
        ResultCode: 1,
        ResultDesc: "Insufficient utility balance",
        OriginatorConversationID: b2cOrig,
      },
    },
  }));
  const refunded = await (await api.GET(req("GET", `orders/${o.id}`, { headers: { "x-order-token": o.order_token } }))).json();
  assert.equal(refunded.state, "refunded");
  assert.equal(refunded.failure_code, "insufficient_funds");
  assert.equal(cancelledHash, o.payment_hash);
});

test("amountless BOLT11 is refused before STK push, off-ramp fails closed on null inbound, and target-KES off-ramp delivers exact shillings", async () => {
  let stkCalled = 0;
  vuka.setVukaDeps({
    stkConfigured: () => true,
    b2cConfigured: () => true,
    lndMode: () => "lnd",
    lndCanPay: () => true,
    btcKes: async () => 12_000_000,
    outboundSats: async () => 2_000_000,
    inboundSats: async () => null, // LND inbound unreadable -> must fail closed
    deadmanActive: () => false,
    bolt11Msats: () => null, // amountless invoice
    stkPush: async () => { stkCalled++; return { checkoutRequestId: "should_not_fire" }; },
  });

  // 1. Off-ramp fails closed when LND inbound capacity cannot be read
  const noInbound = await api.POST(req("POST", "quotes", {
    headers: idem(),
    body: { direction: "offramp_phone", kes_amount_cents: 50_000 },
  }));
  assert.equal(noInbound.status, 503);
  assert.equal((await noInbound.json()).error.code, "liquidity_unavailable");

  // 2. Amountless BOLT11 rejected on on-ramp BEFORE any STK push fires
  const qBuy = await (await api.POST(req("POST", "quotes", {
    headers: idem(),
    body: { direction: "onramp", kes_amount_cents: 100_000 },
  }))).json();
  const amtLess = await api.POST(req("POST", "orders", {
    headers: idem(),
    body: { quote_id: qBuy.id, phone_number: "0707172370", bolt11_invoice: "lnbc1amountlessinvoice" },
  }));
  assert.equal(amtLess.status, 400);
  assert.equal((await amtLess.json()).error.code, "invalid_bolt11");
  assert.equal(stkCalled, 0, "STK push must never fire for an amountless BOLT11");

  // 3. Target-KES off-ramp quotes exact KES 500 with sufficient sats
  vuka.setVukaDeps({
    stkConfigured: () => true,
    b2cConfigured: () => true,
    lndMode: () => "lnd",
    lndCanPay: () => true,
    btcKes: async () => 12_000_000,
    outboundSats: async () => 2_000_000,
    inboundSats: async () => 2_000_000,
    deadmanActive: () => false,
  });
  const qKes = await api.POST(req("POST", "quotes", {
    headers: idem(),
    body: { direction: "offramp_till", kes_amount_cents: 50_000 },
  }));
  assert.equal(qKes.status, 201);
  const body = await qKes.json();
  assert.equal(body.kes_amount_cents, 50_000);
  assert.ok(body.sats_amount >= 4200, "sats includes spread and 1% fee so till gets exact KES 500");
  // Verify forward offrampMath on the returned sats yields at least KES 500
  const verify = vuka.offrampMath(body.sats_amount, 1_200_000_000, 50, 100);
  assert.ok(verify.wholeNet >= 50_000);
});


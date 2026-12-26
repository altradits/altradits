// Vuka live API (/api/vuka/*): real Lightning <-> M-Pesa on/off-ramp.
// Zero mock data, zero simulated settlement, zero sandbox keys.
//
//   GET  /api/vuka/health                       live rate, limits, rail status
//   POST /api/vuka/quotes                       lock a 60s quote (Idempotency-Key required)
//   GET  /api/vuka/quotes/<id>                  inspect a quote
//   POST /api/vuka/orders                       start real M-Pesa STK or LND hold invoice (Idempotency-Key required)
//   POST /api/vuka/onramp                       alias for on-ramp order
//   POST /api/vuka/offramp                      alias for off-ramp order
//   GET  /api/vuka/orders/<id>                  poll & advance live order (X-Order-Token or X-API-Key)
//   POST /api/vuka/callbacks/daraja/<kind>/<secret>  Safaricom Daraja inbound callbacks
import crypto from "node:crypto";
import { json, readBody, clientIp, safeEqual, newId } from "../lib/http.js";
import { getJSON, setJSON, hit } from "../lib/store.js";
import {
  getHealth,
  createQuote,
  getQuote,
  createOrder,
  getOrderAuthorized,
  handleDarajaCallback,
  callbackSecretFor,
  resolveIntegratorTenant,
  normalizePhone,
} from "../lib/vuka.js";

const sub = (request) => {
  try { return decodeURIComponent(new URL(request.url).pathname.replace(/^\/api\/vuka\/?/, "")); }
  catch { return null; }
};
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const ipKey = (request) => sha(clientIp(request) || "").slice(0, 16);
const errBody = (code, message) => ({ error: { code, message, request_id: `req_${newId(6)}` } });
const reply = (data, status = 200, extraHeaders = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
});
const fail = (status, code, message, extraHeaders = {}) => reply(errBody(code, message), status, extraHeaders);

function resolveCaller(request) {
  const header = request.headers.get("x-api-key");
  if (header) {
    const check = resolveIntegratorTenant(header);
    if (!check?.ok) return { error: fail(401, "invalid_api_key", check?.reason === "test_key_refused" ? "Test API keys are refused on the live ramp." : "Invalid API key.") };
    return { ownerId: check.tenantId, via: "api_key" };
  }
  return { ownerId: "web", via: "web" };
}

const IDEM_IN_PROGRESS_STALE_MS = 60_000;
const IDEM_TTL_MS = 24 * 3600_000;

async function withIdempotency(request, ownerId, action, body, fn) {
  const idem = String(request.headers.get("idempotency-key") || "").trim();
  if (idem.length < 8 || idem.length > 255) {
    return fail(400, "idempotency_key_required", "Idempotency-Key header (8 to 255 characters) is required.");
  }
  const key = `vkidem:${ownerId}:${action}:${sha(idem).slice(0, 32)}`;
  const bodyHash = sha(JSON.stringify(body || {}));
  const prior = await getJSON(key);
  const ageMs = prior?.at ? Date.now() - Date.parse(prior.at) : Infinity;
  if (prior && ageMs < IDEM_TTL_MS && !(prior.inProgress && ageMs > IDEM_IN_PROGRESS_STALE_MS)) {
    if (prior.bodyHash !== bodyHash) {
      return fail(409, "idempotency_key_reuse", "Idempotency-Key was already used with a different request.");
    }
    if (prior.inProgress) {
      return fail(409, "request_in_progress", "A request with this Idempotency-Key is still in progress.", { "Retry-After": "1" });
    }
    return reply(prior.body, prior.status, { "Idempotent-Replay": "true" });
  }
  await setJSON(key, { bodyHash, inProgress: true, at: new Date().toISOString() });
  try {
    const out = await fn();
    if (out.status < 500) {
      await setJSON(key, { bodyHash, inProgress: false, status: out.status, body: out.body, at: new Date().toISOString() });
    } else {
      await setJSON(key, null);
    }
    return reply(out.body, out.status);
  } catch (e) {
    await setJSON(key, null);
    throw e;
  }
}

export async function GET(request) {
  const p = sub(request);
  if (p === null) return fail(400, "invalid_request", "Bad request path.");
  const ip = ipKey(request);

  if (p === "health" || p === "rate") {
    if ((await hit(`rl:vk:h:${ip}`, 60)) > 120) return fail(429, "rate_limited", "Too many requests.", { "Retry-After": "60" });
    return json(await getHealth());
  }

  const caller = resolveCaller(request);
  if (caller.error) return caller.error;
  if ((await hit(`rl:vk:g:${ip}`, 60)) > 300) return fail(429, "rate_limited", "Too many requests.", { "Retry-After": "60" });

  const qm = p.match(/^(?:v1\/)?quotes\/(vkq_[a-f0-9]{16,32})$/);
  if (qm) {
    try {
      return json(await getQuote(qm[1], caller.ownerId));
    } catch (e) {
      return fail(e.status || 500, e.code || "server_error", e.message || "Could not load quote.");
    }
  }

  const om = p.match(/^(?:v1\/)?orders\/(vko_[a-f0-9]{16,32})$/);
  if (om) {
    try {
      const orderToken = String(request.headers.get("x-order-token") || "").trim();
      const order = await getOrderAuthorized(om[1], {
        orderToken,
        apiKeyOwner: caller.via === "api_key" ? caller.ownerId : null,
      });
      return json(order);
    } catch (e) {
      return fail(e.status || 500, e.code || "server_error", e.message || "Could not load order.");
    }
  }

  return fail(404, "not_found", "Not found.");
}

export async function POST(request) {
  const p = sub(request);
  if (p === null) return fail(400, "invalid_request", "Bad request path.");
  const ip = ipKey(request);

  // Inbound Safaricom Daraja callbacks (no API key, no Idempotency-Key; gated by constant-time secret).
  const cbm = p.match(/^(?:v1\/)?callbacks\/daraja\/(stk|b2c_result|b2c_timeout|b2b_result|b2b_timeout|status)\/([\w-]{16,128})$/);
  if (cbm) {
    const [, kind, secret] = cbm;
    const want = callbackSecretFor(kind);
    if (!want || !safeEqual(secret, want)) {
      if (want && secret) {
        const { recordAttack } = await import("../lib/attacks.js");
        await recordAttack("secret_guess", { where: `/api/vuka/callbacks/daraja/${kind}`, detail: "wrong Vuka callback secret", ip: clientIp(request) }).catch(() => {});
      }
      return json({ ResultCode: 1, ResultDesc: "Rejected" }, 403);
    }
    if ((await hit(`rl:vk:cb:${ip}`, 300)) > 200) return json({ ResultCode: 1, ResultDesc: "Busy" }, 429);
    const body = await readBody(request);
    try {
      await handleDarajaCallback(kind, body);
    } catch (e) {
      console.error("vuka callback", kind, e.message);
    }
    return json({ ResultCode: 0, ResultDesc: "Accepted" });
  }

  const caller = resolveCaller(request);
  if (caller.error) return caller.error;
  if ((await hit(`rl:vk:p:${ip}`, 60)) > 60) return fail(429, "rate_limited", "Too many requests. Wait a minute.", { "Retry-After": "60" });

  const body = await readBody(request);

  if (p === "quotes" || p === "v1/quotes") {
    return withIdempotency(request, caller.ownerId, "quotes", body, async () => {
      try {
        const q = await createQuote({
          direction: body.direction,
          kes_amount_cents: body.kes_amount_cents,
          sats_amount: body.sats_amount,
          ownerId: caller.ownerId,
        });
        return { status: 201, body: q };
      } catch (e) {
        return { status: e.status || 500, body: errBody(e.code || "server_error", e.message || "Could not create quote.") };
      }
    });
  }

  if (p === "orders" || p === "v1/orders" || p === "onramp" || p === "v1/onramp" || p === "offramp" || p === "v1/offramp") {
    // Additional per-phone prompt limit so nobody can spam an M-Pesa handset.
    const normPhone = normalizePhone(body.phone_number);
    if (normPhone && (await hit(`rl:vk:ph:${sha(normPhone).slice(0, 16)}`, 3600)) > 10) {
      return fail(429, "rate_limited", "Too many requests for this phone number. Try again later.", { "Retry-After": "600" });
    }
    if ((await hit(`rl:vk:ord:${ip}`, 3600)) > 30) {
      return fail(429, "rate_limited", "Too many orders from this network. Try again later.", { "Retry-After": "600" });
    }
    const expectedGroup = (p === "onramp" || p === "v1/onramp") ? "onramp" : (p === "offramp" || p === "v1/offramp") ? "offramp" : null;
    return withIdempotency(request, caller.ownerId, "orders", body, async () => {
      try {
        const { order, order_token } = await createOrder({
          quote_id: body.quote_id,
          phone_number: body.phone_number,
          bolt11_invoice: body.bolt11_invoice,
          lightning_address: body.lightning_address,
          till_number: body.till_number,
          paybill_number: body.paybill_number,
          account_ref: body.account_ref,
          ownerId: caller.ownerId,
          expectedGroup,
        });
        return { status: 201, body: { ...order, order_token } };
      } catch (e) {
        return { status: e.status || 500, body: errBody(e.code || "server_error", e.message || "Could not create order.") };
      }
    });
  }

  return fail(404, "not_found", "Not found.");
}

// Rent PWA API (/api/rent/*).
// Public / tenant endpoints:
//   GET  /api/rent/options?sats=           -> payment rail options for a sats rent amount
//   POST /api/rent/signup                  -> tenant self-sign-up (awaits landlord approval)
//   POST /api/rent/auth/code               -> email a 6-digit passwordless login code
//   POST /api/rent/auth/verify             -> verify 6-digit code -> session bearer token
//   POST /api/rent/auth/logout             -> revoke current session
//   GET  /api/rent/me                      -> tenant account + full statement + payment options
//   GET  /api/rent/statement.csv           -> tenant's own statement as CSV (or ?tenantId= for admin)
//   POST /api/rent/pay                     -> create Lightning or on-chain rent/deposit payment
//   GET  /api/rent/pay?id=                 -> poll payment status (mints + emails receipt on confirm)
//   POST /api/rent/exit                    -> submit early termination request (>= 30 days notice)
//
// Landlord endpoints (Authorization: Bearer <ADMIN_TOKEN>):
//   GET  /api/rent/admin/overview?month=   -> paid/unpaid lists, pending sign-ups, exit requests, tenants
//   GET  /api/rent/admin/statement?tenantId= -> pull any tenant's full statement
//   POST /api/rent/admin/tenant            -> landlord adds an active tenant directly
//   POST /api/rent/admin/approve           -> approve or reject a tenant sign-up
//   POST /api/rent/admin/deposit-held      -> mark a tenant's 1-month deposit held offline
//   POST /api/rent/admin/exit-decide       -> approve rent-free final month, approve deposit refund, or decline
//   POST /api/rent/admin/refund-done       -> record manual Bitcoin deposit refund + proof
//   POST /api/rent/admin/end-lease         -> end a lease
//   POST /api/rent/admin/settings          -> save on-chain bc1q fallback or address pool
import { json, readBody, clean, clientIp, siteUrl, adminAuthed } from "../lib/http.js";
import { hit } from "../lib/store.js";
import {
  paymentOptionsForAmount,
  registerTenant,
  requestLoginCode,
  verifyLoginCode,
  tenantFromAuth,
  revokeSession,
  createRentPayment,
  checkRentPayment,
  getRentPayment,
  submitExitRequest,
  tenantStatement,
  rentStatementCsv,
  landlordOverview,
  decideTenantSignup,
  markDepositHeldOffline,
  decideExitRequest,
  recordDepositRefund,
  endLease,
  updateRentSettings,
  getRentSettings,
} from "../lib/rent.js";

function subPath(request) {
  const p = new URL(request.url).pathname;
  return p.replace(/^\/api\/rent\/?/, "").replace(/\/+$/, "");
}

function handleErr(err) {
  return json({ error: err.message || "Request failed.", ...(err.typoHint ? { typoHint: err.typoHint } : {}) }, err.status || 400);
}

async function limit(key, max, windowSec) {
  return (await hit(key, windowSec)) > max;
}

export async function GET(request) {
  const sub = subPath(request);
  const ip = clientIp(request);
  const q = new URL(request.url).searchParams;

  if (sub === "options") {
    if (await limit(`rl:rent:opt:${ip}`, 120, 600)) return json({ error: "Too many checks. Try again shortly." }, 429);
    try { return json(await paymentOptionsForAmount(q.get("sats"))); } catch (e) { return handleErr(e); }
  }

  if (sub === "me") {
    if (await limit(`rl:rent:me:${ip}`, 120, 600)) return json({ error: "Too many requests." }, 429);
    const tenant = await tenantFromAuth(request.headers.get("authorization"));
    if (!tenant) return json({ error: "Sign in to view your account." }, 401);
    try {
      const [stmt, paymentOptions] = await Promise.all([
        tenantStatement(tenant.id),
        paymentOptionsForAmount(tenant.rentSats),
      ]);
      return json({ ...stmt, paymentOptions });
    } catch (e) { return handleErr(e); }
  }

  if (sub === "pay") {
    if (await limit(`rl:rent:payq:${ip}`, 240, 600)) return json({ error: "Too many status checks." }, 429);
    const id = clean(q.get("id"), 64);
    const tenant = await tenantFromAuth(request.headers.get("authorization"));
    const isAdmin = adminAuthed(request.headers.get("authorization"));
    if (!tenant && !isAdmin) return json({ error: "Sign in first." }, 401);
    try {
      const existing = await getRentPayment(id);
      if (!existing) return json({ error: "Payment not found." }, 404);
      if (!isAdmin && existing.tenantId !== tenant.id) return json({ error: "Payment not found." }, 404);
      return json(await checkRentPayment(id, { site: siteUrl(request) }));
    } catch (e) { return handleErr(e); }
  }

  if (sub === "statement.csv") {
    if (await limit(`rl:rent:csv:${ip}`, 60, 600)) return json({ error: "Too many downloads." }, 429);
    const isAdmin = adminAuthed(request.headers.get("authorization"));
    const tenant = isAdmin ? null : await tenantFromAuth(request.headers.get("authorization"));
    const targetId = isAdmin ? clean(q.get("tenantId"), 64) : tenant?.id;
    if (!targetId) return json({ error: "Sign in first." }, 401);
    try {
      const stmt = await tenantStatement(targetId);
      const csv = rentStatementCsv(stmt);
      const safeUnit = stmt.tenant.unit.replace(/[^a-z0-9_-]+/gi, "-").slice(0, 30) || "statement";
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="altradits-rent-${safeUnit}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (e) { return handleErr(e); }
  }

  // ---- Landlord (admin-authenticated) reads ----
  if (sub.startsWith("admin/")) {
    if (!adminAuthed(request.headers.get("authorization"))) {
      await hit(`rl:rent:admfail:${ip}`, 3600);
      return json({ error: "Landlord sign-in required." }, 401);
    }
    if (sub === "admin/overview") {
      try { return json(await landlordOverview({ month: q.get("month") })); } catch (e) { return handleErr(e); }
    }
    if (sub === "admin/statement") {
      const tenantId = clean(q.get("tenantId"), 64);
      try { return json(await tenantStatement(tenantId)); } catch (e) { return handleErr(e); }
    }
    if (sub === "admin/settings") {
      try { return json(await getRentSettings()); } catch (e) { return handleErr(e); }
    }
  }

  return json({ error: "Not found." }, 404);
}

export async function POST(request) {
  const sub = subPath(request);
  const ip = clientIp(request);
  const body = await readBody(request);
  const hour = new Date().toISOString().slice(0, 13);

  if (sub === "signup") {
    if (await limit(`rl:rent:signup:${ip}`, 10, 3600)) return json({ error: "Too many sign-ups. Try again in an hour." }, 429);
    if (await limit(`rl:rent:signup:all:${hour}`, 80, 3600)) return json({ error: "Busy right now. Try again shortly." }, 429);
    try {
      const out = await registerTenant(body, { site: siteUrl(request), createdBy: "tenant" });
      return json({ ok: true, tenant: { id: out.tenant.id, name: out.tenant.name, email: out.tenant.email, unit: out.tenant.unit, rentSats: out.tenant.rentSats, depositSats: out.tenant.depositSats, status: out.tenant.status }, paymentOptions: out.paymentOptions }, 201);
    } catch (e) { return handleErr(e); }
  }

  if (sub === "auth/code") {
    if (await limit(`rl:rent:code:${ip}`, 12, 900)) return json({ error: "Too many code requests. Wait a few minutes." }, 429);
    if (await limit(`rl:rent:code:all:${hour}`, 120, 3600)) return json({ error: "Busy right now. Try again shortly." }, 429);
    try { return json(await requestLoginCode(body.email, { site: siteUrl(request) })); } catch (e) { return handleErr(e); }
  }

  if (sub === "auth/verify") {
    if (await limit(`rl:rent:ver:${ip}`, 20, 900)) return json({ error: "Too many login attempts. Wait a few minutes." }, 429);
    try {
      const out = await verifyLoginCode(body.email, body.code);
      return json({ ok: true, token: out.token, expiresAt: out.expiresAt, tenant: { id: out.tenant.id, name: out.tenant.name, email: out.tenant.email, unit: out.tenant.unit, status: out.tenant.status } });
    } catch (e) { return handleErr(e); }
  }

  if (sub === "auth/logout") {
    if (await limit(`rl:rent:out:${ip}`, 60, 600)) return json({ error: "Too many requests." }, 429);
    await revokeSession(request.headers.get("authorization"));
    return json({ ok: true });
  }

  if (sub === "pay") {
    if (await limit(`rl:rent:pay:${ip}`, 30, 3600)) return json({ error: "Too many payment requests. Try again in an hour." }, 429);
    if (await limit(`rl:rent:pay:all:${hour}`, 200, 3600)) return json({ error: "Busy right now. Try again shortly." }, 429);
    const tenant = await tenantFromAuth(request.headers.get("authorization"));
    if (!tenant) return json({ error: "Sign in first." }, 401);
    try {
      return json(await createRentPayment(tenant, { kind: body.kind || "rent", month: body.month, rail: body.rail }), 201);
    } catch (e) { return handleErr(e); }
  }

  if (sub === "exit") {
    if (await limit(`rl:rent:exit:${ip}`, 10, 3600)) return json({ error: "Too many exit requests." }, 429);
    const tenant = await tenantFromAuth(request.headers.get("authorization"));
    if (!tenant) return json({ error: "Sign in first." }, 401);
    try {
      const updated = await submitExitRequest(tenant, {
        exitDate: body.exitDate,
        preference: body.preference,
        refundDestination: body.refundDestination,
        reason: body.reason,
        site: siteUrl(request),
      });
      return json({ ok: true, exitRequest: updated.exitRequest });
    } catch (e) { return handleErr(e); }
  }

  // ---- Landlord (admin-authenticated) writes ----
  if (sub.startsWith("admin/")) {
    if (!adminAuthed(request.headers.get("authorization"))) {
      await hit(`rl:rent:admfail:${ip}`, 3600);
      return json({ error: "Landlord sign-in required." }, 401);
    }
    try {
      if (sub === "admin/tenant") {
        const out = await registerTenant(body, { site: siteUrl(request), createdBy: "landlord" });
        return json({ ok: true, ...out }, 201);
      }
      if (sub === "admin/approve") {
        const tenant = await decideTenantSignup(clean(body.tenantId, 64), {
          approve: body.approve === true,
          depositHeld: body.depositHeld === true,
          note: body.note,
          site: siteUrl(request),
        });
        return json({ ok: true, tenant });
      }
      if (sub === "admin/deposit-held") {
        const tenant = await markDepositHeldOffline(clean(body.tenantId, 64));
        return json({ ok: true, tenant });
      }
      if (sub === "admin/exit-decide") {
        const tenant = await decideExitRequest(clean(body.tenantId, 64), {
          decision: body.decision,
          rentFreeMonth: body.rentFreeMonth,
          note: body.note,
          site: siteUrl(request),
        });
        return json({ ok: true, tenant });
      }
      if (sub === "admin/refund-done") {
        const tenant = await recordDepositRefund(clean(body.tenantId, 64), {
          proof: body.proof,
          refundSats: body.refundSats,
          note: body.note,
          site: siteUrl(request),
        });
        return json({ ok: true, tenant });
      }
      if (sub === "admin/end-lease") {
        const tenant = await endLease(clean(body.tenantId, 64));
        return json({ ok: true, tenant });
      }
      if (sub === "admin/settings") {
        const settings = await updateRentSettings({
          onchainAddress: body.onchainAddress,
          addPoolAddresses: body.addPoolAddresses,
        });
        return json({ ok: true, settings });
      }
    } catch (e) { return handleErr(e); }
  }

  return json({ error: "Not found." }, 404);
}

// Rent: simple monthly Bitcoin rental management for Altradits (single landlord).
// All amounts (rent, 1-month deposit, receipts, statements, refunds) are in sats.
// Payment options are chosen from the rent amount in sats and the node's live
// inbound capacity: Lightning when it fits, plus on-chain Bitcoin (bc1q) when
// available or when rent exceeds Lightning capacity.
import crypto from "node:crypto";
import { getJSON, setJSON, pushId, listIds, getMany, acquireLock, increment, keysWithPrefix } from "./store.js";
import { clean, oneLine, newId, safeEqual, EMAIL_RE, emailTypo, typoMessage } from "./http.js";
import * as lnDefault from "./lightning.js";
import { sendEmail, OWNER_EMAIL } from "./email.js";
import { displayReceipt, receiptMatches } from "./receipts.js";

export const RENT_LIMITS = {
  minSats: 1,
  maxSats: lnDefault.MAX_MONEY_SATS,
  lightningFallbackMaxSats: 5_000_000,
  onchainMinSats: 1_000,
  minNoticeDays: 30,
  codeTtlMs: 15 * 60 * 1000,
  codeMaxAttempts: 5,
  sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  invoiceExpirySec: 3600,
  onchainExpiryMs: 7 * 24 * 60 * 60 * 1000,
};

let adapters = {
  lightningMode: (...a) => lnDefault.lightningMode(...a),
  inboundSats: (...a) => lnDefault.inboundSats(...a),
  createInvoice: (...a) => lnDefault.createInvoice(...a),
  invoicePaid: (...a) => lnDefault.invoicePaid(...a),
  newOnchainAddress: (...a) => lnDefault.newOnchainAddress(...a),
  nodeSettlement: (...a) => lnDefault.nodeSettlement(...a),
  addressReceived: (...a) => lnDefault.addressReceived(...a),
  confirmationsFor: (...a) => lnDefault.confirmationsFor(...a),
  validDepositAddress: (...a) => lnDefault.validDepositAddress(...a),
  qrSvg: (...a) => lnDefault.qrSvg(...a),
  sendEmail: (...a) => sendEmail(...a),
};

// Tests only: swap node / chain / mail adapters cleanly.
export function setRentAdapters(overrides) {
  if (!overrides) {
    adapters = {
      lightningMode: (...a) => lnDefault.lightningMode(...a),
      inboundSats: (...a) => lnDefault.inboundSats(...a),
      createInvoice: (...a) => lnDefault.createInvoice(...a),
      invoicePaid: (...a) => lnDefault.invoicePaid(...a),
      newOnchainAddress: (...a) => lnDefault.newOnchainAddress(...a),
      nodeSettlement: (...a) => lnDefault.nodeSettlement(...a),
      addressReceived: (...a) => lnDefault.addressReceived(...a),
      confirmationsFor: (...a) => lnDefault.confirmationsFor(...a),
      validDepositAddress: (...a) => lnDefault.validDepositAddress(...a),
      qrSvg: (...a) => lnDefault.qrSvg(...a),
      sendEmail: (...a) => sendEmail(...a),
    };
    return;
  }
  Object.assign(adapters, overrides);
}

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const normEmail = (e) => clean(e, 120).toLowerCase();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const REFUND_ADDR_RE = /^(?:bc1[02-9ac-hj-np-z]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|lnbc[0-9a-z]{20,}|[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,})$/i;

function err(message, status = 400, extra = {}) {
  const e = new Error(message);
  e.status = status;
  Object.assign(e, extra);
  return e;
}

export function todayIso(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function currentMonth(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 7);
}

export function parseDateUtc(iso) {
  if (!DATE_RE.test(String(iso || ""))) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function parseSats(raw, { allowZero = false, label = "Amount" } = {}) {
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) throw err(`${label} must be a whole number of sats.`);
  if (allowZero ? n < 0 : n < RENT_LIMITS.minSats) throw err(`${label} must be ${allowZero ? "0 or more" : "at least 1"} sats.`);
  if (n > RENT_LIMITS.maxSats) throw err(`${label} exceeds the 21 million BTC cap.`);
  return n;
}

export function daysBetween(startIso, endIso) {
  const a = parseDateUtc(startIso);
  const b = parseDateUtc(endIso);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function monthListBetween(startMonth, endMonth) {
  if (!MONTH_RE.test(startMonth) || !MONTH_RE.test(endMonth) || startMonth > endMonth) return [];
  const out = [];
  let [y, m] = startMonth.split("-").map(Number);
  const [ey, em] = endMonth.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) { m = 1; y++; }
    if (out.length > 240) break;
  }
  return out;
}

export function formatSats(n) {
  return `${Math.round(Number(n) || 0).toLocaleString("en-US")} sats`;
}

// ------------------------------------------------------------------ Settings
const SETTINGS_KEY = "rent:settings";

export async function getRentSettings() {
  const s = (await getJSON(SETTINGS_KEY)) || {};
  return {
    onchainAddress: adapters.validDepositAddress(s.onchainAddress) ? s.onchainAddress : "",
    addressPool: Array.isArray(s.addressPool) ? s.addressPool.filter((a) => adapters.validDepositAddress(a)) : [],
    updatedAt: s.updatedAt || null,
  };
}

export async function updateRentSettings({ onchainAddress, addPoolAddresses } = {}) {
  const prev = await getRentSettings();
  let nextAddr = prev.onchainAddress;
  if (onchainAddress !== undefined) {
    const trimmed = clean(onchainAddress, 120);
    if (trimmed === "") nextAddr = "";
    else if (!adapters.validDepositAddress(trimmed)) throw err("On-chain fallback must be a valid bc1q Bitcoin address.");
    else nextAddr = trimmed;
  }
  let pool = [...prev.addressPool];
  if (Array.isArray(addPoolAddresses)) {
    const seen = new Set(pool);
    for (const raw of addPoolAddresses) {
      const a = clean(raw, 120);
      if (!a) continue;
      if (!adapters.validDepositAddress(a)) throw err(`Invalid bc1q address in pool: ${a.slice(0, 24)}`);
      if (!seen.has(a)) { seen.add(a); pool.push(a); }
    }
    if (pool.length > 500) pool = pool.slice(0, 500);
  }
  const next = { onchainAddress: nextAddr, addressPool: pool, updatedAt: new Date().toISOString() };
  await setJSON(SETTINGS_KEY, next);
  return next;
}

// ---------------------------------------------- Payment options by rent sats
export async function paymentOptionsForAmount(rawSats) {
  const sats = parseSats(rawSats, { label: "Rent amount" });
  const hasLnd = adapters.lightningMode() === "lnd";
  const inbound = hasLnd ? await adapters.inboundSats().catch(() => null) : null;
  const settings = await getRentSettings();
  const envAddr = adapters.validDepositAddress(process.env.RENT_ONCHAIN_ADDRESS) ? process.env.RENT_ONCHAIN_ADDRESS.trim() : "";
  const hasOnchainSource = hasLnd || settings.addressPool.length > 0 || Boolean(settings.onchainAddress || envAddr);

  let lnAvailable = false;
  let lnReason = "";
  if (!hasLnd) {
    lnReason = "Lightning node is currently offline.";
  } else if (inbound !== null) {
    if (sats <= inbound) {
      lnAvailable = true;
      lnReason = "Instant confirmation over Lightning.";
    } else {
      lnReason = `Above current Lightning inbound capacity (${formatSats(inbound)}). Use on-chain Bitcoin.`;
    }
  } else if (sats <= RENT_LIMITS.lightningFallbackMaxSats) {
    lnAvailable = true;
    lnReason = "Instant confirmation over Lightning.";
  } else {
    lnReason = `Above ${formatSats(RENT_LIMITS.lightningFallbackMaxSats)} Lightning limit. Use on-chain Bitcoin.`;
  }

  const confs = adapters.confirmationsFor(sats);
  let onchainAvailable = false;
  let onchainReason = "";
  if (sats < RENT_LIMITS.onchainMinSats) {
    onchainReason = `On-chain payments require at least ${formatSats(RENT_LIMITS.onchainMinSats)}.`;
  } else if (!hasOnchainSource) {
    onchainReason = "On-chain receiving is not configured right now.";
  } else {
    onchainAvailable = true;
    onchainReason = `Settles from any Bitcoin wallet after ${confs} confirmation${confs === 1 ? "" : "s"}.`;
  }

  const recommended = lnAvailable ? "lightning" : onchainAvailable ? "onchain" : null;
  return {
    sats,
    recommended,
    lightning: { available: lnAvailable, inboundSats: inbound, reason: lnReason },
    onchain: { available: onchainAvailable, confirmations: confs, reason: onchainReason },
  };
}

// ------------------------------------------------------------------- Tenants
export async function getTenant(id) {
  if (!id || typeof id !== "string") return null;
  return getJSON(`rent:tenant:${id}`);
}

export async function getTenantByEmail(email) {
  const e = normEmail(email);
  if (!EMAIL_RE.test(e)) return null;
  const id = await getJSON(`rent:email:${sha256(e)}`);
  if (!id) return null;
  return getTenant(id);
}

export async function listTenants() {
  const ids = await listIds("rent:tenants", 500);
  return getMany("rent:tenant", ids);
}

function validateTenantInput(input, { isLandlord = false } = {}) {
  const name = oneLine(input.name, 80);
  const email = normEmail(input.email);
  const unit = oneLine(input.unit, 60);
  if (!name) throw err("Enter your full name.");
  if (!EMAIL_RE.test(email)) throw err("That email address does not look right.");
  const typo = emailTypo(email);
  if (typo && input.confirmTypo !== true) throw err(typoMessage(typo), 400, { typoHint: typo });
  if (!unit) throw err("Enter the unit or house name.");
  const rentSats = parseSats(input.rentSats, { label: "Monthly rent" });
  const dueDay = Number(input.dueDay ?? 1);
  if (!Number.isSafeInteger(dueDay) || dueDay < 1 || dueDay > 28) throw err("Rent due day must be between 1 and 28.");
  const leaseStart = clean(input.leaseStart, 10);
  const leaseEnd = clean(input.leaseEnd, 10);
  if (!parseDateUtc(leaseStart)) throw err("Enter a valid lease start date (YYYY-MM-DD).");
  if (!parseDateUtc(leaseEnd)) throw err("Enter a valid lease end date (YYYY-MM-DD).");
  if (leaseEnd <= leaseStart) throw err("Lease end date must be after the lease start date.");
  const depositRaw = input.depositSats === undefined || input.depositSats === "" || input.depositSats === null ? rentSats : input.depositSats;
  const depositSats = parseSats(depositRaw, { allowZero: true, label: "Security deposit" });
  let depositStatus = depositSats === 0 ? "waived" : "unpaid";
  if (isLandlord && input.depositHeld === true && depositSats > 0) depositStatus = "held";
  return { name, email, unit, rentSats, dueDay, leaseStart, leaseEnd, depositSats, depositStatus };
}

export async function registerTenant(input, { site = "https://altradits.com", createdBy = "tenant" } = {}) {
  const isLandlord = createdBy === "landlord";
  const fields = validateTenantInput(input, { isLandlord });
  const emailKey = `rent:email:${sha256(fields.email)}`;
  const release = await acquireLock(`rent:signup:${sha256(fields.email)}`, 30);
  if (!release) throw err("Please wait a moment and try again.", 429);
  try {
    const existingId = await getJSON(emailKey);
    if (existingId) {
      const existing = await getTenant(existingId);
      if (existing && existing.status !== "rejected") {
        throw err("An account with that email already exists. Sign in instead.", 409);
      }
    }
    const now = new Date().toISOString();
    const tenant = {
      id: newId(8),
      ...fields,
      depositPaidAt: fields.depositStatus === "held" ? now : null,
      depositPaymentId: null,
      status: isLandlord ? "active" : "pending",
      exitRequest: null,
      createdAt: now,
      approvedAt: isLandlord ? now : null,
      endedAt: null,
      createdBy,
    };
    await setJSON(`rent:tenant:${tenant.id}`, tenant);
    await setJSON(emailKey, tenant.id);
    await pushId("rent:tenants", tenant.id);

    const options = await paymentOptionsForAmount(tenant.rentSats);

    if (isLandlord) {
      await adapters.sendEmail({
        to: tenant.email,
        subject: `Welcome to Altradits Rent: ${tenant.unit}`,
        kind: "wallet",
        fromDept: "office",
        cta: { label: "Open your Rent account", url: `${site}/rent/` },
        text: `Hi ${tenant.name},\n\nYour rental account for ${tenant.unit} is ready.\n\nMonthly rent: ${formatSats(tenant.rentSats)} (due on day ${tenant.dueDay} of each month)\nLease: ${tenant.leaseStart} to ${tenant.leaseEnd}\n1-month security deposit: ${formatSats(tenant.depositSats)} (${tenant.depositStatus})\n\nSign in anytime with your email code to pay rent in Bitcoin, view your statement, or submit a 1-month exit notice.`,
      }).catch((e) => console.error("rent welcome mail", e.message));
    } else {
      await adapters.sendEmail({
        to: OWNER_EMAIL,
        subject: `Rent sign-up pending approval: ${tenant.name} (${tenant.unit})`,
        kind: "owner",
        fromDept: "admin",
        cta: { label: "Review in Rent admin", url: `${site}/admin#rent` },
        text: `A tenant signed up for Altradits Rent and is waiting for your approval.\n\nTenant: ${tenant.name} <${tenant.email}>\nUnit: ${tenant.unit}\nMonthly rent: ${formatSats(tenant.rentSats)} (due day ${tenant.dueDay})\nLease: ${tenant.leaseStart} to ${tenant.leaseEnd}\nSecurity deposit: ${formatSats(tenant.depositSats)}\nRecommended payment rail: ${options.recommended || "none configured"}\n\nApprove or decline in /admin#rent or the Landlord tab in /rent/.`,
      }).catch((e) => console.error("rent owner notify", e.message));
    }

    return { tenant, paymentOptions: options };
  } finally {
    await release();
  }
}

export async function decideTenantSignup(tenantId, { approve, depositHeld = false, site = "https://altradits.com", note = "" } = {}) {
  const tenant = await getTenant(tenantId);
  if (!tenant) throw err("Tenant not found.", 404);
  if (tenant.status !== "pending") throw err(`Tenant is already ${tenant.status}.`, 400);
  const now = new Date().toISOString();
  if (approve) {
    tenant.status = "active";
    tenant.approvedAt = now;
    if (depositHeld && tenant.depositSats > 0 && tenant.depositStatus === "unpaid") {
      tenant.depositStatus = "held";
      tenant.depositPaidAt = now;
    }
    await setJSON(`rent:tenant:${tenant.id}`, tenant);
    await adapters.sendEmail({
      to: tenant.email,
      subject: `Lease approved: ${tenant.unit} (Altradits Rent)`,
      kind: "wallet",
      fromDept: "office",
      cta: { label: "Open your Rent account", url: `${site}/rent/` },
      text: `Hi ${tenant.name},\n\nYour rental account for ${tenant.unit} is now active.\n\nMonthly rent: ${formatSats(tenant.rentSats)} (due on day ${tenant.dueDay})\nLease: ${tenant.leaseStart} to ${tenant.leaseEnd}\nDeposit: ${formatSats(tenant.depositSats)} (${tenant.depositStatus})\n\nSign in with your email at ${site}/rent/ to pay monthly rent in Bitcoin and download your statement anytime.`,
    }).catch((e) => console.error("rent approve mail", e.message));
  } else {
    tenant.status = "rejected";
    tenant.rejectedAt = now;
    tenant.rejectNote = oneLine(note, 200);
    await setJSON(`rent:tenant:${tenant.id}`, tenant);
    await adapters.sendEmail({
      to: tenant.email,
      subject: `Altradits Rent sign-up update`,
      kind: "wallet",
      fromDept: "office",
      text: `Hi ${tenant.name},\n\nYour sign-up for ${tenant.unit} was not approved.${tenant.rejectNote ? `\n\nNote: ${tenant.rejectNote}` : ""}\n\nIf you believe this was a mistake, reach us through ${site}/contact.`,
    }).catch((e) => console.error("rent reject mail", e.message));
  }
  return tenant;
}

export async function markDepositHeldOffline(tenantId) {
  const tenant = await getTenant(tenantId);
  if (!tenant) throw err("Tenant not found.", 404);
  if (tenant.depositSats <= 0) throw err("This lease has no security deposit.", 400);
  if (tenant.depositStatus !== "unpaid") throw err(`Deposit is already ${tenant.depositStatus}.`, 400);
  tenant.depositStatus = "held";
  tenant.depositPaidAt = new Date().toISOString();
  await setJSON(`rent:tenant:${tenant.id}`, tenant);
  return tenant;
}

export async function endLease(tenantId) {
  const tenant = await getTenant(tenantId);
  if (!tenant) throw err("Tenant not found.", 404);
  if (tenant.status === "ended") return tenant;
  tenant.status = "ended";
  tenant.endedAt = new Date().toISOString();
  await setJSON(`rent:tenant:${tenant.id}`, tenant);
  return tenant;
}

// ---------------------------------------- Passwordless email-code tenant auth
export async function requestLoginCode(rawEmail, { site = "https://altradits.com" } = {}) {
  const email = normEmail(rawEmail);
  if (!EMAIL_RE.test(email)) throw err("That email address does not look right.");
  const tenant = await getTenantByEmail(email);
  // Generic response prevents email enumeration.
  if (!tenant || tenant.status === "rejected") {
    return { sent: true, message: "If an account matches that email, a 6-digit sign-in code was sent." };
  }
  const code = String(crypto.randomInt(100000, 1000000));
  const emailHash = sha256(email);
  await setJSON(`rent:code:${emailHash}`, {
    tenantId: tenant.id,
    codeHash: sha256(code),
    expiresAt: Date.now() + RENT_LIMITS.codeTtlMs,
    attempts: 0,
  });
  await adapters.sendEmail({
    to: tenant.email,
    subject: `Your Altradits Rent sign-in code: ${code}`,
    kind: "wallet_security",
    security: true,
    fromDept: "office",
    text: `Hi ${tenant.name},\n\nUse this 6-digit code to sign in to Altradits Rent:\n\n${code}\n\nThis code expires in 15 minutes. If you did not request it, ignore this email.\n\nSign in here: ${site}/rent/`,
  });
  return { sent: true, message: "If an account matches that email, a 6-digit sign-in code was sent." };
}

export async function verifyLoginCode(rawEmail, rawCode) {
  const email = normEmail(rawEmail);
  const code = clean(rawCode, 12).replace(/\s+/g, "");
  if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) throw err("Enter your email and 6-digit code.", 400);
  const emailHash = sha256(email);
  const key = `rent:code:${emailHash}`;
  const rec = await getJSON(key);
  if (!rec || rec.used || Date.now() > rec.expiresAt) throw err("Code expired or invalid. Request a new code.", 401);
  if (rec.attempts >= RENT_LIMITS.codeMaxAttempts) throw err("Too many wrong codes. Request a fresh code.", 429);

  if (!safeEqual(rec.codeHash, sha256(code))) {
    rec.attempts += 1;
    await setJSON(key, rec);
    throw err("Wrong code. Check your email and try again.", 401);
  }
  rec.used = true;
  await setJSON(key, rec);

  const tenant = await getTenant(rec.tenantId);
  if (!tenant || tenant.status === "rejected") throw err("Account unavailable.", 403);

  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  const expiresAt = Date.now() + RENT_LIMITS.sessionTtlMs;
  await setJSON(`rent:session:${tokenHash}`, { tenantId: tenant.id, createdAt: new Date().toISOString(), expiresAt });
  return { token, expiresAt, tenant };
}

export async function tenantFromAuth(authHeader) {
  const raw = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
  if (!raw || raw.length < 20) return null;
  const sess = await getJSON(`rent:session:${sha256(raw)}`);
  if (!sess || sess.revoked || Date.now() > sess.expiresAt) return null;
  return getTenant(sess.tenantId);
}

export async function revokeSession(authHeader) {
  const raw = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
  if (!raw || raw.length < 20) return;
  const key = `rent:session:${sha256(raw)}`;
  const sess = await getJSON(key);
  if (sess) await setJSON(key, { ...sess, revoked: true });
}

// ------------------------------------------------------------------ Payments
export async function getRentPayment(id) {
  if (!id || typeof id !== "string") return null;
  return getJSON(`rent:pay:${id}`);
}

export async function listTenantPayments(tenantId) {
  const ids = await listIds(`rent:tenant_pays:${tenantId}`, 500);
  return getMany("rent:pay", ids);
}

export async function listAllPayments(limit = 500) {
  const ids = await listIds("rent:payments", limit);
  return getMany("rent:pay", ids);
}

async function allocateOnchainAddress() {
  if (adapters.lightningMode() === "lnd") {
    try {
      const address = await adapters.newOnchainAddress();
      return { address, source: "lnd", baselineSats: 0 };
    } catch { /* fall through to admin pool / fallback */ }
  }
  const release = await acquireLock("rent:addrpool", 20);
  try {
    const settings = await getRentSettings();
    if (settings.addressPool.length > 0) {
      const [address, ...rest] = settings.addressPool;
      await setJSON(SETTINGS_KEY, { ...settings, addressPool: rest, updatedAt: new Date().toISOString() });
      return { address, source: "pool", baselineSats: 0 };
    }
    const envAddr = adapters.validDepositAddress(process.env.RENT_ONCHAIN_ADDRESS) ? process.env.RENT_ONCHAIN_ADDRESS.trim() : "";
    const fallback = settings.onchainAddress || envAddr;
    if (!fallback) throw err("On-chain Bitcoin receiving is not configured right now.", 503);
    let baselineSats = 0;
    try {
      const seen = await adapters.addressReceived(fallback, 1);
      baselineSats = Number(seen?.confirmed) || 0;
    } catch { baselineSats = 0; }
    return { address: fallback, source: "fallback", baselineSats };
  } finally {
    if (release) await release();
  }
}

export async function createRentPayment(tenant, { kind = "rent", month, rail } = {}) {
  if (!tenant) throw err("Sign in first.", 401);
  if (!["active", "notice_given"].includes(tenant.status)) {
    throw err(tenant.status === "pending" ? "Your lease is waiting for landlord approval." : "This lease is no longer active.", 403);
  }
  if (kind !== "rent" && kind !== "deposit") throw err("Payment kind must be rent or deposit.");

  let targetMonth = "DEPOSIT";
  let sats = tenant.rentSats;
  if (kind === "deposit") {
    if (tenant.depositSats <= 0) throw err("This lease has no security deposit due.");
    if (tenant.depositStatus !== "unpaid") throw err(`Your deposit is already ${tenant.depositStatus}.`);
    sats = tenant.depositSats;
  } else {
    targetMonth = clean(month || currentMonth(), 7);
    if (!MONTH_RE.test(targetMonth)) throw err("Month must be YYYY-MM.");
    if (tenant.exitRequest?.status === "approved_rent_free" && tenant.exitRequest.rentFreeMonth === targetMonth) {
      throw err(`${targetMonth} is covered rent-free by your 1-month security deposit.`);
    }
    const existing = await listTenantPayments(tenant.id);
    if (existing.some((p) => p.kind === "rent" && p.month === targetMonth && p.status === "paid")) {
      throw err(`Rent for ${targetMonth} is already paid.`);
    }
    // Reuse an active unexpired pending payment for the same month & rail if requested.
    const samePending = existing.find((p) =>
      p.kind === "rent" && p.month === targetMonth && p.status === "pending"
      && (!rail || p.rail === rail)
      && Date.parse(p.expiresAt) > Date.now() + 60_000,
    );
    if (samePending) return formatPaymentForClient(samePending);
  }

  const opts = await paymentOptionsForAmount(sats);
  const chosen = rail === "lightning" || rail === "onchain" ? rail : opts.recommended;
  if (!chosen) throw err("Bitcoin payment rails are offline right now. Please try again later.", 503);
  if (chosen === "lightning" && !opts.lightning.available) throw err(opts.lightning.reason, 400);
  if (chosen === "onchain" && !opts.onchain.available) throw err(opts.onchain.reason, 400);

  const id = newId(8);
  const now = new Date().toISOString();
  const label = kind === "deposit" ? `Security deposit (${tenant.unit})` : `Rent ${targetMonth} (${tenant.unit})`;

  let pay;
  if (chosen === "lightning") {
    let inv;
    try {
      inv = await adapters.createInvoice({ sats, memo: label, nodeOnly: true, expiry: RENT_LIMITS.invoiceExpirySec });
    } catch {
      throw err("Lightning node is unreachable right now. Try on-chain or try again shortly.", 503);
    }
    const qr = await adapters.qrSvg(`lightning:${inv.bolt11}`.toUpperCase());
    pay = {
      id,
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantEmail: tenant.email,
      unit: tenant.unit,
      kind,
      month: targetMonth,
      sats,
      paidSats: 0,
      rail: "lightning",
      status: "pending",
      createdAt: now,
      expiresAt: inv.expiresAt,
      inv,
      bolt11: inv.bolt11,
      paymentHash: inv.paymentHash,
      qr,
      paidAt: null,
      receipt: null,
      receiptHash: null,
      reference: null,
    };
  } else {
    const alloc = await allocateOnchainAddress();
    const minConfirmations = adapters.confirmationsFor(sats);
    const btcAmount = (sats / 1e8).toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
    const uri = `bitcoin:${alloc.address}?amount=${btcAmount}&label=${encodeURIComponent(`Altradits ${label}`)}`;
    const qr = await adapters.qrSvg(uri);
    pay = {
      id,
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantEmail: tenant.email,
      unit: tenant.unit,
      kind,
      month: targetMonth,
      sats,
      paidSats: 0,
      rail: "onchain",
      status: "pending",
      createdAt: now,
      expiresAt: new Date(Date.now() + RENT_LIMITS.onchainExpiryMs).toISOString(),
      address: alloc.address,
      addressSource: alloc.source,
      baselineSats: alloc.baselineSats,
      minConfirmations,
      bitcoinUri: uri,
      qr,
      txids: [],
      paidAt: null,
      receipt: null,
      receiptHash: null,
      reference: null,
    };
  }

  await setJSON(`rent:pay:${id}`, pay);
  await pushId("rent:payments", id);
  await pushId(`rent:tenant_pays:${tenant.id}`, id);
  return formatPaymentForClient(pay);
}

export function formatPaymentForClient(p) {
  if (!p) return null;
  return {
    id: p.id,
    tenantId: p.tenantId,
    unit: p.unit,
    kind: p.kind,
    month: p.month,
    sats: p.sats,
    paidSats: p.paidSats,
    rail: p.rail,
    status: p.status,
    createdAt: p.createdAt,
    expiresAt: p.expiresAt,
    bolt11: p.bolt11 || null,
    paymentHash: p.paymentHash || null,
    address: p.address || null,
    bitcoinUri: p.bitcoinUri || null,
    minConfirmations: p.minConfirmations || null,
    qr: p.qr || null,
    paidAt: p.paidAt || null,
    receipt: p.receipt ? displayReceipt(p.receipt, p.paidAt) : null,
    receiptUrl: p.receipt && p.receiptHash ? `/receipt?no=${encodeURIComponent(displayReceipt(p.receipt, p.paidAt))}&h=${encodeURIComponent(p.receiptHash)}` : null,
    reference: p.reference || null,
    unconfirmedSats: p.unconfirmedSats || 0,
  };
}

async function sendRentReceipts(pay, tenant, site) {
  const recNo = displayReceipt(pay.receipt, pay.paidAt);
  const forLabel = pay.kind === "deposit" ? `1-month security deposit for ${pay.unit}` : `Monthly rent for ${pay.month} (${pay.unit})`;
  const railLabel = pay.rail === "onchain" ? "Bitcoin (on-chain)" : "Bitcoin Lightning";
  const receiptUrl = `${site}/receipt?no=${encodeURIComponent(recNo)}&h=${encodeURIComponent(pay.receiptHash)}`;

  await adapters.sendEmail({
    to: pay.tenantEmail,
    subject: `Receipt ${recNo}: ${forLabel} (Altradits)`,
    kind: "wallet",
    fromDept: "finance",
    cta: { label: "Download receipt (PDF)", url: receiptUrl },
    text: `Hi ${pay.tenantName},\n\nWe received your ${formatSats(pay.paidSats)} payment over ${railLabel} for ${forLabel}.\n\nReceipt: ${recNo}\nDate: ${String(pay.paidAt).slice(0, 10)}\nUnit: ${pay.unit}\n\nYour full rent statement is always available in your Altradits Rent account at ${site}/rent/.`,
  }).catch((e) => console.error("rent tenant receipt mail", e.message));

  await adapters.sendEmail({
    to: OWNER_EMAIL,
    subject: `Rent paid: ${pay.tenantName} (${pay.unit}) ${formatSats(pay.paidSats)}`,
    kind: "owner",
    fromDept: "finance",
    cta: { label: "View Rent ledger", url: `${site}/admin#rent` },
    text: `Rent payment confirmed on the node.\n\nTenant: ${pay.tenantName} <${pay.tenantEmail}>\nUnit: ${pay.unit}\nFor: ${forLabel}\nAmount: ${formatSats(pay.paidSats)}\nRail: ${railLabel}\nReceipt: ${recNo}\nReference: ${pay.reference}\n\nPull this tenant's full statement anytime in /admin#rent.`,
  }).catch((e) => console.error("rent owner receipt mail", e.message));
}

export async function checkRentPayment(payId, { site = "https://altradits.com" } = {}) {
  const initial = await getRentPayment(payId);
  if (!initial) throw err("Payment not found.", 404);
  if (initial.status === "paid") return formatPaymentForClient(initial);

  let settled = null;
  let unconfirmedSats = 0;

  if (initial.rail === "lightning") {
    try {
      const paid = (await adapters.invoicePaid(initial.inv)) === true;
      if (paid) {
        settled = {
          sats: initial.sats,
          reference: initial.paymentHash,
          receiptHash: initial.paymentHash,
          at: new Date().toISOString(),
          txids: [],
        };
      }
    } catch { /* node temporarily unreachable */ }
  } else if (initial.rail === "onchain") {
    const need = initial.sats;
    const minConfs = initial.minConfirmations || adapters.confirmationsFor(need);
    if (initial.addressSource === "lnd") {
      try {
        const hit = await adapters.nodeSettlement({ address: initial.address, need });
        if (hit && hit.sats >= need) {
          settled = {
            sats: hit.sats,
            reference: hit.reference,
            receiptHash: sha256(`rent:${initial.id}:${hit.reference}`),
            at: hit.at || new Date().toISOString(),
            txids: hit.txids || [],
          };
        }
      } catch { /* fall back to public chain API check */ }
    }
    if (!settled) {
      try {
        const seen = await adapters.addressReceived(initial.address, minConfs);
        const deltaConfirmed = Math.max(0, (Number(seen?.confirmed) || 0) - (Number(initial.baselineSats) || 0));
        unconfirmedSats = Math.max(0, Number(seen?.unconfirmed) || 0);
        if (deltaConfirmed >= need) {
          const ref = `onchain:${initial.address}`;
          settled = {
            sats: deltaConfirmed,
            reference: ref,
            receiptHash: sha256(`rent:${initial.id}:${ref}`),
            at: new Date().toISOString(),
            txids: [],
          };
        }
      } catch { /* explorer unavailable */ }
    }
  }

  if (!settled) {
    if (Date.parse(initial.expiresAt) < Date.now() && unconfirmedSats === 0) {
      const expired = { ...initial, status: "expired" };
      await setJSON(`rent:pay:${initial.id}`, expired);
      return formatPaymentForClient(expired);
    }
    return formatPaymentForClient({ ...initial, unconfirmedSats });
  }

  const release = await acquireLock(`rent:settle:${initial.id}`, 60);
  if (!release) return formatPaymentForClient(await getRentPayment(initial.id));
  try {
    const fresh = await getRentPayment(initial.id);
    if (!fresh) throw err("Payment not found.", 404);
    if (fresh.status === "paid") return formatPaymentForClient(fresh);

    const year = String(settled.at).slice(0, 4);
    const receipt = `ALT-${year}-${String(await increment(`receipt:no:${year}`)).padStart(4, "0")}`;
    const updated = {
      ...fresh,
      status: "paid",
      paidSats: settled.sats,
      paidAt: settled.at,
      reference: settled.reference,
      receipt,
      receiptHash: settled.receiptHash,
      txids: settled.txids || [],
      unconfirmedSats: 0,
    };
    await setJSON(`rent:pay:${fresh.id}`, updated);
    await setJSON(`rent:receipt:${receipt}`, {
      payId: fresh.id,
      receipt,
      receiptHash: settled.receiptHash,
      paidAt: settled.at,
      sats: settled.sats,
      rail: fresh.rail,
      payer: fresh.tenantName,
      forLabel: fresh.kind === "deposit" ? `Security deposit (${fresh.unit})` : `Monthly rent ${fresh.month} (${fresh.unit})`,
    });

    const tenant = await getTenant(fresh.tenantId);
    if (tenant && fresh.kind === "deposit" && tenant.depositStatus === "unpaid") {
      tenant.depositStatus = "held";
      tenant.depositPaidAt = settled.at;
      tenant.depositPaymentId = fresh.id;
      await setJSON(`rent:tenant:${tenant.id}`, tenant);
    }

    await sendRentReceipts(updated, tenant, site);
    return formatPaymentForClient(updated);
  } finally {
    await release();
  }
}

// Background sweep: confirm pending payments settled after the tenant closed the page.
export async function reconcileOpenRentPayments({ site = process.env.SITE_URL || "https://altradits.com" } = {}) {
  const pays = await listAllPayments(200);
  let confirmed = 0;
  for (const p of pays) {
    if (p.status !== "pending") continue;
    try {
      const r = await checkRentPayment(p.id, { site });
      if (r.status === "paid") confirmed++;
    } catch { /* ignore individual failures */ }
  }
  return { confirmed };
}

// Receipt lookup for /api/receipt?no=ALT-YYYY-NNNN&h=<64-hex>
export async function findRentReceipt(no, h) {
  const direct = await getJSON(`rent:receipt:${no}`);
  if (direct && receiptMatches(direct, no) && direct.receiptHash && safeEqual(direct.receiptHash, h)) {
    return {
      no: displayReceipt(direct.receipt, direct.paidAt),
      date: String(direct.paidAt).slice(0, 10),
      for: direct.forLabel,
      sats: direct.sats,
      payer: direct.payer,
      channel: direct.rail === "onchain" ? "onchain" : "lightning",
    };
  }
  // Fallback scan for any legacy receipt number format.
  for (const k of await keysWithPrefix("rent:receipt:")) {
    const r = await getJSON(k);
    if (r && receiptMatches(r, no) && r.receiptHash && safeEqual(r.receiptHash, h)) {
      return {
        no: displayReceipt(r.receipt, r.paidAt),
        date: String(r.paidAt).slice(0, 10),
        for: r.forLabel,
        sats: r.sats,
        payer: r.payer,
        channel: r.rail === "onchain" ? "onchain" : "lightning",
      };
    }
  }
  return null;
}

// ---------------------------------------------- Early termination & deposits
export async function submitExitRequest(tenant, { exitDate, preference, refundDestination = "", reason = "", site = "https://altradits.com", now = Date.now() } = {}) {
  if (!tenant) throw err("Sign in first.", 401);
  if (!["active", "notice_given"].includes(tenant.status)) throw err("Only active leases can request early termination.", 400);
  if (tenant.exitRequest && ["pending", "approved_rent_free", "approved_refund", "refunded"].includes(tenant.exitRequest.status)) {
    throw err("You already have an active exit request.", 400);
  }
  const cleanExit = clean(exitDate, 10);
  if (!parseDateUtc(cleanExit)) throw err("Enter a valid planned exit date (YYYY-MM-DD).");
  const today = todayIso(now);
  const noticeDays = daysBetween(today, cleanExit);
  if (noticeDays === null || noticeDays < RENT_LIMITS.minNoticeDays) {
    throw err(`Exit requests must be submitted at least 1 month (${RENT_LIMITS.minNoticeDays} days) before your exit date.`);
  }
  if (cleanExit > tenant.leaseEnd) {
    throw err(`Exit date cannot be after your contract end date (${tenant.leaseEnd}).`);
  }

  const hasDeposit = tenant.depositSats > 0 && tenant.depositStatus === "held";
  const pref = preference === "refund_deposit" || preference === "rent_free_month"
    ? preference
    : (hasDeposit ? "rent_free_month" : "refund_deposit");

  const dest = clean(refundDestination, 400);
  if (pref === "refund_deposit" && hasDeposit) {
    if (!dest || !REFUND_ADDR_RE.test(dest)) {
      throw err("Provide a valid Bitcoin address (bc1q...), Lightning address (you@wallet.com), or BOLT11 invoice for your deposit refund.");
    }
  }

  const reqObj = {
    id: newId(8),
    requestedAt: new Date(now).toISOString(),
    exitDate: cleanExit,
    noticeDays,
    preference: pref,
    refundDestination: dest,
    reason: oneLine(reason, 300),
    status: "pending",
    decidedAt: null,
    rentFreeMonth: null,
    refundSats: null,
    refundProof: null,
    refundedAt: null,
    landlordNote: "",
  };
  tenant.exitRequest = reqObj;
  await setJSON(`rent:tenant:${tenant.id}`, tenant);

  const prefText = pref === "rent_free_month"
    ? "Stay the final month rent-free (use 1-month deposit)"
    : `Refund deposit in sats (${formatSats(tenant.depositSats)})${dest ? ` to ${dest}` : ""}`;

  await adapters.sendEmail({
    to: OWNER_EMAIL,
    subject: `Early exit request: ${tenant.name} (${tenant.unit}) for ${cleanExit}`,
    kind: "owner",
    fromDept: "admin",
    cta: { label: "Review exit request", url: `${site}/admin#rent` },
    text: `${tenant.name} (${tenant.unit}) requested early termination of their lease.\n\nRequested exit date: ${cleanExit} (${noticeDays} days notice)\nContract end date: ${tenant.leaseEnd}\nDeposit status: ${tenant.depositStatus} (${formatSats(tenant.depositSats)})\nTenant preference: ${prefText}${reqObj.reason ? `\nNote: ${reqObj.reason}` : ""}\n\nDecide in /admin#rent or /rent/ (approve rent-free final month, approve deposit refund, or decline).`,
  }).catch((e) => console.error("rent exit owner mail", e.message));

  return tenant;
}

export async function decideExitRequest(tenantId, { decision, rentFreeMonth, note = "", site = "https://altradits.com" } = {}) {
  const tenant = await getTenant(tenantId);
  if (!tenant) throw err("Tenant not found.", 404);
  const ex = tenant.exitRequest;
  if (!ex || ex.status !== "pending") throw err("No pending exit request for this tenant.", 400);

  const now = new Date().toISOString();
  ex.decidedAt = now;
  ex.landlordNote = oneLine(note, 300);

  if (decision === "rent_free_month") {
    if (tenant.depositSats <= 0 || tenant.depositStatus !== "held") {
      throw err("Cannot apply a rent-free month without a held 1-month security deposit.");
    }
    const target = clean(rentFreeMonth || ex.exitDate.slice(0, 7), 7);
    if (!MONTH_RE.test(target)) throw err("Rent-free month must be YYYY-MM.");
    ex.status = "approved_rent_free";
    ex.rentFreeMonth = target;
    tenant.depositStatus = "applied_last_month";
    tenant.status = "notice_given";
    await setJSON(`rent:tenant:${tenant.id}`, tenant);

    await adapters.sendEmail({
      to: tenant.email,
      subject: `Exit approved: stay ${target} rent-free (${tenant.unit})`,
      kind: "wallet",
      fromDept: "office",
      cta: { label: "View your statement", url: `${site}/rent/` },
      text: `Hi ${tenant.name},\n\nYour early termination request for ${tenant.unit} (exit date ${ex.exitDate}) is approved.\n\nYour held 1-month security deposit (${formatSats(tenant.depositSats)}) has been applied to ${target}, so you stay ${target} rent-free.${ex.landlordNote ? `\n\nNote from Altradits: ${ex.landlordNote}` : ""}\n\nThis update is reflected on your statement in your Rent account.`,
    }).catch((e) => console.error("rent exit rent-free mail", e.message));
  } else if (decision === "refund_deposit") {
    const hasDeposit = tenant.depositSats > 0 && tenant.depositStatus === "held";
    ex.status = hasDeposit ? "approved_refund" : "refunded";
    ex.refundSats = hasDeposit ? tenant.depositSats : 0;
    if (hasDeposit) {
      tenant.depositStatus = "refund_pending";
      tenant.status = "notice_given";
    } else {
      ex.refundedAt = now;
      tenant.status = "notice_given";
    }
    await setJSON(`rent:tenant:${tenant.id}`, tenant);

    await adapters.sendEmail({
      to: tenant.email,
      subject: `Exit approved: deposit refund (${tenant.unit})`,
      kind: "wallet",
      fromDept: "finance",
      cta: { label: "View your statement", url: `${site}/rent/` },
      text: `Hi ${tenant.name},\n\nYour early termination request for ${tenant.unit} (exit date ${ex.exitDate}) is approved.\n\n${hasDeposit ? `Your ${formatSats(tenant.depositSats)} security deposit is approved for refund in sats. Once Altradits sends the payout, we will email your confirmation and record the proof on your statement.` : "No deposit refund is due on this lease."}${ex.landlordNote ? `\n\nNote from Altradits: ${ex.landlordNote}` : ""}`,
    }).catch((e) => console.error("rent exit refund-approved mail", e.message));
  } else if (decision === "decline") {
    ex.status = "declined";
    await setJSON(`rent:tenant:${tenant.id}`, tenant);
    await adapters.sendEmail({
      to: tenant.email,
      subject: `Exit request update (${tenant.unit})`,
      kind: "wallet",
      fromDept: "office",
      text: `Hi ${tenant.name},\n\nYour exit request for ${ex.exitDate} was declined.${ex.landlordNote ? `\n\nNote from Altradits: ${ex.landlordNote}` : ""}\n\nYour lease remains active. You can submit an updated request in your Rent account.`,
    }).catch((e) => console.error("rent exit decline mail", e.message));
  } else {
    throw err("Decision must be rent_free_month, refund_deposit, or decline.");
  }

  return tenant;
}

export async function recordDepositRefund(tenantId, { proof, refundSats, note = "", site = "https://altradits.com" } = {}) {
  const tenant = await getTenant(tenantId);
  if (!tenant) throw err("Tenant not found.", 404);
  const ex = tenant.exitRequest;
  if (!ex || ex.status !== "approved_refund") throw err("No approved deposit refund is pending for this tenant.", 400);
  const cleanProof = oneLine(proof, 160);
  if (!cleanProof) throw err("Enter the Bitcoin transaction ID or Lightning payment reference as refund proof.");
  const amount = refundSats !== undefined && refundSats !== "" ? parseSats(refundSats, { label: "Refund amount" }) : tenant.depositSats;
  const now = new Date().toISOString();

  ex.status = "refunded";
  ex.refundSats = amount;
  ex.refundProof = cleanProof;
  ex.refundedAt = now;
  if (note) ex.landlordNote = oneLine(note, 300);
  tenant.depositStatus = "refunded";
  tenant.status = "ended";
  tenant.endedAt = now;
  await setJSON(`rent:tenant:${tenant.id}`, tenant);

  await adapters.sendEmail({
    to: tenant.email,
    subject: `Security deposit refunded: ${formatSats(amount)} (${tenant.unit})`,
    kind: "wallet",
    fromDept: "finance",
    cta: { label: "View final statement", url: `${site}/rent/` },
    text: `Hi ${tenant.name},\n\nYour security deposit refund of ${formatSats(amount)} for ${tenant.unit} has been sent.\n\nReference / proof: ${cleanProof}\nDate: ${now.slice(0, 10)}\n\nYour final statement is available in your Altradits Rent account.`,
  }).catch((e) => console.error("rent refund done mail", e.message));

  return tenant;
}

// --------------------------------------------------- Statements & CSV export
export async function tenantStatement(tenantId, { now = Date.now() } = {}) {
  const tenant = await getTenant(tenantId);
  if (!tenant) throw err("Tenant not found.", 404);
  const payments = await listTenantPayments(tenant.id);
  const paidPays = payments.filter((p) => p.status === "paid").sort((a, b) => String(a.paidAt).localeCompare(String(b.paidAt)));
  const paidByMonth = new Map();
  for (const p of paidPays) {
    if (p.kind === "rent") paidByMonth.set(p.month, p);
  }

  const startMonth = tenant.leaseStart.slice(0, 7);
  const curMonth = currentMonth(now);
  const stopMonth = tenant.exitRequest?.exitDate && ["approved_rent_free", "approved_refund", "refunded"].includes(tenant.exitRequest.status)
    ? tenant.exitRequest.exitDate.slice(0, 7)
    : tenant.leaseEnd.slice(0, 7);
  const lastShown = stopMonth < curMonth ? stopMonth : curMonth > startMonth ? curMonth : startMonth;
  const months = monthListBetween(startMonth, lastShown);

  const schedule = months.map((m) => {
    const pay = paidByMonth.get(m);
    if (pay) {
      return {
        month: m,
        status: "paid",
        dueSats: tenant.rentSats,
        paidSats: pay.paidSats,
        rail: pay.rail,
        paidAt: pay.paidAt,
        receipt: displayReceipt(pay.receipt, pay.paidAt),
        receiptUrl: `/receipt?no=${encodeURIComponent(displayReceipt(pay.receipt, pay.paidAt))}&h=${encodeURIComponent(pay.receiptHash)}`,
        reference: pay.reference,
      };
    }
    if (tenant.exitRequest?.status === "approved_rent_free" && tenant.exitRequest.rentFreeMonth === m) {
      return {
        month: m,
        status: "rent_free_deposit",
        dueSats: 0,
        paidSats: 0,
        rail: "deposit",
        paidAt: tenant.exitRequest.decidedAt,
        receipt: null,
        receiptUrl: null,
        reference: "1-month deposit applied",
      };
    }
    return {
      month: m,
      status: m <= curMonth ? "due" : "upcoming",
      dueSats: tenant.rentSats,
      paidSats: 0,
      rail: null,
      paidAt: null,
      receipt: null,
      receiptUrl: null,
      reference: null,
    };
  });

  const rentPaidSats = paidPays.filter((p) => p.kind === "rent").reduce((s, p) => s + p.paidSats, 0);
  const depositPaidEntry = paidPays.find((p) => p.kind === "deposit") || null;
  const depositPaidSats = depositPaidEntry ? depositPaidEntry.paidSats : (tenant.depositStatus === "held" || tenant.depositStatus === "applied_last_month" || tenant.depositStatus === "refund_pending" || tenant.depositStatus === "refunded" ? tenant.depositSats : 0);
  const depositRefundedSats = tenant.exitRequest?.status === "refunded" ? (tenant.exitRequest.refundSats || 0) : 0;

  const entries = [];
  if (tenant.depositSats > 0) {
    entries.push({
      date: depositPaidEntry?.paidAt?.slice(0, 10) || tenant.depositPaidAt?.slice(0, 10) || tenant.leaseStart,
      period: "DEPOSIT",
      type: "deposit",
      description: `1-month security deposit (${tenant.unit})`,
      sats: depositPaidSats || tenant.depositSats,
      rail: depositPaidEntry?.rail || (tenant.depositStatus === "unpaid" ? "unpaid" : "recorded"),
      status: tenant.depositStatus,
      receipt: depositPaidEntry ? displayReceipt(depositPaidEntry.receipt, depositPaidEntry.paidAt) : null,
      receiptUrl: depositPaidEntry ? `/receipt?no=${encodeURIComponent(displayReceipt(depositPaidEntry.receipt, depositPaidEntry.paidAt))}&h=${encodeURIComponent(depositPaidEntry.receiptHash)}` : null,
      reference: depositPaidEntry?.reference || null,
    });
  }
  for (const row of schedule) {
    entries.push({
      date: row.paidAt ? String(row.paidAt).slice(0, 10) : `${row.month}-${String(tenant.dueDay).padStart(2, "0")}`,
      period: row.month,
      type: "rent",
      description: row.status === "rent_free_deposit" ? `Final month rent-free (deposit applied, ${tenant.unit})` : `Monthly rent ${row.month} (${tenant.unit})`,
      sats: row.status === "paid" ? row.paidSats : row.dueSats,
      rail: row.rail || "",
      status: row.status,
      receipt: row.receipt,
      receiptUrl: row.receiptUrl,
      reference: row.reference,
    });
  }
  if (tenant.exitRequest?.status === "refunded") {
    entries.push({
      date: String(tenant.exitRequest.refundedAt || "").slice(0, 10),
      period: "REFUND",
      type: "refund",
      description: `Security deposit refund (${tenant.unit})`,
      sats: -Math.abs(depositRefundedSats),
      rail: "bitcoin",
      status: "refunded",
      receipt: null,
      receiptUrl: null,
      reference: tenant.exitRequest.refundProof || "",
    });
  }

  return {
    generatedAt: new Date(now).toISOString(),
    tenant: {
      id: tenant.id,
      name: tenant.name,
      email: tenant.email,
      unit: tenant.unit,
      rentSats: tenant.rentSats,
      dueDay: tenant.dueDay,
      leaseStart: tenant.leaseStart,
      leaseEnd: tenant.leaseEnd,
      depositSats: tenant.depositSats,
      depositStatus: tenant.depositStatus,
      status: tenant.status,
      exitRequest: tenant.exitRequest,
    },
    totals: {
      rentPaidSats,
      depositHeldSats: tenant.depositStatus === "held" || tenant.depositStatus === "refund_pending" ? tenant.depositSats : 0,
      depositRefundedSats,
      totalPaidSats: rentPaidSats + depositPaidSats,
      monthsPaid: schedule.filter((r) => r.status === "paid").length,
      monthsRentFree: schedule.filter((r) => r.status === "rent_free_deposit").length,
      monthsDue: schedule.filter((r) => r.status === "due").length,
      balanceDueSats: schedule.filter((r) => r.status === "due").reduce((s, r) => s + r.dueSats, 0) + (tenant.depositStatus === "unpaid" ? tenant.depositSats : 0),
    },
    schedule,
    entries,
    payments: payments.map(formatPaymentForClient),
  };
}

// Formula-safe CSV cell (matches lib/statement.js & selfcustody).
const csvCell = (v) => {
  const s = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function rentStatementCsv(stmt) {
  const head = ["date", "period", "type", "description", "sats", "rail", "status", "receipt", "reference"];
  const rows = stmt.entries.map((e) => [e.date, e.period, e.type, e.description, e.sats, e.rail, e.status, e.receipt || "", e.reference || ""].map(csvCell).join(","));
  return [head.join(","), ...rows].join("\n");
}

// --------------------------------------------------------- Landlord overview
export async function landlordOverview({ month, now = Date.now() } = {}) {
  const targetMonth = MONTH_RE.test(String(month || "")) ? String(month) : currentMonth(now);
  const tenants = await listTenants();
  const payments = await listAllPayments(500);
  const paidPays = payments.filter((p) => p.status === "paid");

  const paidMonthMap = new Map();
  for (const p of paidPays) {
    if (p.kind === "rent" && p.month === targetMonth) paidMonthMap.set(p.tenantId, p);
  }

  const paid = [];
  const unpaid = [];
  const rentFree = [];
  const pendingSignups = [];
  const exitRequests = [];

  for (const t of tenants) {
    if (t.status === "pending") {
      pendingSignups.push(t);
      continue;
    }
    if (t.exitRequest && ["pending", "approved_refund"].includes(t.exitRequest.status)) {
      exitRequests.push({ tenantId: t.id, name: t.name, email: t.email, unit: t.unit, depositSats: t.depositSats, depositStatus: t.depositStatus, leaseEnd: t.leaseEnd, exitRequest: t.exitRequest });
    }
    if (!["active", "notice_given"].includes(t.status)) continue;

    const pay = paidMonthMap.get(t.id);
    if (pay) {
      paid.push({
        tenantId: t.id,
        name: t.name,
        email: t.email,
        unit: t.unit,
        sats: pay.paidSats,
        rail: pay.rail,
        paidAt: pay.paidAt,
        receipt: displayReceipt(pay.receipt, pay.paidAt),
        receiptUrl: `/receipt?no=${encodeURIComponent(displayReceipt(pay.receipt, pay.paidAt))}&h=${encodeURIComponent(pay.receiptHash)}`,
      });
    } else if (t.exitRequest?.status === "approved_rent_free" && t.exitRequest.rentFreeMonth === targetMonth) {
      rentFree.push({ tenantId: t.id, name: t.name, email: t.email, unit: t.unit, depositSats: t.depositSats, exitDate: t.exitRequest.exitDate });
    } else {
      unpaid.push({ tenantId: t.id, name: t.name, email: t.email, unit: t.unit, rentSats: t.rentSats, dueDay: t.dueDay, depositStatus: t.depositStatus });
    }
  }

  const settings = await getRentSettings();
  const hasLnd = adapters.lightningMode() === "lnd";
  const inbound = hasLnd ? await adapters.inboundSats().catch(() => null) : null;

  return {
    month: targetMonth,
    totals: {
      activeTenants: paid.length + unpaid.length + rentFree.length,
      paidCount: paid.length,
      unpaidCount: unpaid.length,
      rentFreeCount: rentFree.length,
      monthCollectedSats: paid.reduce((s, x) => s + x.sats, 0),
      monthOutstandingSats: unpaid.reduce((s, x) => s + x.rentSats, 0),
      allTimeCollectedSats: paidPays.reduce((s, x) => s + x.paidSats, 0),
      pendingSignups: pendingSignups.length,
      openExits: exitRequests.length,
    },
    node: {
      lndOnline: hasLnd,
      inboundSats: inbound,
      onchainPoolCount: settings.addressPool.length,
      onchainFallbackSet: Boolean(settings.onchainAddress || adapters.validDepositAddress(process.env.RENT_ONCHAIN_ADDRESS)),
    },
    paid,
    unpaid,
    rentFree,
    pendingSignups,
    exitRequests,
    tenants: tenants.map((t) => ({
      id: t.id,
      name: t.name,
      email: t.email,
      unit: t.unit,
      rentSats: t.rentSats,
      dueDay: t.dueDay,
      leaseStart: t.leaseStart,
      leaseEnd: t.leaseEnd,
      depositSats: t.depositSats,
      depositStatus: t.depositStatus,
      status: t.status,
      exitStatus: t.exitRequest?.status || null,
      createdAt: t.createdAt,
    })),
    recentPayments: paidPays.slice(0, 50).map(formatPaymentForClient),
  };
}

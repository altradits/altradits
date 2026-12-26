// Branta receive verification for our own invoices: registers a bolt11
// invoice so paying wallets show our brand and can verify it. Fail-open:
// any failure returns null and the invoice still issues. Secrets stay
// server-side; nothing here logs or throws them.
import {
  BrantaEnvironment, BrantaService, DestinationType, PaymentBuilder,
} from "@branta-ops/branta";

const TIMEOUT_MS = 5000;

let fetchImpl;
export const setBrantaFetch = (f) => { fetchImpl = f || undefined; };

const ttlOf = (seconds) => {
  const n = Math.floor(Number(seconds));
  return Number.isFinite(n) && n >= 60 ? n : 3600;
};

export async function registerTip({ bolt11, description, ttlSeconds }) {
  const apiKey = process.env.BRANTA_API_KEY;
  if (!apiKey || typeof bolt11 !== "string" || !bolt11) return null;
  try {
    const service = new BrantaService({
      environment: BrantaEnvironment.Production,
      apiKey,
      ...(process.env.BRANTA_HMAC_SECRET ? { hmacSecret: process.env.BRANTA_HMAC_SECRET } : {}),
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    const payment = new PaymentBuilder()
      .setDescription(description)
      .addDestination(bolt11, DestinationType.Bolt11)
      .setTtl(ttlOf(ttlSeconds))
      .build();
    const { payment: created, secret, verifyUrl } = await service.addPayment(
      payment, undefined, AbortSignal.timeout(TIMEOUT_MS),
    );
    if (!created?.destinations?.[0]?.value || !secret) return null;
    return { id: created.destinations[0].value, secret, verifyUrl: verifyUrl || null };
  } catch {
    return null;
  }
}

// Nostr Wallet Connect (NIP-47) connection strings, parsed and validated.
// Pure JavaScript with no dependencies, so the Node suite tests the exact
// code the app ships. Only allowlisted relays pass: the page CSP names the
// same hosts, so a pasted string can never aim the app at a strange server.
export const NWC_RELAYS = ["relay.getalby.com", "nos.lol", "relay.primal.net", "relay.snort.social"];
export const NWC_SCHEME = "nostr+walletconnect://";

const HEX64 = /^[0-9a-f]{64}$/;

const fail = (why) => {
  throw new Error(why);
};

// { walletPubkey, relays, secret, lud16 } or a plain-words Error.
export function parseNwcUri(input) {
  const raw = String(input || "").trim();
  if (!raw.toLowerCase().startsWith(NWC_SCHEME)) fail("That is not a wallet connection string. It starts with nostr+walletconnect://.");
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail("That connection string does not parse.");
  }
  const walletPubkey = url.hostname.toLowerCase();
  if (!HEX64.test(walletPubkey)) fail("The wallet identity in that string is not valid.");
  const relays = url.searchParams.getAll("relay").map((r) => String(r).trim()).filter(Boolean);
  if (!relays.length) fail("That string names no relay.");
  for (const r of relays) {
    let host = "";
    try {
      const u = new URL(r);
      if (u.protocol !== "wss:") fail(`Relay must use wss: ${r}`);
      host = u.hostname.toLowerCase();
    } catch (e) {
      if (e && e.message && e.message.startsWith("Relay must use")) throw e;
      fail(`That relay is not a valid address: ${r}`);
    }
    if (!NWC_RELAYS.includes(host)) fail(`Relay ${host} is not on the allowed list (${NWC_RELAYS.join(", ")}).`);
  }
  const secret = (url.searchParams.get("secret") || "").trim().toLowerCase();
  if (!HEX64.test(secret)) fail("The secret in that string is not valid.");
  const lud16 = (url.searchParams.get("lud16") || "").trim() || null;
  if (lud16 && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lud16)) fail("The lightning address in that string is not valid.");
  return { walletPubkey, relays, secret, lud16 };
}

// Short display identity: the lightning address when present, else the wallet key.
export function nwcLabel(parsed) {
  if (parsed && parsed.lud16) return parsed.lud16;
  const k = parsed && parsed.walletPubkey ? parsed.walletPubkey : "";
  return k ? `${k.slice(0, 8)}…${k.slice(-4)}` : "connected wallet";
}

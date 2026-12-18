// BOLT11 amount and hash readers, copied from lib/lightning.js (the Developer
// API service reads invoices without a node connection).
const MAX_MONEY_SATS = 2_100_000_000_000_000; // 21 million BTC: no amount can be larger (2010 overflow lesson)
// Amount in a BOLT11 human-readable part, in millisats (null if amountless).
export function bolt11Msats(pr) {
  const m = /^ln(?:bc|tb|bcrt)(\d+)([munp]?)1/i.exec(pr);
  if (!m) return null;
  const n = BigInt(m[1]);
  const per = { "": 100_000_000_000n, m: 100_000_000n, u: 100_000n, n: 100n, p: 0n };
  const msats = m[2].toLowerCase() === "p" ? n / 10n : n * per[m[2].toLowerCase()];
  // More than every bitcoin that can exist is not an amount (2010 overflow lesson).
  return msats > BigInt(MAX_MONEY_SATS) * 1000n ? null : Number(msats);
}

// The payment hash inside a BOLT11 invoice (tagged field "p"), so a payment
// confirmed by hand still has its real reference. null if it can't be read.
const BECH32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
export const bolt11PaymentHash = (pr) => bolt11Hash32(pr, 1);
// The description hash ("h" field, LUD-06): SHA-256 of the LNURL metadata. null if absent.
export const bolt11DescriptionHash = (pr) => bolt11Hash32(pr, 23);

function bolt11Hash32(pr, want) {
  const s = String(pr || "").toLowerCase(), sep = s.lastIndexOf("1");
  if (!s.startsWith("ln") || sep < 0) return null;
  const words = [...s.slice(sep + 1, -6)].map((c) => BECH32.indexOf(c));
  if (words.some((w) => w < 0)) return null;
  for (let i = 7; i + 3 <= words.length;) { // after the 35-bit timestamp: type (5 bits), length (10 bits), data
    const type = words[i], len = words[i + 1] * 32 + words[i + 2], data = words.slice(i + 3, i + 3 + len);
    if (type === want && len === 52) { // a 32-byte hash: 52 five-bit words
      let acc = 0, bits = 0, hex = "";
      for (const w of data) { acc = (acc << 5) | w; bits += 5; while (bits >= 8) { bits -= 8; hex += ((acc >> bits) & 255).toString(16).padStart(2, "0"); } }
      return hex.slice(0, 64);
    }
    i += 3 + len;
  }
  return null;
}

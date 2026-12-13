// Gift-wrapped direct messages (NIP-17) between art buyers and artists.
// The Bitchat learning: the relay network is the mailbox. Altradits stores
// no message content anywhere: wraps go to relays, and reading decrypts in
// memory per request. The only keys Altradits holds are the sellers'
// messaging keys, provisioned at registration (never money keys).
import { SimplePool, generateSecretKey, getPublicKey, nip17, nip19 } from "nostr-tools";

// The same four relays as NWC (test/art-dm.test.mjs pins the sets equal):
// one relay set for everything that leaves the phone over Nostr.
export const DM_RELAYS = [
  "wss://relay.getalby.com/v1",
  "wss://nos.lol",
  "wss://relay.primal.net",
  "wss://relay.snort.social",
];
export const DM_TEXT_MAX = 500;
const DM_READ_MAX = 2000;
const DM_TIMEOUT_MS = 15000;
const DM_LIMIT = 50;

const bytesToHex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const hexToBytes = (h) => new Uint8Array([...h.matchAll(/../g)].map((m) => parseInt(m[0], 16)));
const HEX64 = /^[0-9a-f]{64}$/;

const fail = (why, status = 502) => {
  const e = new Error(why);
  e.status = status;
  throw e;
};

// { pubkey, privHex, npub }: a fresh messaging identity.
export function provisionDmKeys() {
  const priv = generateSecretKey();
  const pubkey = getPublicKey(priv);
  return { pubkey, privHex: bytesToHex(priv), npub: nip19.npubEncode(pubkey) };
}

export function pubkeyOfNpub(npub) {
  try {
    const d = nip19.decode(String(npub || "").trim());
    if (d.type !== "npub" || !HEX64.test(d.data)) fail("That address is not a valid npub.", 400);
    return d.data;
  } catch (e) {
    if (e && e.status) throw e;
    fail("That address is not a valid npub.", 400);
  }
}

const cleanText = (text) => {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t) fail("Write the message first.", 400);
  if (t.length > DM_TEXT_MAX) fail(`Keep it under ${DM_TEXT_MAX} characters.`, 400);
  return t;
};

let pool = null;
export const setDmPool = (p) => { pool = p; }; // tests
const sharedPool = () => (pool = pool || new SimplePool());

// One gift-wrapped message. Sent to every relay; one acceptance delivers it.
export async function sendDm({ fromPrivHex, toPubHex, text }) {
  const from = String(fromPrivHex || "").toLowerCase();
  const to = String(toPubHex || "").toLowerCase();
  if (!HEX64.test(from)) fail("The sender key is not valid.", 400);
  if (!HEX64.test(to)) fail("The recipient key is not valid.", 400);
  const body = cleanText(text);
  let wrap;
  try {
    wrap = nip17.wrapEvent(hexToBytes(from), { publicKey: to }, body);
  } catch {
    fail("The message would not seal. Try again.");
  }
  const p = sharedPool();
  const results = await Promise.allSettled(DM_RELAYS.map((url) => p.publish([url], wrap)));
  try { p.close(DM_RELAYS); } catch { /* sockets close themselves */ }
  if (!results.some((r) => r.status === "fulfilled")) fail("No relay took the message. Try again.");
  return { sent: true };
}

// Newest first: [{ from, npub, text, at }]. Skips anything that will not open.
export async function readDms({ privHex, limit = DM_LIMIT }) {
  const priv = String(privHex || "").toLowerCase();
  if (!HEX64.test(priv)) fail("The key is not valid.", 400);
  const ours = getPublicKey(hexToBytes(priv));
  const p = sharedPool();
  const seen = new Map();
  await new Promise((resolve) => {
    let sub = null;
    const done = () => {
      try { sub && sub.close("done"); } catch { /* already closed */ }
      try { p.close(DM_RELAYS); } catch { /* sockets close themselves */ }
      resolve();
    };
    const timer = setTimeout(done, DM_TIMEOUT_MS);
    let eosed = 0;
    sub = p.subscribeMany(DM_RELAYS, { kinds: [1059], "#p": [ours], limit: Math.min(Math.max(1, limit), DM_LIMIT) }, {
      onevent: (ev) => {
        if (seen.has(ev.id)) return;
        seen.set(ev.id, null);
        try {
          const rumor = nip17.unwrapEvent(ev, hexToBytes(priv));
          const text = String(rumor.content || "");
          if (rumor.kind !== 14 || !text || text.length > DM_READ_MAX) return;
          seen.set(ev.id, { from: rumor.pubkey, npub: nip19.npubEncode(rumor.pubkey), text, at: rumor.created_at || ev.created_at });
        } catch { /* not ours to open */ }
      },
      oneose: () => {
        eosed += 1;
        if (eosed >= DM_RELAYS.length) { clearTimeout(timer); done(); }
      },
    });
    // A relay that answers nothing still ends the wait: the timer does it.
  });
  return [...seen.values()].filter(Boolean).sort((a, b) => b.at - a.at).slice(0, DM_LIMIT);
}

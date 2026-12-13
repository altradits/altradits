// Nostr Wallet Connect (NIP-47): use your own Lightning wallet from Ye₿ente.
// The connection secret lives on this phone only. It is never sent to
// Altradits: this file makes no fetch calls and knows no server address.
// Requests travel over Nostr relays, encrypted so only your wallet reads them.
import { SimplePool, finalizeEvent, getPublicKey, nip04, nip44 } from 'nostr-tools';
import { parseNwcUri, nwcLabel } from './nwcUri';

export interface NwcConnection {
  walletPubkey: string;
  relays: string[];
  secret: string;
  lud16: string | null;
}

const STORE_KEY = 'yebente_nwc_v1';
const TIMEOUT_MS = 25000;

const hexToBytes = (h: string): Uint8Array => {
  const b = new Uint8Array(h.length / 2);
  for (let i = 0; i < b.length; i += 1) b[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return b;
};

export function loadNwcConnection(): NwcConnection | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as NwcConnection;
    if (!c || !c.walletPubkey || !c.secret || !Array.isArray(c.relays) || !c.relays.length) return null;
    return { walletPubkey: c.walletPubkey, relays: c.relays, secret: c.secret, lud16: c.lud16 || null };
  } catch {
    return null;
  }
}

export function saveNwcConnection(input: string): NwcConnection {
  const c = parseNwcUri(input);
  // The connection secret persists like the app's other revocable credentials.
  // It is permission-scoped and revocable at the wallet app, and scripts stay
  // out through the pinned page CSP. Same-origin encryption would add no real
  // protection: any script that could read this could use the key too.
  // codeql[js/clear-text-storage-of-sensitive-data]: revocable NWC secret, accepted pattern, see above.
  localStorage.setItem(STORE_KEY, JSON.stringify(c));
  return c;
}

export function clearNwcConnection(): void {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    /* the wallet is forgotten either way */
  }
}

export function nwcConnected(): boolean {
  return loadNwcConnection() !== null;
}

export function nwcDisplayLabel(): string {
  return nwcLabel(loadNwcConnection());
}

interface NwcResult {
  result?: Record<string, unknown>;
  error?: { message?: string; code?: string };
}

let pool: SimplePool | null = null;
const sharedPool = (): SimplePool => {
  if (!pool) pool = new SimplePool();
  return pool;
};

function conversationKey(secret: Uint8Array, walletPubkey: string): Uint8Array {
  return nip44.getConversationKey(secret, walletPubkey);
}

function encrypt(secret: Uint8Array, walletPubkey: string, text: string): { v44: string; v04: string } {
  return {
    v44: nip44.v2.encrypt(text, conversationKey(secret, walletPubkey)),
    v04: nip04.encrypt(secret, walletPubkey, text),
  };
}

function decrypt(secret: Uint8Array, walletPubkey: string, payload: string): string | null {
  try {
    return nip44.v2.decrypt(payload, conversationKey(secret, walletPubkey));
  } catch {
    try {
      return nip04.decrypt(secret, walletPubkey, payload);
    } catch {
      return null;
    }
  }
}

// One request to the wallet. Both encryptions go out (new wallets read
// NIP-44, older ones NIP-04); the first readable answer wins.
async function request(c: NwcConnection, method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const secret = hexToBytes(c.secret);
  const ours = getPublicKey(secret);
  const body = JSON.stringify({ method, params });
  const { v44, v04 } = encrypt(secret, c.walletPubkey, body);
  const now = Math.floor(Date.now() / 1000);
  const events = [v44, v04].map((content) =>
    finalizeEvent({ kind: 23194, created_at: now, tags: [['p', c.walletPubkey]], content }, secret),
  );
  const ids = new Set(events.map((e) => e.id));
  const p = sharedPool();
  let published = 0;
  await Promise.all(
    events.map((e) =>
      Promise.allSettled(p.publish(c.relays, e)).then((rs) => {
        if (rs.some((r) => r.status === 'fulfilled')) published += 1;
      }),
    ),
  );
  if (!published) throw new Error('Could not reach the relay. Try again.');
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => {
      try {
        sub.close('done');
      } catch {
        /* already closed */
      }
      try {
        p.close(c.relays);
      } catch {
        /* sockets close themselves */
      }
      fn();
    };
    const timer = window.setTimeout(
      () => done(() => reject(new Error('Your wallet did not answer. Open your wallet app and try again.'))),
      TIMEOUT_MS,
    );
    const sub = p.subscribeMany(c.relays, { kinds: [23195], '#p': [ours] }, {
      onevent: (ev) => {
        if (!ev.tags.some((t) => t[0] === 'e' && ids.has(t[1]))) return;
        {
          const plain = decrypt(secret, c.walletPubkey, ev.content);
          if (plain === null) return;
          let msg: NwcResult;
          try {
            msg = JSON.parse(plain) as NwcResult;
          } catch {
            return;
          }
          window.clearTimeout(timer);
          if (msg.error) {
            const why = typeof msg.error.message === 'string' && msg.error.message ? msg.error.message : 'Your wallet refused.';
            done(() => reject(new Error(why.length > 140 ? 'Your wallet refused.' : why)));
          } else {
            done(() => resolve(msg.result || {}));
          }
        }
      },
    });
  });
}

export async function queryNwcBalance(): Promise<{ available: boolean; sats?: number; error?: string }> {
  const c = loadNwcConnection();
  if (!c) return { available: false };
  try {
    const r = await request(c, 'get_balance', {});
    const msats = Number(r.balance ?? 0);
    if (!Number.isFinite(msats)) return { available: false, error: 'Your wallet sent a balance this app cannot read.' };
    return { available: true, sats: Math.max(0, Math.floor(msats / 1000)) };
  } catch (err: unknown) {
    return { available: false, error: err instanceof Error ? err.message : 'Could not read your wallet balance.' };
  }
}

export async function payInvoiceWithNwc(invoice: string): Promise<{ paid: boolean; preimage?: string; error?: string }> {
  const c = loadNwcConnection();
  if (!c) return { paid: false, error: 'No wallet is connected.' };
  try {
    const r = await request(c, 'pay_invoice', { invoice });
    return { paid: true, preimage: typeof r.preimage === 'string' ? r.preimage : undefined };
  } catch (err: unknown) {
    return { paid: false, error: err instanceof Error ? err.message : 'The payment failed.' };
  }
}

export async function makeNwcInvoice(
  amountSats: number,
  description: string,
): Promise<{ invoice?: string; error?: string }> {
  const c = loadNwcConnection();
  if (!c) return { error: 'No wallet is connected.' };
  try {
    const r = await request(c, 'make_invoice', { amount: Math.round(amountSats * 1000), description });
    if (typeof r.invoice !== 'string' || !r.invoice) return { error: 'Your wallet sent an invoice this app cannot read.' };
    return { invoice: r.invoice };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Your wallet did not make the invoice.' };
  }
}

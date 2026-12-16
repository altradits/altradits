import { Transaction } from '../types';

import { devicePublicKey, signWithDevice, forgetDeviceKey } from './deviceKey';
import { httpTrouble, serverError } from './errorText';

// The Ye₿ente wallet kept by Altradits (custodial, on the Altradits node). The
// balance and history live on the server. This phone keeps:
//  - its device key (deviceKey.ts) and the id the server knows it by (localStorage):
//    the phone stays trusted after closing or locking the app;
//  - a short session (sessionStorage: 15 minutes of use, gone when the tab closes).
// Opening the app again ("unlocking") takes the PIN or fingerprint, signed by the
// device key. Nothing here ever deletes access because of an error: a refused
// session only locks the app.
const SESSION_KEY = 'yw_session';
const DEVICE_ID_KEY = 'yw_device';
const LEGACY_TOKEN_KEY = 'altradits_yw_token'; // apps from before device keys

const read = (store: Storage, k: string) => { try { return store.getItem(k); } catch { return null; } };
const write = (store: Storage, k: string, v: string | null) => { try { if (v) store.setItem(k, v); else store.removeItem(k); } catch { /* private mode */ } };
const session = () => read(sessionStorage, SESSION_KEY);
export const deviceId = () => read(localStorage, DEVICE_ID_KEY);
const legacyToken = () => read(localStorage, LEGACY_TOKEN_KEY);

// open: a session; locked: this phone is trusted (or has an old token) but needs the PIN; none: no wallet here.
export type Access = 'open' | 'locked' | 'none';
export const access = (): Access => (session() ? 'open' : deviceId() || legacyToken() ? 'locked' : 'none');
export const hasServerWallet = () => access() === 'open';
export const needsMove = () => !deviceId() && Boolean(legacyToken()); // an old token: one PIN moves it to a device key
// The bearer for requests: the session, else (only while moving) the old token.
export const getWalletToken = (): string | null => session() || legacyToken();

function opened(r: { session?: string; deviceId?: string; token?: string }) {
  if (r.session && r.deviceId) {
    write(sessionStorage, SESSION_KEY, r.session);
    write(localStorage, DEVICE_ID_KEY, r.deviceId);
    write(localStorage, LEGACY_TOKEN_KEY, null);
  } else if (r.token) write(localStorage, LEGACY_TOKEN_KEY, r.token);
  window.dispatchEvent(new Event('yebente:access'));
}
// Locked: the session goes, the phone stays trusted.
export function lockLocally() {
  write(sessionStorage, SESSION_KEY, null);
  window.dispatchEvent(new Event('yebente:access'));
}
// "Remove this phone": everything this phone kept about the wallet.
export async function forgetServerWallet() {
  write(sessionStorage, SESSION_KEY, null);
  write(localStorage, DEVICE_ID_KEY, null);
  write(localStorage, LEGACY_TOKEN_KEY, null);
  try { localStorage.removeItem('altradits_yw_passkey'); } catch { /* private mode */ }
  await forgetDeviceKey();
  window.dispatchEvent(new Event('yebente:access'));
}

export interface ServerWallet {
  id: string;
  handle: string;
  address: string;
  balance: number;
  createdAt: string;
  limits: { maxBalance: number; maxPayment: number; dailySend: number };
  email?: string | null;
  emailPending?: string | null;
  holdUntil?: string | null;
  hold?: HoldInfo | null;
  frozen?: boolean;
  pendingRecovery?: PendingRecovery | null;
  emailChange?: { newEmail: string; effectiveAt: string } | null;
  passkeys?: number;
}

export interface ServerEntry {
  id: string;
  kind: string;
  sats: number;
  fee?: number;
  counterparty?: string;
  description?: string; // a Lightning invoice's own description, when it had one
  status: 'completed' | 'pending' | 'failed';
  ref: string;
  note?: string;
  receiptUrl?: string;
  kes?: number; // direct M-Pesa payouts (send_mobile): the shillings sent
  receipt?: string; // and Safaricom's M-Pesa code once paid
  at: string;
}

export async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getWalletToken();
  let res: Response;
  try {
    res = await fetch(`/api/yebente/wallet/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error(httpTrouble(0, method === 'POST')) as Error & { status?: number }; // offline, DNS, a dropped connection
    err.status = 0;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && session()) lockLocally(); // the session ended: lock, never forget the wallet
  if (!res.ok || !data.success) {
    const err = new Error(serverError(res.status, data, method === 'POST')) as Error & { typoHint?: string; status?: number };
    if (typeof data.typoHint === 'string') err.typoHint = data.typoHint; // a misspelt domain: offer "use anyway"
    err.status = res.status;
    throw err;
  }
  return data as T;
}
// One Lightning payment out: paid, failed (and refunded) or still on its way.
// While it waits the server asks the node directly, so the answer comes as
// soon as the node has one.
export interface PaymentResult { status: 'completed' | 'failed' | 'pending'; sats: number; fee: number; error: string | null }
export const paymentResult = (hash: string) => api<PaymentResult & { success: true }>('GET', `payment/${hash}`);

// Which settled payments the person has already been told about (this phone).
const TOLD = 'yb.paymentsTold';
export function wasTold(hash: string): boolean { try { return (JSON.parse(localStorage.getItem(TOLD) || '[]') as string[]).includes(hash); } catch { return false; } }
export function markTold(hash: string): void {
  try { const l = (JSON.parse(localStorage.getItem(TOLD) || '[]') as string[]).filter((h) => h !== hash); l.push(hash); localStorage.setItem(TOLD, JSON.stringify(l.slice(-100))); } catch { /* private mode */ }
}

// The server's spelling suggestion on a refused email, if it gave one.
export const typoHintOf = (err: unknown): string | null =>
  err instanceof Error ? (err as Error & { typoHint?: string }).typoHint || null : null;

export async function createServerWallet(pin: string, handle: string, email = '') {
  const r = await api<{ wallet: ServerWallet; session?: string; deviceId?: string; token?: string; recovery: string }>('POST', 'create', { pin, handle, email: email || undefined, device: await devicePublicKey() });
  opened(r);
  return r;
}

// Lost phone, no email: the recovery words and a NEW PIN (a reset: 24-hour hold, other phones signed out).
export async function restoreServerWallet(recovery: string, pin: string) {
  const r = await api<{ wallet: ServerWallet; session?: string; deviceId?: string; token?: string }>('POST', 'restore', { recovery, pin, device: await devicePublicKey() });
  opened(r);
  return r;
}

// Back into a wallet on a phone it already trusts: PIN (or fingerprint) + the device key's signature.
export async function unlockServerWallet(secret: { pin: string } | { passkey: (challenge: string, rpId: string, credentials: string[]) => Promise<unknown> }) {
  const id = deviceId();
  if (!id) throw new Error('Log in on this phone first.');
  const o = await api<{ challenge: string; rpId: string; credentials: string[] }>('POST', 'unlock/options', { deviceId: id });
  const signature = await signWithDevice(`yebente-unlock:${id}:${o.challenge}`);
  const body = 'pin' in secret ? { pin: secret.pin } : { passkey: await secret.passkey(o.challenge, o.rpId, o.credentials) };
  const r = await api<{ wallet: ServerWallet; session: string }>('POST', 'unlock', { deviceId: id, signature, ...body });
  opened({ session: r.session, deviceId: id });
  return r;
}
// An app from before device keys: the PIN moves this phone to a device key.
export async function moveToDeviceKey(pin: string) {
  const r = await api<{ wallet: ServerWallet; session: string; deviceId: string }>('POST', 'device/register', { pin, device: await devicePublicKey() });
  opened(r);
  return r;
}

// A new phone: a one-time code by email first, then the PIN you already have (nothing is reset).
export const startLogin = (email: string, confirmTypo = false) =>
  api<{ message: string }>('POST', 'login/start', confirmTypo ? { email, confirmTypo: true } : { email });
// A new PIN on this trusted phone: needs the current one, never a recent one.
export const changeServerPin = (pin: string, newPin: string) =>
  api<{ changed: boolean }>('POST', 'pin/change', { pin, newPin });
export async function finishLogin(email: string, code: string, pin: string) {
  const r = await api<{ wallet: ServerWallet; session: string; deviceId: string }>('POST', 'login/finish', { email, code, pin, device: await devicePublicKey() });
  opened(r);
  return r;
}

export async function lockServerWallet() {
  try { await api('POST', 'lock', {}); } catch { /* locked locally either way */ }
  lockLocally();
}

export interface PendingRecovery { requestedAt: string; expiresAt: string }
export interface HoldInfo { until: string; total: number; left: number }
export interface SecurityInfo { devices: { id: string; at: string; lastSeen: string; current: boolean }[]; olderDevices: number; log: { at: string; kind: string; text: string }[]; pendingRecovery: PendingRecovery | null; hold?: HoldInfo | null }
export const fetchSecurity = () => api<SecurityInfo & { success: boolean }>('GET', 'security');
export const cancelEmailRecovery = (pin: string) => api<{ cancelled: boolean }>('POST', 'recovery/cancel', { pin });
export async function removeDevice(id: string, pin: string) {
  await api('POST', 'device/remove', { deviceId: id, pin });
  if (id === deviceId()) await forgetServerWallet();
}

export const fetchServerWallet = async () => {
  return (await api<{ wallet: ServerWallet }>('GET', 'me')).wallet;
};

export async function fetchServerHistory(): Promise<Transaction[]> {
  const { entries } = await api<{ entries: ServerEntry[] }>('GET', 'history');
  return entries.map(entryToTransaction);
}

// Approved with the PIN, or with the phone's fingerprint / face (a signed passkey approval).
// Direct M-Pesa (Ye₿ente pays the phone itself, #510): the sats are taken now,
// refunded if Safaricom refuses.
export interface DirectMobile { id: string; status: 'pending' | 'completed' | 'failed'; kes: number; sats: number; receipt: string | null; error: string | null; wallet: ServerWallet }
export const sendMobileDirect = (phone: string, kes: number, pin: string, passkey?: unknown) =>
  api<DirectMobile>('POST', 'mobile', passkey ? { phone, kes, passkey } : { phone, kes, pin });
export const directMobileStatus = (id: string) => api<DirectMobile>('GET', `mobile/${encodeURIComponent(id)}`);

export const sendFromServerWallet = (to: string, sats: number, pin: string, passkey?: unknown, maxSats?: number) =>
  api<{ wallet: ServerWallet; ref: string; status?: 'completed' | 'pending' }>(
    'POST', 'send',
    { to, sats, ...(passkey ? { passkey } : { pin }), ...(maxSats ? { maxSats } : {}) }
  );

// A ledger entry in the shape the history list already shows.
function entryToTransaction(e: ServerEntry): Transaction {
  const incoming = e.sats > 0;
  if (e.kind === 'send_mobile') {
    // Paid by Ye₿ente straight to M-Pesa: shillings out, with Safaricom's code once confirmed.
    return {
      id: e.id, type: 'send_mpesa', title: 'Send M-Pesa', timestamp: Date.parse(e.at), status: e.status,
      fromCurrency: 'SATS', fromAmount: Math.abs(e.sats), toCurrency: 'KES', toAmount: e.kes || 0,
      fee: 0, feeCurrency: 'SATS', realFeeSats: 0, recipient: e.counterparty,
      referenceNumber: e.receipt || e.ref, walletType: 'custodial', note: e.note,
    };
  }
  return {
    id: e.id,
    type: incoming ? 'receive_btc' : 'send_btc',
    title: incoming ? 'Receive Lightning Sats' : 'Send Lightning Sats',
    timestamp: Date.parse(e.at),
    status: e.status,
    fromCurrency: 'SATS',
    fromAmount: Math.abs(e.sats),
    toCurrency: 'SATS',
    toAmount: Math.abs(e.sats),
    fee: e.fee || 0,
    feeCurrency: 'SATS',
    realFeeSats: e.fee || 0,
    // "Lightning invoice" alone says little: the invoice's description says what it was for.
    recipient: e.counterparty === 'Lightning invoice' && e.description ? `${e.description} (Lightning invoice)` : e.counterparty,
    referenceNumber: e.ref,
    walletType: 'custodial',
    note: e.note,
    receiptUrl: e.receiptUrl,
  };
}

// ---- recovery by email
export const setRecoveryEmail = (email: string, pin: string, confirmTypo = false) =>
  api<{ emailPending: string }>('POST', 'email', confirmTypo ? { email, pin, confirmTypo: true } : { email, pin });

export const cancelPendingEmailChange = (pin: string) =>
  api<{ cancelled: boolean }>('POST', 'email/cancel', { pin });

export const requestEmailRecovery = (email: string, confirmTypo = false) =>
  api<{ message: string }>('POST', 'recover-email', confirmTypo ? { email, confirmTypo: true } : { email });

export async function finishEmailRecovery(token: string, pin: string) {
  const r = await api<{ wallet: ServerWallet; session?: string; deviceId?: string; token?: string }>('POST', 'recover-email/finish', { token, pin, device: await devicePublicKey() });
  opened(r);
  return r;
}
export async function fileAssistedCase(details: { handle: string; contactKind: string; contact: string; phones: string; lastTx: string; balanceGuess: string }) {
  return api<{ success: boolean; message: string }>('POST', 'recovery-case', details);
}
export async function finishAssistedRecovery(code: string, pin: string) {
  const r = await api<{ wallet: ServerWallet; session?: string; deviceId?: string; token?: string }>('POST', 'recovery-case/finish', { code, pin, device: await devicePublicKey() });
  opened(r);
  return r;
}

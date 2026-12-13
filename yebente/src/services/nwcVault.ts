// The NWC vault: the connection secret, sealed at rest.
//
// The secret is a bearer credential: anyone holding it can pay from the
// wallet, from anywhere. So it never sits in clear text on the disk. It is
// sealed with AES-GCM under a key the browser keeps non-extractable in
// IndexedDB (the same device-key pattern as deviceKey.ts): a thief with a
// copy of the storage files gets a blob they cannot open. Only code running
// in this origin can ask the browser to unseal it, and scripts stay out
// through the pinned page CSP.
const DB = 'yebente';
const STORE = 'keys';
const ID = 'nwc';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

const b64 = (bytes: Uint8Array<ArrayBuffer>): string => {
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s);
};

const unb64 = (s: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) b[i] = bin.charCodeAt(i);
  return b;
};

async function vaultKey(): Promise<CryptoKey> {
  try {
    const have = await tx<CryptoKey | undefined>('readonly', (s) => s.get(ID));
    if (have) return have;
  } catch {
    /* fall through and make one */
  }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await tx('readwrite', (s) => s.put(key, ID));
  return key;
}

export interface EncryptedSecret {
  iv: string;
  data: string;
}

export async function encryptSecret(secretHex: string): Promise<EncryptedSecret> {
  const key = await vaultKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, hexToBytes(secretHex));
  return { iv: b64(iv), data: b64(new Uint8Array(data)) };
}

export async function decryptSecret(sealed: EncryptedSecret): Promise<string> {
  const key = await vaultKey();
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv) }, key, unb64(sealed.data));
  return bytesToHex(new Uint8Array(data));
}

const hexToBytes = (h: string): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return bytes;
};

const bytesToHex = (bytes: Uint8Array<ArrayBuffer>): string => {
  let h = '';
  bytes.forEach((b) => { h += b.toString(16).padStart(2, '0'); });
  return h;
};

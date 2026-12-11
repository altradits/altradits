import { readableError } from './errorText';
// Manual rails: pay-by-hand instructions for the Help card when no automated
// rail can settle. Served by GET /api/yebente/manual-rails, cached on the phone
// for offline use, with a bundled fallback for first-run offline. The server
// wins whenever it answers; the fallback only needs to be safe, never fresh.

export interface ManualRail {
  id: string;
  country: string;
  network: string;
  currency: string;
  dial: string;
  digits: number;
  starts: string[];
  pattern: string;
  example: string;
  ussd: string | null;
  payer: string[];
  payee: string[];
}

const KEY = 'altradits_manual_rails_v1';

// Bundled fallback: the same content as data/manual-rails.js at ship time.
// Update both together; the server copy wins whenever reachable.
const FALLBACK: ManualRail[] = [
  {
    id: 'telebirr-manual', country: 'Ethiopia', network: 'Telebirr', currency: 'ETB',
    dial: '251', digits: 9, starts: ['9', '7'], pattern: '^\\+251[79][0-9]{8}$',
    example: '+251912345678', ussd: null,
    payer: ['Send the exact amount to the shown Telebirr number.', 'Use the Telebirr app or dial *127#.'],
    payee: ['Keep the Telebirr message. It is the receipt if the payment is disputed.'],
  },
  {
    id: 'tz-mpesa-manual', country: 'Tanzania', network: 'M-Pesa', currency: 'TZS',
    dial: '255', digits: 9, starts: ['6', '7'], pattern: '^\\+255[67][0-9]{8}$',
    example: '+255755123456', ussd: null,
    payer: ['Send the exact amount to the shown M-Pesa number.'],
    payee: ['Keep the M-Pesa message with its code.'],
  },
  {
    id: 'tz-airtel-manual', country: 'Tanzania', network: 'Airtel Money', currency: 'TZS',
    dial: '255', digits: 9, starts: ['6', '7'], pattern: '^\\+255[67][0-9]{8}$',
    example: '+255786123456', ussd: null,
    payer: ['Send the exact amount to the shown Airtel Money number.'],
    payee: ['Keep the Airtel Money message with its code.'],
  },
  {
    id: 'tz-mixx-manual', country: 'Tanzania', network: 'Mixx by Yas', currency: 'TZS',
    dial: '255', digits: 9, starts: ['6', '7'], pattern: '^\\+255[67][0-9]{8}$',
    example: '+255717123456', ussd: null,
    payer: ['Send the exact amount to the shown Mixx number. Mixx was Tigo Pesa.'],
    payee: ['Keep the Mixx message with its code.'],
  },
  {
    id: 'machankura-ke', country: 'Kenya', network: 'Machankura', currency: 'BTC',
    dial: '254', digits: 0, starts: [], pattern: '', example: '*483*8333#', ussd: '*483*8333#',
    payer: ['Dial *483*8333# on any phone, with or without data.', 'Needs a Machankura account. Small amounts only.'],
    payee: ['Confirm the sats arrived before handing over goods.'],
  },
  {
    id: 'machankura-mw', country: 'Malawi', network: 'Machankura', currency: 'BTC',
    dial: '265', digits: 0, starts: [], pattern: '', example: '*384*8333#', ussd: '*384*8333#',
    payer: ['Dial *384*8333# on any phone, with or without data.', 'Needs a Machankura account. Small amounts only.'],
    payee: ['Confirm the sats arrived before handing over goods.'],
  },
  {
    id: 'machankura-gh', country: 'Ghana', network: 'Machankura', currency: 'BTC',
    dial: '233', digits: 0, starts: [], pattern: '', example: '*920*8333#', ussd: '*920*8333#',
    payer: ['Dial *920*8333# on any phone, with or without data.', 'Needs a Machankura account. Small amounts only.'],
    payee: ['Confirm the sats arrived before handing over goods.'],
  },
  {
    id: 'machankura-ng', country: 'Nigeria', network: 'Machankura', currency: 'BTC',
    dial: '234', digits: 0, starts: [], pattern: '', example: '*347*8333#', ussd: '*347*8333#',
    payer: ['Dial *347*8333# on any phone, with or without data.', 'Needs a Machankura account. Small amounts only.'],
    payee: ['Confirm the sats arrived before handing over goods.'],
  },
  {
    id: 'machankura-na', country: 'Namibia', network: 'Machankura', currency: 'BTC',
    dial: '264', digits: 0, starts: [], pattern: '', example: '*142*8333#', ussd: '*142*8333#',
    payer: ['Dial *142*8333# on any phone, with or without data.', 'Needs a Machankura account. Small amounts only.'],
    payee: ['Confirm the sats arrived before handing over goods.'],
  },
];

const valid = (d: unknown): d is ManualRail[] =>
  Array.isArray(d) && d.length > 0 && d.every((m) => m && typeof m.id === 'string' && Array.isArray(m.payer));

export async function fetchManualRails(): Promise<{ rails: ManualRail[]; error?: string }> {
  try {
    const res = await fetch('/api/yebente/manual-rails', { signal: AbortSignal.timeout(8000) });
    const data = await res.json().catch(() => ({}));
    if (res.ok && valid(data.rails)) {
      try { localStorage.setItem(KEY, JSON.stringify(data.rails)); } catch { /* private mode */ }
      return { rails: data.rails };
    }
  } catch (err: unknown) {
    try {
      const cached = localStorage.getItem(KEY);
      if (cached) {
        const parsed: unknown = JSON.parse(cached);
        if (valid(parsed)) return { rails: parsed };
      }
    } catch { /* fall through to the fallback */ }
    return { rails: FALLBACK, error: readableError(err, 'Offline. Showing saved help.', true) };
  }
  try {
    const cached = localStorage.getItem(KEY);
    if (cached) {
      const parsed: unknown = JSON.parse(cached);
      if (valid(parsed)) return { rails: parsed };
    }
  } catch { /* fall through to the fallback */ }
  return { rails: FALLBACK };
}

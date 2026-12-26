// Ye₿ente wallets: custodial Lightning wallets kept by Altradits on its own node.
// Balances live here, in a ledger, never in the browser. Every change to a
// balance runs under one ledger lock, so two requests can never spend the same
// sats, and every change writes a history entry.
//
//   yw:<id>        wallet { id, handle, pin: {salt, hash}, tokens: [sha256], recovery: sha256,
//                           balance, createdAt, failedPins, lockedUntil, frozen: {at} }
//   yw:h:<handle>  wallet id
//   yw:r:<sha256>  wallet id (recovery phrase)
//   yw:t:<sha256>  wallet id (device token)
//   ywft:<sha256>  { walletId, fh, expiresAt, used } (one-tap freeze link)
//   ywrp:<walletId>  live email-recovery token hashes [{h, requestedAt, expiresAt}] (cancel kills all)
//   ywex:<sha256>  { walletId, fh, newEmail, expiresAt } (cancel a pending email change from the old address)
//   ywtx:<id>      list of entry ids (newest first);  ywe:<entryId>  entry
//
// Switched on with YEBENTE_WALLETS=on (off: no wallet can be created).
// Limits (environment, in sats): YEBENTE_MAX_BALANCE_SATS (default 200,000),
// YEBENTE_MAX_PAYMENT_SATS (100,000) and YEBENTE_DAILY_SEND_SATS (200,000).
import crypto from "node:crypto";
import { getJSON, setJSON, pushId, listIds, getMany, acquireLock, deleteKeys, hit } from "./store.js";
import { publicFetch } from "./netsafe.js";
import { deadmanActive } from "./deadman.js";
import { escapeRegExp, emailTypo, typoMessage } from "./http.js";
import { lnurlToUrl } from "./lnurl.js";

const num = (k, d) => { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : d; };
export const limits = () => ({
  maxBalance: num("YEBENTE_MAX_BALANCE_SATS", 200_000),
  maxPayment: num("YEBENTE_MAX_PAYMENT_SATS", 100_000),
  dailySend: num("YEBENTE_DAILY_SEND_SATS", 200_000),
});
// A switch is on for on / true / yes / 1, in any case, ignoring spaces and quotes.
export const switchOn = (name) => ["on", "true", "yes", "1"].includes(String(process.env[name] || "").trim().replace(/^["']|["']$/g, "").toLowerCase());
export const walletsOn = () => switchOn("YEBENTE_WALLETS");
export const DOMAIN = () => (process.env.SITE_URL || "https://altradits.com").replace(/^https?:\/\//, "").replace(/\/.*$/, "");

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
// No amount can exceed every bitcoin that will ever exist (the 2010 value-overflow bug created 184 billion BTC by skipping this check).
const MAX_MONEY = 2_100_000_000_000_000;
const now = () => new Date().toISOString();
const newId = () => crypto.randomBytes(9).toString("base64url");
export const HANDLE_RE = /^[a-z0-9](?:[a-z0-9._-]{1,18}[a-z0-9])$/;
// k-<id> names a kTown shop (its LNURL-pay front, server.mjs), never a wallet.
const KTOWN = /^k-/i;
const RESERVED = new Set(["admin", "blink", "altradits", "stan", "stanley", "support", "hello", "finance", "pay", "wallet", "yebente", "root", "help", "info", "orders", "care"]);

// Words for recovery phrases: 12 of 256 words = 96 bits.
const WORDS = "acacia amber anchor apple arrow autumn bamboo banana basil beacon berry birch bison blossom breeze bronze buffalo cactus camel candle canyon cedar cherry cinnamon citrus clover cobalt comet copper coral cotton crane crystal cypress daisy delta desert dolphin dove dune eagle ebony echo ember emerald falcon fern fig flame flint forest fossil fox galaxy garden garnet gazelle ginger glacier granite grape harbor hawk hazel heron hibiscus honey horizon ibis indigo iris island ivory jade jasmine jungle juniper kestrel kiwi koala lagoon lantern lark laurel lava lemon leopard lilac lily lime linen lion lotus lunar lynx magnet mango maple marble marlin meadow melon mesa meteor mint mirror monsoon moss mountain nectar nebula nile nutmeg oak oasis ocean olive onyx orbit orchid otter owl palm panda papaya parrot pearl pebble pepper petal pine planet plum pollen pony poppy prairie quartz quill rain raven reef ridge river robin ruby saffron sage salmon sand sapphire savanna sequoia shadow shell sienna silver sky slate sparrow spice spring spruce star stone storm summit sun swan tamarind tangerine teak thunder tide tiger timber topaz tulip tundra turtle twig umber valley velvet violet volcano walnut wave whale willow wind wolf wren yarrow zebra zenith acorn aloe apricot aspen aurora badger bay bear bee bell bluebell boulder brook butter canary cardamom cashew cave clay cloud cocoa coconut condor cove crow dahlia dawn deer dew elm feather finch fjord frost gecko geyser glade gorge gull heath hill holly hornet hyena iguana jaguar kelp kite lake leaf lichen mallow marsh moon moth newt nimbus oriole osprey pansy peach pond puma quail reed rose rye seal shore sloth snow sorrel swift tern thistle".split(" ").slice(0, 256);
const recoveryPhrase = () => Array.from(crypto.randomBytes(12), (b) => WORDS[b]).join(" ");
const normPhrase = (s) => String(s || "").toLowerCase().trim().split(/\s+/).join(" ");

// ---- recovery words typed back the way people really type them
// The card prints the 12 words in two numbered columns (1-6 left, 7-12 right),
// the share sheet sends the address with them, and phones add capitals,
// commas, numbers and autocorrect. Only words from the list count: numbers,
// punctuation, addresses and the brand name are ignored, and a word one letter
// off is fixed when exactly one list word fits. Then the true order is tried,
// plus the two ways a two-column card gets misread. Any other order or any
// other word still fails: 12 words from 256 stay 96 bits.
const WORD_SET = new Set(WORDS);
function oneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
function listWord(t) {
  if (WORD_SET.has(t)) return t;
  if (t.length < 4) return null;
  const near = WORDS.filter((w) => oneEditApart(t, w));
  return near.length === 1 ? near[0] : null;
}
export function recoveryCandidates(raw) {
  const text = String(raw || "").replace(/\S+@\S+/g, " ").replace(/ye₿ente|yebente/gi, " ");
  const tokens = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const words = [], unknown = [];
  for (const t of tokens) { const w = listWord(t); if (w) words.push(w); else unknown.push(t); }
  if (words.length !== 12) return { candidates: [], words: words.length, unknown };
  const even = words.filter((_, i) => i % 2 === 0), odd = words.filter((_, i) => i % 2 === 1);
  const zipped = [];
  for (let k = 0; k < 6; k++) zipped.push(words[k], words[k + 6]);
  // as typed; columns typed row by row (1,7,2,8...); rows typed column by column (1,3,5...,2,4,6...)
  return { candidates: [...new Set([words.join(" "), [...even, ...odd].join(" "), zipped.join(" ")])], words: 12, unknown };
}

function pinHash(pin, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(String(pin), salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex") };
}
const pinOk = (w, pin) => {
  if (!/^\d{6}$/.test(String(pin || ""))) return false;
  const { hash } = pinHash(pin, w.pin.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(w.pin.hash, "hex"));
};
// A history entry verifies like the current PIN but never throws: a corrupt
// entry simply doesn't match, so it can neither lock nor crash.
const historyMatches = (entry, pin) => {
  try {
    if (!/^\d{6}$/.test(String(pin || ""))) return false;
    const { hash } = pinHash(pin, entry.salt);
    return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(entry.hash, "hex"));
  } catch { return false; }
};
// A new PIN must differ from the current one and from the last 3 (their
// salted hashes only; plain PINs are never kept).
const pinUnused = (w, pin) => {
  if (pinOk(w, pin) || (w.pinHistory || []).some((e) => historyMatches(e, pin)))
    throw err("Choose a PIN you haven't used before.");
};

// One ledger lock for every balance change (low volume: simple and safe).
async function withLedger(fn) {
  let release = null;
  for (let i = 0; i < 100 && !release; i++) {
    release = await acquireLock("yw:ledger", 30);
    if (!release) await new Promise((r) => setTimeout(r, 50));
  }
  if (!release) throw Object.assign(new Error("The wallet is busy. Please try again."), { status: 503 });
  try { return await fn(); } finally { await release(); }
}

const err = (message, status = 400) => Object.assign(new Error(message), { status });
export const publicWallet = (w) => ({ id: w.id, handle: w.handle, address: `${w.handle}@${DOMAIN()}`, balance: w.balance, createdAt: w.createdAt, limits: limits(),
  email: w.email || null, emailPending: w.emailPending || null, emailChange: changeShown(w), holdUntil: w.holdUntil && Date.parse(w.holdUntil) > Date.now() ? w.holdUntil : null,
  frozen: Boolean(w.frozen), pendingRecovery: pendingShown(w), passkeys: (w.passkeys || []).length });
// A pending email recovery, as the owner's phones see it: nothing once expired.
const pendingShown = (w) => w.pendingRecovery && Date.parse(w.pendingRecovery.expiresAt) > Date.now() ? w.pendingRecovery : null;
// A confirmed email change waiting out its 48 hours: nothing once due (the sweeper flips it).
const changeShown = (w) => w.emailChange && Date.parse(w.emailChange.effectiveAt) > Date.now()
  ? { newEmail: w.emailChange.newEmail, effectiveAt: w.emailChange.effectiveAt } : null;

async function record(walletId, entry) {
  const e = { ...entry, id: newId(), walletId, at: now() }; // stamped here: no entry can fake its time past a limit
  await setJSON(`ywe:${e.id}`, e);
  await pushId(`ywtx:${walletId}`, e.id);
  return e;
}

export async function createWallet({ pin, handle, email, site, device }) {
  if (!walletsOn()) throw err("Ye₿ente wallets are not open yet.", 501);
  choosePin(pin);
  let h = String(handle || "").toLowerCase().trim();
  if (h && (!HANDLE_RE.test(h) || RESERVED.has(h) || KTOWN.test(h))) throw err("Handle: 3 to 20 letters, digits, dot, dash or underscore.");
  return withLedger(async () => {
    if (h && (await getJSON(`yw:h:${h}`))) throw err("That handle is taken.", 409);
    if (!h) do { h = `${WORDS[crypto.randomInt(256)]}${crypto.randomInt(1000, 9999)}`; } while (await getJSON(`yw:h:${h}`));
    const id = newId(), phrase = recoveryPhrase();
    const w = { id, handle: h, pin: pinHash(pin), tokens: [], recovery: sha(phrase), balance: 0, createdAt: now(), failedPins: 0, lockedUntil: null, epoch: 0, devices: [] };
    // This phone's device key (new app), or an old-style token (an app from before device keys).
    const access = await openOn(w, device);
    logEvent(w, "created", "Wallet created.");
    await setJSON(`yw:${id}`, w);
    await setJSON(`yw:h:${h}`, id);
    await setJSON(`yw:r:${w.recovery}`, id);
    await pushId("ywallets", id);
    return { w, access: await access.finish(), recovery: phrase };
  }).then(async ({ w, access, recovery }) => {
    // An optional recovery email: confirmed by a link before it counts.
    if (email) await setEmail(w, email, site).catch(() => {});
    return { wallet: publicWallet((await getJSON(`yw:${w.id}`)) || w), ...access, recovery };
  });
}

// Lost phone, no email: the recovery words plus a NEW PIN. A PIN reset signs every
// other phone out and starts the 24-hour hold, exactly like email recovery.
export async function restoreWallet({ recovery, pin, device }) {
  choosePin(pin);
  if (device) deviceKey(device);
  let id = await getJSON(`yw:r:${sha(normPhrase(recovery))}`);
  if (!id) {
    const c = recoveryCandidates(recovery);
    for (const phrase of c.candidates) { id = await getJSON(`yw:r:${sha(phrase)}`); if (id) break; }
    if (!id && c.words !== 12) {
      const odd = c.unknown.filter((t) => t.length >= 3 && !/^(ye|ente|com|altradits)$/.test(t)).slice(0, 3);
      throw err(`Those recovery words don't match a wallet: enter all 12 (found ${c.words}).${odd.length ? ` These aren't recovery words: ${odd.join(", ")}.` : ""}`, 404);
    }
  }
  if (!id) throw err("Those recovery words don't match a wallet. Check each word and their order: 1 to 6 down the left of the card, then 7 to 12 down the right.", 404);
  return withLedger(async () => {
    const w = await getJSON(`yw:${id}`);
    await resetPin(w, pin, "Recovered with the recovery words: new PIN, other phones signed out, 24-hour hold.");
    const access = await openOn(w, device);
    await setJSON(`yw:${id}`, w);
    const hold = num("YEBENTE_RECOVERY_HOLD_SATS", 1_000).toLocaleString("en-US");
    warnOwner(w, "Ye₿ente: your wallet was recovered with its recovery words",
      `Hi,\n\nYour Ye₿ente wallet was just opened on a new phone with its recovery words, and a new PIN was set. Your other phones were signed out, and for 24 hours at most ${hold} sats in total can be sent.\n\nWasn't you? Someone has your recovery words: recover the wallet with this email straight away, then move your sats to a new wallet.`);
    return { wallet: publicWallet(w), ...(await access.finish()) };
  });
}

export async function walletForToken(token) {
  if (!token || token.length < 20) return null;
  const h = sha(token);
  const ses = await getJSON(`yws:${h}`);
  if (ses) {
    const w = await getJSON(`yw:${ses.walletId}`), t = Date.now();
    if (!w || t > ses.exp || t - ses.last > SESSION_IDLE || (w.epoch || 0) !== ses.epoch || !(w.devices || []).some((d) => d.id === ses.deviceId)) {
      await deleteKeys([`yws:${h}`]);
      return null;
    }
    if (t - ses.last > 60e3) await setJSON(`yws:${h}`, { ...ses, last: t });
    SESSIONS.set(w, { deviceId: ses.deviceId, hash: h });
    return w;
  }
  // Old-style device tokens (apps from before device keys) work until that phone moves to a device key.
  const id = await getJSON(`yw:t:${h}`);
  const w = id && (await getJSON(`yw:${id}`));
  if (!(w && w.tokens?.includes(h))) return null;
  SESSIONS.set(w, { legacy: h });
  return w;
}
export const sessionOf = (w) => SESSIONS.get(w) || null;
export const walletByHandle = async (handle) => {
  const id = await getJSON(`yw:h:${String(handle || "").toLowerCase().trim()}`);
  return id ? getJSON(`yw:${id}`) : null;
};

export async function history(walletId, limit = 100) {
  return getMany("ywe", await listIds(`ywtx:${walletId}`, limit));
}

// Every entry of the last 24 hours (newest first), however many there are: the
// daily caps must not be dodged by burying earlier payments under small ones.
async function lastDay(walletId) {
  const since = Date.now() - 864e5, ids = await listIds(`ywtx:${walletId}`, 100000), out = [];
  for (let i = 0; i < ids.length; i += 200) {
    const page = await getMany("ywe", ids.slice(i, i + 200));
    out.push(...page.filter((e) => Date.parse(e.at) >= since));
    if (page.some((e) => Date.parse(e.at) < since)) break;
  }
  return out;
}

// Sats debited in the last 24 hours (for the daily cap): what left, fees included.
async function sentToday(walletId) {
  return (await lastDay(walletId)).filter((e) => e.sats < 0 && e.status !== "failed").reduce((t, e) => t - e.sats + (e.fee || 0), 0);
}

// A new PIN: 6 digits, and not one anyone would try first. PINs already set keep working.
const EASY_PINS = new Set(["112233", "159753", "147258", "102030", "123321", "098765", "135790", "246810", "142536", "010203"]);
function choosePin(pin) {
  pin = String(pin || "");
  if (!/^\d{6}$/.test(pin)) throw err("Choose a 6-digit PIN.");
  const d = [...pin].map(Number), steps = d.slice(1).map((x, i) => x - d[i]);
  if (new Set(d).size <= 2 || steps.every((x) => x === 1) || steps.every((x) => x === -1) || /^(\d\d)\1\1$/.test(pin) || /^(\d{3})\1$/.test(pin) || EASY_PINS.has(pin))
    throw err("That PIN is easy to guess. Choose 6 digits that aren't a pattern.");
  return pin;
}

// A security notice to the wallet's confirmed email (none when it has no email).
// Every one carries a one-tap freeze link, for when the owner didn't do the thing it describes.
const warnOwner = (w, subject, text) => {
  if (w.email) mail({ to: w.email, subject, text, security: true, freeze: w, wallet: w }).catch(() => {});
};

const waitText = (until) => {
  const min = Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 60e3));
  return min >= 120 ? `${Math.ceil(min / 60)} hours` : `${min} minutes`;
};
// Repeated lock-outs get longer: 15 minutes, then 1 hour, then 24 hours (within a day).
const LOCK_MINUTES = [15, 60, 24 * 60];
const lockedNow = (w) => Boolean(w.lockedUntil && Date.parse(w.lockedUntil) > Date.now());

// Checks the PIN (inside the ledger lock): 5 wrong tries lock spending, longer each time.
async function checkPin(w, pin) {
  const fresh = await getJSON(`yw:${w.id}`);
  // The stored wallet, not the caller's copy: a save below must never clobber
  // a recovery (PIN, hold, sessions) that landed after the caller loaded it.
  if (fresh) Object.assign(w, fresh);
  if (lockedNow(w)) throw err(`Too many wrong PINs. Try again in ${waitText(w.lockedUntil)}.`, 429);
  // Approved with the phone's fingerprint or face: good once, for this wallet only.
  if (pin instanceof PasskeyPass) {
    if (pin.walletId !== w.id || pin.used) throw err("Approve the payment again.", 403);
    pin.used = true;
    return;
  }
  if (!pinOk(w, pin)) {
    w.failedPins = (w.failedPins || 0) + 1;
    if (w.failedPins >= 5) {
      const recent = w.lockedAt && Date.parse(w.lockedAt) > Date.now() - 864e5 ? w.lockCount || 0 : 0;
      w.lockCount = recent + 1;
      w.lockedAt = now();
      w.lockedUntil = new Date(Date.now() + LOCK_MINUTES[Math.min(recent, LOCK_MINUTES.length - 1)] * 60e3).toISOString();
      w.failedPins = 0;
      logEvent(w, "locked", `5 wrong PINs: locked for ${waitText(w.lockedUntil)}.`);
      import("./attacks.js").then((a) => a.recordAttack("pin_guessing", { where: `wallet ${w.handle}`, detail: `locked for ${waitText(w.lockedUntil)}` })).catch(() => {});
      warnOwner(w, "Ye₿ente: wallet locked after wrong PINs",
        `Hi,\n\nSomeone entered the wrong PIN for your Ye₿ente wallet 5 times, so it is locked for ${waitText(w.lockedUntil)}. Your sats are safe.\n\nWasn't you? Someone has your phone. From another phone, log in with your email and remove the lost phone in Settings.`);
    }
    await setJSON(`yw:${w.id}`, w);
    throw err(lockedNow(w) ? `Wrong PIN. Payments are locked for ${waitText(w.lockedUntil)}.` : "Wrong PIN.", 403);
  }
  if (w.failedPins) { w.failedPins = 0; await setJSON(`yw:${w.id}`, w); }
}

// Debit checks shared by every spend: positive whole sats, caps, balance.
async function spendable(w, sats, fee = 0) {
  // Frozen from an email link: nothing leaves until the owner logs in again.
  // Receiving (credit, invoiceFor) never calls this, so it still works.
  if (w.frozen) throw err("Sending is frozen. Log in again on your phone to unfreeze it.", 423);
  const L = limits();
  if (!Number.isSafeInteger(sats) || sats <= 0 || sats > MAX_MONEY) throw err("Enter a whole number of sats.");
  if (!Number.isSafeInteger(w.balance) || w.balance < 0 || w.balance > MAX_MONEY) throw err("Balance is broken. Contact support.", 409); // a corrupted balance never pays out
  if (sats > L.maxPayment) throw err(`The most per payment is ${L.maxPayment.toLocaleString("en-US")} sats.`);
  if ((await sentToday(w.id)) + sats + fee > L.dailySend) throw err(`The daily sending limit is ${L.dailySend.toLocaleString("en-US")} sats.`);
  if (w.balance < sats + fee) throw err("Insufficient balance.", 402);
  // After a PIN reset (email or recovery words), at most YEBENTE_RECOVERY_HOLD_SATS
  // leave in TOTAL for 24 hours: a stolen email or phrase can't empty the wallet,
  // not even with many small payments.
  const hold = num("YEBENTE_RECOVERY_HOLD_SATS", 1_000);
  if (w.holdUntil && Date.parse(w.holdUntil) > Date.now()) {
    const spent = await holdSpent(w);
    if (spent + sats + fee > hold)
      throw err(`This wallet was recovered recently: until ${new Date(w.holdUntil).toUTCString().slice(5, 22)} UTC, at most ${hold.toLocaleString("en-US")} sats in total can be sent (${Math.max(0, hold - spent).toLocaleString("en-US")} left).`, 423);
  }
}

// Sats that left since the recovery (pending sends count, failed ones don't).
async function holdSpent(w) {
  const since = Date.parse(w.recoveredAt || 0);
  return (await lastDay(w.id)).filter((e) => e.sats < 0 && e.status !== "failed" && Date.parse(e.at) >= since)
    .reduce((t, e) => t - e.sats + (e.fee || 0), 0);
}

// The hold as the app shows it: when it ends and how much can still leave. Null when no hold.
export async function holdInfo(walletId) {
  const w = await getJSON(`yw:${walletId}`);
  if (!w?.holdUntil || Date.parse(w.holdUntil) <= Date.now()) return null;
  const hold = num("YEBENTE_RECOVERY_HOLD_SATS", 1_000);
  return { until: w.holdUntil, total: hold, left: Math.max(0, hold - (await holdSpent(w))) };
}

// Wallet to wallet inside Ye₿ente: instant and free.
export async function transfer({ from, toHandle, sats, pin, note = "" }) {
  sats = Number(sats);
  return withLedger(async () => {
    const w = await getJSON(`yw:${from.id}`);
    await checkPin(w, pin);
    if (deadmanActive()) throw err("Sending is paused until the owner reviews the safety switch.", 503);
    const to = await walletByHandle(toHandle);
    if (!to) throw err("No Ye₿ente wallet has that handle.", 404);
    if (to.id === w.id) throw err("That's your own wallet.");
    await spendable(w, sats);
    if (to.balance + sats > limits().maxBalance) throw err("This payment can't be delivered to that wallet right now."); // never says why: no probing other balances
    w.balance -= sats; to.balance += sats;
    await setJSON(`yw:${w.id}`, w);
    await setJSON(`yw:${to.id}`, to);
    const ref = `YB-${newId().slice(0, 8).toUpperCase()}`;
    const text = String(note).slice(0, 120);
    await record(w.id, { kind: "transfer_out", sats: -sats, fee: 0, counterparty: `${to.handle}@${DOMAIN()}`, status: "completed", ref, note: text });
    await record(to.id, { kind: "transfer_in", sats, fee: 0, counterparty: `${w.handle}@${DOMAIN()}`, status: "completed", ref, note: text });
    return { wallet: publicWallet(w), ref };
  });
}

// Credits a wallet once per reference (Lightning payment hash, M-Pesa receipt):
// a repeated or concurrent confirmation never pays twice.
export async function credit({ walletId, sats, kind, ref, counterparty = "", meta = {} }) {
  sats = Math.floor(Number(sats));
  if (!(sats > 0) || !ref) throw err("Nothing to credit.");
  if (!Number.isSafeInteger(sats) || sats > MAX_MONEY) throw err("That amount isn't possible."); // 2010 overflow lesson
  return withLedger(async () => {
    if (await getJSON(`ywref:${ref}`)) return { duplicate: true };
    const w = await getJSON(`yw:${walletId}`);
    if (!w) throw err("Wallet not found.", 404);
    w.balance += sats;
    await setJSON(`yw:${w.id}`, w);
    await setJSON(`ywref:${ref}`, { walletId, sats, at: now() });
    await record(w.id, { kind, sats, fee: 0, counterparty, status: "completed", ref, ...meta });
    return { wallet: publicWallet(w) };
  });
}

// Total sats Altradits owes its wallet holders (for the solvency check and the admin).
export async function liabilities() {
  const ws = await getMany("yw", await listIds("ywallets", 100000));
  const sats = ws.reduce((t, w) => t + (w.balance || 0), 0);
  return { wallets: ws.length, sats, sane: Number.isSafeInteger(sats) && sats >= 0 && sats <= MAX_MONEY && ws.every((w) => Number.isSafeInteger(w.balance || 0) && (w.balance || 0) >= 0) };
}

// ---- receiving: invoices on the Altradits node, credited once when settled

// An invoice for a wallet (the app's Receive, or the handle's Lightning address).
export async function invoiceFor(wallet, sats, { memo, descriptionHash, expiry = 3600, via } = {}) {
  sats = Number(sats);
  const L = limits();
  if (!Number.isInteger(sats) || sats <= 0) throw err("Enter a whole number of sats.");
  if (sats > L.maxPayment) throw err(`The most per payment is ${L.maxPayment.toLocaleString("en-US")} sats.`);
  if (wallet.balance + (await incoming(wallet.id)) + sats > L.maxBalance) throw err("This would take the wallet over its limit.");
  const { createInvoice } = await import("./lightning.js");
  // A generic memo: the invoice a payer sees never names the wallet.
  const make = () => createInvoice({ sats, memo: memo || "Ye₿ente payment", descriptionHash, nodeOnly: true, expiry });
  // The node sits behind a tunnel: one retry rides out a dropped connection.
  const inv = await make().catch(() => new Promise((r) => setTimeout(r, 1500)).then(make)).catch((e) => {
    console.error("yebente invoice:", e.message);
    throw err("The Lightning node isn't answering right now. Try again in a minute.", 503);
  });
  await setJSON(`ywinv:${inv.paymentHash}`, { walletId: wallet.id, sats, at: now(), expiresAt: inv.expiresAt, state: "open", ...(via ? { via } : {}) });
  await pushId("ywinvopen", inv.paymentHash);
  return { invoice: inv.bolt11, paymentHash: inv.paymentHash, satsAmount: sats, expiresAt: inv.expiresAt };
}

// Sats that may still arrive: the owner's open, unexpired invoices and pending buys.
// They count against the balance limit, so several invoices can't pass it together.
// Invoices handed out by the public Lightning address don't count: otherwise anyone
// could block a wallet from receiving just by asking for invoices.
export async function incoming(walletId) {
  const now = Date.now();
  const inv = (await getMany("ywinv", await listIds("ywinvopen", 500))).filter((i) => i.walletId === walletId && i.state === "open" && i.via !== "lnurl" && Date.parse(i.expiresAt) > now);
  const buys = (await getMany("ywbuy", await listIds("ywbuyopen", 500))).filter((b) => b.walletId === walletId && b.state === "pending" && now - Date.parse(b.at) < 864e5);
  return inv.reduce((t, i) => t + i.sats, 0) + buys.reduce((t, b) => t + b.sats, 0);
}

// Checks one invoice with the node: paid -> credited once; past expiry -> closed.
export async function settleInvoice(hash) {
  const inv = await getJSON(`ywinv:${hash}`);
  if (!inv || inv.state !== "open") return inv?.state || null;
  const { invoicePaid } = await import("./lightning.js");
  const paid = await invoicePaid({ provider: "lnd", paymentHash: hash });
  if (paid === true) {
    await credit({ walletId: inv.walletId, sats: inv.sats, kind: "receive", ref: hash, counterparty: "Lightning" });
    inv.state = "settled";
  } else if (Date.parse(inv.expiresAt) + 60e3 < Date.now()) inv.state = "expired";
  else return "open";
  await setJSON(`ywinv:${hash}`, inv);
  return inv.state;
}

// Every open invoice (background sweep, every few minutes): pays out credits a
// payer made while the app was closed, and drops expired ones from the list.
export async function settleOpen() {
  const { removeFromList } = await import("./store.js");
  const open = await listIds("ywinvopen", 500);
  const done = [];
  for (const h of open) {
    try { const st = await settleInvoice(h); if (st !== "open") done.push(h); } catch { /* node unreachable: next sweep */ }
  }
  await removeFromList("ywinvopen", done);
  return { checked: open.length, closed: done.length };
}

// ---- sending: to any Lightning invoice or address (M-Pesa via phone@bitcoin.co.ke)

// The most a route may cost: reserved before paying, the unused part refunded.
export const feeReserve = (sats) => Math.max(10, Math.ceil(sats * 0.01));
const LN_ADDRESS = /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export { lnurlToUrl }; // same name as before: callers keep using yw.lnurlToUrl

let lnurlFetch = (u, o) => publicFetch(u, o);
export const setLnurlFetcher = (f) => { lnurlFetch = f; }; // tests

// LNURL-pay (a Lightning address or an LNURL): asks the receiver for an invoice of exactly `sats`.
async function payRequestInvoice(payUrl, sats, label) {
  const { bolt11Msats, bolt11PaymentHash, bolt11DescriptionHash } = await import("./lightning.js");
  const { safeUrl } = await import("./netsafe.js");
  const getJson = async (u) => {
    // A Send Mobile partner whose option is switched off (lib/rails.js) is never paid or even asked.
    const { railHostOff } = await import("./rails.js");
    if (railHostOff(new URL(u).hostname)) throw err("Payments to that mobile-money service aren't switched on yet.", 403);
    const url = await safeUrl(u);
    if (url.protocol !== "https:") throw err("That Lightning address isn't reachable.");
    // Public addresses only, checked on the IP actually connected to; no redirects, 64 kB at most.
    const r = await lnurlFetch(url.href, { signal: AbortSignal.timeout(12000), headers: { Accept: "application/json" }, maxBytes: 65536 }).catch(() => { throw err("That Lightning address isn't reachable."); });
    if (r.status >= 300 && r.status < 400) throw err("That Lightning address isn't reachable.");
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.status === "ERROR") throw err(d.reason || "That Lightning address isn't reachable.");
    return d;
  };
  const pay = await getJson(payUrl);
  if (pay.tag !== "payRequest" || !pay.callback) throw err("That Lightning address isn't reachable.");
  const msats = sats * 1000;
  if (msats < Number(pay.minSendable) || msats > Number(pay.maxSendable)) throw err(`This address accepts ${Math.ceil(pay.minSendable / 1000).toLocaleString("en-US")} to ${Math.floor(pay.maxSendable / 1000).toLocaleString("en-US")} sats.`);
  const cb = new URL(pay.callback);
  cb.searchParams.set("amount", String(msats));
  const inv = await getJson(cb.toString());
  const pr = String(inv.pr || "").toLowerCase();
  if (bolt11Msats(pr) !== msats) {
    import("./attacks.js").then((a) => a.recordAttack("invoice_substitution", { where: cb.hostname, detail: `asked ${msats} msat, got ${bolt11Msats(pr)}` })).catch(() => {});
    throw err("The address returned an invoice for a different amount.");
  }
  // An invoice that commits to a description must commit to this address's metadata (LUD-06).
  const dh = bolt11DescriptionHash(pr);
  if (dh && typeof pay.metadata === "string" && dh !== crypto.createHash("sha256").update(pay.metadata).digest("hex")) {
    import("./attacks.js").then((a) => a.recordAttack("invoice_substitution", { where: cb.hostname, detail: "description hash doesn't match the address's metadata" })).catch(() => {});
    throw err("The address returned an invoice for something else.");
  }
  const hash = bolt11PaymentHash(pr);
  if (!hash) throw err("That invoice can't be read.");
  const ours = await getJSON(`ywinv:${hash}`);
  if (ours) return { kind: "own_invoice", hash, sats, walletId: ours.walletId };
  return { kind: "invoice", pr, sats, hash, label, receiptUrl: inv.successAction?.url || null };
}

// A kTown shop (its QR, or k-<id>@ our domain): asked for the shop's invoice directly,
// through kTown's own checks (amount, one record per payment), not over the network
// to ourselves. kTown fronts the payout partner, so the invoice commits to the
// partner's description, not kTown's: kTown has already checked it.
async function ktownInvoice(id, sats) {
  const kt = await import("./ktown.js");
  if (!kt.ktownOn() || !kt.ID_RE.test(id)) throw err("That kTown shop isn't known.");
  const m = await getJSON(`kt:${id}`);
  if (!m) throw err("That kTown shop isn't known.");
  sats = Number(sats);
  if (!Number.isInteger(sats) || sats <= 0) throw err("Enter a whole number of sats.");
  const { bolt11PaymentHash } = await import("./lightning.js");
  const { invoice } = await kt.tandoInvoice(m, { amount: sats * 1000 });
  const pr = String(invoice.pr || "").toLowerCase(), hash = bolt11PaymentHash(pr);
  if (!hash) throw err("That invoice can't be read.");
  const url = invoice.successAction?.url;
  return { kind: "invoice", pr, sats, hash, label: `kTown ${m.shop || "shop"}`.slice(0, 80), receiptUrl: typeof url === "string" && url.startsWith("https://") ? url : null };
}

// Where a payment goes: another Ye₿ente wallet (free, in the ledger) or out of the node.
export async function resolveDestination(to, sats) {
  const raw = String(to || "").trim().replace(/^lightning:/i, "");
  const lower = raw.toLowerCase();
  const own = lower.match(new RegExp(`^([a-z0-9._-]+)(?:@${escapeRegExp(DOMAIN())})?$`));
  if (own && KTOWN.test(own[1])) return ktownInvoice(raw.split("@")[0].slice(2), sats);
  if (own && HANDLE_RE.test(own[1]) && !lower.startsWith("lnbc")) return { kind: "handle", handle: own[1] };
  const { bolt11Msats, bolt11PaymentHash } = await import("./lightning.js");
  if (/^ln(bc|tb|bcrt)/.test(lower)) {
    const msats = bolt11Msats(lower), hash = bolt11PaymentHash(lower);
    if (!msats || msats % 1000) throw err("This invoice has no amount in whole sats. Ask for an invoice with an amount.");
    if (!hash) throw err("That invoice can't be read.");
    if (sats && Number(sats) !== msats / 1000) throw err(`This invoice is for ${(msats / 1000).toLocaleString("en-US")} sats.`);
    const ours = await getJSON(`ywinv:${hash}`);
    if (ours) return { kind: "own_invoice", hash, sats: ours.sats, walletId: ours.walletId };
    return { kind: "invoice", pr: lower, sats: msats / 1000, hash, label: "Lightning invoice" };
  }
  const lnurl = lnurlToUrl(raw);
  // Another Ye₿ente wallet's QR code: a free transfer inside the ledger.
  const mine = lnurl?.match(new RegExp(`^https://${escapeRegExp(DOMAIN())}/\\.well-known/lnurlp/([a-z0-9._-]+)$`, "i"));
  // A kTown shop's QR is on our domain too, but it is a shop, not a wallet.
  if (mine && KTOWN.test(mine[1])) return ktownInvoice(mine[1].slice(2), sats);
  if (mine && HANDLE_RE.test(mine[1].toLowerCase())) return { kind: "handle", handle: mine[1].toLowerCase() };
  if (LN_ADDRESS.test(lower) || lnurl) {
    sats = Number(sats);
    if (!Number.isInteger(sats) || sats <= 0) throw err("Enter a whole number of sats.");
    const [user, domain] = lower.split("@");
    return payRequestInvoice(lnurl || `https://${domain}/.well-known/lnurlp/${encodeURIComponent(user)}`, sats, lnurl ? "LNURL" : lower);
  }
  throw err("Enter a Ye₿ente handle, a Lightning address, an LNURL or an invoice.");
}

const entryUpdate = async (id, patch) => { const e = await getJSON(`ywe:${id}`); if (e) await setJSON(`ywe:${id}`, { ...e, ...patch }); };

// Settles an outgoing payment once: refunds the unused fee reserve, or everything if it failed.
async function finishPayment(hash, res) {
  if (res.status !== "succeeded" && res.status !== "failed") return "pending";
  return withLedger(async () => {
    const p = await getJSON(`ywpay:${hash}`);
    if (!p || p.done) return p?.result || null;
    const w = await getJSON(`yw:${p.walletId}`);
    if (res.status === "succeeded") {
      const fee = Math.min(p.fee, Math.max(0, Number(res.feeSats) || 0));
      w.balance += p.fee - fee;
      await entryUpdate(p.entryId, { status: "completed", fee, preimage: res.preimage || undefined });
    } else {
      w.balance += p.sats + p.fee;
      await entryUpdate(p.entryId, { status: "failed", fee: 0, error: res.error || "The payment failed." });
    }
    await setJSON(`yw:${w.id}`, w);
    await setJSON(`ywpay:${hash}`, { ...p, done: true, result: res.status, finishedAt: now() });
    return res.status;
  });
}

// Payments whose result wasn't known in time (node slow): asked again every few minutes.
// A payment younger than 3 minutes may still be on its way to the node (its send
// call can take up to PAY_TIMEOUT_MS), so it is left alone: asking before the
// send request has ended could refund it while it pays. A minute is past that.
let SETTLE_AFTER = 60e3;
export async function reconcilePayments() {
  const { removeFromList } = await import("./store.js");
  const { paymentStatus } = await import("./lightning.js");
  const open = await listIds("ywpayopen", 200), done = [];
  for (const h of open) {
    const p = await getJSON(`ywpay:${h}`);
    if (!p || p.done) { done.push(h); continue; }
    if (Date.now() - Date.parse(p.at) < SETTLE_AFTER) continue;
    try { const st = await finishPayment(h, await paymentStatus(h)); if (st !== "pending") done.push(h); } catch { /* node unreachable: next round */ }
  }
  await removeFromList("ywpayopen", done);
  return { checked: open.length, closed: done.length };
}

// Admin: every Lightning payment out that hasn't finished, with what the node
// says about it now (read only). Asking settles nothing unless "check" is set,
// and then exactly as the background check would: refunded only when the node
// says it failed or never started.
export async function openPaymentsAdmin({ check = null } = {}) {
  const { paymentStatus } = await import("./lightning.js");
  const rows = [];
  for (const h of await listIds("ywpayopen", 50)) {
    const p = await getJSON(`ywpay:${h}`);
    if (!p || p.done) continue;
    const [w, e] = [await getJSON(`yw:${p.walletId}`), await getJSON(`ywe:${p.entryId}`)];
    let node;
    try { node = await paymentStatus(h, { explain: true }); } catch (err) {
      const m = String(err.message || "");
      node = { status: "unknown", why: /[<>]/.test(m) ? "The node didn't answer: the tunnel answered with a web page instead." : `The node didn't answer: ${m.slice(0, 120)}` };
    }
    let result = null;
    if (check === h && node.status !== "unknown") { const { why, ...st } = node; result = await finishPayment(h, st); }
    rows.push({ hash: h, at: p.at, sats: p.sats, fee: p.fee, handle: w?.handle || "?", to: e?.counterparty || "", node: { status: node.status, why: node.why || "" }, result });
  }
  if (check) await (await import("./store.js")).removeFromList("ywpayopen", rows.filter((r) => r.result && r.result !== "pending").map((r) => r.hash));
  return { open: rows.filter((r) => !r.result || r.result === "pending"), closed: rows.filter((r) => r.result && r.result !== "pending") };
}

// One payment's result, for its sender's app (the screen that waits, or the
// notice when it settles later). Past SETTLE_AFTER it asks the node directly,
// at most every 8 seconds per payment, and settles it exactly as the
// background check would: refunded only when the node says it failed or
// never started.
export async function paymentForWallet(walletId, hash) {
  const p = await getJSON(`ywpay:${hash}`);
  if (!p || p.walletId !== walletId) throw err("That payment isn't in this wallet.", 404);
  if (!p.done && Date.now() - Date.parse(p.at) >= SETTLE_AFTER && !(p.askedAt && Date.now() - Date.parse(p.askedAt) < 8000)) {
    await setJSON(`ywpay:${hash}`, { ...p, askedAt: now() });
    try {
      const { paymentStatus } = await import("./lightning.js");
      const st = await finishPayment(hash, await paymentStatus(hash));
      if (st !== "pending") await (await import("./store.js")).removeFromList("ywpayopen", [hash]);
    } catch { /* the node didn't answer: still pending, asked again on the next look */ }
  }
  const e = await getJSON(`ywe:${p.entryId}`);
  const status = e?.status === "completed" ? "completed" : e?.status === "failed" ? "failed" : "pending";
  return { status, sats: p.sats, fee: status === "completed" ? Number(e?.fee) || 0 : 0, error: status === "failed" ? e?.error || "The payment failed." : null };
}

// Admin: the latest Lightning payments out across every wallet, newest first,
// with who each was meant for. The description and payee come from the invoice;
// with decode, the node fills in the payee (and its alias) for invoices that
// don't name it. Read only.
export async function recentPaymentsAdmin({ limit = 40, decode = false } = {}) {
  const { decodeInvoice } = await import("./lightning.js");
  const pays = [];
  for (const w of await getMany("yw", await listIds("ywallets", 100000))) {
    for (const e of await getMany("ywe", await listIds(`ywtx:${w.id}`, 500))) {
      if (e?.kind === "send") pays.push({ e, handle: w.handle });
    }
  }
  pays.sort((a, b) => (a.e.at < b.e.at ? 1 : -1));
  const rows = [];
  let decoded = 0;
  for (const { e, handle } of pays.slice(0, limit)) {
    const p = e.ref ? await getJSON(`ywpay:${e.ref}`) : null;
    const row = { at: e.at, from: handle, to: e.counterparty || "", sats: Math.abs(e.sats), fee: e.fee || 0, status: e.status, error: e.status === "failed" ? e.error || null : null,
      description: e.description || null, payee: e.payee || null, alias: null, hash: e.ref || null };
    if (decode && decoded < 15 && p?.pr && (!row.payee || !row.description)) {
      decoded++;
      try { const d = await decodeInvoice(p.pr); row.payee ||= d.payee; row.alias = d.alias; row.description ||= d.description; } catch { /* the node didn't answer: the invoice's own fields stand */ }
    }
    rows.push(row);
  }
  return { payments: rows };
}

let PAY_RECHECK_MS = 5000;
export const setPayTimings = ({ recheckMs = PAY_RECHECK_MS, settleAfterMs = SETTLE_AFTER } = {}) => { PAY_RECHECK_MS = recheckMs; SETTLE_AFTER = settleAfterMs; }; // tests

export async function payOut({ from, to, sats, pin, maxSats }) {
  const dest = await resolveDestination(to, sats);
  if (dest.kind === "handle") return transfer({ from, toHandle: dest.handle, sats, pin });
  if (dest.kind === "own_invoice") {
    // Another Ye₿ente wallet's invoice: settled inside the ledger, never sent over Lightning.
    const target = await getJSON(`yw:${dest.walletId}`);
    const r = await transfer({ from, toHandle: target.handle, sats: dest.sats, pin });
    await setJSON(`ywinv:${dest.hash}`, { ...(await getJSON(`ywinv:${dest.hash}`)), state: "settled" });
    return r;
  }
  // A rail payment states the most it may cost (its quote): an invoice above
  // that is refused before anything moves, and recorded as an attack, so a
  // switched-on but dishonest partner can never overcharge the wallet.
  if (Number.isInteger(maxSats) && maxSats > 0 && dest.sats > maxSats) {
    import("./attacks.js").then((a) => a.recordAttack("invoice_overcharge", { where: dest.label, detail: `quoted at most ${maxSats} sats, invoiced ${dest.sats}` })).catch(() => {});
    throw err(`This invoice is for ${dest.sats.toLocaleString("en-US")} sats, above the quoted ${maxSats.toLocaleString("en-US")}. Nothing was taken.`);
  }
  if (deadmanActive()) throw err("Sending is paused until the owner reviews the safety switch.", 503);
  const { canPay, payInvoice, outboundSats } = await import("./lightning.js");
  if (!canPay()) throw err("Sending to other Lightning wallets isn't switched on yet.", 501);
  const fee = feeReserve(dest.sats);
  // Before anything is taken: can the node send this at all? (Its channels' reserves can never be spent.)
  // A tunnel hiccup lasts a second or two: ask once more before refusing.
  let canSend = await outboundSats();
  if (canSend === null) { await new Promise((r) => setTimeout(r, PAY_RECHECK_MS < 1500 ? PAY_RECHECK_MS : 1500)); canSend = await outboundSats(); }
  // The node didn't answer (its tunnel drops now and then): refuse now, before
  // anything is taken, instead of a payment that never reaches the node and
  // shows as sent until the background check refunds it.
  if (canSend === null) throw err("Sending is paused while the wallet reconnects. Nothing was taken.", 503);
  if (canSend < dest.sats + fee) {
    import("./attacks.js").then((a) => a.checkSolvency()).catch(() => {});
    throw err(canSend < 1000 ? "Sending out of Ye₿ente is paused: the node needs more Lightning balance. Your sats are safe; payments to other Ye₿ente wallets still work." : `The node can send up to ${Math.max(0, canSend - feeReserve(canSend)).toLocaleString("en-US")} sats right now. Try a smaller amount.`, 503);
  }
  const entry = await withLedger(async () => {
    const w = await getJSON(`yw:${from.id}`);
    await checkPin(w, pin);
    if (await getJSON(`ywpay:${dest.hash}`)) throw err("This invoice was already paid from a Ye₿ente wallet.", 409);
    await spendable(w, dest.sats, fee);
    w.balance -= dest.sats + fee;
    await setJSON(`yw:${w.id}`, w);
    // Who it was meant for: the invoice's description and payee node, when it carries them.
    // The invoice itself is kept with the payment, so the node can tell the rest later.
    const { bolt11Fields } = await import("./lightning.js");
    const meant = bolt11Fields(dest.pr);
    const e = await record(w.id, { kind: "send", sats: -dest.sats, fee, counterparty: dest.label, status: "pending", ref: dest.hash, receiptUrl: dest.receiptUrl || undefined,
      description: meant.description || undefined, payee: meant.payee || undefined });
    await setJSON(`ywpay:${dest.hash}`, { walletId: w.id, entryId: e.id, sats: dest.sats, fee, at: now(), done: false, pr: String(dest.pr || "").slice(0, 2000) });
    await pushId("ywpayopen", dest.hash);
    return e;
  });
  const first = await payInvoice(dest.pr, fee);
  let status = await finishPayment(dest.hash, first);
  if (status === "pending") {
    // No clear answer: the node is asked about this payment a few seconds later.
    // Refunded only if the node says it never started it; otherwise it stays
    // pending and the background check settles it.
    await new Promise((r) => setTimeout(r, PAY_RECHECK_MS));
    const { paymentStatus } = await import("./lightning.js");
    const st = await paymentStatus(dest.hash).catch(() => ({ status: "in_flight" }));
    status = await finishPayment(dest.hash, st.status === "failed" ? { ...st, error: first.error || st.error } : st);
  }
  const w = await getJSON(`yw:${from.id}`);
  const e = await getJSON(`ywe:${entry.id}`);
  if (status === "failed") throw err(e.error || "The payment failed. Nothing was taken.", 502);
  return { wallet: publicWallet(w), ref: dest.hash, status: status === "succeeded" ? "completed" : "pending", fee: e.fee, receiptUrl: dest.receiptUrl || null };
}

// ---- Send Mobile directly: Ye₿ente pays M-Pesa from its own B2C shortcode (#510)
//
// No payout partner in between, so Send Mobile keeps working when a partner is
// down. The wallet's sats are taken first and the payout is written as
// "paying" BEFORE M-Pesa is asked. Then exactly one of:
//   Safaricom says paid      -> the entry completes with the M-Pesa receipt
//   Safaricom says refused   -> the sats go back to the wallet
//   no clear answer          -> it stays pending; reconcileMobile() asks M-Pesa
//                               for the status. It never pays a second time.
//
//   ywmob:<id>   { walletId, entryId, phone, kes, sats, rate, at, done, result, receipt }
//   ywmobopen    ids still waiting for M-Pesa
//   ywmob:float  { kes, at }  the B2C account's funds, from Safaricom's last answer

const mobileLimits = () => ({
  minKes: 10,
  maxKes: num("YEBENTE_B2C_MAX_KES", 5_000),
  dailyKes: num("YEBENTE_B2C_DAILY_KES", 10_000),
  feePct: Math.min(10, Math.max(0, Number(process.env.YEBENTE_B2C_FEE_PCT ?? 1) || 0)),
});
export const MOBILE_PHONE = /^254[17]\d{8}$/;
export function mobilePhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (/^0\d{9}$/.test(d)) d = `254${d.slice(1)}`;
  if (/^[17]\d{8}$/.test(d)) d = `254${d}`;
  return MOBILE_PHONE.test(d) ? d : null;
}
const maskPhone = (p) => `+${p.slice(0, 6)}***${p.slice(-2)}`;
// Rounded up: Ye₿ente never pays out more than it took. toFixed trims float
// noise first ((10 / 8e6) * 1e8 is 125.00000000000001 in JavaScript).
export const mobileSats = (kes, btcKes, feePct) => Math.ceil(Number(((kes / btcKes) * 1e8 * (1 + feePct / 100)).toFixed(6)));

// Shillings promised to payouts still waiting for Safaricom.
async function mobileReservedKes() {
  return (await getMany("ywmob", await listIds("ywmobopen", 500))).filter((p) => p && !p.done).reduce((t, p) => t + p.kes, 0);
}
// Shillings the shortcode can still promise: last known float less open payouts.
export async function b2cHeadroomKes() {
  const float = (await getJSON("ywmob:float"))?.kes ?? num("YEBENTE_B2C_FLOAT_KES", 0);
  return float - (await mobileReservedKes());
}
// The direct rail serves only while it can cover the smallest payout.
export const b2cServing = async () => (await b2cHeadroomKes()) >= mobileLimits().minKes;
async function mobileKesToday(walletId) {
  return (await lastDay(walletId)).filter((e) => e.kind === "send_mobile" && e.status !== "failed").reduce((t, e) => t + (e.kes || 0), 0);
}

export async function quoteMobile(wallet, kes) {
  const { b2cOn } = await import("./mpesa-b2c.js");
  if (!b2cOn()) throw err("Paying M-Pesa directly isn't switched on.", 501);
  if (deadmanActive()) throw err("Sending is paused until the owner reviews the safety switch.", 503);
  const L = mobileLimits();
  if (typeof kes !== "number" || !Number.isInteger(kes) || kes < L.minKes || kes > L.maxKes) throw err(`Send between ${L.minKes} and ${L.maxKes.toLocaleString("en-US")} KES.`);
  if ((await mobileKesToday(wallet.id)) + kes > L.dailyKes) throw err(`The daily M-Pesa limit is ${L.dailyKes.toLocaleString("en-US")} KES.`);
  // The payout account's last known funds, less what open payouts already promised.
  const float = (await getJSON("ywmob:float"))?.kes ?? num("YEBENTE_B2C_FLOAT_KES", 0);
  if (kes > float - (await mobileReservedKes())) throw err("Direct M-Pesa is low on float. Try less or another option.", 503);
  const { btcKes } = await import("./lightning.js");
  const rate = await btcKes().catch(() => { throw err("The current price couldn't be reached. Try again in a minute.", 503); });
  return { kes, sats: mobileSats(kes, rate, L.feePct), rate: Math.round(rate), feePct: L.feePct };
}

export async function sendMobile({ from, phone, kes, pin }) {
  const to = mobilePhone(phone);
  if (!to) throw err("Enter a Kenyan mobile number, like 0707 172 370.");
  const q = await quoteMobile(from, kes);
  const id = `ym${newId()}`;
  await withLedger(async () => {
    const w = await getJSON(`yw:${from.id}`);
    await checkPin(w, pin);
    await spendable(w, q.sats);
    // Checked again under the ledger lock: two sends at the same moment can't both use the last float or daily room.
    const L = mobileLimits();
    if ((await mobileKesToday(w.id)) + q.kes > L.dailyKes) throw err(`The daily M-Pesa limit is ${L.dailyKes.toLocaleString("en-US")} KES.`);
    const float = (await getJSON("ywmob:float"))?.kes ?? num("YEBENTE_B2C_FLOAT_KES", 0);
    if (q.kes > float - (await mobileReservedKes())) throw err("Direct M-Pesa is low on float. Try less or another option.", 503);
    w.balance -= q.sats;
    await setJSON(`yw:${w.id}`, w);
    const e = await record(w.id, { kind: "send_mobile", sats: -q.sats, fee: 0, kes: q.kes, rate: q.rate, counterparty: `M-Pesa ${maskPhone(to)}`, status: "pending", ref: id });
    // Written before M-Pesa is asked: a crash after this line is settled by a status query, never by paying again.
    await setJSON(`ywmob:${id}`, { walletId: w.id, entryId: e.id, phone: to, kes: q.kes, sats: q.sats, rate: q.rate, at: now(), done: false });
    await pushId("ywmobopen", id);
  });
  const b2c = await import("./mpesa-b2c.js");
  try {
    await b2c.payPhone({ originatorId: id, phone: to, kes: q.kes });
  } catch (e) {
    // Safaricom refused the request itself (4xx): nothing was paid, so it is refunded now.
    // Anything else (timeout, 5xx) may have reached M-Pesa: it waits for the status query.
    if (e.status >= 400 && e.status < 500) await finishMobile(id, { originatorId: id, ok: false, final: true, code: -1, desc: "request refused" });
  }
  return mobileView(id, from.id);
}

export async function mobileView(id, walletId) {
  const p = await getJSON(`ywmob:${id}`);
  if (!p || p.walletId !== walletId) throw err("Not found", 404);
  const e = await getJSON(`ywe:${p.entryId}`);
  const w = await getJSON(`yw:${walletId}`);
  return { id, status: !p.done ? "pending" : p.result === "paid" ? "completed" : "failed", kes: p.kes, sats: p.sats,
    receipt: p.receipt || null, error: p.done && p.result !== "paid" ? (e?.error || null) : null, wallet: publicWallet(w) };
}

// One answer from Safaricom (a payout result or a status answer). Runs once per
// payout: repeats, late answers and unknown ids change nothing.
export async function finishMobile(id, r) {
  const { refusalText } = await import("./mpesa-b2c.js");
  return withLedger(async () => {
    const p = await getJSON(`ywmob:${id}`);
    if (!p || p.done) return p?.result || null;
    if (r.utilityKes !== null && r.utilityKes !== undefined && Number.isFinite(r.utilityKes)) await setJSON("ywmob:float", { kes: r.utilityKes, at: now() });
    if (r.ok) {
      // Paid, but for a different amount than asked: never marked paid; the owner looks at it.
      if (r.kes && Number(r.kes) !== p.kes) {
        import("./attacks.js").then((a) => a.recordAttack("payout_mismatch", { where: "yebente b2c", detail: `asked ${p.kes} KES, told ${r.kes}` })).catch(() => {});
        return "pending";
      }
      await entryUpdate(p.entryId, { status: "completed", receipt: r.receipt || undefined });
      await setJSON(`ywmob:${id}`, { ...p, done: true, result: "paid", receipt: r.receipt || null, finishedAt: now() });
      await pushId("ywmobdone", id);
      if (!(r.utilityKes >= 0)) { const f = await getJSON("ywmob:float"); if (f) await setJSON("ywmob:float", { kes: f.kes - p.kes, at: now() }); }
      return "paid";
    }
    if (!r.final) return "pending";
    const w = await getJSON(`yw:${p.walletId}`);
    w.balance += p.sats;
    await setJSON(`yw:${w.id}`, w);
    await entryUpdate(p.entryId, { status: "failed", error: refusalText(r.code) });
    await setJSON(`ywmob:${id}`, { ...p, done: true, result: "refunded", code: r.code, finishedAt: now() });
    await pushId("ywmobdone", id);
    return "refunded";
  });
}

// Payouts with no answer after a minute: Safaricom is asked for their status
// (at most once every 5 minutes each). The answer arrives on the status callback.
let MOBILE_ASK_AFTER = 60e3;
export const setMobileTimings = ({ askAfterMs = MOBILE_ASK_AFTER } = {}) => { MOBILE_ASK_AFTER = askAfterMs; }; // tests
export async function reconcileMobile() {
  const { removeFromList } = await import("./store.js");
  const open = await listIds("ywmobopen", 200), done = [];
  let asked = 0;
  for (const id of open) {
    const p = await getJSON(`ywmob:${id}`);
    if (!p || p.done) { done.push(id); continue; }
    if (Date.now() - Date.parse(p.askedAt || p.at) < (p.askedAt ? 5 * 60e3 : MOBILE_ASK_AFTER)) continue;
    await setJSON(`ywmob:${id}`, { ...p, askedAt: now() });
    try { await (await import("./mpesa-b2c.js")).askStatus({ originatorId: id }); asked++; } catch { /* M-Pesa unreachable: next round */ }
  }
  await removeFromList("ywmobopen", done);
  return { open: open.length - done.length, asked };
}

// ---- admin: the direct M-Pesa payouts panel (#513)
// What the owner needs to run B2C: the float, what open payouts promised, and
// a safe way to settle one Safaricom never answered on. Phones stay masked.
const RECEIPT_RE = /^[A-Z0-9]{8,12}$/;
const adminRow = (id, p) => ({ id, kes: p.kes, sats: p.sats, at: p.at, phone: maskPhone(p.phone), askedAt: p.askedAt || null,
  done: Boolean(p.done), result: p.result || null, receipt: p.receipt || null, byHand: p.byHand || null, finishedAt: p.finishedAt || null });
async function rowsFor(list, limit) {
  const out = [];
  for (const id of await listIds(list, limit)) { const p = await getJSON(`ywmob:${id}`); if (p) out.push(adminRow(id, p)); }
  return out;
}
export async function mobileAdminView() {
  const { b2cOn, b2cConfigured } = await import("./mpesa-b2c.js");
  const f = await getJSON("ywmob:float");
  const floatKes = f?.kes ?? num("YEBENTE_B2C_FLOAT_KES", 0);
  const open = (await rowsFor("ywmobopen", 200)).filter((r) => !r.done);
  const reservedKes = open.reduce((t, r) => t + r.kes, 0);
  return { on: b2cOn(), configured: b2cConfigured(), floatKes, floatAt: f?.at || null, floatFrom: f ? (f.setBy === "admin" ? "set by you" : "Safaricom") : "setting",
    reservedKes, roomKes: floatKes - reservedKes, open, recent: (await rowsFor("ywmobdone", 20)) };
}

// After a refill: the float the B2C account now holds. Safaricom's next answer replaces it.
export async function setMobileFloat(kes) {
  if (typeof kes !== "number" || !Number.isInteger(kes) || kes < 0 || kes > 10_000_000) throw err("Enter the float as whole shillings, 0 to 10,000,000.");
  await setJSON("ywmob:float", { kes, at: now(), setBy: "admin" });
  return mobileAdminView();
}

// Settles one payout Safaricom never gave a final answer on, through the same
// once-only finishMobile as Safaricom's own answers (a late answer then changes nothing).
//   paid:   needs the M-Pesa receipt code found in the org portal
//   refund: only after an hour, and only by typing REFUND <id>: refunding a payout
//           M-Pesa actually made would pay twice
export async function settleMobileByHand({ id, outcome, receipt, confirm }) {
  id = String(id || "");
  const p = /^ym[\w-]{8,40}$/.test(id) ? await getJSON(`ywmob:${id}`) : null;
  if (!p) throw err("No such payout.", 404);
  if (p.done) throw err(`Already settled: ${p.result}.`, 409);
  let result;
  if (outcome === "paid") {
    const code = String(receipt || "").trim().toUpperCase();
    if (!RECEIPT_RE.test(code)) throw err("Enter the M-Pesa receipt code from the org portal (8 to 12 letters and digits).");
    result = await finishMobile(id, { originatorId: id, ok: true, final: true, code: 0, receipt: code, kes: p.kes });
  } else if (outcome === "refund") {
    if (Date.now() - Date.parse(p.at) < 3600e3) throw err("Wait an hour before refunding: Safaricom may still answer.", 409);
    if (String(confirm || "").trim() !== `REFUND ${id}`) throw err(`Type REFUND ${id} to confirm. Check the org portal first: if M-Pesa paid, refunding pays twice.`);
    result = await finishMobile(id, { originatorId: id, ok: false, final: true, code: -2, desc: "settled by hand" });
  } else throw err("Choose paid or refund.");
  const after = await getJSON(`ywmob:${id}`);
  if (after?.done) await setJSON(`ywmob:${id}`, { ...after, byHand: { outcome, at: now() } });
  return { result, payout: adminRow(id, (await getJSON(`ywmob:${id}`)) || after) };
}

// ---- buying sats with M-Pesa (STK Push), credited to the wallet once Safaricom confirms

const buyLimits = () => ({
  minKes: 10,
  maxKes: num("YEBENTE_BUY_MAX_KES", 5_000),
  dailyKes: num("YEBENTE_DAILY_BUY_KES", 10_000),
  spreadPct: Math.min(20, Math.max(0, Number(process.env.YEBENTE_BUY_SPREAD_PCT ?? 0))),
});

// A quote, and every check before a payment prompt is sent: wallet limit, daily
// buys, and that the node can actually pay out what wallets would then hold.
export async function quoteBuy(wallet, kes) {
  if (deadmanActive()) throw err("Buying is paused until the owner reviews the safety switch.", 503);
  kes = Number(kes);
  const B = buyLimits();
  if (!Number.isInteger(kes) || kes < B.minKes || kes > B.maxKes) throw err(`Buy between ${B.minKes} and ${B.maxKes.toLocaleString("en-US")} KES.`);
  const { btcKes, outboundSats } = await import("./lightning.js");
  // The price feed is down: plain words, so a first deposit never meets a technical error.
  const rate = await btcKes().catch(() => { throw err("The current price couldn't be reached. Try again in a minute.", 503); });
  const sats = Math.floor((kes / rate) * 1e8 * (1 - B.spreadPct / 100));
  if (sats < 1) throw err("That amount is too small.");
  if (wallet.balance + (await incoming(wallet.id)) + sats > limits().maxBalance) throw err("This would take the wallet over its limit.");
  const pending = (await getMany("ywbuy", await listIds("ywbuyopen", 500))).filter((b) => b.walletId === wallet.id && b.state === "pending" && Date.now() - Date.parse(b.at) < 864e5);
  const pendingCards = (await getMany("ywcard", await listIds("ywcardopen", 500))).filter((b) => b.walletId === wallet.id && b.state === "pending" && Date.now() - Date.parse(b.at) < 864e5);
  const { recentBitikaKes } = await import("./bitika.js");
  const bought = (await lastDay(wallet.id)).filter((e) => e.kind === "buy").reduce((t, e) => t + (e.kes || 0), 0) + pending.reduce((t, b) => t + (b.kes || 0), 0) + pendingCards.reduce((t, b) => t + (b.kes || 0), 0) + (await recentBitikaKes(wallet.id));
  if (bought + kes > B.dailyKes) throw err(`The daily buying limit is ${B.dailyKes.toLocaleString("en-US")} KES.`);
  const outbound = await outboundSats();
  const owed = (await liabilities()).sats + (await pendingBuySats());
  if (outbound === null || owed + sats > outbound * 0.9) throw err("Buying is paused: the node can't cover this now.", 503);
  return { kes, sats, rate: Math.round(rate), spreadPct: B.spreadPct };
}

async function pendingBuySats() {
  const open = [...await getMany("ywbuy", await listIds("ywbuyopen", 500)), ...await getMany("ywcard", await listIds("ywcardopen", 500))];
  const { openBitikaSats } = await import("./bitika.js");
  return open.filter((b) => b.state === "pending" && Date.now() - Date.parse(b.at) < 864e5).reduce((t, b) => t + b.sats, 0) + (await openBitikaSats());
}

export async function startBuy(wallet, quote, checkoutRequestId) {
  await setJSON(`ywbuy:${checkoutRequestId}`, { walletId: wallet.id, ...quote, at: now(), state: "pending" });
  await pushId("ywbuyopen", checkoutRequestId);
}

// Safaricom's result for a buy: paid -> the sats are credited once (the entry
// names the M-Pesa receipt); cancelled or failed -> closed, nothing credited.
// The callback (with the receipt) and the status poll (usually without one) can
// finish the same buy at once and would credit under different refs, so each
// buy is finished under its own lock: the second caller sees it already paid.
// amountKes, when a caller has it (the callback's Amount item), must equal the
// quoted shillings or nothing is credited and the mismatch is recorded. Older
// callers without an amount keep the quoted figure (legacy path).
export async function finishBuy(checkoutRequestId, { resultCode, receipt, amountKes } = {}) {
  let release = null;
  for (let i = 0; i < 100 && !release; i++) {
    release = await acquireLock(`ywbuy:lock:${checkoutRequestId}`, 30);
    if (!release) await new Promise((r) => setTimeout(r, 50));
  }
  if (!release) throw err("The wallet is busy. Please try again.", 503);
  try {
    const b = await getJSON(`ywbuy:${checkoutRequestId}`);
    if (!b || b.state !== "pending") return b?.state || null;
    if (String(resultCode) === "0") {
      const expected = Number(b.kes);
      const paidKes = amountKes === undefined || amountKes === null ? expected : Number(amountKes);
      if (!Number.isFinite(paidKes) || paidKes !== expected) {
        import("./attacks.js").then((a) => a.recordAttack("payout_mismatch", { where: "yebente buy", detail: `quoted ${expected} KES, told ${paidKes}` })).catch(() => {});
        return "pending";
      }
      const grossSats = b.rate ? Math.floor((paidKes / b.rate) * 1e8) : b.sats;
      const keptSats = Math.max(0, grossSats - b.sats);
      const providerFeeKes = Math.max(0, expected - paidKes);
      await credit({ walletId: b.walletId, sats: b.sats, kind: "buy", ref: `MPESA-${receipt || checkoutRequestId}`, counterparty: "M-Pesa", meta: { kes: paidKes, keptSats, providerFeeKes } });
      b.state = "paid"; b.receipt = receipt || null; b.paidKes = paidKes; b.keptSats = keptSats; b.providerFeeKes = providerFeeKes;
    } else if (String(resultCode) !== "49") b.state = "failed";
    else return "pending";
    b.finishedAt = now();
    await setJSON(`ywbuy:${checkoutRequestId}`, b);
    const { removeFromList } = await import("./store.js");
    await removeFromList("ywbuyopen", [checkoutRequestId]);
    return b.state;
  } finally {
    await release();
  }
}

// A buy nobody answered within a day is closed as expired: the prompt is long
// dead on the phone, and the record stays so support can see what happened.
export async function expireBuy(checkoutRequestId, maxAgeMs = 864e5) {
  const b = await getJSON(`ywbuy:${checkoutRequestId}`);
  if (!b || b.state !== "pending") return b?.state || null;
  if (Date.now() - Date.parse(b.at) < maxAgeMs) return "pending";
  b.state = "expired"; b.finishedAt = now();
  await setJSON(`ywbuy:${checkoutRequestId}`, b);
  const { removeFromList } = await import("./store.js");
  await removeFromList("ywbuyopen", [checkoutRequestId]);
  return "expired";
}

// A card or bank buy: same checks as cash (M-Pesa uses the same quote), kept as
// its own pending order until the card provider confirms it paid.
export async function startCardBuy(wallet, quote, trackingId, merchantRef, receiptEmail, expiresAt) {
  await setJSON(`ywcard:${trackingId}`, { walletId: wallet.id, ...quote, email: receiptEmail, merchantRef, expiresAt, at: now(), state: "pending" });
  await pushId("ywcardopen", trackingId);
}

// The card provider's answer for a buy: Completed pays once (only for the exact
// shillings quoted: never the buyer's words), Failed closes it, anything else
// stays pending for the next check.
export async function finishCardBuy(trackingId, { state, kes }) {
  const b = await getJSON(`ywcard:${trackingId}`);
  if (!b || b.state !== "pending") return b?.state || null;
  if (state !== "paid" && state !== "failed") return "pending";
  if (state === "paid" && Number(kes) !== b.kes) return "pending";
  if (state === "paid") {
    await credit({ walletId: b.walletId, sats: b.sats, kind: "buy", ref: `CARD-${trackingId}`, counterparty: "Card", meta: { kes: b.kes } });
    b.state = "paid";
  } else b.state = "failed";
  b.finishedAt = now();
  await setJSON(`ywcard:${trackingId}`, b);
  const { removeFromList } = await import("./store.js");
  await removeFromList("ywcardopen", [trackingId]);
  return b.state;
}

// ---- recovery by email: a confirmed address gets a one-time link (30 minutes)

const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/;
const normEmail = (s) => String(s || "").trim().toLowerCase();
// A known typo domain: hint once, and accept the same address when the owner
// confirms it really is theirs (some real domains look like typos). It says
// nothing about whether a wallet exists.
const typoCheck = (e, opts) => {
  const fix = emailTypo(e);
  if (fix && opts?.confirmTypo !== true) throw Object.assign(err(typoMessage(fix)), { typoHint: fix });
};
// Wallet mail goes to its owner only (no copies, links never logged: kind "wallet") and
// never names the handle or an amount: a mail scanner must not be able to tie this
// address to a public Lightning address, or learn what the wallet holds.
const mail = async (args) => {
  const { freeze, wallet, ...rest } = args;
  // A security email about a wallet carries a one-tap freeze link for it.
  if (freeze && rest.security) rest.text = `${rest.text}\n\n${await freezeLine(freeze)}`;
  const { sendEmail } = await import("./email.js");
  try {
    const rec = await sendEmail({ kind: "wallet", dept: "tech", ...rest });
    if (rec.status !== "sent" && wallet) alertMailMiss(wallet, rec);
    return rec;
  } catch (e) {
    if (wallet) alertMailMiss(wallet, { subject: rest.subject, status: `failed: ${e.message}` });
    throw e;
  }
};
// A wallet email that never went out raises one Stan alert (the admin email
// log already carries its row): recovery links, login codes and security
// notices must never fail silently. Never waited on: the reply never waits.
const alertMailMiss = (w, rec) => {
  import("./attacks.js").then((a) => a.recordAttack("wallet_email_failed",
    { where: `wallet ${w.handle}`, detail: `${rec.subject} (${rec.status})` })).catch(() => {});
};

// The freeze line every security email ends with: a single-use link, good for
// 7 days. The token is 256 random bits, stored hashed; opening the link needs
// no login, and the confirmation page names nothing about the account.
const FREEZE_DAYS = 7;
async function freezeLine(w) {
  const token = crypto.randomBytes(32).toString("base64url");
  await setJSON(`ywft:${sha(token)}`, { walletId: w.id, fh: sha(token), expiresAt: new Date(Date.now() + FREEZE_DAYS * 864e5).toISOString(), used: false });
  return `Freeze sending now with one tap: https://${DOMAIN()}/api/yebente/wallet/freeze?t=${token} Receiving still works.`;
}

// Freezing from an email link: sending stops and every phone is signed out,
// until the owner logs in again with full re-authentication. Idempotent: a
// used link answers the same without changing anything, and it can never
// unfreeze. Invalid or expired links answer false, without saying which.
export async function freezeWallet(token) {
  token = String(token || "");
  if (!/^[\w-]{20,128}$/.test(token)) return false;
  const h = sha(token);
  const rec = await getJSON(`ywft:${h}`);
  // The stored hash is compared in constant time, so a wrong guess learns nothing from how long it takes.
  if (!rec || !/^[0-9a-f]{64}$/.test(rec.fh || "") || !crypto.timingSafeEqual(Buffer.from(rec.fh, "hex"), Buffer.from(h, "hex"))) return false;
  const exp = Date.parse(rec.expiresAt);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  if (rec.used) return true;
  return withLedger(async () => {
    const cur = await getJSON(`ywft:${h}`);
    const exp2 = Date.parse(cur?.expiresAt);
    if (!cur || !Number.isFinite(exp2) || exp2 < Date.now()) return false;
    if (cur.used) return true; // lost the race: the other request already froze
    await setJSON(`ywft:${h}`, { ...cur, used: true }); // one use, kept till expiry for idempotent replays
    const w = await getJSON(`yw:${cur.walletId}`);
    if (w && !w.frozen) {
      await deleteKeys((w.tokens || []).map((t) => `yw:t:${t}`));
      w.tokens = []; w.epoch = (w.epoch || 0) + 1; // every session ends
      w.frozen = { at: now() };
      logEvent(w, "frozen", "Sending was frozen from an email link. Log in again to unfreeze it.");
      await setJSON(`yw:${w.id}`, w);
      warnOwner(w, "Ye₿ente: sending is frozen",
        "Hi,\n\nSending from your Ye₿ente wallet is now frozen, and every phone is signed out. Receiving still works.\n\nWasn't you? Your email may be compromised: recover your wallet with this email straight away, which signs every phone out.");
      import("./attacks.js").then((a) => a.recordAttack("wallet_frozen", { where: `wallet ${w.handle}`, detail: "sending frozen from an email link" })).catch(() => {});
    }
    return true;
  });
}

// Sets (or changes) the recovery email: pending until the link in the email is opened.
export async function setEmail(w, email, site, opts) {
  const e = normEmail(email);
  if (!EMAIL_RE.test(e) || e.length > 200) throw err("Please check the email address.");
  typoCheck(e, opts);
  const token = crypto.randomBytes(24).toString("base64url");
  await setJSON(`ywec:${sha(token)}`, { walletId: w.id, email: e, expiresAt: new Date(Date.now() + 48 * 3600e3).toISOString() });
  const fresh = await getJSON(`yw:${w.id}`);
  if (fresh.holdUntil && Date.parse(fresh.holdUntil) > Date.now()) throw err("The email can't change during the 24 hours after a recovery.", 423);
  if (fresh.email && fresh.email !== e) warnOwner(fresh, "Ye₿ente: someone asked to change your email",
    "Hi,\n\nSomeone with your phone and PIN asked to replace this email on your Ye₿ente wallet. Nothing changes unless the new address is confirmed.\n\nWasn't you? Open Ye₿ente, Settings: remove any phone you don't recognise.");
  logEvent(fresh, "email", "A new email was requested (not yet confirmed).");
  await setJSON(`yw:${w.id}`, { ...fresh, emailPending: e });
  await mail({ to: e, subject: "Confirm your Ye₿ente email", wallet: fresh,
    text: "Hi,\n\nConfirm this address so you can log in to your Ye₿ente wallet on a new phone, or recover it if you lose yours. The link works for 48 hours.\n\nDidn't ask for this? Ignore this email.",
    cta: { label: "Confirm my email", url: `${site}/api/yebente/wallet/email-confirm?t=${token}` } });
  return { emailPending: e };
}

export async function confirmEmail(token) {
  const key = `ywec:${sha(token)}`, rec = await getJSON(key);
  if (!rec || Date.parse(rec.expiresAt) < Date.now()) return false;
  const w = await getJSON(`yw:${rec.walletId}`);
  if (!w) return false;
  // A change on a wallet that already has an email: the new address takes
  // over 48 hours from now, not at once. Until then recovery and login keep
  // using the old address, and the old address (or a trusted phone) can cancel.
  // A first email has no old address to protect, so it counts at once.
  if (w.email && w.email !== rec.email) {
    const cancel = crypto.randomBytes(32).toString("base64url");
    const effectiveAt = new Date(Date.now() + 48 * 3600e3).toISOString();
    await setJSON(`ywex:${sha(cancel)}`, { walletId: w.id, fh: sha(cancel), newEmail: rec.email, expiresAt: effectiveAt });
    logEvent(w, "email", `An email change was confirmed. It takes effect ${effectiveAt.slice(0, 10)}.`);
    await setJSON(`yw:${w.id}`, { ...w, emailPending: rec.email, emailChange: { newEmail: rec.email, effectiveAt, cancelHash: sha(cancel) } });
    await deleteKeys([key]);
    warnOwner(w, "Ye₿ente: your email change is pending",
      `Hi,\n\nYour Ye₿ente wallet's email will change on ${new Date(effectiveAt).toUTCString().slice(5, 22)} UTC. Until then, recovery links and login codes keep coming to this address.\n\nWasn't you? Cancel the change now: https://${DOMAIN()}/api/yebente/wallet/email-change-cancel?t=${cancel}`);
    import("./attacks.js").then((a) => a.recordAttack("email_change_pending", { where: `wallet ${w.handle}`, detail: "an email change was confirmed and takes effect in 48 hours" })).catch(() => {});
    return true;
  }
  const ids = (await getJSON(`yw:e:${sha(rec.email)}`)) || [];
  await setJSON(`yw:e:${sha(rec.email)}`, [...new Set([...ids, w.id])].slice(-10));
  logEvent(w, "email", "Email confirmed.");
  await setJSON(`yw:${w.id}`, { ...w, email: rec.email, emailPending: null, emailConfirmedAt: now() });
  await deleteKeys([key]);
  return true;
}

// Email changes whose 48 hours are up: the new address takes over (server.mjs runs this every few minutes).
export async function effectiveEmailChanges() {
  const out = [];
  for (const w of await getMany("yw", await listIds("ywallets", 100000))) {
    if (!w?.emailChange || Date.parse(w.emailChange.effectiveAt) > Date.now()) continue;
    await withLedger(async () => {
      const cur = await getJSON(`yw:${w.id}`);
      const ch = cur?.emailChange;
      if (!ch || Date.parse(ch.effectiveAt) > Date.now()) return; // cancelled meanwhile, or already flipped
      const old = (await getJSON(`yw:e:${sha(cur.email)}`)) || [];
      await setJSON(`yw:e:${sha(cur.email)}`, old.filter((id) => id !== cur.id));
      const ids = (await getJSON(`yw:e:${sha(ch.newEmail)}`)) || [];
      await setJSON(`yw:e:${sha(ch.newEmail)}`, [...new Set([...ids, cur.id])].slice(-10));
      if (ch.cancelHash) await deleteKeys([`ywex:${ch.cancelHash}`]);
      cur.email = ch.newEmail; cur.emailPending = null; cur.emailChange = null; cur.emailConfirmedAt = now();
      logEvent(cur, "email", "The email change took effect.");
      await setJSON(`yw:${cur.id}`, cur);
      warnOwner(cur, "Ye₿ente: your email has changed",
        "Hi,\n\nThis address is now the email for your Ye₿ente wallet. Recovery links and login codes come here from now on.\n\nWasn't you? Recover your wallet with this email straight away, then change the address again.");
      import("./attacks.js").then((a) => a.recordAttack("email_change_effective", { where: `wallet ${cur.handle}`, detail: "an email change took effect after 48 hours" })).catch(() => {});
      out.push(cur.id);
    });
  }
  return { effective: out.length };
}

// Clearing a pending change (inside the ledger lock): the old address stays,
// and the cancel link dies with it.
async function dropEmailChange(w, via) {
  if (w.emailChange?.cancelHash) await deleteKeys([`ywex:${w.emailChange.cancelHash}`]);
  if (w.emailPending === w.emailChange?.newEmail) w.emailPending = null;
  w.emailChange = null;
  logEvent(w, "email", `The pending email change was cancelled (${via}).`);
  await setJSON(`yw:${w.id}`, w);
  import("./attacks.js").then((a) => a.recordAttack("email_change_cancelled", { where: `wallet ${w.handle}`, detail: `a pending email change was cancelled (${via})` })).catch(() => {});
}

// Cancelling a pending email change from a trusted phone: needs the PIN.
export async function cancelPendingEmailChange(w, pin) {
  return withLedger(async () => {
    const cur = await getJSON(`yw:${w.id}`);
    await checkPin(cur, pin);
    if (!cur.emailChange || Date.parse(cur.emailChange.effectiveAt) < Date.now()) throw err("No email change is pending.", 404);
    await dropEmailChange(cur, "on your phone");
    return { cancelled: true };
  });
}

// Cancelling from the link in the old address's mail: no login. The token is
// bound to the current pending change, so a superseded change's link is dead.
export async function cancelEmailChangeToken(token) {
  token = String(token || "");
  if (!/^[\w-]{20,128}$/.test(token)) return false;
  const h = sha(token);
  const rec = await getJSON(`ywex:${h}`);
  if (!rec || !/^[0-9a-f]{64}$/.test(rec.fh || "") || !crypto.timingSafeEqual(Buffer.from(rec.fh, "hex"), Buffer.from(h, "hex"))) return false;
  const exp = Date.parse(rec.expiresAt);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  return withLedger(async () => {
    const cur = await getJSON(`ywex:${h}`);
    const exp2 = Date.parse(cur?.expiresAt);
    if (!cur || !Number.isFinite(exp2) || exp2 < Date.now()) return false;
    const w = await getJSON(`yw:${cur.walletId}`);
    if (!w || w.emailChange?.newEmail !== cur.newEmail) return false;
    await dropEmailChange(w, "from the old address");
    return true;
  });
}

// A recovery link is live: the owner's other trusted phones see it until it
// is used, cancelled or expired. The wallet carries the latest one for the
// phones; the list of live token hashes is what a cancel invalidates.
async function notePendingRecovery(walletId, hash, expiresAt) {
  return withLedger(async () => {
    const live = ((await getJSON(`ywrp:${walletId}`)) || []).filter((p) => Date.parse(p.expiresAt) > Date.now());
    const at = now();
    await setJSON(`ywrp:${walletId}`, [...live, { h: hash, requestedAt: at, expiresAt }].slice(-5));
    const w = await getJSON(`yw:${walletId}`);
    if (w) {
      w.pendingRecovery = { requestedAt: at, expiresAt };
      logEvent(w, "recovery_sent", "A recovery link was sent to your email.");
      await setJSON(`yw:${walletId}`, w);
    }
  });
}

// Sends a one-time recovery link for every wallet confirmed with this email.
// Always answers the same, without waiting on the mail, so neither the reply nor its
// timing tells anyone whether an email has a wallet. The link's key travels after "#",
// so it never reaches any server log.
export async function requestEmailRecovery(email, site, opts) {
  const e = normEmail(email);
  if (!EMAIL_RE.test(e)) throw err("Please check the email address.");
  typoCheck(e, opts);
  const ws = (await getMany("yw", (await getJSON(`yw:e:${sha(e)}`)) || [])).filter((w) => w.email === e);
  const hold = num("YEBENTE_RECOVERY_HOLD_SATS", 1_000).toLocaleString("en-US");
  for (const w of ws) {
    const token = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 30 * 60e3).toISOString();
    await setJSON(`ywrt:${sha(token)}`, { walletId: w.id, expiresAt });
    await notePendingRecovery(w.id, sha(token), expiresAt);
    mail({ to: e, subject: "Recover your Ye₿ente wallet", wallet: w,
      text: `Hi,\n\nOpen this link on your new phone to recover your Ye₿ente wallet and choose a new PIN. It works once, for 30 minutes. Your other phones will be signed out, and for 24 hours at most ${hold} sats in total can be sent.\n\nForgot only your PIN? This is the way back. Just want to use a new phone and still know your PIN? Choose "Log in" in the app instead: nothing gets reset.\n\nDidn't ask for this? Ignore this email: nothing changes.`,
      cta: { label: "Recover my wallet", url: `${site}/yebente/#recover=${token}` },
      security: true, freeze: w }).catch(() => {});
  }
  return { sent: true };
}

export async function finishEmailRecovery({ token, pin, device }) {
  choosePin(pin);
  if (device) deviceKey(device);
  const key = `ywrt:${sha(token)}`;
  return withLedger(async () => {
    const rec = await getJSON(key);
    if (!rec || Date.parse(rec.expiresAt) < Date.now()) throw err("This recovery link has expired or was already used. Ask for a new one.", 410);
    const w0 = await getJSON(`yw:${rec.walletId}`);
    if (w0) pinUnused(w0, pin); // before the link is consumed: a reused PIN keeps the link alive
    await deleteKeys([key]); // one use
    // The phones stop showing this recovery, unless another link is still live.
    const live = ((await getJSON(`ywrp:${rec.walletId}`)) || []).filter((p) => p.h !== sha(token) && Date.parse(p.expiresAt) > Date.now());
    if (live.length) await setJSON(`ywrp:${rec.walletId}`, live); else await deleteKeys([`ywrp:${rec.walletId}`]);
    const w = await getJSON(`yw:${rec.walletId}`);
    await resetPin(w, pin, "Recovered by email: new PIN, other phones signed out, 24-hour hold.");
    w.pendingRecovery = live.length ? { requestedAt: live.at(-1).requestedAt, expiresAt: live.at(-1).expiresAt } : null;
    const access = await openOn(w, device);
    await setJSON(`yw:${w.id}`, w);
    return { w, access: await access.finish() };
  }).then(async ({ w, access }) => {
    warnOwner(w, "Your Ye₿ente wallet was recovered",
      "Hi,\n\nYour Ye₿ente wallet was just recovered on a new phone with this email, and a new PIN was set. Your other phones were signed out.\n\nIf this wasn't you, reply to this email straight away.");
    return { wallet: publicWallet(w), ...access };
  });
}

// ---- assisted recovery (no email, no words): a support case, checked by hand
// A locked-out owner files what the wallet already submitted: its handle, the
// payout phones it used, recent payments it remembers, its balance. Stanley
// checks those against the ledger and, on a match, reads a one-time code back
// over the contact the case names. At least three must match: the handle, a
// payout phone on file, a remembered payment (amount and counterparty), the
// balance within a fifth, the creation month. The code works once, for 30
// minutes, then a new PIN with the same guards as every recovery: other phones
// signed out, 24-hour hold, 1,000-sat cap, audit event. Never ask for the PIN
// or the words: anyone who had the words would not need this, and users must
// never learn to hand secrets to support. Case details are deleted on
// decision; only the decision stays. (Whitepaper section 1: a trusted step
// stays visible, minimal, and logged.)
const cleanCase = (v, n) => String(v || "").trim().slice(0, n);
export async function fileAssistedCase({ handle, contactKind, contact, phones, lastTx, balanceGuess }) {
  const h = cleanCase(handle, 40).toLowerCase();
  if (h.length < 2) throw err("Tell us your wallet name (the part before @).");
  const kind = contactKind === "phone" ? "phone" : contactKind === "inperson" ? "inperson" : "email";
  const c = cleanCase(contact, 200);
  if (kind !== "inperson" && c.length < 3) throw err("Tell us where to reach you.");
  if (kind === "email" && !EMAIL_RE.test(c)) throw err("Please check the email address.");
  const ph = String(phones || "").split(/[,;\n]/).map((x) => mobilePhone(x)).filter((x) => x && x.length >= 9).slice(0, 3);
  const tx = cleanCase(lastTx, 300);
  const bal = Math.max(0, Math.min(2100000000000000, Math.floor(Number(balanceGuess) || 0)));
  if (!ph.length && !tx && !bal) throw err("Tell us something the wallet already knows: a payout phone, a past payment, or its balance.");
  const id = newId();
  await setJSON(`ywac:${id}`, { id, handle: h, contactKind: kind, contact: kind === "inperson" ? "" : c,
    phones: ph, lastTx: tx, balanceGuess: bal, status: "open",
    at: now(), expiresAt: new Date(Date.now() + 7 * 86400e3).toISOString() });
  await pushId("ywacases", id);
  import("./attacks.js").then((a) => a.recordAttack("assisted_recovery_case",
    { where: `wallet ${h}`, detail: "an assisted recovery case was filed" })).catch(() => {});
  return { received: true };
}

async function openCase(caseId) {
  const c = await getJSON(`ywac:${caseId}`);
  if (!c || c.status !== "open" || Date.parse(c.expiresAt) < Date.now()) throw err("That case is closed or has expired.", 410);
  return c;
}

export async function approveAssistedCase(caseId, walletId) {
  const c = await openCase(caseId);
  const w = await getJSON(`yw:${walletId}`);
  if (!w) throw err("No wallet with that id.", 404);
  let code = "";
  for (let i = 0; i < 5; i += 1) { // the code alone finishes, so it must be unique
    const cnd = String(crypto.randomInt(10000000, 100000000));
    if (!(await getJSON(`ywacode:${sha(cnd)}`))) { code = cnd; break; }
  }
  if (!code) throw err("Try again in a minute.", 503);
  await setJSON(`ywacode:${sha(code)}`, { caseId: c.id, walletId: w.id, exp: Date.now() + 30 * 60e3 });
  c.status = "approved"; c.walletId = w.id; c.decidedAt = now();
  await setJSON(`ywac:${c.id}`, c);
  logEvent(w, "recovery", "Assisted recovery approved: a one-time code was read back over the case contact.");
  await setJSON(`yw:${w.id}`, w);
  return { code };
}

export async function denyAssistedCase(caseId, note) {
  const c = await openCase(caseId);
  c.status = "denied"; c.decidedAt = now(); c.note = cleanCase(note, 200);
  c.contact = ""; c.phones = []; c.lastTx = ""; c.balanceGuess = 0;
  await setJSON(`ywac:${c.id}`, c);
  return { denied: true };
}

export async function finishAssistedRecovery({ code, pin, device }) {
  choosePin(pin);
  if (device) deviceKey(device);
  const digits = String(code || "").replace(/\D/g, "");
  const key = `ywacode:${sha(digits)}`;
  const rec = await getJSON(key);
  if (!rec || rec.exp < Date.now()) throw err("That code is wrong or has expired. Ask support for a new one.", 400);
  return withLedger(async () => {
    const w = await getJSON(`yw:${rec.walletId}`);
    if (!w) { await deleteKeys([key]); throw err("That code is wrong or has expired. Ask support for a new one.", 400); }
    pinUnused(w, pin); // before the code is consumed: a reused PIN keeps the code alive
    await deleteKeys([key]); // one use
    await resetPin(w, pin, "Recovered with assisted support: new PIN, other phones signed out, 24-hour hold.");
    const access = await openOn(w, device);
    await setJSON(`yw:${w.id}`, w);
    const c = await getJSON(`ywac:${rec.caseId}`);
    if (c) {
      c.status = "completed"; c.decidedAt = now();
      c.contact = ""; c.phones = []; c.lastTx = ""; c.balanceGuess = 0;
      await setJSON(`ywac:${c.id}`, c);
    }
    return { wallet: publicWallet(w), ...(await access.finish()) };
  });
}

// The case next to the wallet it claims, for the side-by-side check.
export async function assistedCaseForAdmin(caseId) {
  const c = await getJSON(`ywac:${caseId}`);
  if (!c) throw err("No case with that id.", 404);
  const id = c.walletId || await getJSON(`yw:h:${String(c.handle || "").toLowerCase()}`);
  const w = id ? await getJSON(`yw:${id}`) : null;
  if (!w) return { kase: c, wallet: null };
  const entries = await history(w.id, 100);
  const phones = [...new Set(entries.filter((e) => e.kind === "send_mobile" && e.counterparty).map((e) => mobilePhone(e.counterparty)).filter((x) => x && x.length >= 9))];
  return { kase: c, wallet: { id: w.id, handle: w.handle, balance: w.balance, createdAt: w.createdAt,
    email: Boolean(w.email), devices: (w.devices || []).length, phones,
    recent: entries.slice(0, 5).map((e) => ({ at: e.at, kind: e.kind, sats: e.sats, counterparty: e.counterparty || "" })) } };
}

// ---- staying signed in on your own phone, safely
// Each phone that opens a wallet keeps a device key its browser can't export
// (WebCrypto ECDSA P-256 in IndexedDB); the server keeps only the public half.
// A session lasts 15 minutes of use (12 hours at most) and only while that phone
// is still on the wallet. Reopening the app needs the PIN (or fingerprint) AND the
// device key's signature over a one-time, 60-second challenge, so a copied token
// or a guessed PIN alone gets nowhere. Logging out only locks: the phone stays
// trusted. (Whitepaper section 2: what you own is proven by a signature.)
const SESSION_IDLE = 15 * 60e3, SESSION_MAX = 12 * 3600e3, MAX_DEVICES = 5;
const SESSIONS = new WeakMap(); // the wallet object loaded for a request -> its session
const DEVICE_ID = /^[\w-]{8,40}$/;

function deviceKey(spki) {
  let key;
  try { key = crypto.createPublicKey({ key: unb64u(spki), format: "der", type: "spki" }); } catch { throw err("This phone's security key isn't supported. Update your browser."); }
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw err("This phone's security key isn't supported. Update your browser.");
  return key;
}
// The owner's own security log (Settings): logins, phones, lock-outs, recoveries, email changes.
const logEvent = (w, kind, text) => { w.log = [{ at: now(), kind, text }, ...(w.log || [])].slice(0, 50); };

async function addDevice(w, spki) {
  deviceKey(spki);
  const id = newId(), devices = [...(w.devices || []), { id, spki: String(spki), at: now(), lastSeen: now() }];
  const dropped = devices.length > MAX_DEVICES ? devices.splice(0, devices.length - MAX_DEVICES) : [];
  w.devices = devices;
  await setJSON(`ywd:${id}`, w.id);
  if (dropped.length) await deleteKeys(dropped.map((d) => `ywd:${d.id}`));
  return id;
}
async function newSession(w, deviceId) {
  const token = crypto.randomBytes(32).toString("base64url");
  await setJSON(`yws:${sha(token)}`, { walletId: w.id, deviceId, epoch: w.epoch || 0, exp: Date.now() + SESSION_MAX, last: Date.now() });
  return token;
}
// Access for the phone opening the wallet: a device key and session (this app), or an
// old-style token (an app from before device keys). finish() runs once the wallet is saved.
async function openOn(w, device) {
  if (device) {
    const deviceId = await addDevice(w, device);
    return { finish: async () => ({ session: await newSession(w, deviceId), deviceId }) };
  }
  const token = crypto.randomBytes(24).toString("base64url");
  w.tokens = [...(w.tokens || []).slice(-4), sha(token)];
  return { finish: async () => { await setJSON(`yw:t:${sha(token)}`, w.id); return { token }; } };
}
// A PIN reset (email or recovery words): every phone, session, old token and fingerprint
// key goes, and for 24 hours only YEBENTE_RECOVERY_HOLD_SATS can leave in total.
// A recovery is full re-authentication, so it also lifts a freeze.
async function resetPin(w, pin, why) {
  pinUnused(w, pin); // first: a refused PIN changes nothing
  await deleteKeys([...(w.tokens || []).map((t) => `yw:t:${t}`), ...(w.devices || []).map((d) => `ywd:${d.id}`)]);
  w.tokens = []; w.devices = []; w.passkeys = []; w.frozen = null;
  w.epoch = (w.epoch || 0) + 1; // every session ends
  w.pinHistory = [w.pin, ...(w.pinHistory || [])].slice(0, 3);
  w.pin = pinHash(pin);
  w.failedPins = 0; w.lockedUntil = null;
  w.holdUntil = new Date(Date.now() + 24 * 3600e3).toISOString();
  w.recoveredAt = now();
  logEvent(w, "recovered", why);
}

// Unlock on a phone this wallet already trusts: a one-time challenge for its device key.
export async function unlockOptions(deviceId) {
  const walletId = DEVICE_ID.test(String(deviceId)) && (await getJSON(`ywd:${deviceId}`));
  const w = walletId && (await getJSON(`yw:${walletId}`));
  if (!w || !(w.devices || []).some((d) => d.id === deviceId)) throw err("This phone isn't signed in any more. Log in again.", 404);
  const challenge = crypto.randomBytes(32).toString("base64url");
  await setJSON(`ywuc:${deviceId}`, { challenge, exp: Date.now() + 60e3 });
  return { challenge, rpId: RP_ID(), credentials: (w.passkeys || []).map((p) => p.id) };
}
export const unlockMessage = (deviceId, challenge) => `yebente-unlock:${deviceId}:${challenge}`;

export async function unlock({ deviceId, signature, pin, passkey }) {
  const walletId = DEVICE_ID.test(String(deviceId)) && (await getJSON(`ywd:${deviceId}`));
  const c = walletId && (await getJSON(`ywuc:${deviceId}`));
  if (c) await deleteKeys([`ywuc:${deviceId}`]); // one use, whatever happens next
  if (!c || c.exp < Date.now()) throw err("That took too long. Try again.", 400);
  const w0 = await getJSON(`yw:${walletId}`), d0 = (w0?.devices || []).find((x) => x.id === deviceId);
  if (!d0) throw err("This phone isn't signed in any more. Log in again.", 404);
  let ok = false;
  try { ok = crypto.verify("sha256", Buffer.from(unlockMessage(deviceId, c.challenge)), { key: deviceKey(d0.spki), dsaEncoding: "ieee-p1363" }, unb64u(signature)); } catch { ok = false; }
  if (!ok) {
    import("./attacks.js").then((a) => a.recordAttack("passkey_forgery", { where: "wallet unlock", detail: "device signature didn't match" })).catch(() => {});
    throw err("This phone's security key didn't match. Log in again.", 403);
  }
  if (passkey) await checkPasskey(w0, passkey, c.challenge); // fingerprint instead of the PIN
  return withLedger(async () => {
    const w = await getJSON(`yw:${walletId}`), d = (w.devices || []).find((x) => x.id === deviceId);
    if (!d) throw err("This phone isn't signed in any more. Log in again.", 404);
    if (!passkey) await checkPin(w, pin); // the usual lock-outs apply
    // Logging in again on a phone trusted before the freeze lifts it: the device
    // key plus the PIN (or fingerprint) is the full re-authentication. A phone
    // added after the freeze, or a login on a new phone, never lifts it: with a
    // compromised email, that path is the attacker's. A full recovery lifts it instead.
    if (w.frozen && Date.parse(d.at || 0) < Date.parse(w.frozen.at)) {
      w.frozen = null;
      logEvent(w, "unfrozen", "Logged in again after a freeze: sending is back on.");
    }
    d.lastSeen = now();
    await setJSON(`yw:${w.id}`, w);
    return { wallet: publicWallet(w), session: await newSession(w, d.id) };
  });
}

// An app from before device keys: its old token plus the PIN moves this phone to a device key.
export async function moveToDeviceKey(w, legacyHash, { pin, device }) {
  deviceKey(device);
  return withLedger(async () => {
    const cur = await getJSON(`yw:${w.id}`);
    if (!(cur.tokens || []).includes(legacyHash)) throw err("Log in again.", 401);
    await checkPin(cur, pin);
    const deviceId = await addDevice(cur, device);
    cur.tokens = cur.tokens.filter((t) => t !== legacyHash);
    await deleteKeys([`yw:t:${legacyHash}`]);
    logEvent(cur, "device", "This phone now stays signed in with its own security key.");
    await setJSON(`yw:${cur.id}`, cur);
    return { wallet: publicWallet(cur), session: await newSession(cur, deviceId), deviceId };
  });
}

export const lockSession = (hash) => deleteKeys([`yws:${hash}`]);

export async function removeDevice(w, deviceId, pin, currentDeviceId) {
  return withLedger(async () => {
    const cur = await getJSON(`yw:${w.id}`);
    await checkPin(cur, pin);
    if (!(cur.devices || []).some((d) => d.id === deviceId)) throw err("That phone isn't on this wallet.", 404);
    cur.devices = cur.devices.filter((d) => d.id !== deviceId);
    await deleteKeys([`ywd:${deviceId}`]);
    logEvent(cur, "device_removed", deviceId === currentDeviceId ? "This phone was removed." : "Another phone was removed.");
    await setJSON(`yw:${cur.id}`, cur);
    return { devices: cur.devices.length };
  });
}

export const securityInfo = (w, currentDeviceId) => ({
  devices: (w.devices || []).map(({ id, at, lastSeen }) => ({ id, at, lastSeen, current: id === currentDeviceId })),
  olderDevices: (w.tokens || []).length, log: w.log || [], pendingRecovery: pendingShown(w),
});

// Cancelling a pending email recovery from a trusted phone: every live link
// dies at once. Needs the PIN, like removing a phone: whoever holds an
// unlocked session but not the PIN cannot cancel the owner's own recovery.
// Runs under the ledger lock, like finishing a recovery, so a cancel and a
// use racing each other cannot both succeed.
export async function cancelEmailRecovery(w, pin) {
  return withLedger(async () => {
    const cur = await getJSON(`yw:${w.id}`);
    await checkPin(cur, pin);
    const live = ((await getJSON(`ywrp:${cur.id}`)) || []).filter((p) => Date.parse(p.expiresAt) > Date.now());
    if (!live.length) {
      if (cur.pendingRecovery) { cur.pendingRecovery = null; await setJSON(`yw:${cur.id}`, cur); }
      await deleteKeys([`ywrp:${cur.id}`]);
      throw err("No recovery is in progress.", 404);
    }
    await deleteKeys(live.map((p) => `ywrt:${p.h}`));
    await deleteKeys([`ywrp:${cur.id}`]);
    cur.pendingRecovery = null;
    logEvent(cur, "recovery_cancelled", "A pending email recovery was cancelled. Its links no longer work.");
    await setJSON(`yw:${cur.id}`, cur);
    import("./attacks.js").then((a) => a.recordAttack("recovery_cancelled", { where: `wallet ${cur.handle}`, detail: "a pending email recovery was cancelled from a trusted phone" })).catch(() => {});
    return { cancelled: true };
  });
}

// Changing the PIN on a trusted phone: needs the current one, and the new one
// must not be the current one or any of the last 3. Old-style tokens end (a
// phone on an old app logs in again), device sessions stay. No hold: whoever
// changes it holds the phone and the old PIN.
export async function changePin(w, pin, newPin) {
  return withLedger(async () => {
    const cur = await getJSON(`yw:${w.id}`);
    await checkPin(cur, pin); // first: every guess counts, even with a weak new PIN
    choosePin(newPin);
    pinUnused(cur, newPin);
    await deleteKeys((cur.tokens || []).map((t) => `yw:t:${t}`));
    cur.tokens = [];
    cur.pinHistory = [cur.pin, ...(cur.pinHistory || [])].slice(0, 3);
    cur.pin = pinHash(newPin);
    logEvent(cur, "pin_changed", "The PIN was changed on one of your phones.");
    await setJSON(`yw:${cur.id}`, cur);
    warnOwner(cur, "Ye₿ente: your PIN was changed",
      "Hi,\n\nThe PIN for your Ye₿ente wallet was just changed on one of your phones.\n\nWasn't you? Someone with your old PIN changed it: recover your wallet with this email straight away, which signs every phone out and starts the 24-hour hold.");
    return { changed: true };
  });
}

// ---- logging in on a new phone: a one-time code by email FIRST, then the current PIN.
// The PIN is only checked once a valid code is presented, so nobody can guess PINs
// against the public Lightning handles; failures count against the code (3 tries),
// never against the owner, so a stranger can't lock anyone out. No PIN reset and no
// hold: whoever gets in holds both the email and the PIN.
export async function startLogin(email, opts) {
  const e = normEmail(email);
  if (!EMAIL_RE.test(e)) throw err("Please check the email address.");
  typoCheck(e, opts);
  const ws = (await getMany("yw", (await getJSON(`yw:e:${sha(e)}`)) || [])).filter((w) => w.email === e);
  for (const w of ws) {
    if ((await hit(`rl:yb:lc:${w.id}`, 86400)) > 10) { // at most 10 codes a day per wallet: the skip is logged, never silent
      const skipped = await (await import("./email.js")).logSkippedEmail({ to: e, subject: "Your Ye₿ente login code", status: "skipped: too many codes today" });
      alertMailMiss(w, skipped);
      continue;
    }
    const code = String(crypto.randomInt(10_000_000, 100_000_000));
    await setJSON(`ywlc:${sha(`${e}|${code}`)}`, { walletId: w.id, exp: Date.now() + 10 * 60e3, tries: 0 });
    mail({ to: e, subject: "Your Ye₿ente login code", wallet: w,
      text: `Hi,\n\nYour Ye₿ente login code is ${code}. Enter it with your PIN on the new phone. It works once.\n\nDidn't ask for this? Ignore this email: nobody can log in without your PIN as well.` }).catch(() => {});
  }
  // No confirmed wallet, but one waiting on this address: login codes only ever go to a
  // confirmed email, so say so to the address instead of sending nothing (the page
  // answers the same either way). No code, no link, no handle: just what to do next.
  if (!ws.length) {
    const pending = (await getMany("yw", await listIds("ywallets", 100000))).filter((w) => w?.emailPending === e && !w.email);
    for (const w of pending.slice(0, 3)) {
      if ((await hit(`rl:yb:lc:${w.id}`, 86400)) > 10) continue;
      mail({ to: e, subject: "Your Ye₿ente email isn't confirmed yet", wallet: w,
        text: "Hi,\n\nSomeone asked for a Ye₿ente login code for this address, but it hasn't been confirmed on the wallet yet, so no code can be sent.\n\nTo confirm it: open the email \"Confirm your Ye₿ente email\" and tap the button (it works for 48 hours). If it has expired, open Ye₿ente on the phone you set it up on, go to Settings, and enter this email again for a new link. Then ask for a login code again.\n\nNo phone with the wallet? Use your recovery words to open it on a new phone.\n\nDidn't ask for this? Ignore this email." }).catch(() => {});
    }
  }
  return { sent: true };
}

export async function finishLogin({ email, code, pin, device }) {
  deviceKey(device);
  const key = `ywlc:${sha(`${normEmail(email)}|${String(code || "").replace(/\D/g, "")}`)}`;
  const rec = await getJSON(key);
  if (!rec || rec.exp < Date.now()) throw err("That code is wrong or has expired. Ask for a new one.", 400);
  return withLedger(async () => {
    const w = await getJSON(`yw:${rec.walletId}`);
    if (!w || !pinOk(w, pin)) {
      rec.tries += 1;
      if (rec.tries >= 3) await deleteKeys([key]); else await setJSON(key, rec);
      import("./attacks.js").then((a) => a.recordAttack("pin_guessing", { where: "new-phone login", detail: `wrong PIN with a valid code (${rec.tries} of 3)` })).catch(() => {});
      throw err(rec.tries >= 3 ? "Wrong PIN. That code no longer works; ask for a new one." : "Wrong PIN.", 403);
    }
    await deleteKeys([key]); // one use
    const deviceId = await addDevice(w, device);
    logEvent(w, "login", "Logged in on a new phone with an email code and the PIN.");
    await setJSON(`yw:${w.id}`, w);
    warnOwner(w, "Ye₿ente: a new phone logged in",
      "Hi,\n\nA new phone just logged in to your Ye₿ente wallet with a code from this email and your PIN.\n\nWasn't you? On your own phone, open Settings and remove the phone you don't recognise.");
    return { wallet: publicWallet(w), session: await newSession(w, deviceId), deviceId };
  });
}

export const _internal = { withLedger, checkPin, spendable, record, sha, publicWallet };

// ---- fingerprint / face approval (WebAuthn passkeys kept on the phone)
// The phone signs a one-time challenge after the owner's fingerprint or face;
// the server checks that signature with the key saved when it was turned on
// (with the PIN). Nothing biometric ever leaves the phone.
class PasskeyPass { constructor(walletId) { this.walletId = walletId; this.used = false; } }
const RP_ID = () => DOMAIN().replace(/:\d+$/, "");
const ORIGIN = () => `https://${DOMAIN()}`;
const unb64u = (s) => Buffer.from(String(s || ""), "base64url");
const PASSKEY_ALGS = new Set([-7, -8, -257]); // ES256, Ed25519, RS256

export async function passkeyOptions(w) {
  const challenge = crypto.randomBytes(32).toString("base64url");
  await setJSON(`ywch:${w.id}`, { challenge, exp: Date.now() + 5 * 60e3 });
  return { challenge, rpId: RP_ID(), userId: Buffer.from(w.id).toString("base64url"), userName: `${w.handle}@${DOMAIN()}`, credentials: (w.passkeys || []).map((p) => p.id) };
}

async function takeChallenge(w) {
  const c = await getJSON(`ywch:${w.id}`);
  await deleteKeys([`ywch:${w.id}`]);
  if (!c || c.exp < Date.now()) throw err("The fingerprint request expired (it lasts a few minutes, once). Try again.");
  return c.challenge;
}

// A fingerprint answer that fails a check: said plainly, and kept for the Security watch.
const forged = (message) => Object.assign(err(message, 403), { forgery: true });

function checkClientData(b64, type, challenge) {
  let c;
  try { c = JSON.parse(unb64u(b64).toString("utf8")); } catch { c = null; }
  if (!c || c.type !== type) throw forged("The phone sent an unreadable fingerprint answer. Use the PIN.");
  if (c.origin !== ORIGIN()) throw forged("That fingerprint answer was made for a different website, so it was refused. Use the PIN.");
  if (c.challenge !== challenge) throw forged("That fingerprint answer was for an earlier request. Try again, or use the PIN.");
}

export async function addPasskey(w, { pin, id, publicKey, alg, clientDataJSON }) {
  const challenge = await takeChallenge(w);
  checkClientData(clientDataJSON, "webauthn.create", challenge);
  alg = Number(alg);
  if (!PASSKEY_ALGS.has(alg) || !/^[\w-]{16,400}$/.test(String(id || ""))) throw err("This phone's fingerprint key isn't supported.");
  try { crypto.createPublicKey({ key: unb64u(publicKey), format: "der", type: "spki" }); } catch { throw err("This phone's fingerprint key isn't supported."); }
  return withLedger(async () => {
    const cur = await getJSON(`yw:${w.id}`);
    await checkPin(cur, pin);
    cur.passkeys = [...(cur.passkeys || []).filter((p) => p.id !== id), { id, spki: String(publicKey), alg, count: 0, at: now() }].slice(-5);
    await setJSON(`yw:${cur.id}`, cur);
    warnOwner(cur, "Ye₿ente: fingerprint approval turned on",
      "Hi,\n\nFingerprint / face approval was just turned on for your Ye₿ente wallet on a phone.\n\nWasn't you? Open Ye₿ente, Settings: turn it off with your PIN, and remove any phone you don't recognise.");
    return { passkeys: cur.passkeys.length };
  });
}

export async function removePasskeys(w, pin) {
  return withLedger(async () => {
    const cur = await getJSON(`yw:${w.id}`);
    await checkPin(cur, pin);
    cur.passkeys = [];
    await setJSON(`yw:${cur.id}`, cur);
    return { passkeys: 0 };
  });
}

// Checks a signed approval from the phone; the result stands in for the PIN once.
// A failed signature, origin or counter check is recorded for the Security watch.
export async function passkeyPass(w, a) {
  try { return await checkPasskey(w, a, await takeChallenge(w)); } catch (e) {
    if (e.forgery) import("./attacks.js").then((m) => m.recordAttack("passkey_forgery", { where: `wallet ${w.handle}` })).catch(() => {});
    throw e;
  }
}
async function checkPasskey(w, a, challenge) {
  const pk = (w.passkeys || []).find((p) => p.id === a?.id);
  if (!pk) throw err("Fingerprint isn't set up for this wallet on this phone. Use the PIN.", 403);
  checkClientData(a.clientDataJSON, "webauthn.get", challenge);
  const auth = unb64u(a.authenticatorData);
  const rpHash = crypto.createHash("sha256").update(RP_ID()).digest();
  // Flags: 0x01 the owner was present, 0x04 the owner was verified (fingerprint, face or phone lock).
  if (auth.length < 37 || !auth.subarray(0, 32).equals(rpHash) || !(auth[32] & 0x01) || !(auth[32] & 0x04)) throw forged("Your phone didn't confirm it was you with a fingerprint, face or screen lock. Use the PIN.");
  const signed = Buffer.concat([auth, crypto.createHash("sha256").update(unb64u(a.clientDataJSON)).digest()]);
  let ok = false;
  try { ok = crypto.verify(pk.alg === -8 ? null : "sha256", signed, crypto.createPublicKey({ key: unb64u(pk.spki), format: "der", type: "spki" }), unb64u(a.signature)); } catch { ok = false; }
  if (!ok) throw forged("This phone's fingerprint key doesn't match the one saved for this wallet. Use the PIN, then turn fingerprint approval off and on again in Settings.");
  const count = auth.readUInt32BE(33);
  await withLedger(async () => {
    const cur = await getJSON(`yw:${w.id}`);
    const key = (cur.passkeys || []).find((p) => p.id === pk.id);
    // A counter that goes backwards means a copied key: refuse it.
    if (key && count && key.count && count <= key.count) throw forged("This fingerprint key looks copied to another device, so it was refused. Use the PIN, then turn fingerprint approval off and on again in Settings.");
    if (key && count) { key.count = count; await setJSON(`yw:${cur.id}`, cur); }
  });
  return new PasskeyPass(w.id);
}

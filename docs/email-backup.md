# Email backups for browser wallets

A browser ("Your Keys") wallet can save an encrypted copy of its
recovery words under an email address. Lose the phone, and the Restore
screen brings the wallet back with that email plus a backup password,
instead of only the twelve words on paper.

## Flow

1. Save (Settings, Email backup): the page derives an AES-GCM key from
   the backup password in the browser (PBKDF2, at least 10 characters),
   encrypts the words, and posts `{email, salt, iv, cipher, verifier}`
   to `POST /api/email-backup/store`. The verifier is a salted SHA-256
   of salt and password, used only to prove a later save knows the same
   password.
2. Confirm: a new or still-pending email gets a confirmation link by
   email, sent through the same mailer as custodial Ye₿ente
   (`lib/email.js`), with a 48-hour token stored hashed. The link opens
   a page with a button: GET never confirms (mail scanners prefetch
   links), POST `/api/email-backup/confirm` does. The backup is
   fetchable only after that tap, which also proves the inbox is really
   the owner's and stops anyone parking a junk blob under somebody
   else's address. Saving again with the same password reissues the
   link; saving over a confirmed backup needs the same password and
   stays confirmed.
3. Recover (Restore screen, Recover with email backup): the page posts
   the email to `POST /api/email-backup/fetch`, gets the ciphertext
   back, and decrypts it on the device with the backup password. A
   wrong password fails decryption on the device; the server never
   learns it either way. The PIN login screen links straight here when
   a backup email is saved on the device, so a forgotten PIN has one
   clear path back.

## Keys and storage

- Store: `~/.altradits-email-backups.json` (0600, atomic writes;
  override with `EMAIL_BACKUP_FILE`). It holds ciphertext, verifier and
  pending-token hashes only: never words, never passwords, never keys.
- Rate limits in memory: 10 stores and 20 fetches per minute per IP,
  30 confirmation attempts per hour per IP.
- Node stack only, like Lightning addresses: the static Apache stack
  cannot serve these routes.

## Limits, stated plainly

- The custodial Ye₿ente email recovery (`lib/ywallet.js`) resets a PIN
  on a wallet the server holds. It cannot restore a self-custody wallet,
  whose keys never leave the device, so this backup is a separate path
  that reuses only its mailer and its pending-until-confirmed pattern.
- Email alone is never enough: whoever holds the words, the backup
  password and the inbox can restore, and losing the words together
  with the backup password loses the backup too. That is the price of
  the server holding no key.

## Recovery-time status and resend

A confirmation link lives for 48 hours. A backup saved longer ago can
therefore sit pending with an expired link, and a locked-out user
cannot re-save it from Settings (that needs the wallet itself). To
avoid that dead end, the restore form follows the pattern used by
established wallets such as Muun, which send a fresh verification at
recovery time:

- `POST /api/email-backup/status` reports `none`, `pending` (with an
  `expired` flag) or `confirmed` for an email, rate limited like
  fetch. The form shows that state live as the email is typed.
- `POST /api/email-backup/resend` rotates in a fresh 48-hour
  confirmation token for a pending backup and emails it (per-address
  and per-IP rate limits). Confirmed and unknown addresses answer
  without mailing anything.
- Fetch failures carry codes (`not_found`, `unconfirmed`,
  `unconfirmed_expired`) so the form can show the resend action
  instead of a bare error. The password field gains a show/hide
  toggle and an inline 10-character check before any round trip.
The restore form keeps the password field and the Recover button
disabled until the status check reports the backup confirmed, shows
the state with a coloured accent (confirmed, pending, none), and
offers both Resend and an "I confirmed it, check again" action
directly under the email field. Returning to the tab re-checks the
state, so confirming in the inbox unlocks the form without retyping.

# Open pilot: demo-afternoon runbook

Date: 13 Dec 2026. For issue 742. Source of truth: docs/storefront.md.
Any individual artist can walk in and self-serve; no org middleman is
needed or asked. Stanley runs the afternoon.

## Before the artists arrive

1. Set the pilot switches in the host settings: ART to on,
   ART_MAX_MERCHANTS to 5, ART_HELP to the help contact.
2. Open /api/art/health. It must answer on true and full false.
3. Open /art/terms and confirm the studio terms version and fee section.
4. Keep the admin token ready. The readout below needs it.

## Per artist (about 20 minutes each)

1. On the artist phone, open /art and register: artist name, M-Pesa
   name as M-Pesa shows it, M-Pesa number, bio line, up to 5 works
   (title, KES price, kind, one fulfil line), settle choice, 6-digit
   PIN, then tick agree on the terms.
2. Open the buyer page at /a/<id>. Check the name, the story, the
   works list, and the QR.
3. Buy the cheapest work from a Lightning wallet. Wait for the
   receipt, then confirm it names the work, the exact KES, and the
   M-Pesa code. That matched receipt is the pilot's first proof.
4. Show the artist the savings line: ticket total, rail fee (actual
   1%), net received, and kept-extra versus the typical gallery split
   of 50%. Ask them to state their total out loud. Note the answer.
   It feeds kill rule 2 below.
5. Stop at five. The sixth signup is refused with "Studios are full
   for now." That refusal is the cap working, not a bug.

## Money facts to state out loud

Each work gets its own priced invoice. The buyer covers the 1% rail
fee on top in KES mode, so the artist nets the exact ticket KES.
Tando converts sats to M-Pesa at a named 1%. No platform fee in pilot.
Months with a completed sale raise one ART_FEE_KES invoice (default
200 KES). Quiet months bill nothing, ever.

## The 4-week keep-or-kill read

Read rule 1 from the records, never from memory:

GET /api/admin?view=artpilot with the admin token.

The reply lists each studio with trailing 28-day sales, shillings,
and kept-extra, plus totals and a kill line object. Rule 1 trips when
sales across the pilot are fewer than 3 in 4 weeks. Direct sats sales
settle outside us, so they count apart and never enter the totals.

Rule 2 stays human: ask each artist to state their total, and check
each answer against the readout. Any artist unable to state it trips
the rule.

## If the afternoon goes wrong

Pause: set ART off. Buyer pages refuse plainly. Records stay.
Release a bad signup: admin action ktown_release with the number frees
it for a fresh try. Payment entries stay, kept, never deleted.
Delete: admin action ktown_delete archives the record first, then
removes it. Nothing is lost silently.

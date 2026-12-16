# Trivia retirement runbook

Trivia moves real sats, so it retires in order: quiet, archive,
settle, remove. Each step states its exact check. Nothing is deleted
until Stanley confirms production is quiet. This doc stays as the
record after the code is gone.

## 1. Quiet (Stanley confirms)

No open games, locks, or pools. Run on the server, in the deployed
checkout, with the production store env (DATA_DIR as the service
sets it):

```
node --input-type=module -e "
const {gamesList}=await import('./lib/trivia-live.js');
const {listIds}=await import('./lib/store.js');
const games=await gamesList(200);
console.log('games:',games.map(g=>g.id+':'+g.status).join(', ')||'none');
console.log('open stakes:',(await listIds('trv:skopen',2000)).length);
console.log('open donor intents:',(await listIds('trv:donopen',2000)).length);
"
```

Quiet means: no game with status live or scheduled, zero open
stakes, zero open donor intents. Anything else stops here.

## 2. Archive (before any clean-up)

Payment records are never lost. Copy every `trv:*` key: on the file
store, copy the db.json to a dated backup and confirm the trivia
keys are inside; on Redis, export the `trv:*` keys the same way.
Re-import into a scratch copy and recount games, ledger entries,
stakes, and donor intents. The counts must match production.

## 3. Settle or refund

Only if step 1 found anything after a recheck: cancel open games
(admin `trivia_cancel`, which settles the donor side), settle or
cancel every open stake (admin `trivia_stake_settle` or
`trivia_stake_cancel`; expired locks refund on their own). Rerun
the step 1 queries. All zeros before moving on.

## 4. Remove

Single PR, full suite green, CI green:

- `lib/trivia.js`, `lib/trivia-donors.js`, `lib/trivia-ledger.js`,
  `lib/trivia-live.js`, `lib/trivia-stakes.js`, `api/trivia.js`
- `trivia.html`, `assets/trivia.js`, `docs/trivia.md`
- `test/trivia-*.test.mjs` (8 files)
- `server.mjs`: the `trivia\.html` PUBLIC entry and both route
  regexes; `.htaccess` rewrite; `sitemap.xml` entry
- `portfolio.html` trivia link; admin `trivia_*` actions and UI
- `node deploy/page-csp.mjs` after the page removal

Verify after deploy: `/trivia` 404s, no trivia route answers,
and the suite has no trivia file left.

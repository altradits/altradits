# Speed: CDN runbook (Phase 2 prep)

Prepared alongside the Phase 1 speed PR. Nothing here is switched on yet;
this is the exact setup to apply when the owner decides to put a CDN in
front of altradits.com. Steps need the owner's Cloudflare account and
registrar access. No secrets belong in this file.

## Why (measured baseline, Dec 2026)

- Time-to-first-byte is 0.28–0.39s on every URL, including tiny cached
  files: the shared Passenger/Apache origin behind nginx, with no edge
  cache. Every wallet API call pays the same floor.
- Phase 1 (shipped in-repo) fixed what the origin controls: subset WOFF2
  brand font (364KB to 121KB), cache tiers on both stacks (fonts immutable
  1y, images 30d, manifests 1d), WebP screenshots, /api/rates publicly
  cacheable for 30s, brotli in the Node stack, guarded mod_brotli in
  .htaccess, Link preload headers for the wallet font.
- What remains is geography: edge caching + HTTP/3. That needs a CDN.

## Decision the owner is making

A CDN terminates TLS at the edge, so custodial-wallet API traffic
(amounts, addresses, timing) passes through the CDN's systems. Keys never
travel to a server at all (self-custody bridge is localhost-only; the
hosted page talks to it via relay), so this is metadata trust, not key
custody. Rollback is always available: unproxy the DNS records.

## Setup (dashboard steps)

1. Create the zone for altradits.com; set the registrar nameservers to
   Cloudflare's. Turn the proxy ON (orange cloud) for altradits.com and
   www. Leave mail/DirectAdmin subdomains grey (DNS only).
2. SSL/TLS: Full (Strict). The origin already serves a valid certificate.
3. Force HTTPS: Always Use HTTPS + Automatic HTTPS Rewrites.
4. HTTP/3: ON. Tiered Cache: ON. Brotli stays default-on.
5. OFF, permanently: Rocket Loader and Auto Minify. Both rewrite HTML/JS
   and would break the hash-pinned Content-Security-Policy
   (deploy/page-csp.mjs pins). Polish: OFF initially (Phase 1 already
   ships WebP); revisit only with measurements.
6. Cache rules (in this order):
   - URI path starts with /api/ → Bypass cache.
   - URI path is /healthz → Bypass cache (the deploy workflow polls it
     for the live SHA; a cached answer breaks deploy confirmation).
   - URI path starts with /bridge/ → Bypass cache.
   - File extension in (css, js, mjs, png, jpg, jpeg, webp, svg, ico,
     woff2, ttf, webmanifest) → Eligible for cache, Edge TTL: Respect
     existing headers (origin already sets immutable/30d/1d tiers).
   - Everything else (HTML pages /yebente/ /self-custody/ /k/<id>):
     Eligible for cache, Edge TTL: 5 minutes.
7. Security rule for deploys: custom WAF rule — when URI path equals
   /api/deploy, Skip (Bot Fight Mode + managed rules for that request).
   The workflow POSTs with the X-Deploy-Secret header from GitHub
   Actions IPs; path-based skip avoids IP allowlists. This exact
   endpoint is what nginx 405'd three times in Dec 2026; the server
   cron remains the backup either way.
8. Purge on deploy: after adding two GitHub secrets (never committed):
   CF_API_TOKEN (Zone > Cache Purge > Purge by URLs/prefixes, scoped to
   this zone only) and CF_ZONE_ID. Add a step to
   .github/workflows/deploy.yml after "Trigger deploy on the server":
   POST https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/purge_cache
   with {"prefixes":["altradits.com/"]} (or per-URL list if purge-all
   limits bite on the free plan — check current limits at setup time).
   HTML TTL of 5 minutes bounds staleness even if a purge fails.

## Verify after switching

- curl -sI https://altradits.com/ twice: second response shows
  cf-cache-status: HIT and TTFB well under 0.35s.
- curl -s https://altradits.com/api/rates twice: cf-cache-status HIT
  on the second (30s s-maxage), content unchanged.
- Run one deploy (merge a trivial PR): workflow trigger reaches
  /api/deploy, healthz confirm passes against the new SHA, purge runs.
- Smoke: custodial wallet login + balance, hosted self-custody connect
  via relay, localhost bridges (unaffected: 127.0.0.1 never leaves the
  Mac), ktown pay page.
- Lighthouse home + /yebente/ before/after table in the PR that flips
  DNS. Keep the Phase 0 curl numbers as the baseline.

## Rollback

Cloudflare dashboard > DNS: set altradits.com and www back to DNS-only
(grey cloud), or restore the registrar nameservers. Origin config is
unchanged by a CDN; Phase 1 headers keep working either way.

## Later options

- Workers cache for /api/rates beyond origin s-maxage (only if measured
  need).
- Moving the Passenger origin to a VPS near the audience, lowering the
  dynamic-path latency floor the CDN cannot cache away.

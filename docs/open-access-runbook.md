# Open-access runbook: bots and LLM crawlers

Goal: anyone, any bot, and any LLM can read and index every public page.
Attribution is requested (not enforced) via `llms.txt` and the `robots.txt` header.
Sensitive endpoints (`/admin`, `/api/`, `/k/`) stay protected. See issue #720.

## 1. Deploy the two files
`robots.txt` and `llms.txt` live at the repo root and deploy with the site.
After deploy they must serve at:
- `https://altradits.com/robots.txt` (HTTP 200, `text/plain`)
- `https://altradits.com/llms.txt` (HTTP 200, `text/plain`)

## 2. Scope the server-side crawler blocks to sensitive paths (needs host access)
`robots.txt` alone does NOT unblock anything — it is advisory. The live server
also refuses AI crawler user-agents (observed 28 Nov 2026: GPTBot,
ChatGPT-User, ClaudeBot, and CCBot get HTTP 429, then a cPGuard
human-verification challenge on repeat hits). Change where those rules live:
- Remove or narrow the user-agent rule returning HTTP 429 for AI crawler names
  (nginx config or firewall rule) so it applies to `/admin`, `/api/`, and `/k/`
  only — not to public pages.
- In cPGuard WAF, allowlist AI crawler names (or switch that bad-bots category
  off) for public pages only. Keep brute-force (LFD), rate limiting, challenges,
  and any UA blocks fully on for `/admin`, `/api/`, and `/k/`.
- Lower the challenge sensitivity if real visitors report "Verify you are human."

## 3. Verify (from any machine)
```sh
for UA in "GPTBot/1.0" "ChatGPT-User/1.0" "ClaudeBot/1.0" "CCBot/2.0" "Googlebot/2.1" "Mozilla/5.0"; do
  printf '%-20s ' "$UA"
  curl -s -o /dev/null -w 'HTTP %{http_code} size=%{size_download}\n' -A "$UA" https://altradits.com/
done
curl -s https://altradits.com/robots.txt | head -5
curl -s https://altradits.com/llms.txt | head -5
```
Pass = every UA gets HTTP 200 with the real page (~29 KB, not 162 bytes and
not the 33 KB challenge page), and both files return 200.
Separately confirm the sensitive paths still refuse crawler UAs (429,
challenge, 401, or 404 — any non-content response is a pass there):
```sh
for P in /admin /api/ /k/; do
  printf '%-8s ' "$P"
  curl -s -o /dev/null -w 'HTTP %{http_code}\n' -A "GPTBot/1.0" "https://altradits.com$P"
done
```

Then ask Google to recrawl in Search Console, and re-test with an AI assistant:
"read https://altradits.com and summarise it" should now work.

## Notes
- `/admin`, `/api/`, and `/k/` stay disallowed for every crawler group (one
  shared group in `robots.txt`, so the named AI bots inherit the same Disallows)
  and stay behind the WAF's blocks and rate limits. Note `robots.txt` only asks
  polite bots to stay out — the firewall rules are the real protection.
- Attribution requests are voluntary: polite crawlers and most LLM tools honour
  `llms.txt`, but nothing can force a scraper to cite. The footer credit and
  `cite.html` stay as the on-page backstop.

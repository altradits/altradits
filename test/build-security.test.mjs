// Build-stage security guard: the rules learned in the October 2026 audit,
// checked on every test run (and in CI on every pull request), so a change
// can't quietly reopen a hole. A failure here names the rule and the fix.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";

const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const files = (dir, ext = /\.(m?js)$/) => fs.readdirSync(path.join(root, dir)).filter((f) => ext.test(f)).map((f) => `${dir}/${f}`);
const SERVER = [...files("lib"), ...files("api"), "server.mjs"];

test("every page carries its own up-to-date Content-Security-Policy (nginx sends pages without headers)", async () => {
  const { pages, withPolicy } = await import("../deploy/page-csp.mjs");
  for (const f of pages()) {
    const html = read(f);
    assert.equal(withPolicy(html), html, `${f}: policy missing or stale. Run: node deploy/page-csp.mjs`);
  }
  const yb = read("yebente/app/index.html");
  assert.match(yb, /http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self';/, "Ye₿ente's built page keeps its policy (rebuild: cd yebente && npm run build)");
  assert.match(fs.readdirSync(path.join(root, "yebente/app/assets")).filter((f) => f.endsWith(".js")).map((f) => read(`yebente/app/assets/${f}`)).join("\n"), /window\.top\s*!==\s*window\.self/, "Ye₿ente refuses to load inside a frame (built bundle)");
});

test("admin policy parity, Ye₿ente policy parity, gated job trigger, vendored pins", () => {
  const htaccess = read(".htaccess");
  const adminCsp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https:; frame-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
  assert.ok(htaccess.includes(`Header always set Content-Security-Policy "${adminCsp}"`), "admin.html gets the Node policy on Apache too (frame-ancestors included)");
  const stripFrame = (x) => x.replace(/frame-ancestors 'none';?/, "").replace(/;\s*$/, "").trim();
  const srv = read("server.mjs").match(/const YEBENTE_CSP = "([^"]+)"/)[1];
  const ht = read("yebente/app/.htaccess").match(/Content-Security-Policy "([^"]+)"/)[1];
  const meta = read("yebente/app/index.html").match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.equal(stripFrame(ht), stripFrame(srv), "Ye₿ente CSP: yebente/app/.htaccess copy drifted from server.mjs");
  assert.equal(stripFrame(meta), stripFrame(srv), "Ye₿ente CSP: built page meta copy drifted from server.mjs");
  assert.ok(read("server.mjs").includes("if (adminAuthed(req.headers.authorization)) dueJobs();"), "healthz runs due jobs only for the authenticated cron ping");
  assert.ok(read("deploy/cron.sh").includes("Authorization: Bearer $ADMIN_TOKEN"), "cron ping carries the admin token so due jobs still run");
  const sha256 = (f) => createHash("sha256").update(fs.readFileSync(path.join(root, f))).digest("hex");
  assert.equal(sha256("selfcustody/assets/spark-sdk.js"), "6def8bbbeff5cd656a604c448be83acd10c879604e9d03cba124717553a354d0", "vendored spark-sdk.js changed: update this pin in the same PR as the bundle (docs/spark-browser-wallet.md)");
  assert.equal(sha256("selfcustody/assets/qr-encoder.js"), "48f1b5041f46a814e3d0d7410c7ee2c67ddf72387a31cf199aa2453e59528525", "vendored qr-encoder.js changed: update this pin in the same PR as the bundle");
  assert.equal((read("selfcustody/index.html").match(/Anyone with that link can spend from the paired wallet\. Keep the link secret\./g) || []).length, 2, "auto-pair copy warns that anyone with the link can spend");
  assert.ok(htaccess.includes('Header always set Cross-Origin-Opener-Policy "same-origin"') && htaccess.includes('Header always set Permissions-Policy "camera=(), microphone=(), geolocation=()"'), "root Apache headers mirror the Node stack (wallet subfolders keep their camera override)");
});

test("every page refuses to load inside another site's frame (a meta policy can't forbid framing)", () => {
<<<<<<< HEAD
  for (const f of [...fs.readdirSync(root).filter((x) => x.endsWith(".html")), "ktown/index.html", "ktown/pay.html", "ktown/terms.html", "via-alpina/index.html", "via-alpina-v2/index.html"]) {
    const html = read(f), srcs = [...html.matchAll(/<script[^>]*\bsrc="\/((?:assets|ktown|via-alpina|via-alpina-v2)\/[\w.-]+\.js)(?:\?[\w=.-]*)?"/g)].map((m) => read(m[1])).join("\n");
=======
  for (const f of [...fs.readdirSync(root).filter((x) => x.endsWith(".html")), "ktown/index.html", "ktown/pay.html", "ktown/terms.html", "bluechat/index.html", "vuka/index.html", "via-alpina/index.html", "rent/index.html"]) {
    const html = read(f), srcs = [...html.matchAll(/<script[^>]*\bsrc="\/((?:assets|ktown|bluechat|vuka|via-alpina|rent)\/[\w.-]+\.js)(?:\?[\w=.-]*)?"/g)].map((m) => read(m[1])).join("\n");
>>>>>>> origin/main
    assert.match(html + srcs, /window\.top !== window\.self/, `${f}: add the frame check at the top of its script`);
    assert.match(html, /<script src="\/assets\/report\.js"><\/script>/, `${f}: the Security watch reporter is missing (run: node deploy/page-csp.mjs)`);
  }
});

test("pages have no inline event handlers or javascript: links (the policy would block them, and they invite injection)", () => {
<<<<<<< HEAD
  for (const f of [...fs.readdirSync(root).filter((x) => x.endsWith(".html")), "ktown/index.html", "ktown/pay.html", "ktown/terms.html", "via-alpina/index.html", "via-alpina-v2/index.html", "yebente/app/index.html"]) {
=======
  for (const f of [...fs.readdirSync(root).filter((x) => x.endsWith(".html")), "ktown/index.html", "ktown/pay.html", "ktown/terms.html", "bluechat/index.html", "vuka/index.html", "via-alpina/index.html", "rent/index.html", "yebente/app/index.html"]) {
>>>>>>> origin/main
    const html = read(f);
    assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=\s*["']/i, `${f}: move the inline handler into the page script`);
    assert.doesNotMatch(html, /href\s*=\s*["']\s*javascript:/i, `${f}: no javascript: links`);
  }
});

// Direct fetch() calls in server code, each to a fixed, configured service. Anything a
// visitor or an outside reply can point somewhere goes through lib/netsafe.js publicFetch
// (public IPs only, checked at connect time). A new fetch() here fails until it is
// either moved to publicFetch or reviewed and added with its reason.
const FIXED_FETCH = {
  "lib/store.js": ["REST_URL"], // Upstash, from the environment
  "lib/lightning.js": ["url", '"https://open.er-api.com/v6/latest/USD"', "`${base}/fee-estimates`", "`${base}/v1/fees/recommended`", "`${base}/address/${address}`", "`${base}/address/${address}/txs`", "`${base}/blocks/tip/height`"], // price and mempool APIs (CHAIN_APIS)
  "lib/email.js": ['"https://api.resend.com/emails"'],
  "services/tracker/lib/tracker.js": ["`https://api.github.com${path}`"], // GitHub's public API, a constant host
  "lib/refresh.js": ["`https://api.github.com${path}`"], // same public API for the refresh loop; paths built from logged repo+number only
  "server.mjs": ['`${process.env.TRACKER_SERVICE_URL || "http://127.0.0.1:8642"}/api/tracker`', '`${process.env.DEVELOPER_SERVICE_URL || "http://127.0.0.1:8643"}${url.pathname}${url.search}`', '`${process.env.DEVELOPER_SERVICE_URL || "http://127.0.0.1:8643"}/v1/admin/pump-webhooks`'], // tracker + Developer API services on loopback
  "lib/stan.js": ['`${process.env.TRACKER_SERVICE_URL || "http://127.0.0.1:8642"}/api/tracker`'], // Stan's report reads the tracker service
  "lib/builder-reminder.js": ['`${base}/api/tracker?user=${encodeURIComponent(github)}`'], // student reminders read each student's tracker service payload
  "api/trackersub.js": ['`${base}/api/tracker?user=${encodeURIComponent(github)}`'], // activation and view read the student's tracker service payload
  "api/admin.js": ["`${base}${path}`"], // Developer service on loopback; path is one of two fixed literals, host from env only
  "api/yebente.js": ["`${DARAJA()}/oauth/v1/generate?grant_type=client_credentials`", "`${DARAJA()}${path}`"], // Safaricom
  "lib/mpesa-b2c.js": ["`${BASE()}/oauth/v1/generate?grant_type=client_credentials`", "`${BASE()}${path}`"], // Safaricom B2C (fixed hosts, #510)
  "lib/vuka.js": ["`${DARAJA_PROD_BASE}/oauth/v1/generate?grant_type=client_credentials`", "`${DARAJA_PROD_BASE}${endpointPath}`"], // Vuka live Safaricom Daraja production API (fixed host)
  "lib/pesapal.js": ["`${BASE()}/api/Auth/RequestToken`", "`${BASE()}/api/Transactions/SubmitOrderRequest`", "`${BASE()}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(trackingId)}`"], // Pesapal, sandbox or live by setting
  "lib/yebente-bridge.mjs": ["u", "current", "`${MEMPOOL_API}/v1/prices`", '"https://api.kraken.com/0/public/Ticker?pair=XBTUSD"', '"https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd"', '"https://www.bitstamp.net/api/v2/ticker/btcusd"', '"https://blockchain.info/ticker"', '"https://open.er-api.com/v6/latest/USD"'], // Self-Custody bridge: current is the loopback-http LNURL hop only (guardedUrl admits http for loopback names, no credentials; every non-loopback hop uses publicFetch) behind the loopback+token gate; the rest are fixed public price feeds for /api/rates
};
// The first argument of a call, brackets and template braces balanced.
function firstArg(src, i) {
  let depth = 0, out = "";
  for (; i < src.length; i++) {
    const c = src[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { if (depth === 0) break; depth--; }
    else if (c === "," && depth === 0) break;
    out += c;
  }
  return out.trim();
}
test("server code only fetches fixed services directly; everything else uses the public-address guard", () => {
  for (const f of SERVER) {
    if (f === "lib/netsafe.js") continue;
    const src = read(f).replace(/^\s*\/\/.*$/gm, "");
    const calls = [...src.matchAll(/(?<![\w.])fetch\(/g)].map((m) => firstArg(src, m.index + m[0].length));
    for (const arg of calls) assert.ok((FIXED_FETCH[f] || []).includes(arg), `${f}: fetch(${arg}) — use publicFetch from lib/netsafe.js for any address others can influence, or add it to FIXED_FETCH with its reason`);
  }
});

// Public endpoints are rate-limited. These are the reviewed exceptions.
const NO_LIMIT_OK = {};
test("every public API file has rate limits (or a reviewed reason)", () => {
  for (const f of files("api")) {
    if (NO_LIMIT_OK[f]) continue;
    assert.match(read(f), /\b(hit|peek)\(/, `${f}: add per-visitor and site-wide limits with hit() from lib/store.js`);
  }
});

test("secrets are never logged, compared with ===, or made with Math.random", () => {
  const SECRET = /process\.env\.[A-Z_]*(TOKEN|SECRET|KEY|MACAROON|PASS|PASSWORD)\b/;
  for (const f of SERVER) {
    const lines = read(f).split("\n");
    lines.forEach((l, i) => {
      const logged = l.match(/console\.(?:log|error|warn|info)\((.*)$/)?.[1];
      if (logged) assert.doesNotMatch(logged, SECRET, `${f}:${i + 1} logs a secret`);
      assert.doesNotMatch(l, /(===|!==)\s*process\.env\.[A-Z_]*(TOKEN|SECRET)\b|process\.env\.[A-Z_]*(TOKEN|SECRET)\s*(===|!==)/, `${f}:${i + 1}: compare secrets with safeEqual (constant time)`);
      assert.doesNotMatch(l, /Math\.random\(/, `${f}:${i + 1}: use node:crypto for anything random on the server`);
    });
  }
});

test("money: a Lightning payment is refunded only on the node's own final answer", () => {
  const ln = read("lib/lightning.js");
  const pay = ln.slice(ln.indexOf("export async function payInvoice"), ln.indexOf("// What the node can send right now"));
  const failed = [...pay.matchAll(/status: "failed"/g)].length;
  assert.equal(failed, 2, "payInvoice: \"failed\" only when sending is off or the node says FAILED; every other answer is \"unknown\"");
  assert.match(pay, /p\.status === "FAILED"\) return \{ status: "failed"/);
  const yw = read("lib/ywallet.js");
  assert.match(yw, /if \(Date\.now\(\) - Date\.parse\(p\.at\) < SETTLE_AFTER\) continue;/, "reconcilePayments leaves payments that may still be on their way alone");
});

test("Bitcoin-history guards stay in place (confirmations by amount, 21M cap, description hash, solvency)", () => {
  const ln = read("lib/lightning.js"), yw = read("lib/ywallet.js"), srv = read("server.mjs");
  assert.match(ln, /export const confirmationsFor = \(sats\) => \(sats >= 10_000_000 \? 6 : sats >= 1_000_000 \? 3 : 1\)/, "confirmation tiers (whitepaper section 11)");
  assert.match(ln, /num_confirmations\) >= depth/, "the node's own record must be as deep as the amount requires");
  assert.match(yw, /sats > MAX_MONEY\) throw err\("That amount isn't possible\."\)/, "credits capped at 21 million BTC");
  assert.match(yw, /bolt11DescriptionHash\(pr\)/, "LNURL invoices must match the description hash");
  assert.match(srv, /checkSolvency\(\)/, "the hourly solvency check runs");
});

test("access: no code joins records or hands over a portal on an unconfirmed email", () => {
  for (const f of SERVER) {
    const src = read(f);
    assert.doesNotMatch(src, /portalToken\s*=\s*(prior|other|existing|match)\w*\.portalToken/, `${f}: a portal link goes only to its owner`);
    assert.doesNotMatch(src, /\.leadId\s*=\s*lead\.id;[\s\S]{0,80}mergedInto/, `${f}: records are merged by Stanley in the admin, not on a typed email`);
  }
});

test("tests never load project modules before moving into their temporary folder", () => {
  // Static imports run before any statement, so they would open the repository's own .data store.
  for (const f of fs.readdirSync(path.join(root, "test")).filter((x) => x.endsWith(".test.mjs"))) {
    const src = read(`test/${f}`);
    if (!/process\.chdir\(/.test(src)) continue;
    assert.doesNotMatch(src, /^import\s[^;]*from\s+["']\.\.\/(lib|api|data)\//m, `test/${f}: import project modules with await import() after process.chdir()`);
  }
});

test("every Markdown file at the top level is denied to the web server", () => {
  const deny = read(".htaccess").match(/<FilesMatch "\^\(([^"]+)\)\$">/)[1];
  for (const f of fs.readdirSync(root).filter((x) => x.endsWith(".md")))
    assert.ok(new RegExp(`^(${deny})$`).test(f), `${f}: add it to the FilesMatch deny list in .htaccess`);
});

test("signing stays available as a manual check; merges and CI no longer gate on it, and no bot LND does not use is wired in", () => {
  assert.match(read(".github/allowed_signers"), /^altradits@gmail\.com namespaces="git" ssh-ed25519 /m, "a trusted signing key");
  assert.match(read("deploy/verify-commits.sh"), /TRUST_ROOT=82af92edd92c61cadc124ee33c0095d77274182b/, "the trust root never moves backwards");
  assert.doesNotMatch(read("deploy/cron.sh"), /sh deploy\/verify-commits\.sh/, "the deploy no longer gates on signatures (removed 2026-12-18)");
  assert.match(read("deploy/verify-commits.sh"), /deploy\/verify-sshsig\.mjs" "\$c" "\$SIGNERS"/, "servers with old OpenSSH verify signatures in Node");
  assert.doesNotMatch(read(".github/workflows/test.yml"), /verify-commits/, "CI no longer gates on signed commits (removed 2026-12-18)");
  assert.match(read(".githooks/pre-push"), /force-push/, "the local gate refuses force-pushes to main");
  for (const f of fs.readdirSync(path.join(root, ".github/workflows")).filter((x) => x.endsWith(".yml")))
    assert.doesNotMatch(read(`.github/workflows/${f}`), /\bwrite\b/, `.github/workflows/${f}: no workflow has write access`);
  for (const f of [".github/dependabot.yml", ".github/labeler.yml", ".github/workflows/labeler.yml", ".github/workflows/welcome.yml", ".github/workflows/stale.yml"])
    assert.ok(!fs.existsSync(path.join(root, f)), `${f}: removed 2026-12-18, LND uses none of these bots (#828)`);
});

test("no AI co-authors: the check runs in CI, before every push and on every commit message", () => {
  assert.match(read(".github/workflows/test.yml"), /sh deploy\/no-ai-coauthor\.sh HEAD/, "CI checks every commit");
  assert.match(read(".github/workflows/test.yml"), /fetch-depth: 0/, "CI sees the whole history");
  assert.match(read(".githooks/pre-push"), /no-ai-coauthor\.sh/, "the local gate checks pushed commits");
  assert.match(read(".githooks/commit-msg"), /no-ai-coauthor\.sh --message/, "the commit-msg hook checks each message");
});

test("every top-level folder is either public on purpose or denied to the web server", () => {
<<<<<<< HEAD
  const PUBLIC = new Set(["assets", "ktown", "ndalashi", "selfcustody", "via-alpina", "via-alpina-v2"]); // pages' own scripts, styles and images; kTown, Ndalashi, Self-Custody and Via Alpina hold only web content
=======
  const PUBLIC = new Set(["assets", "ktown", "ndalashi", "selfcustody", "bluechat", "vuka", "via-alpina", "rent"]); // pages' own scripts, styles and images; kTown, Ndalashi, Self-Custody, BlueChat and Vuka hold only web content
>>>>>>> origin/main
  const DOTDENIED = [".git", ".data", ".github", ".claude", ".agents", ".githooks"]; // each has a 404 deny in the root .htaccess, asserted here so a new folder cannot slip past a generic skip
  const htaccess = read(".htaccess");
  for (const d of DOTDENIED) assert.ok(htaccess.includes("RedirectMatch 404 ^/\\" + d + "(?:/|$)"), d + "/: root .htaccess must 404 it");
  assert.ok(htaccess.includes("RedirectMatch 404 ^/tmp(?:/|$)"), "tmp/: cron runtime folder must 404 on Apache");
  // Only folders a commit can ship are guarded here. Untracked top-level
  // folders (local tooling state such as .muse/, generated output) vary
  // per machine and made this test fail locally while CI stayed green;
  // staged files count as tracked, and without git the old walk stands.
  let tracked = null;
  try { tracked = new Set(execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean).map((f) => f.split("/")[0])); } catch { tracked = null; }
  for (const d of fs.readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name)) {
    if (PUBLIC.has(d) || DOTDENIED.includes(d) || d === "node_modules" || d === "tmp") continue; // node_modules gets deploy/deny.htaccess on the server
    if (tracked && !tracked.has(d)) continue; // untracked local folder: nothing a commit ships, nothing to deny
    const ht = path.join(root, d, ".htaccess");
    assert.ok(fs.existsSync(ht) && /Require all denied/.test(fs.readFileSync(ht, "utf8")), `${d}/: add an .htaccess that denies the web server (copy deploy/deny.htaccess), or list it as public here`);
  }
  assert.match(read("deploy/cron.sh"), /deny\.htaccess node_modules\/\.htaccess/, "dependencies stay unservable");
});

test("Meta client talks only to the configured Model API", () => {
  const m = read("lib/meta.js");
  assert.match(m, /https:\/\/api\.meta\.ai\/v1/, "default Model API base");
  assert.match(m, /Authorization.*Bearer/, "Bearer key auth, never in the URL");
  assert.doesNotMatch(m, /httpFetch\(`http/, "every call goes through BASE()");
});

test("AI status names its provider and model", () => {
  assert.match(read("lib/ai.js"), /provider: aiProvider\(\), model: aiModel\(\)/, "aiStatus reports who is thinking");
  assert.doesNotMatch(read("assets/admin.js"), /Anthropic key works/, "the dashboard shows the active provider, not a fixed name");
});

test("no secrets committed: keys, tokens, macaroons or private keys in any tracked file", async () => {
  const { execFileSync } = await import("node:child_process");
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter((f) => f && !/\.(png|jpe?g|gif|ico|woff2?|ttf|pdf|zip|mp4|mov|webm|m4v)$/i.test(f) && !f.startsWith("yebente/app/assets/"));
  const PATTERNS = [
    ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{20,}/],
    ["Resend key", /\bre_[A-Za-z0-9]{20,}/],
    ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
    ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
    ["private key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
    ["LND macaroon", /\b0201036c6e64[0-9a-f]{40,}/i],
    ["Upstash token", /\bA[A-Za-z0-9]{40,}=*\b(?=.*upstash)/i],
  ];
  for (const f of tracked) {
    let text;
    try { text = fs.readFileSync(path.join(root, f), "utf8"); } catch { continue; }
    for (const [what, re] of PATTERNS) assert.doesNotMatch(text, re, `${f}: looks like a committed ${what}. Remove it, rotate it, and keep it in the host's settings`);
  }
  assert.ok(!tracked.some((f) => /(^|\/)\.env(\..*)?$/.test(f) && !f.endsWith(".example")), "no .env file is tracked");
});

test("site copy uses no em-dashes (house style: a full stop, comma or colon reads plainer)", () => {
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
  const targets = [
    ...fs.readdirSync(root).filter((x) => x.endsWith(".html")),
    "server.mjs",
    ...walk("lib").filter((f) => f.endsWith(".js")),
    ...walk("api").filter((f) => f.endsWith(".js")),
    ...walk("data").filter((f) => f.endsWith(".js")),
    ...walk("ktown").filter((f) => /\.(html|js|css)$/.test(f) && !f.includes("qrcode-generator-")),
    ...walk("ndalashi").filter((f) => /\.(html|js)$/.test(f)),
    ...walk("bluechat").filter((f) => /\.(html|js|css)$/.test(f)),
    ...walk("vuka").filter((f) => /\.(html|js|css)$/.test(f)),
    ...walk("via-alpina").filter((f) => /\.(html|js|css)$/.test(f)),
<<<<<<< HEAD
    ...walk("via-alpina-v2").filter((f) => /\.(html|js|css)$/.test(f)),
=======
    ...walk("rent").filter((f) => /\.(html|js|css)$/.test(f)),
>>>>>>> origin/main
    "assets/till-core.js",
  ];
  for (const f of targets) assert.doesNotMatch(read(f), /—/, `${f}: replace the em-dash with a full stop, comma or colon`);
});

test("visitors reach us through /contact: no hello@ address on public pages", () => {
  for (const f of fs.readdirSync(root).filter((x) => x.endsWith(".html") && x !== "admin.html")) {
    assert.doesNotMatch(read(f), /hello@altradits\.com/, `${f}: link /contact (with ?topic=) instead of the email address`);
  }
  assert.equal((read("admin.html").match(/hello@altradits\.com/g) || []).length, 1, "only the receipt letterhead keeps the business address");
  assert.match(read("llms.txt"), /altradits\.com\/contact/, "llms.txt points at the contact form");
});

test("publicity: money keywords in the homepage title, large-image cards with the wallet screenshot, honest app schema", () => {
  const home = read("index.html");
  for (const w of ["wallet", "bitcoin", "free"]) {
    assert.match(home, new RegExp(`<title>[^<]*${w}`, "i"), `homepage title names ${w}`);
    assert.match(home, new RegExp(`og:title" content="[^"]*${w}`, "i"), `homepage og:title names ${w}`);
  }
  const pages = fs.readdirSync(root).filter((x) => x.endsWith(".html") && x !== "admin.html");
  for (const f of pages) {
    const html = read(f);
    assert.match(html, /og:image" content="https:\/\/altradits\.com\/assets\/social-card\.png"/, `${f}: shares the site social card (now the kTown card)`);
    assert.match(html, /og:image:width" content="1200"/, `${f}: card width declared`);
    assert.match(html, /twitter:card" content="summary_large_image"/, `${f}: large-image card`);
    assert.match(html, /theme-color" content="#EEF2F6"/, `${f}: theme color set`);
  }
  const app = JSON.parse(home.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema\.org","@type":"SoftwareApplication".*?\})<\/script>/)[1]);
  assert.ok(app.screenshot && app.featureList && app.sameAs.includes("https://github.com/altradits/yebente"), "app schema carries screenshot, featureList and the repo");
  const sm = read("sitemap.xml");
  assert.match(sm, /<loc>https:\/\/altradits\.com\/yebente\/<\/loc>/, "sitemap lists the wallet (slashed canonical)");
  for (const loc of [...sm.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])) {
    assert.match(sm, new RegExp(`<loc>${loc}<\\/loc><lastmod>20\\d\\d-\\d\\d-\\d\\d<\\/lastmod>`), `sitemap dates ${loc}`);
  }
  const llms = read("llms.txt");
  assert.match(llms, /\/yebente\/#create/, "llms.txt points AI answers at wallet creation");
});

test("Ye₿ente installs as an app: manifest linked and served with icons on both stacks", () => {
  const head = read("yebente/app/index.html");
  assert.match(head, /rel="manifest" href="\/yebente\/manifest\.webmanifest"/, "app links its manifest");
  assert.match(head, /theme-color" content="#141117"/, "app theme color matches its surface");
  assert.match(head, /apple-touch-icon" href="\/yebente\/icons\/icon-192\.png"/, "app has an iOS icon");
  const man = JSON.parse(read("yebente/app/manifest.webmanifest"));
  assert.equal(man.start_url, "/yebente/app/");
  for (const icon of man.icons) assert.ok(fs.existsSync(path.join(root, "yebente/app", icon.src)), `manifest icon ships: ${icon.src}`);
  assert.ok(fs.existsSync(path.join(root, "yebente/app/manifest.webmanifest")), "rebuilt app ships the manifest (rebuild: cd yebente && npm run build)");
  const srv = read("server.mjs"), ht = read(".htaccess");
  assert.match(srv, /yebente\\\/app\\\/\(\?:[^)]*manifest\\.webmanifest[^)]*icons\\\/\[\\w\.-\]\+/, "Node serves the manifest and icons");
  assert.match(srv, /manifest\\.webmanifest\|sw\\.js\|\(\?:assets\|fonts\|icons\)/, "Node maps the manifest, worker and icons paths");
  assert.match(ht, /\^yebente\/\(\(assets\|fonts\|icons\)\//, "Apache maps the icons path too");
  assert.match(ht, /\^yebente\/manifest\\.webmanifest\$/, "Apache maps the manifest too");
  assert.match(read("yebente/app/.htaccess"), /AddType application\/manifest\+json \.webmanifest/, "Apache serves the manifest MIME type");
});

test("Wavelength restore: localhost endpoint, relay-excluded, output never echoed", () => {
  const bridge = read("lib/yebente-bridge.mjs");
  assert.ok(bridge.includes("/^\\/bridge\\/[a-z0-9_-]+\\/restore$/"), "relay guard drops restore paths before forwarding");
  assert.ok(bridge.includes('if (req.yeSealed) return json(res, 403'), "sealed relay envelopes can never restore");
  const seg = bridge.slice(bridge.indexOf('action === "restore"'), bridge.indexOf('action === "balance"'));
  assert.ok(seg.includes('"--mnemonic-file"') && seg.includes('"--recover"') && seg.includes('"--password-stdin"'), "restore runs wavecli create from a mnemonic file with the password on stdin");
  assert.ok(!seg.includes("waveJson("), "restore never returns raw wavecli output (it can carry the mnemonic)");
  assert.ok(seg.includes("WALLET_STATE_READY"), "restore refuses when the wallet already exists");
  const page = read("selfcustody/index.html");
  assert.ok(page.includes('id="restoreBtn"') && page.includes('id="restoreBlock"'), "local page carries restore controls");
  assert.ok(page.includes("rb2.hidden = false"), "restore controls appear only after a local bridge session");
});

test("Self-Custody wallet: hashed CSP on both stacks, manifest and worker served, bridge stays loopback-only", () => {
  const head = read("selfcustody/index.html");
  assert.match(head, /rel="manifest" href="\/self-custody\/manifest\.webmanifest"/, "Self-Custody links its manifest");
  assert.match(head, /apple-touch-icon" href="\/self-custody\/icons\/icon-192\.png"/, "Self-Custody has an iOS icon");
  assert.match(head, /window\.top !== window\.self/, "Self-Custody refuses to load inside a frame");
  const man = JSON.parse(read("selfcustody/manifest.webmanifest"));
  assert.equal(man.start_url, "/self-custody/");
  assert.equal(man.scope, "/self-custody/");
  for (const icon of man.icons) assert.ok(fs.existsSync(path.join(root, "selfcustody", icon.src)), `Self-Custody manifest icon ships: ${icon.src}`);
  const srv = read("server.mjs");
  const csp = srv.match(/const SELFCUSTODY_CSP = "([^"]+)";/)?.[1];
  assert.ok(csp && csp.includes("script-src 'self'") && csp.includes("'sha256-") && csp.includes("'wasm-unsafe-eval'") && !csp.includes("'unsafe-inline'") && !csp.includes("'unsafe-eval'"), "Self-Custody scripts are hash-pinned plus same-origin bundles and WASM signing, no unsafe-inline or bare unsafe-eval");
  assert.ok(read("selfcustody/.htaccess").includes(csp), "Apache carries the same Self-Custody policy");
  const inlineHashes = (tag) => [...head.matchAll(new RegExp(`<${tag}(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi"))].map((m) => `sha256-${createHash("sha256").update(m[1]).digest("base64")}`);
  const pinnedScripts = (csp.match(/script-src ([^;]+);/)?.[1].match(/sha256-[A-Za-z0-9+/=]+/g) || []).sort();
  assert.deepEqual(pinnedScripts, inlineHashes("script").sort(), "Self-Custody script pins match the page inline scripts exactly");
  for (const h of inlineHashes("style")) assert.ok(csp.includes(`'${h}'`), `Self-Custody style pin current: ${h}`);
  assert.match(head, /if \(!st \|\| st === "COMPLETE"\) return true;/, "Activity keeps completed entries");
  assert.match(head, /k === "DEPOSIT" \|\| k === "EXIT"/, "Activity keeps deposits and exits visible in every state");
  assert.match(head, /return k === "SEND" && st === "PENDING";/, "Activity keeps pending sends (funds reserved leaving)");
  assert.match(head, /#pair=\(\[\^&\]\+\)/, "pairing link in the URL fragment is accepted");
  assert.match(head, /autoPairBtn/, "one-click hosted pairing button ships");
  assert.match(head, /refreshSavedLoginUi/, "saved login on this device is shown");
  assert.match(head, /removeItem\("ye-relay-pair"\)/, "unpair clears the saved pairing");
  assert.match(head, /if \(!S\.token && !relayState\) return;/, "QR loads for relay-paired sessions");
  assert.match(head, /blocked-seed/, "seed-like clipboard text is blocked locally");
  assert.match(head, /addEventListener\("paste"/, "paste into Send is classified locally");
  assert.match(head, /S\.booted/, "bridge boot binds listeners once");
  assert.match(head, /stagedPair/, "foreign pairing links are staged, not auto-saved");
  assert.match(read("lib/yebente-bridge.mjs"), /yeSealed/, "session token requires sealed or loopback socket marker");
  const styleBlock = head.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] || "";
  assert.equal((styleBlock.match(/\{/g) || []).length, (styleBlock.match(/\}/g) || []).length, "inline style braces balance");
  assert.match(head, /amtParam/, "receive amount link prefills the amount field");
  const custodialShell = read("yebente/app/index.html");
  assert.ok(custodialShell.includes('id="holdChoice"'), "custodial shell shows the hold choice card");
  assert.ok(custodialShell.includes("/yebente/assets/hold-choice.js"), "hold choice dismiss script loads from self assets");
  assert.ok(fs.existsSync(path.join(root, "yebente/app/assets/hold-choice.js")), "hold choice script file ships");
  assert.ok(read(".htaccess").includes("self-custody/manifest\\.webmanifest$ selfcustody/manifest.webmanifest"), "Apache maps the Self-Custody manifest");
  const bridge = read("lib/yebente-bridge.mjs");
  assert.ok(bridge.includes('process.env.YEBENTE_BRIDGE === "1"'), "bridge is opt-in");
  assert.ok(bridge.includes("127.0.0.1"), "bridge Host guard stays loopback-only");
  assert.ok(bridge.includes("x-ye-bridge-token"), "bridge token gate stays");
  assert.ok(bridge.includes("segwitAddressOk"), "bridge validates segwit checksums server-side");
  assert.ok(srv.includes("YEBENTE_BRIDGE=1"), "server names the bridge opt-in");
  assert.ok(bridge.includes("timingSafeEqual"), "bridge token compare is constant-time");
  assert.ok(bridge.includes("BRIDGE_NETWORK"), "bridge network is explicit env, not hardcoded");
  assert.ok(bridge.includes("YEBENTE_BRIDGE_MAINNET"), "mainnet needs its explicit opt-in switch");
  assert.ok(fs.existsSync(path.join(root, "lib/boltz.mjs")), "Boltz client module ships beside the bridge");
  const boltz = read("lib/boltz.mjs");
  assert.ok(boltz.includes("BOLTZ_API") && boltz.includes("api.boltz.exchange"), "Boltz base URL is the BOLTZ_API env seam with the public default");
  assert.ok(!boltz.includes("referralId"), "Boltz create omits affiliate fields entirely");
  assert.ok(bridge.includes("BOLTZ_API") && bridge.includes("findBoardingAddress") && bridge.includes("body.boltz === true"), "bridge Boltz branch re-derives the boarding address from the daemon, never the client");
  assert.ok(head.includes("recvBolt11") && head.includes("{ boltz: true, amt: amt2 }"), "Receive create asks the bridge for a Boltz invoice by amount only");
  assert.ok(head.indexOf('var recvBolt11 = "", recvBoltTimer = null;') > -1 && head.indexOf('var recvBolt11 = "", recvBoltTimer = null;') < head.indexOf("function recvQrTextFor(addr)"), "BOLT11 state lives in the outer scope beside recvQrTextFor (its only reader)");
  assert.ok(head.includes('id="recvKindOnchainBtn"') && head.includes('id="recvKindLnBtn"') && head.includes('id="recvLnHint"'), "Receive amount page offers an explicit on-chain or Lightning invoice choice with a minimum hint");
  assert.ok(head.includes('recvKind === "ln" && amt2 > 0 && S.boardAddr'), "A Lightning invoice is minted only when the receiver picked Lightning");
  assert.ok(head.includes("lnMinHint") && head.includes("recvLnTooSmall"), "Lightning minimum hint and create gating ship with the page");
  assert.ok(head.includes("function recvDisplayTextFor(addr)") && head.includes("function setRecvOut(text, qrText, boardText)"), "the address under the QR matches the QR type while the pill keeps the on-chain equivalent");
  assert.ok(head.includes('id="recvReqAmt"') && head.includes('reqAmtEl.textContent = fmt(S.boardAmt) + " sats"') && head.includes('#recvBalance { position: absolute'), "the centred QR amount is what the QR requests and the balance sits top-right");
  assert.ok(head.includes('balAmt.textContent = fmt(S.confirmed) + " sats"') && head.includes('balEl.hidden = true;') && !head.includes('balEl.textContent = t("availableWord")'), "Receive balances show sats top-right with no equivalent and no Available noise line");
  assert.ok(srv.includes('rel.startsWith("/yebente/app/fonts/")') && srv.includes("max-age=2592000") && srv.includes("immutable"), "static tiers: fonts immutable a year, images a month (Node stack)");
  assert.ok(read(".htaccess").includes('Header set Cache-Control "public, max-age=31536000, immutable"') && read(".htaccess").includes("max-age=2592000"), "Apache stack mirrors the font/image cache tiers");
  assert.ok(head.includes("/self-custody/fonts/BananaYeti-Extrabold.woff2") && custodialShell.includes("/yebente/fonts/BananaYeti-Extrabold.woff2"), "both wallets preload the subset WOFF2 brand font");
  assert.ok(bridge.includes("s-maxage=30"), "rates feed is edge-cacheable for 30s (success only; errors stay no-store)");
  assert.ok(head.includes('logoEl.setAttribute("href", "/assets/logo.png")') && head.includes("qrModules * 0.58") && read("selfcustody/sw.js").includes('"/assets/logo.png"'), "QR centre plate carries the full Altradits wordmark logo at the same occlusion area as the old glyph (shared logo file, CODE-05)");
  const sparkOriginRes = [/connect-src[^;]*0\.spark\.lightspark\.com/, /connect-src[^;]*2\.spark\.flashnet\.xyz/, /connect-src[^;]*api\.lightspark\.com/, /connect-src[^;]*spark-operator\.breez\.technology/, /connect-src[^;]*mempool\.space/];
  assert.ok(sparkOriginRes.every((re) => re.test(srv)) && srv.includes("'wasm-unsafe-eval'") && srv.includes("script-src 'self'"), "self-custody CSP admits only the pinned Spark origins plus same-origin scripts and WASM (Node stack)");
  assert.ok(sparkOriginRes.slice(0, 2).every((re) => re.test(read("selfcustody/.htaccess"))) && read("selfcustody/.htaccess").includes("'wasm-unsafe-eval'"), "Apache stack mirrors the Spark CSP origins and WASM allowance");
  assert.ok(head.includes('id="sparkCreateBtn"') && head.includes('id="screen-spark-create"') && head.includes('id="screen-spark-restore"') && head.includes('S.backend === "spark"') && head.includes('id="sparkSettings"') && head.includes('id="feesBlock"'), "browser Spark wallet screens and backend switch are wired into Your Keys");
  assert.ok(head.includes('id="activityClose"') && head.includes('id="activityHandle"') && head.includes("backdrop-filter: blur(16px)") && !head.includes("#screen-home.activity-open .actions { display: none; }"), "Activity is a glass sheet over home; Receive and Send stay visible");
  assert.match(head, /function enterSparkMode\(\) \{[\s\S]*?setActivityOpen\(false\)/, "entering the browser wallet lands on home with Activity closed");
  assert.ok(head.includes('boardText = lnurlForName(claimedLn) || boardText || text') && head.includes('recvKind !== "onchain"') && head.includes('text = claimedLn ? claimedLn + "@altradits.com" : S.sparkAddr;') && head.includes("sparkAddress: await a.sparkAddress()"), "browser wallet Receive reveals the claimed Lightning address under the QR (the Spark address when no name is claimed) while the pill below stays");
  assert.ok(srv.includes('url.pathname.startsWith("/api/lnaddr/")') && srv.includes('url.pathname.startsWith("/.well-known/lnurlp/")') && read("lib/lightning-address.mjs").includes("receiverIdentityPubkey") && read("package.json").includes('"@buildonspark/spark-sdk": "0.17.0"'), "Lightning address routes mint delegated Spark invoices for registered pubkeys");
  assert.ok(head.includes('id="sparkLnClaim"') && head.includes('id="sparkLnName"') && head.includes("registerLightningAddress"), "browser wallet Settings can claim a Lightning address");
  assert.ok(read("lib/lightning-address.mjs").includes("walletByHandle") && read("lib/lightning-address.mjs").includes("if (!pubkey) return false;"), "Spark names never shadow custodial or kTown Lightning addresses");
  assert.ok(srv.includes('rel.startsWith("/selfcustody/assets/") && rel.endsWith(".js") ? "public, max-age=0, must-revalidate"'), "first-party wallet scripts revalidate instead of pinning for a year");
  assert.ok(head.includes('id="screen-spark-pin"') && head.includes('id="sparkPinGo"') && head.includes('id="sparkLockBtn"') && head.includes('id="sparkSetup"') && head.includes('id="setupStepWords"') && head.includes("PBKDF2") === false, "browser wallet has PIN login, logout, and setup checklist screens");
  assert.ok(read("selfcustody/assets/spark-wallet.js").includes("PBKDF2") && read("selfcustody/assets/spark-wallet.js").includes("hasPinWallet") && read("selfcustody/assets/spark-wallet.js").includes("unlockWithPin"), "PIN unlock derives its key on device and stored wallets can require it");
  assert.ok(read("selfcustody/assets/spark-wallet.js").includes("ye-spark-wallet") && read("selfcustody/assets/spark-wallet.js").includes("AES-GCM") && !read("selfcustody/assets/spark-wallet.js").includes('fetch("/bridge'), "Spark adapter keeps encrypted words on device and never posts to a bridge");
  assert.ok(head.includes('id="sparkPinEmail"') && head.includes("invoiceNoAmountHint") && head.includes("previewLightning(inv2, amt2 || parseAmtInput") && head.includes("Connect to the internet and try again"), "borrowed Ye₿ente flows: PIN login offers email-backup recovery, offline errors read plainly, amountless invoices ask for an amount");
  assert.ok(read("yebente/choose.html").includes('data-choice="custodial"') && read("yebente/choose.html").includes('data-choice="yourkeys"') && read("yebente/choose.html").includes('href="/"'), "Ye₿ente entry offers the wallet choice with a logo back home");
  assert.ok(srv.includes('"/yebente/choose.html"') && srv.includes('"/yebente/app/index.html"') && read(".htaccess").includes("^yebente/app/?$") && read("yebente/app/sw.js").includes('"/yebente/app/"'), "Node and Apache serve the choice at /yebente and the custodial app at /yebente/app");
  assert.ok(!head.includes('id="modeSwitch"') && head.includes("screen-home.prelogin") && head.includes('data-i18n="keysIntro"') && head.includes('id="bridgeTools"') && head.includes('data-i18n="keysRestoreHint"') && !head.includes('data-i18n="choiceCustodialT"'), "self-custody pre-login has no wallet debate or balance block; the choice lives at /yebente");
  assert.ok(head.includes("#screen-send.confirming") && head.includes("@media (max-height: 760px)"), "send review step replaces the form and short screens compact, so main screens fit without scrolling");
  assert.ok(read("selfcustody/assets/spark-sdk.js").startsWith("/* @buildonspark/spark-sdk 0.17.0"), "Spark SDK bundle is the pinned vendored browser build");
  assert.ok(head.includes('id="sparkEmailSave"') && head.includes('id="sparkRecoverGo"') && head.includes("saveEmailBackup") && head.includes("recoverEmailBackup"), "browser wallet Settings saves an email backup and Restore can recover with it");
  assert.ok(srv.includes('url.pathname.startsWith("/api/email-backup/")') && read("lib/email-backup.mjs").includes("pendingHash") && read("lib/email-backup.mjs").includes("confirmBackupToken") && read("lib/email-backup.mjs").includes("sendEmail"), "email backups stay pending until the inbox confirms, reusing the custodial mailer");
  assert.ok(srv.includes('".webp": "image/webp"'), "WebP MIME is explicit on the Node stack (octet-stream would be refused under nosniff)");
  const relay = read("lib/relay.mjs");
  assert.ok(relay.includes("MAX_PAYLOAD"), "relay caps payload size");
  assert.ok(relay.includes("timingSafeEqual"), "relay auth compares in constant time");
  assert.ok(relay.includes('RELAY === "1"'), "relay is opt-in");
  assert.ok(bridge.includes("ye-relay1:"), "bridge issues ye-relay1 pairing strings");
  assert.ok(bridge.includes("/bridge/relay-pair"), "bridge pairing endpoint stays");
  assert.ok(head.includes("ye-relay1"), "self-custody page carries the relay pairing path");
  assert.ok(head.includes('if (!relayState && S.backend !== "spark")'), "boot skips the localhost session gate when paired or in browser wallet mode");
  assert.ok(head.includes('id="networkBadge"'), "page carries a network badge element");
  assert.ok(!head.includes("networkMainnet"), "no mainnet badge line (removed at Stanley's direction)");
  assert.ok(head.includes("networkSignet") && head.includes('S.network !== "mainnet"'), "badge warns on Signet test coins only");
  assert.ok(head.includes(".home-activity > * { width: min(calc(100% - 0.5rem), 26.5rem); margin-inline: auto; }"), "activity sheet content uses the same centered column as the app shell");
  assert.equal((head.match(/scrollbar-gutter: stable/g) || []).length, 3, "every scrolling area (screens, activity sheet, settings rail) reserves the scrollbar gutter so it never covers text");
  assert.ok(!bridge.includes('"--network=signet"'), "no hardcoded Signet network remains in the bridge");
  assert.ok(!bridge.includes('x-ye-bridge-token"] !== TOKEN'), "no plain token equality remains in the bridge");
  assert.ok(head.includes("New to self-custody"), "wallet screen names the newcomer join path");
  assert.match(head, /href="https:\/\/altradits\.com\/yebente\/"/, "custodial wallet link stays for joiners (slashed, never the redirecting no-slash URL)");
  assert.equal((head.match(/id="currencySelect"/g) || []).length, 1, "exactly one currency select on the page");
  assert.ok(!head.includes("menuCurrencySelect"), "drawer currency duplicate is gone");
  assert.ok(!head.includes('id="sendDone"'), "send Done duplicate exit is gone");
  assert.ok(!head.includes('data-i18n="connectStep'), "connect step narration is gone");
  assert.equal((head.match(/aria-label="Wallet type"/g) || []).length, 0, "no wallet-type switcher on the self-custody page (the choice lives at /yebente)");
  const custodial = read("yebente/app/index.html");
  assert.equal((custodial.match(/aria-label="Wallet type"/g) || []).length, 1, "one wallet-type switcher on the custodial app");
  assert.ok(custodial.includes('href="/self-custody/"'), "custodial app links back to your keys");
  assert.ok(custodial.includes('aria-current="page"'), "custodial is the active switcher side there");
});

test("Self-Custody CSV export neutralises spreadsheet formula cells", () => {
  const page = read("selfcustody/index.html");
  const m = page.match(/var esc = function \(v\) \{[\s\S]*?\n    \};/);
  assert.ok(m, "selfcustody page defines the CSV escaper");
  const esc = new Function(`${m[0]}; return esc;`)();
  assert.equal(esc("=2+5+cmd"), "'=2+5+cmd");
  assert.equal(esc("-evil"), "'-evil");
  assert.equal(esc("@SUM(A1:A9)"), "'@SUM(A1:A9)");
  assert.equal(esc("  =cmd"), "'  =cmd");
  assert.equal(esc("-10000"), "-10000", "plain signed numbers stay data");
  assert.equal(esc("+42"), "+42");
  assert.equal(esc('a,"b'), '"a,""b"', "ordinary quoting is preserved");
});

test("rate-limit identity can't be spoofed: the socket address is passed in and trusted over forwarded headers", () => {
  const srv = read("server.mjs"), http = read("lib/http.js");
  assert.match(srv, /"x-remote-addr": req\.socket\.remoteAddress/, "server.mjs: pass the connected address into every API request");
  assert.match(http, /x-remote-addr/, "lib/http.js: read the connected address");
  assert.match(http, /Ignore them and use the connected address|forged X-Forwarded-For/, "lib/http.js: ignore forwarded headers on a direct connection");
});

test("live-server URLs never come from visitor headers, static answers only GET/HEAD, and symlinks can't escape the site", () => {
  const srv = read("server.mjs");
  assert.match(srv, /if \(SERVER\) \{\s*\n\s*const host = \(process\.env\.SITE_URL/, "server.mjs publicUrl: pin the host to SITE_URL on the live server");
  assert.match(srv, /Static content answers only GET and HEAD/, "server.mjs: refuse POST/PUT/DELETE to static paths with 405");
  assert.match(srv, /realpathSync\(file\)\.startsWith\(ROOT_REAL/, "server.mjs sendStatic: refuse symlinks that leave the site");
  assert.match(srv, /"Permissions-Policy": "camera=\(\), microphone=\(\), geolocation=\(\)"/, "server.mjs SECURITY: deny camera, microphone and geolocation by default");
  assert.match(srv, /"Permissions-Policy": "camera=\(self\), microphone=\(\), geolocation=\(\)"/, "server.mjs Ye₿ente: allow the camera only for the wallet app itself");
});

test("links rendered as href come only from trusted hosts, and QR pictures carry no scripts", () => {
  assert.match(read("services/tracker/lib/tracker.js"), /typeof i\.html_url === "string"[\s\S]{0,80}github\\.com\\/, "services/tracker/lib/tracker.js: only GitHub's own addresses become links");
  assert.match(read("services/tracker/lib/tracker.js"), /typeof r\.html_url === "string"[\s\S]{0,80}github\\.com\\/, "services/tracker/lib/tracker.js: review addresses are checked too, with the pull request as fallback");
  assert.match(read("services/tracker/lib/tracker.js"), /`https:\/\/github\.com\/\$\{(LEARNING_REPO|learningRepo)\}/, "services/tracker/lib/tracker.js: log proof links are built from a constant or the validated username, never API text");
  const qr = read("lib/lightning.js").slice(read("lib/lightning.js").indexOf("export async function qrSvg"));
  assert.match(qr, /startsWith\("<svg"\)/, "lib/lightning.js qrSvg: check the picture starts with <svg");
  assert.match(qr, /<script\|on\\w\+/, "lib/lightning.js qrSvg: refuse scripts and event handlers in the SVG");
  assert.match(qr, /<style\|<foreignObject\|href\|url\\\(\|data:/, "lib/lightning.js qrSvg: refuse styles, foreign objects and any link but the inline logo");
  assert.match(read("lib/lightning.js"), /const QR_LOGO_HREF = \/<image href="data:image\\\/png;base64,\[A-Za-z0-9\+\/\]\+=\{0,2\}"\//, "lib/lightning.js qrSvg: the only allowed link is an inline base64 PNG");
  assert.match(qr, /errorCorrectionLevel: "H"/, "lib/lightning.js qrSvg: level H, so the centre logo never breaks a scan");
});

test("every wallet read that can ask the node or confirm an email is rate-limited", () => {
  const yb = read("api/yebente.js");
  assert.match(yb, /rl:yb:emailcf/, "api/yebente.js confirmEmailPost: limit confirmation attempts per network");
  assert.match(yb, /rl:yb:me:/, "api/yebente.js wallet/me: limit balance checks per wallet");
  assert.match(yb, /rl:yb:invq:/, "api/yebente.js wallet/invoice: limit settlement checks per wallet");
  assert.match(yb, /rl:yb:freeze:/, "api/yebente.js freezePost: limit freeze-link guesses per network");
});

test("email changes wait 48 hours, cancellable from the old address or a phone", () => {
  const yw = read("lib/ywallet.js");
  const confirm = yw.slice(yw.indexOf("export async function confirmEmail"));
  assert.match(confirm, /emailChange: \{ newEmail: rec\.email, effectiveAt/, "lib/ywallet.js confirmEmail: a change waits instead of swapping at once");
  assert.match(confirm, /48 \* 3600e3/, "lib/ywallet.js confirmEmail: the wait is 48 hours");
  assert.match(yw, /export async function effectiveEmailChanges/, "lib/ywallet.js: a sweeper flips due changes");
  const cancel = yw.slice(yw.indexOf("export async function cancelPendingEmailChange"));
  assert.match(cancel, /await checkPin\(cur, pin\)/, "lib/ywallet.js cancelPendingEmailChange: cancelling from a phone needs the PIN");
  const yb = read("api/yebente.js");
  assert.match(yb, /rl:yb:emailcx:/, "api/yebente.js emailChangeCancelPost: limit cancel-link guesses per network");
  assert.match(yb, /rl:yb:emailc:/, "api/yebente.js email/cancel: limit phone cancels per wallet");
});

test("cancelling a pending recovery: rate-limited, PIN-checked, and every live link dies", () => {
  const yb = read("api/yebente.js");
  assert.match(yb, /rl:yb:recc:/, "api/yebente.js recovery/cancel: limit cancel attempts per wallet");
  const yw = read("lib/ywallet.js");
  const cancel = yw.slice(yw.indexOf("export async function cancelEmailRecovery"));
  assert.match(cancel, /await checkPin\(cur, pin\)/, "lib/ywallet.js cancelEmailRecovery: cancelling needs the PIN");
  assert.match(cancel, /deleteKeys\(live\.map\(\(p\) => `ywrt:\$\{p\.h\}`\)\)/, "lib/ywallet.js cancelEmailRecovery: every live recovery link dies at once");
});

test("the one-tap freeze link: hashed token, constant-time compare, frozen sends refused, links never logged", () => {
  const yw = read("lib/ywallet.js");
  assert.match(yw, /ywft:\$\{sha\(token\)\}/, "lib/ywallet.js: freeze tokens are stored hashed");
  assert.match(yw, /timingSafeEqual\(Buffer\.from\(rec\.fh, "hex"\), Buffer\.from\(h, "hex"\)\)/, "lib/ywallet.js freezeWallet: the stored freeze hash is compared in constant time");
  assert.match(yw, /if \(w\.frozen\) throw err\("Sending is frozen/, "lib/ywallet.js spendable: a frozen wallet sends nothing");
  assert.match(yw, /Date\.parse\(d\.at \|\| 0\) < Date\.parse\(w\.frozen\.at\)/, "lib/ywallet.js unlock: only a phone trusted before the freeze lifts it");
  const em = read("lib/email.js");
  assert.match(em, /\(\[\?&\]t=\)\[\\w-\]\{20,\}.*\(redacted\)/, "lib/email.js: one-tap tokens in wallet mail are redacted from the stored log");
});

test("Bitika stays server-side: no Bitika host in any page CSP, no API key in built assets", () => {
  // The browser never calls Bitika: the policy must not gain its hosts.
  for (const f of [...fs.readdirSync(root).filter((x) => x.endsWith(".html")), "yebente/app/index.html"]) {
    const csp = read(f).match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] || "";
    assert.doesNotMatch(csp, /bitika/i, `${f}: the page policy names a Bitika host (the server calls Bitika, never the browser)`);
  }
  // The key lives in the environment, not in anything shipped to the browser.
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
  for (const f of [...walk("yebente/app").filter((x) => !/\.(png|jpe?g|gif|ico|woff2?|ttf)$/i.test(x))]) {
    assert.doesNotMatch(read(f), /BITIKA_API_KEY/, `${f}: the Bitika API key must never ship to the browser`);
    assert.doesNotMatch(read(f), /bitikaserver/i, `${f}: the Bitika API host must never ship to the browser`);
  }
});

test("Bitika buys: credited only by the Lightning payment arriving, status is display only", () => {
  const bk = read("lib/bitika.js");
  assert.doesNotMatch(bk, /\bcredit\(/, "lib/bitika.js: never credits a wallet (the invoice path does that)");
  assert.doesNotMatch(bk, /ywe:|ywtx:|record\(/, "lib/bitika.js: writes no history entries");
  assert.match(bk, /crypto\.randomUUID\(\)/, "lib/bitika.js: one fresh UUID Idempotency-Key per buy");
  assert.match(bk, /RANK\[state\] < RANK\[b\.state\]\) return b\.state/, "lib/bitika.js: a status never moves backward");
  assert.match(bk, /timingSafeEqual/, "lib/bitika.js: the webhook signature is compared in constant time");
  assert.match(bk, /Math\.abs\(nowSec - Number\(m\[1\]\)\) > 300/, "lib/bitika.js: webhooks older than 5 minutes are rejected");
  assert.match(bk, /publicFetch/, "lib/bitika.js: outside calls go through the public-address guard");
  const yb = read("api/yebente.js");
  assert.match(yb, /rl:yb:bitp:/, "api/yebente.js wallet/buy/bitika: limit prompts per number");
  assert.match(yb, /rl:yb:bitw:/, "api/yebente.js wallet/buy/bitika: limit buys per wallet");
  assert.match(yb, /rl:yb:bitq:/, "api/yebente.js wallet/buy/bitika: limit status checks per wallet");
  assert.match(yb, /wrong bitika webhook secret/, "api/yebente.js bitika/webhook: refuse a wrong path secret and record it");
  assert.match(yb, /buyProvider/, "api/yebente.js health: names the Buy provider");
});

test("card deposits: credited only on the provider's explicit Completed, for the quoted amount", () => {
  const pp = read("lib/pesapal.js");
  assert.match(pp, /desc === "Completed"\) return \{ state: "paid"/, "lib/pesapal.js: only Completed pays; anything else stays pending or failed");
  assert.match(pp, /card and bank details never touch this server/, "lib/pesapal.js: buyers always pay on the provider's page");
  const yw = read("lib/ywallet.js");
  assert.match(yw, /Number\(kes\) !== b\.kes\) return "pending"/, "lib/ywallet.js finishCardBuy: a different amount than quoted never credits");
  assert.match(yw, /ref: `CARD-\$\{trackingId\}`/, "lib/ywallet.js finishCardBuy: one credit per order, however often confirmed");
  const yb = read("api/yebente.js");
  assert.match(yb, /rl:yb:cardo:/, "api/yebente.js wallet/card/order: limit orders per wallet");
  assert.match(yb, /rl:yb:cardq:/, "api/yebente.js wallet/card/status: limit status checks per wallet");
  assert.match(yb, /wrong card IPN secret/, "api/yebente.js card/ipn: refuse a wrong path secret and record it");
});

test("dashboard commands work as printed: reads use ln-ro, writes carry the node directory", () => {
  const html = read("admin.html"), js = read("assets/admin.js"), api = read("api/admin.js");
  assert.match(html, /alias ln-ro='lncli --lnddir=\$HOME\/\.lnd-altradits --macaroonpath=/, "admin.html: the ln-ro shortcut carries the node directory and the read-only key");
  assert.doesNotMatch(html, /<code>lncli (?!--lnddir)/, "admin.html: every printed lncli command carries --lnddir (reads use ln-ro)");
  assert.doesNotMatch(js, /"lncli (?!--lnddir)/, "assets/admin.js: every lncli string carries --lnddir");
  assert.doesNotMatch(api, /"lncli (?!--lnddir)/, "api/admin.js: every lncli string carries --lnddir");
  assert.doesNotMatch(read("lib/njia.js"), /"lncli (?!--lnddir)/, "lib/njia.js: every printed lncli command carries --lnddir (reads use ln-ro)");
  for (const f of ["admin.html", "assets/admin.js", "api/admin.js", "docs/manual-lnd.md", "DEPLOY.md"]) {
    assert.doesNotMatch(read(f), /--[a-z]+=~\//, `${f}: no flag path starts with ~/ (the shell never expands it there)`);
  }
  for (const f of ["docs/manual-lnd.md", "DEPLOY.md"]) {
    assert.doesNotMatch(read(f), /^lncli (?!--lnddir)/m, `${f}: every lncli command carries --lnddir`);
  }
  assert.doesNotMatch(read("docs/manual-lnd.md"), /lncli-ro/, "docs/manual-lnd.md: the shortcut is called ln-ro, as on the dashboard");
});

test("expressions stay safe: etags match without a regex, configured domains are fully quoted", () => {
  const srv = read("server.mjs");
  assert.match(srv, /etagMatches\(req\.headers\["if-none-match"\]/, "server.mjs: match etags with etagMatches from lib/http.js");
  assert.doesNotMatch(srv, /split\(\/\\s/, "server.mjs: no regex split on a visitor header (a hostile one burns CPU)");
  const yw = read("lib/ywallet.js");
  assert.doesNotMatch(yw, /DOMAIN\(\)\.replace\(\/\\\./, "lib/ywallet.js: quote the domain with escapeRegExp, not a hand-rolled replace");
});

test("address QR: pasted text only, bc1q checked, capped, and no address-making key anywhere", () => {
  const ln = read("lib/lightning.js");
  assert.match(ln, /\^bc1q\[02-9ac-hj-np-z\]/, "lib/lightning.js: only bc1q-shaped text is encoded");
  const ad = read("api/admin.js");
  assert.match(ad, /body\.action === "address_qr"/, "api/admin.js: the QR action exists behind the admin gate");
  assert.match(ad, /rl:addrqr/, "api/admin.js address_qr: QR codes are capped per hour");
  for (const f of ["api/admin.js", "lib/lightning.js", "assets/admin.js", "admin.html", ".env.example"]) {
    assert.doesNotMatch(read(f), /LND_ADDRESS_MACAROON|node_address|newDepositAddress/, `${f}: no address-making key or action remains`);
  }
});

test("Ye₿ente calls only its fixed services: Lightning lookups go through the server, and connect-src names the rest", () => {
  const CONNECT = "connect-src 'self' https://api.blink.sv https://api.coinbase.com https://open.er-api.com https://bitcoin.co.ke wss://relay.getalby.com wss://nos.lol wss://relay.primal.net wss://relay.snort.social";
  for (const f of ["yebente/app/index.html", "yebente/app/.htaccess"]) {
    assert.ok(read(f).includes(CONNECT), `${f}: connect-src names only the fixed feeds and Tando (Lightning lookups go through /api/yebente/address/*)`);
  }
  assert.ok(read("server.mjs").includes(CONNECT), "server.mjs YEBENTE_CSP: the same narrowed connect-src as the page");
  for (const f of ["yebente/app/index.html"]) {
    assert.doesNotMatch(read(f), /connect-src[^;]*https:(?!\/)/, `${f}: no https: wildcard in connect-src`);
    assert.doesNotMatch(read(f), /connect-src[^;]*wss:(?!\/\/)/, `${f}: no wss: wildcard in connect-src (NWC relays stay named)`);
  }
  // The NWC parser's allowlist and the page's CSP name the same relays: a
  // pasted string can never aim the app at a server the page forbids.
  for (const host of ["relay.getalby.com", "nos.lol", "relay.primal.net", "relay.snort.social"]) {
    assert.ok(CONNECT.includes(`wss://${host}`), `connect-src: allows the NWC relay wss://${host}`);
  }
  // The shipped bundle uses only our API proxy for lookups: any outside host
  // it could name would need a connect-src entry, so none may remain.
  const bundle = files("yebente/app/assets", /\.js$/).map((f) => read(f)).join("\n");
  assert.ok(bundle.includes("/api/yebente/address/resolve") && bundle.includes("/api/yebente/address/invoice"),
    "yebente/app/assets: rebuild the app (cd yebente && npm run build) so the shipped page uses the proxy");
});

test("kTown: Tando through the public-address guard, exact-amount invoices, no payer data, limits on every route", () => {
  const kt = read("lib/ktown.js"), api = read("api/ktown.js"), srv = read("server.mjs");
  assert.match(kt, /switchOn\("KTOWN"\)/, "lib/ktown.js: everything waits on the KTOWN switch");
  assert.match(kt, /publicFetch\(/, "lib/ktown.js: Tando calls go through the public-address guard");
  assert.doesNotMatch(kt, /(?<![\w.])fetch\(/, "lib/ktown.js: no direct fetch() to an address others can influence");
  assert.match(kt, /bolt11Msats\(pr\)/, "lib/ktown.js: every Tando invoice is measured before it is handed out");
  assert.match(kt, /invoice_substitution/, "lib/ktown.js: a wrong-amount invoice is refused and recorded");
  assert.match(kt, /kesReceived: null, mpesaCode: null, merchantName: null, confirmedAt: null/, "lib/ktown.js: a history entry carries only the merchant's own payment facts");
  assert.doesNotMatch(kt, /clientIp\(/, "lib/ktown.js: never sees the network address, so no record can carry it");
  for (const k of ["rl:kt:reg:", "rl:kt:login:", "rl:kt:lnurl:", "rl:kt:cb:", "rl:kt:rc:", "rl:kt:me:", "rl:kt:set:", "rl:kt:rates:"])
    assert.ok(api.includes(k), `api/ktown.js: rate limit ${k}... is in place`);
  assert.match(kt, /verified: Boolean\(merchant\.verified\)/, "lib/ktown.js: the pay page reads the verified mark from the LNURL answer");
  const ht = read(".htaccess");
  for (const [page, js] of [["ktown/index.html", "ktown/app.js"], ["ktown/pay.html", "ktown/pay.js"]]) {
    const html = read(page), face = read(js), src = face + read("assets/till-core.js");
    assert.match(html, /connect-src 'self'/, `${page}: the app calls only this site's API`);
    assert.doesNotMatch(html, /connect-src 'self' https?:/, `${page}: no API host beside this site`);
    assert.doesNotMatch(html, /connect-src[^;]*wss:/, `${page}: no relay host at all`);
    const noCanon = html.replace(/<link rel="canonical" href="https:\/\/altradits\.com\/[^"]*">/g, ""); // same-site crawler metadata, never loaded
    assert.doesNotMatch(noCanon, /(src|href)="http/, `${page}: no outside scripts, styles or images (store assets in the repo)`);
    assert.doesNotMatch(face, /fetch\(\s*["'`]https?:/, `${js}: fetch() takes same-site paths only`);
    for (const [, key] of html.matchAll(/data-i18n="([a-zA-Z]+)"/g))
      assert.ok(src.includes(`${key}:`), `${page}: label "${key}" has no wording in ${js} or the core`);
    for (const [, id] of face.matchAll(/\$\("([a-z-]+)"\)/g))
      assert.ok(html.includes(`id="${id}"`), `${js}: #${id} is missing from ${page}`);
  }
  const payHtml = read("ktown/pay.html"), payJs = read("ktown/pay.js");
  assert.doesNotMatch(payHtml, /id="sats"/, "ktown/pay.html: before paying, no sats figure is shown");
  assert.doesNotMatch(payJs, /feeIncl/, "ktown/pay.js: before paying, no fee line is shown");
  assert.match(payJs, /setLine\("paid-fee"/, "ktown/pay.js: after paying, the Tando fee shows");
  assert.match(payJs, /setLine\("paid-sats"/, "ktown/pay.js: after paying, the sats paid show");
  const appJs = read("ktown/app.js");
  assert.match(appJs, /e\.mode === "msat"/, "ktown/app.js: history names payments that arrived by a wallet's own conversion");
  assert.match(appJs, /kesReceived < e\.kesExpected/, "ktown/app.js: history shows quoted vs received when they differ");
  const qrLib = fs.readdirSync(path.join(root, "ktown")).find((f) => f.startsWith("qrcode-generator-") && f.endsWith(".js"));
  assert.ok(qrLib && /\d+\.\d+\.\d+/.test(qrLib), "ktown/: the QR library is vendored with its version in the name, never hotlinked");
  assert.match(read(`ktown/${qrLib}`), /Licensed under the MIT license/, "ktown/: the QR library keeps its licence header");
  assert.doesNotMatch(read(`ktown/${qrLib}`), /<script/i, "ktown/: the QR library emits no scripts");
  assert.ok(srv.includes('"/ktown/index.html"') && srv.includes('"/ktown/pay.html"') && srv.includes('"/ktown/terms.html"'), "server.mjs: /ktown serves the app, /k/<id> the pay page, /ktown/terms the terms");
  assert.ok(srv.includes("([a-z-]+)") && srv.includes('api[1] !== "via-alpina"') && srv.includes('api[1] !== "rent"'), "server.mjs: hyphenated api names (via-alpina) and rent sub-paths route to their handlers, never the plain-text fallthrough");
  assert.ok(ht.includes("ktown/index.html") && ht.includes("ktown/pay.html") && ht.includes("ktown/terms.html"), ".htaccess: the same three routes on the Apache stack");
  const mani = JSON.parse(read("ktown/manifest.webmanifest"));
  assert.equal(mani.start_url, "/ktown", "ktown/: the app installs at /ktown");
  assert.equal(mani.scope, "/ktown", "ktown/: installed scope stays inside the app");
  assert.equal(mani.display, "standalone", "ktown/: the app installs standalone");
  assert.ok(mani.icons.length >= 2, "ktown/: install icons are declared");
  for (const icon of mani.icons)
    assert.ok(fs.existsSync(path.join(root, icon.src.replace(/^\//, ""))), `ktown/: ${icon.src} exists on disk`);
  const sw = read("ktown/sw.js"), app = read("ktown/app.js"), css = read("ktown/style.css");
  assert.match(sw, /const CACHE = "ktown-v\d+"/, "ktown/sw.js: a versioned cache (bump it when cached files change)");
  for (const f of ["/ktown/index.html", "/ktown/style.css", "/ktown/app.js", "/ktown/qrcode-generator-1.4.4.js", "/assets/till-core.js", "figtree-latin.woff2"])
    assert.ok(sw.includes(f), `ktown/sw.js: the offline shell precaches ${f}`);
  for (const m of sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)) {
    const p = { "/ktown": "ktown/index.html", "/ktown/terms": "ktown/terms.html" }[m[1]] || m[1].replace(/^\//, "");
    assert.ok(fs.existsSync(path.join(root, p)), `ktown/sw.js: precached ${m[1]} exists (one 404 breaks the whole install)`);
  }
  assert.match(sw, /u\.origin !== self\.location\.origin/, "ktown/sw.js: same-site reads only");
  assert.match(sw, /startsWith\("\/api\/"/, "ktown/sw.js: live API data is never cached");
  assert.match(sw, /caches\.match\("\/ktown\/index\.html"\)/, "ktown/sw.js: failed reads fall back to the app");
  assert.match(app, /navigator\.serviceWorker\.register\("\/ktown\/sw\.js"\)/, "ktown/app.js: the app installs its worker");
  assert.match(app, /e\.status === 401/, "ktown/app.js: only a dead session signs out; a failed network runs on saved data");
  assert.match(css, /@page card\{size:A6/, "ktown/style.css: the counter card prints at A6");
  assert.match(css, /@page sheet\{size:A4/, "ktown/style.css: the cut-out sheet prints at A4");
  const core = read("assets/till-core.js");
  assert.match(core, /toBlob\(res, "image\/png"\)/, "assets/till-core.js: the PNG renders locally");
  assert.match(core, /a\.download = /, "assets/till-core.js: the PNG downloads as a file");
  assert.match(core, /afterprint/, "assets/till-core.js: the print sheet is removed after printing");
  for (const page of ["ktown/index.html", "ktown/pay.html", "ktown/terms.html"])
    assert.match(read(page), /name="theme-color" content="#0f1b2d"/, `${page}: the install theme color is set`);
  assert.match(srv, /api\[1\] !== "yebente" && api\[1\] !== "ktown"/, "server.mjs: kTown's API takes a sub-path");
  assert.ok(srv.indexOf("k-[A-Za-z0-9_-]{6,64}") !== -1 && srv.indexOf("k-[A-Za-z0-9_-]{6,64}") < srv.indexOf("handle@altradits.com"),
    "server.mjs: the kTown well-known route runs before Ye₿ente's, which would also match the name");
  assert.ok(kt.indexOf("kt:pay:${h}") !== -1 && kt.indexOf("kt:pay:${h}") < kt.indexOf("fetchReceipt(h)"),
    "lib/ktown.js: unknown payment hashes are refused before Tando is ever asked");
  assert.match(kt, /merchantName: nameMatch \? rc\.merchantName : null/, "lib/ktown.js: the registered name is answered only when it matches the merchant");
  assert.match(kt, /if \(nameMatch && !merchant\.claimed\)/, "lib/ktown.js: a matched receipt claims the number, and nothing unclaims it");
  assert.match(kt, /takeoverEligible/, "lib/ktown.js: a stale unclaimed number with no paid receipt can be taken over");
  assert.match(kt, /deleteKeys\(\[`kt:\$\{old\.id\}`.*\]\)/, "lib/ktown.js: a takeover ends the old record, so its sessions and QR die with it");
});

test("the till app shares one core: pages load it before the app, logic lives once", () => {
  const core = read("assets/till-core.js");
  assert.doesNotMatch(core, /(?<![\w.])fetch\(/, "assets/till-core.js: never fetches; the app passes its own calls in");
  assert.doesNotMatch(core, /\$\("[a-z]/, "assets/till-core.js: takes its elements as arguments, never queries the page");
  for (const [page, face] of [["ktown/pay.html", "ktown/pay.js"], ["ktown/index.html", "ktown/app.js"]]) {
    const html = read(page);
    assert.ok(html.indexOf('<script src="/assets/till-core.js">') > 0
      && html.indexOf('<script src="/assets/till-core.js">') < html.indexOf(`<script src="/${face}">`),
      `${page}: the core loads before the app`);
    const src = read(face);
    for (const re of [/qrcode\(0,/, /function drawQR/, /function framedQr/, /function pollOnce/, /pollTimer/, /pollCount/,
      /execCommand\("copy"\)/, /function mergeStr/, /PAY_STR = \{/, /APP_STR = \{/, /checkAgain: "Check again"/,
      /function pngSvg/, /const PNG = \{/, /function buildCard/, /function buildSheet/, /CHECK_EVERY = /, /RECENT_MS = /,
      /function hasPending/, /async function checkPending/, /const BTC_MARK = /, /const PHONE_ICON = /])
      assert.doesNotMatch(src, re, `${face}: ${re} lives in the core, not the app`);
  }
});

test("link audit: the guide target, favicons and offline terms stay fixed", () => {
  for (const page of ["ktown/index.html", "ktown/pay.html", "ktown/terms.html"]) {
    const html = read(page);
    assert.doesNotMatch(html, /href="\/favicon\.ico"/, `${page}: no root favicon (it 404s; the shared assets icons are used)`);
    assert.match(html, /href="\/assets\/favicon\.svg"/, `${page}: the shared svg icon is linked`);
  }
  assert.ok(read("ktown/sw.js").includes('"/ktown/terms"'), "ktown/sw.js: the clean terms address is cached, not the .html file");
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  assert.ok(bundle && read(`yebente/app/assets/${bundle}`).includes("/wallet-guide"), "yebente/app: the built bundle carries the guide link (rebuild: cd yebente && npm run build)");
});

test("Ye₿ente worker: versioned shell, served on both stacks, never cached long, API never cached", () => {
  const yb = read("yebente/app/sw.js");
  assert.match(yb, /const CACHE = "yebente-custodial-v\d+"/, "yebente/app/sw.js: a versioned cache (bump it when cached files change)");
  const disk = { "/yebente/": "yebente/choose.html", "/yebente/app/": "yebente/app/index.html", "/yebente/manifest.webmanifest": "yebente/app/manifest.webmanifest",
    "/yebente/icons/icon-192.png": "yebente/app/icons/icon-192.png", "/yebente/icons/icon-512.png": "yebente/app/icons/icon-512.png",
    "/yebente/fonts/BananaYeti-Extrabold.woff2": "yebente/app/fonts/BananaYeti-Extrabold.woff2" };
  for (const m of yb.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g))
    assert.ok(disk[m[1]] && fs.existsSync(path.join(root, disk[m[1]])), `yebente/app/sw.js: precached ${m[1]} exists (one 404 breaks the whole install)`);
  assert.match(yb, /u\.origin !== self\.location\.origin/, "yebente/app/sw.js: same-site reads only");
  assert.match(yb, /startsWith\("\/api\/"/, "yebente/app/sw.js: live API data is never cached");
  assert.match(yb, /caches\.match\("\/yebente\/app\/"\)/, "yebente/app/sw.js: failed reads fall back to the shell");
  assert.ok(read("server.mjs").includes("manifest\\.webmanifest|sw\\.js|"), "server.mjs: /yebente/sw.js reaches the built worker");
  assert.ok(read(".htaccess").includes("yebente/sw\\.js$ yebente/app/sw.js"), ".htaccess: the same worker route on the Apache stack");
  assert.equal(JSON.parse(read("yebente/app/manifest.webmanifest")).scope, "/yebente/", "yebente/: worker scope and manifest scope agree");
  const yht = read("yebente/app/.htaccess");
  assert.ok(yht.indexOf("(sw|sw-update)\\.js") > yht.indexOf("max-age=31536000, immutable"), "yebente/app/.htaccess: the worker and its update checker are never cached long");
  assert.ok(fs.existsSync(path.join(root, "yebente/app/sw.js")), "yebente/app: the built worker is shipped (rebuild: cd yebente && npm run build)");
});

test("guide links: home, wallet settings and kTown all point at guidance", () => {
  const home = read("index.html");
  assert.ok(home.includes('<a href="/yebente/app/">Ye₿ente</a>'), "home: the nav links Ye₿ente straight to the custodial app");
  assert.ok(read("wallet-guide.html").includes('<a href="/yebente/app/">Ye₿ente</a>'), "wallet-guide: nav links Ye₿ente straight to the custodial app");
  assert.ok(home.includes('<a href="/yebente/">Ye₿ente wallet</a>'), "home: the footer links the wallet with the trailing slash (never the redirecting no-slash URL)");
  assert.ok(home.includes('<a href="/wallet-guide">Ye₿ente guide</a>'), "home: the footer links the guide");
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  assert.ok(bundle && read(`yebente/app/assets/${bundle}`).includes("See the wallet guide"), "yebente/app: the built bundle carries the settings guide link (rebuild: cd yebente && npm run build)");
  assert.ok(read("ktown/index.html").includes('<a href="/#answers" data-i18n="helpLink">'), "kTown settings: merchants reach the questions");
  const appCore = read("assets/till-core.js");
  assert.match(appCore, /helpLink: "Questions and answers"/, "kTown: the help link reads plain in English");
  assert.match(appCore, /helpLink: "Maswali na majibu"/, "kTown: the help link reads plain in Kiswahili");
  assert.ok(read("ktown/pay.html").includes('<a href="/wallet-guide" data-i18n="learnLink">'), "pay page: newcomers reach the guide");
  const payCore = read("assets/till-core.js");
  assert.match(payCore, /learnLink: "Learn more"/, "pay page: the guide link reads plain in English");
  assert.match(payCore, /learnLink: "Jifunze zaidi"/, "pay page: the guide link reads plain in Kiswahili");
});

test("settings fold into grouped details, urgent states stay open", () => {
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  assert.ok(bundle && read(`yebente/app/assets/${bundle}`).includes("This phone"), "yebente/app: the built bundle carries the groups (rebuild: cd yebente && npm run build)");
});

test("modals close on Escape, top-first when stacked", () => {
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  const keys = bundle && read(`yebente/app/assets/${bundle}`).match(/keydown/g);
  assert.ok(keys && keys.length >= 4, "yebente/app: the built bundle carries Escape handling (rebuild: cd yebente && npm run build)");
});

test("admin bodies over 100 KB need the token up front: strangers hit 413, the token passes 700 KB", async () => {
  const { adminAuthed } = await import("../lib/http.js");
  assert.match(read("server.mjs"), /const limit = api\[1\] === "admin" && adminAuthed\(req\.headers\.authorization\) \? 1_000_000 : 100_000;/, "server.mjs: the ~1 MB body budget needs a valid admin token first");
  assert.match(read("server.mjs"), /if \(size > limit\) \{ res\.writeHead\(413/, "server.mjs: over-budget bodies still get 413");
  assert.match(read("lib/http.js"), /safeEqual\(token, given\)/, "lib/http.js: the token check stays timing-safe");
  const keep = process.env.ADMIN_TOKEN;
  process.env.ADMIN_TOKEN = "secret-admin";
  try {
    const limitFor = (api, auth) => (api === "admin" && adminAuthed(auth) ? 1_000_000 : 100_000);
    assert.ok(limitFor("admin", "Bearer wrong") < 200_000, "a wrong token holds /api/admin at 100 KB: a 200 KB POST gets 413");
    assert.ok(limitFor("admin", undefined) < 200_000, "no token holds /api/admin at 100 KB: a 200 KB POST gets 413");
    assert.ok(limitFor("admin", "Bearer secret-admin") >= 700_000, "the valid token opens ~1 MB: a 700 KB picture is accepted");
    assert.ok(limitFor("contact", "Bearer secret-admin") < 200_000, "other APIs stay at 100 KB even with the token");
  } finally {
    if (keep === undefined) delete process.env.ADMIN_TOKEN; else process.env.ADMIN_TOKEN = keep;
  }
  assert.equal(adminAuthed("Bearer x"), false, "no token configured: nobody is authed");
});

test("Njia stays read-only: no write imports, no write endpoints, no admin key, records never cleaned", () => {
  const nj = read("lib/njia.js");
  assert.doesNotMatch(nj, /\.macaroon/, "lib/njia.js: no macaroon filename");
  assert.doesNotMatch(nj, /LND_ADMIN|YEBENTE_LND_PAY_MACAROON/, "lib/njia.js: never the admin key or the pay key");
  assert.doesNotMatch(nj, /payInvoice|createInvoice|newOnchainAddress|spendCheck|startTopup/, "lib/njia.js: no import that can write to LND");
  assert.doesNotMatch(nj, /\/v1\/chanpolicy|\/channels\/transactions|\/v2\/router\/send|\/v1\/channels\/stream/, "lib/njia.js: no LND write path");
  const ln = read("lib/lightning.js");
  for (const fn of ["export async function njiaRead", "export async function njiaPing"]) {
    const at = ln.indexOf(fn);
    assert.ok(at >= 0, `${fn} exists`);
    const body = ln.slice(at, ln.indexOf("\n}\n", at));
    for (const line of body.split("\n")) {
      if (line.includes('"POST"')) assert.ok(line.includes("/v1/switch"), `${fn}: POST only to /v1/switch (the time-range read)`);
    }
    assert.doesNotMatch(body, /\/v1\/chanpolicy|\/channels\/transactions|\/v2\/router\/send|\/v1\/channels\/stream|\bDELETE\b/, `${fn}: no LND write endpoint`);
  }
  assert.doesNotMatch(read("lib/cleanup.js"), /njia:/, "lib/cleanup.js: Njia records are never cleaned up");
});

test("sample contacts anyone can see or copy are Stanley's own, never a stranger's number", () => {
  // A made-up number like 0712345678 belongs to a real stranger: anyone who
  // copies one from a page, an example or a doc and sends money loses it. So
  // user-visible samples are Stanley's test number (a wrong payment to it can
  // be refunded) and his test email.
  const EMAIL = "5tan@altradits.com";
  // kTown's merchants are strangers on the street: its sample is a pattern no
  // one can dial or pay, and no real number (not even Stanley's) is shown.
  assert.match(read("ktown/index.html"), /placeholder="07XX XXX XXX"/, "ktown/index.html: the phone placeholder is the undialable 07XX XXX XXX");
  assert.match(read("lib/ktown.js"), /like 07XX XXX XXX\./, "lib/ktown.js: the M-Pesa error shows the undialable 07XX XXX XXX");
  for (const f of ["ktown/index.html", "ktown/app.js", "ktown/pay.html", "ktown/pay.js", "ndalashi/index.html", "ndalashi/app.js", "vuka/index.html", "vuka/app.js", "assets/till-core.js", "lib/ktown.js", "api/ktown.js", "lib/ndalashi.js", "api/ndalashi.js", "lib/vuka.js", "api/vuka.js"])
    assert.doesNotMatch(read(f), /(?:\+?254|\b0)\s?(?:7|1[14])\d{2}\s?\d{3}\s?\d{3}\b/, `${f}: no real phone number in public text`);
  assert.match(read("lib/rails.js"), /example: "707 172 370"/, "lib/rails.js: the M-Pesa example is Stanley's test number");
  assert.match(read("admin.html"), new RegExp(`placeholder="${EMAIL}"`), "admin.html: the erase-box placeholder is Stanley's test email");
  assert.match(read("docs/hackathon.md"), new RegExp(EMAIL), "docs/hackathon.md: the draft goes to Stanley's test email");
  assert.match(read("demo/meta.mjs"), new RegExp(EMAIL), "demo/meta.mjs: the demo draft goes to Stanley's test email");
  // The retired samples are gone from everything people can see or copy.
  const retired = ["0712345678", "254712345678", "712 345 678", "0712 345 678", "you@email.com", "you@example.com", "their@email.com"];
  const visible = ["ktown/index.html", "ktown/pay.html", "ktown/terms.html", "ktown/app.js", "assets/till-core.js", "admin.html",
    "lib/ktown.js", "lib/rails.js", "docs/hackathon.md", "demo/meta.mjs"];
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  if (bundle) visible.push(`yebente/app/assets/${bundle}`);
  for (const f of visible) for (const s of retired)
    assert.ok(!read(f).includes(s), `${f}: retired sample ${s} is still visible${f.startsWith("yebente/app/") ? " (rebuild: cd yebente && npm run build)" : ""}`);
});

test("Developer API proxy stays wired; its pages are gone (three apps only)", () => {
  const srv = read("server.mjs");
  assert.match(srv, /startsWith\("\/api\/dev\/"\)/, "server.mjs: the Developer API takes a sub-path");
  assert.match(srv, /DEVELOPER_SERVICE_URL/, "server.mjs: /api/dev proxies to the Developer service");
  assert.match(srv, /pump-webhooks/, "server.mjs: health pings pump Developer webhook retries");
  assert.doesNotMatch(srv, /developer\.html/, "server.mjs: no Developer pages served");
});

test("the deploy writes a marker the file check defers to, and the marker is never web content", () => {
  const cron = read("deploy/cron.sh");
  assert.match(cron, /\.deploy-marker\.json/, "deploy/cron.sh: the deploy writes its window to .deploy-marker.json");
  assert.match(cron, /marker "in-progress"/, "deploy/cron.sh: the marker opens when the deploy starts");
  assert.match(cron, /marker "done"/, "deploy/cron.sh: the marker closes once the tree is final");
  const deny = read(".htaccess").match(/<FilesMatch "\^\(([^"]+)\)\$">/)[1];
  assert.ok(new RegExp(`^(${deny})$`).test(".deploy-marker.json"), ".htaccess: the deploy marker is denied to the web server");
});

test("a mid-deploy file check defers; unsigned or non-main code is a strong signal that freezes", () => {
  const dm = read("lib/deadman.js");
  assert.match(dm, /if \(deploy\.inProgress\)/, "lib/deadman.js checkFileIntegrity: a deploy in progress defers judgment");
  assert.match(dm, /deferred: true/, "lib/deadman.js: the deferral is reported, not silent");
  assert.match(dm, /headStatus\(rootDir\)/, "lib/deadman.js: the running HEAD is judged against origin/main");
  assert.match(dm, /strong = true/, "lib/deadman.js: code outside a signed deploy is marked strong");
  assert.match(dm, /if \(files\.strong\)/, "lib/deadman.js runDeadmanChecks: a strong file signal freezes at once");
});

test("the deadman acknowledgement link: hashed token, constant-time compare, single-use, rate-limited, never acts on GET", () => {
  const dm = read("lib/deadman.js");
  assert.match(dm, /createHash\("sha256"\)\.update\(token\)/, "lib/deadman.js: ack tokens are hashed");
  assert.match(dm, /dmack:\$\{fh\}/, "lib/deadman.js: only the token hash is stored");
  assert.match(dm, /timingSafeEqual\(Buffer\.from\(rec\.fh, "hex"\), Buffer\.from\(h, "hex"\)\)/, "lib/deadman.js: the stored ack hash is compared in constant time");
  assert.match(dm, /if \(rec\.used\) return null/, "lib/deadman.js: a used ack token is dead (single-use)");
  const api = read("api/deadman.js");
  assert.match(api, /rl:dm:ack:/, "api/deadman.js: ack attempts are rate-limited per network");
  const get = api.slice(api.indexOf("export async function GET"), api.indexOf("export async function POST"));
  assert.doesNotMatch(get, /acknowledgeWatch\(/, "api/deadman.js GET: opening the link (mail scanners open every link) never closes the watch");
  assert.match(api.slice(api.indexOf("export async function POST")), /acknowledgeWatch\(/, "api/deadman.js POST: only the button tap acknowledges");
});

test("a lockdown freezes Developer top-ups but never invoice creation (receiving always works)", () => {
  const dev = read("services/developer/lib/devapi.js");
  const fn = (name) => {
    const at = dev.indexOf(`export async function ${name}(`);
    const next = dev.indexOf("\nexport async function ", at + 1);
    return dev.slice(at, next === -1 ? undefined : next);
  };
  assert.doesNotMatch(fn("createInvoice"), /checkLockdown\(\)/, "services/developer/lib/devapi.js createInvoice: receiving stays live during a lockdown");
  assert.match(fn("createTopup"), /await checkLockdown\(\)/, "services/developer/lib/devapi.js createTopup: top-ups freeze during a lockdown");
  assert.match(dev, /lockdown_freeze/, "services/developer/lib/devapi.js: the freeze still has its stable error code");
});

test("masked entry: PINs, codes and words never show while typed, and hide with the page", () => {
  assert.equal((read("ktown/index.html").match(/type="password"/g) || []).length, 3, "kTown: all three PIN boxes mask");
  assert.match(read("admin.html"), /id="tok" type="password"/, "admin: the token box masks");
  const builtCss = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.css$/.test(f));
  assert.ok(builtCss && read(`yebente/app/assets/${builtCss}`).includes(".yb-sensitive"), "wallet: the veil style survives in the built styles");
});

test("reduced motion stops the celebration animations", () => {
  const built = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.css$/.test(f));
  assert.ok(built && read(`yebente/app/assets/${built}`).includes(".yb-chant,.yb-slam"), "yebente/app: the built styles carry the guard (rebuild: cd yebente && npm run build)");
});

test("M-Pesa failures say what happened and never invite a double spend", () => {
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  assert.ok(bundle && read(`yebente/app/assets/${bundle}`).includes("may have gone through"), "yebente/app: the built bundle carries the failure words (rebuild: cd yebente && npm run build)");
});

test("a wrong address answers our 404 page, still a 404, with links out", () => {
  const nf = read("404.html");
  assert.match(nf, /<meta name="robots" content="noindex">/, "404.html: never indexed");
  for (const href of ["/", "/wallet-guide", "/ktown", "/yebente/"])
    assert.ok(nf.includes(`href="${href}"`), `404.html: links ${href}`);
  assert.doesNotMatch(nf, /—/, "404.html: no em-dashes");
  const srv = read("server.mjs");
  assert.ok(srv.includes('404\\.html|index\\.html'), "server.mjs: /404.html serves directly");
  assert.ok(srv.includes('readFileSync(path.join(ROOT, "404.html"))'), "server.mjs: a page miss answers the 404 page");
  assert.match(read(".htaccess"), /^ErrorDocument 404 \/404\.html$/m, ".htaccess: Apache answers the same page");
});

test("brand clarity: home and guide say what the three names are", () => {
  const home = read("index.html");
  for (const [name, href] of [["Altradits", "/portfolio"], ["Ye₿ente", "/wallet-guide"], ["kTown", "/ktown"]]) {
    assert.ok(home.includes(`<b>${name}</b>`), `home: names ${name}`);
    assert.ok(home.includes(`href="${href}"`), `home: links ${name} onward`);
  }
  const guide = read("wallet-guide.html");
  for (const [name, href] of [["Altradits", "/portfolio"], ["Ye₿ente", "/yebente/#create"], ["kTown", "/ktown"]]) {
    assert.ok(guide.includes(`<h3>${name}</h3>`), `guide: names ${name}`);
    assert.ok(guide.includes(`href="${href}"`), `guide: links ${name} onward`);
  }
});

test("top bar links the wallet guide from the main screen", () => {
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  assert.ok(bundle && read(`yebente/app/assets/${bundle}`).includes("Help"), "yebente/app: the built bundle carries the help icon (rebuild: cd yebente && npm run build)");
});

test("kTown starts with the QR screen hidden, so no empty code flashes", () => {
  assert.ok(read("ktown/index.html").includes('<section id="screen-qr" aria-labelledby="qr-shop" hidden>'), "kTown: the QR screen starts hidden");
  assert.match(read("ktown/app.js"), /\$\("screen-qr"\)\.hidden = which !== "qr"/, "kTown: boot shows the right screen");
});

test("navigation parity: wallet guide opens on Ye₿ente, stale wallet links point to /yebente, both stacks serve contact/receipt", () => {
  const guide = read("wallet-guide.html");
  assert.ok(guide.includes('<nav class="topnav" aria-label="Main"><a href="/ktown">kTown</a><a href="/ndalashi">Ndalashi</a><a href="/yebente/app/">Ye₿ente</a><a href="/self-custody/">Your keys</a><a href="/roam">Roam</a><a href="/bluechat">BlueChat</a><a href="/vuka">Vuka</a><a class="launch" href="/donate">Donate</a></nav>'), "wallet-guide.html: top nav shows shop faces, both wallets, Roam, BlueChat, Vuka and Donate");
  assert.ok(guide.includes('<a href="/yebente/">Ye₿ente wallet</a>'), "wallet-guide.html: footer opens Ye₿ente with the trailing slash");
  assert.match(guide, /<h1>Open a free Bitcoin wallet/, "wallet-guide.html: hero is about the Ye₿ente wallet, not kTown");
  for (const f of ["bitcoin.html"]) {
    assert.doesNotMatch(read(f), /<a\b[^>]*href="\/"[^>]*>[^<]*(?:wallet|Ye₿ente)[^<]*<\/a>/i, `${f}: wallet links go to /yebente, never /`);
  }
  const ht = read(".htaccess");
  assert.match(ht, /\bcontact\|receipt\b/, ".htaccess: /contact and /receipt have explicit rewrites like server.mjs");
});

test("closing a modal returns focus to its opener", () => {
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  const hits = bundle && read(`yebente/app/assets/${bundle}`).match(/activeElement/g);
  assert.ok(hits && hits.length >= 7, "yebente/app: the built bundle carries focus return (rebuild: cd yebente && npm run build)");
});

test("merges stay exact-head and tested on the merged result; kTown ranks with the front pages", () => {
  const sh = read("deploy/merge-pr.sh");
  assert.ok(sh.includes('[ -d node_modules ]'), "merge-pr.sh: refuses without dependencies installed");
  assert.doesNotMatch(sh, /merge -q --no-ff -S/, "merge-pr.sh: signing is not required to merge");
  assert.doesNotMatch(sh, /verify-commits\.sh" HEAD/, "merge-pr.sh: no signature gate on the merged result");
  assert.ok(sh.includes("rev-parse FETCH_HEAD"), "merge-pr.sh: merges exactly the reviewed commit");
  assert.ok(sh.includes("npm test --silent"), "merge-pr.sh: tests run on the merged result");
  assert.match(read("sitemap.xml"), /ktown<\/loc><lastmod>[^<]*<\/lastmod><priority>1\.0<\/priority>/, "sitemap.xml: kTown ranks with the front pages");
});

test("README states plainly how the site is built", () => {
  const md = read("README.md");
  assert.match(md, /AI coding assistants help write this site/, "README: AI help is disclosed");
  assert.match(md, /solved without AI/, "README: upstream work without AI is separated");
});

test("dashboard exports its helpers for split modules", () => {
  assert.match(read("assets/admin.js"), /export \{ \$, esc, api, issue, toast \}/, "dashboard exports its helpers for split modules");
});

test("Ndalashi: switched off by default, rate-limited, isolated from kTown, same-site page only", () => {
  const lib = read("lib/ndalashi.js"), api = read("api/ndalashi.js"), srv = read("server.mjs");
  const html = read("ndalashi/index.html"), js = read("ndalashi/app.js");
  assert.match(lib, /switchOn\("NDALASHI"\)/, "lib/ndalashi.js: waits on the NDALASHI switch");
  assert.match(lib, /till\.face !== "ndalashi"/, "lib/ndalashi.js: receipt refuses non-Ndalashi entries");
  assert.match(read("api/ktown.js"), /m\.face === "ndalashi"/, "api/ktown.js: refuses Ndalashi tills and receipts");
  for (const k of ["rl:nd:q:", "rl:nd:qp:", "rl:nd:inv:", "rl:nd:invp:", "rl:nd:rc:", "rl:nd:rch:", "rl:nd:wq:", "rl:nd:list:", "rl:nd:shop:", "rl:nd:pub:", "rl:nd:pubp:", "rl:nd:unpub:", "rl:nd:unpubp:", "rl:nd:ord:", "rl:nd:ords:", "rl:nd:orda:", "rl:nd:ordget:"])
    assert.ok(api.includes(k), `api/ndalashi.js: rate limit ${k}... is in place`);
  assert.match(html, /connect-src 'self' https:\/\/0\.spark\.lightspark\.com https:\/\/2\.spark\.flashnet\.xyz https:\/\/api\.lightspark\.com https:\/\/spark-operator\.breez\.technology https:\/\/mempool\.space/, "ndalashi/index.html: wallet SDK may call only the pinned Spark hosts");
  assert.doesNotMatch(html, /connect-src[^;]*\*/, "ndalashi/index.html: no wildcard connect host");
  assert.match(html, /script-src 'self' 'wasm-unsafe-eval'/, "ndalashi/index.html: Spark SDK wasm allowed, eval still refused");
  const metaCsp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)?.[1] || "";
  assert.ok(srv.includes("NDALASHI_CSP") && srv.includes(metaCsp), "server.mjs: NDALASHI_CSP mirrors the meta policy");
  assert.ok(read("ndalashi/.htaccess").includes(metaCsp), "ndalashi/.htaccess: Apache carries the same meta policy");
  assert.doesNotMatch(html, /src="http/, "ndalashi/index.html: no outside scripts or images");
  assert.match(html, /window\.top !== window\.self/, "ndalashi/index.html: frame check in place");
  assert.doesNotMatch(html, /M-Pesa|mpesa/i, "ndalashi/index.html: no M-Pesa inputs or copy on Bitcoin POS");
  assert.doesNotMatch(js, /payLightning|sendSparkTransfer|withdraw\(|postApi\("invoice"/, "ndalashi/app.js: receive-only Spark POS, never sends or calls M-Pesa invoice");
  assert.equal((html.match(/<h1\b/g) || []).length, 1, "ndalashi/index.html: exactly one h1");
  assert.doesNotMatch(js, /innerHTML/, "ndalashi/app.js: renders page data as text, never innerHTML");
  for (const [, id] of js.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `ndalashi/app.js: #${id} is missing from ndalashi/index.html`);
  assert.ok(srv.includes('api[1] !== "ndalashi"'), "server.mjs: /api/ndalashi keeps its sub-paths");
  assert.ok(srv.includes("ndalashi\\/(?:index\\.html|shops\\.html|orders\\.html|manifest\\.webmanifest|sw\\.js|[\\w.-]+\\.js|icons\\/[\\w.-]+\\.png)"), "server.mjs: ndalashi assets whitelisted");
  assert.ok(fs.existsSync(path.join(root, "ndalashi/manifest.webmanifest")), "ndalashi: installable manifest ships");
  assert.ok(js.includes('navigator.serviceWorker.register("/ndalashi/sw.js")'), "ndalashi/app.js: registers its offline worker");
  assert.match(read(".htaccess"), /RewriteRule \^ndalashi\/\?\$ ndalashi\/index\.html \[L\]/, ".htaccess: /ndalashi works on Apache too");
  assert.match(read("sitemap.xml"), /<loc>https:\/\/altradits\.com\/ndalashi<\/loc><lastmod>20\d\d-\d\d-\d\d<\/lastmod>/, "sitemap.xml: /ndalashi is listed with a date");
  assert.match(read("sitemap.xml"), /<loc>https:\/\/altradits\.com\/ndalashi\/shops<\/loc><lastmod>20\d\d-\d\d-\d\d<\/lastmod>/, "sitemap.xml: /ndalashi/shops is listed with a date");
  assert.ok(fs.existsSync(path.join(root, "ndalashi/shops.html")), "ndalashi/shops.html: public directory page ships");
  assert.ok(fs.existsSync(path.join(root, "ndalashi/orders.html")), "ndalashi/orders.html: customer order page ships");
  assert.ok(read("index.html").includes('<a href="/ndalashi">Ndalashi</a>'), "index.html: homepage top nav links Ndalashi");
});

test("clicking the Altradits logo on any page or application returns home", () => {
  const htmlFiles = [
    ...fs.readdirSync(root).filter((f) => f.endsWith(".html")),
    ...["ktown", "ndalashi"]
      .flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".html")).map((f) => `${d}/${f}`)),
  ];
  for (const f of htmlFiles) {
    const html = read(f);
    for (const m of html.matchAll(/<img\b[^>]*src="\/assets\/logo\.png"[^>]*>/g)) {
      const before = html.slice(Math.max(0, m.index - 120), m.index);
      const after = html.slice(m.index + m[0].length, m.index + m[0].length + 10);
      assert.match(before, /<a\b[^>]*href="\/"[^>]*>\s*$/, `${f}: logo image must be wrapped in <a href="/">`);
      assert.match(after, /^\s*<\/a>/, `${f}: logo link must close right after the image`);
    }
  }
});


test("selfcustody worker: relay and API traffic never cached, offline fallback is the shell", () => {
  const sw = read("selfcustody/sw.js");
  assert.match(sw, /CACHE_NAME = "wavelength-v\d+"/, "selfcustody/sw.js: a versioned cache (bump it when fetch behaviour changes)");
  const swSelf = read("selfcustody/sw.js");
  assert.ok(swSelf.includes('url.pathname.indexOf("/self-custody/assets/") === 0 && url.pathname.endsWith(".js")'), "wallet adapter JS is network-first in the worker, never stranded by cache (a.pin / registerLightningAddress)");
  assert.ok(sw.includes('url.pathname.indexOf("/relay/") === 0'), "selfcustody/sw.js: relay polls bypass the worker (a cached poll reply would freeze the hosted wallet)");
  assert.ok(sw.includes('url.pathname.indexOf("/api/") === 0'), "selfcustody/sw.js: live API data is never cached");
  assert.ok(sw.includes('caches.match("/self-custody/")'), "selfcustody/sw.js: failed loads fall back to the precached shell");
  assert.ok(!sw.includes('caches.match("/")'), "selfcustody/sw.js: the fallback must not point at the home page");
  assert.ok(read("server.mjs").includes("worker-src 'self'"), "server.mjs: the self-custody CSP lets the worker load (worker-src falls back to the hash-only script-src, which blocks it)");
  assert.ok(read("selfcustody/.htaccess").includes("worker-src 'self'"), "selfcustody/.htaccess: same worker allowance on the Apache stack");
  assert.ok(read("server.mjs").includes('url.pathname === "/self-custody" || url.pathname === "/rent") && req.method === "GET"'), "server.mjs: the bare wallet address redirects into worker scope");
  assert.ok(read(".htaccess").includes("RewriteRule ^self-custody$ /self-custody/ [R=301,L]"), ".htaccess: same canonical redirect on the Apache stack (absolute target: a relative one expands to a filesystem path and 404s)");
  assert.ok(read(".htaccess").includes("RewriteRule ^yebente$ /yebente/ [R=301,L]"), ".htaccess: the custodial bare address redirects the same way");
});

test("selfcustody page: saved addresses are network-checked, unlock cannot double-fire", () => {
  const page = read("selfcustody/index.html");
  assert.equal((page.match(/wrongNetworkAddr:/g) || []).length, 3, "selfcustody/index.html: the saved-address network message exists in EN, SW and AM");
  assert.ok(page.includes('entry.net || addrNet(entry.address)'), "selfcustody/index.html: filling a saved address checks its network first (legacy entries derive it)");
  assert.ok(page.includes('busy(btn, true, t("busyUnlocking"))'), "selfcustody/index.html: unlock disables its button while running");
  assert.ok(page.includes("walletsNow.length === 1 && S.wallet !== walletsNow[0].id"), "selfcustody/index.html: a one-wallet bridge under another name is adopted, not sat on as unreachable");
  assert.ok(!page.includes('applyScannedPayload(dest);\n        showErr(sendErr, "")'), "selfcustody/index.html: the Paste button must not clear the warning applyScannedPayload just set (blocked pastes looked silent)");
  const bridge = read("lib/yebente-bridge.mjs");
  assert.ok(bridge.includes('redirect: "manual"'), "bridge LNURL resolve: redirects are followed hop by hop, each checked");
  assert.ok(bridge.includes("net.isIP(host) && privateIp(host)"), "bridge LNURL resolve: https to private IP literals is refused");
  assert.ok(bridge.includes("await publicFetch(current"), "bridge LNURL resolve: non-loopback hops use the connect-time public check");
});

test("wallet creation links: same-origin hrefs on wallet pages resolve, deep links keep their handlers", () => {
  const cleanPages = ["library", "players", "friends", "portfolio", "admin", "donate", "bitcoin", "bitcoin-core", "contact", "receipt", "wallet-guide", "bitcoin-core-checklist", "whitepaper-companion", "lightning-node", "send-to-kenya", "vuka", "lightning", "merchant-licensing"];
  const resolves = (p) => {
    if (p === "/" || p === "") return true;
    if (cleanPages.includes(p.slice(1))) return true;
    if (["/yebente", "/yebente/", "/self-custody", "/self-custody/", "/ktown", "/ktown/", "/ktown/terms", "/ndalashi", "/ndalashi/shops", "/ndalashi/orders", "/yebente/app/", "/roam", "/bluechat", "/self-custody/spark/"].includes(p)) return true;
    if (p.startsWith("/assets/")) return fs.existsSync(path.join(root, p.slice(1)));
    if (p.startsWith("/self-custody/")) return fs.existsSync(path.join(root, "selfcustody", p.slice("/self-custody/".length)));
    if (p.startsWith("/yebente/")) return fs.existsSync(path.join(root, "yebente/app", p.slice("/yebente/".length)));
    return false;
  };
  const checkPage = (f, walletOnly) => {
    for (const m of read(f).matchAll(/href="([^"]+)"/g)) {
      const raw = m[1];
      if (walletOnly && !/yebente|wallet|self-custody/i.test(raw)) continue;
      let path = null;
      if (raw.startsWith("/")) path = raw.split("#")[0].split("?")[0];
      else if (raw.startsWith("https://altradits.com/")) path = new URL(raw).pathname;
      else continue;
      assert.ok(resolves(path), `${f}: href ${raw} does not resolve to a route or file`);
    }
  };
  checkPage("index.html", true);
  checkPage("wallet-guide.html", false);
  checkPage("selfcustody/index.html", false);
  checkPage("yebente/app/index.html", false);
  const lib = read("library.html");
  for (const id of ["money", "keys", "privacy"]) assert.ok(lib.includes(`id="${id}"`), `library.html: fragment #${id} target exists`);
  const bundle = fs.readdirSync(path.join(root, "yebente/app/assets")).find((x) => /^index-[\w-]+\.js$/.test(x));
  const js = read(`yebente/app/assets/${bundle}`);
  assert.ok(js.includes("location.hash"), "custodial bundle reads the URL fragment (deep links keep working)");
  for (const key of ["create", "login", "recover"]) assert.ok(js.includes("`" + key + "`"), `custodial bundle handles the #${key} deep link`);
  const sc = read("selfcustody/index.html");
  assert.ok(!sc.includes("signet-quickstart"), "selfcustody page: no signet-only setup doc (mainnet creators were sent to signet steps)");
  assert.ok((sc.match(/docs\/self-custody-quickstart\.md/g) || []).length >= 3, "selfcustody page: setup, footer and recovery anchors point at the parameterized quickstart");
  const qs = read("docs/self-custody-quickstart.md");
  for (const need of ["--network=signet", "--network=mainnet", "wavecli", "paper words", "Back up before you fund"]) assert.ok(qs.toLowerCase().includes(need.toLowerCase()), `self-custody quickstart covers ${need}`);
  assert.ok(read("yebente/app/index.html").includes('rel="icon"'), "custodial shell links an icon (no /favicon.ico 404 on every visit)");
  for (const f of ["index.html", "wallet-guide.html", "bitcoin.html", "library.html", "friends.html", "donate.html", "admin.html"]) {
    const html = read(f);
    assert.ok(!html.includes("/yebente#create") && !html.includes("/yebente#login"), `${f}: creation deep links use the slashed address (the bare one redirects and can drop the fragment)`);
  }
  assert.ok(!read("llms.txt").includes("/yebente#create"), "llms.txt: creation deep link uses the slashed address");
  assert.ok(!read("assets/admin.js").includes("/yebente#login"), "admin app: login deep link uses the slashed address");
  const yw = read("lib/ywallet.js");
  assert.ok(!yw.includes("/yebente#recover") && yw.includes("/yebente/#recover="), "recovery email links use the slashed address, token still after the fragment");
  const shim = read("yebente/app/assets/deep-link.js");
  assert.ok(shim.includes("hashchange") && shim.includes("location.reload"), "deep-link shim reloads once when the fragment changes under an already-open app");
  assert.ok(read("yebente/app/index.html").includes("/yebente/assets/deep-link.js"), "custodial shell loads the deep-link shim");
});

test("pair fragments apply in an open tab; admin burst alert uses a rolling window", () => {
  assert.ok(read("selfcustody/index.html").includes('addEventListener("hashchange", applyHashPair)'), "selfcustody: a pairing link pasted into an already-open tab is applied, not silently ignored");
  const admin = read("api/admin.js");
  assert.ok(admin.includes('hit("rl:admin:fail:all", 3600)'), "admin burst alert: count lives in one rolling window from the first bad token");
  assert.ok(!admin.includes("rl:admin:fail:all:${hour}"), "admin burst alert: no clock-hour bucket (a burst straddling the hour split its count and the alert never fired)");
});

test("one Settings screen holds every global choice; Receive/Send modes are visible segments", () => {
  const page = read("selfcustody/index.html");
  const start = page.indexOf('id="screen-settings"');
  assert.ok(start > 0, "a single screen-settings section exists");
  const settings = page.slice(start, page.indexOf("</main>", start));
  for (const id of ["walletHeading", "walletHeadingRow", "themeToggle", "walletSwitcher", "langSwitcher", "currencySelect", "unitSatsBtn", "unitBtcBtn", "textToggle", "eyeToggle", "collectAtSelect"])
    assert.ok(settings.includes(`id="${id}"`), `settings screen holds #${id} (set once, applies everywhere)`);
  assert.ok(!page.includes('id="screen-wallet"') && !page.includes('id="screen-fees"') && !page.includes('id="screen-language"'), "no separate wallet/fees/language screens remain");
  assert.ok(!page.includes('data-go="wallet"') && !page.includes('data-go="fees"') && !page.includes('data-go="language"'), "drawer: one Settings entry, no scattered wallet/fees/language entries");
  assert.ok(page.includes('data-go="settings"'), "drawer opens the unified Settings screen");
  assert.ok(page.includes('var YE_SCREENS = ["home", "receive", "send", "questions", "settings", "spark-create", "spark-restore", "spark-recover", "spark-pin"];'), "screen list matches the unified layout plus browser wallet creation, recovery and login screens");
  assert.ok(!settings.includes('join-paths') && !settings.includes('id="feesAccrued"') && !settings.includes('id="feesCollectAt"') && !settings.includes('id="feesServiceVal"'), "Settings holds controls only: join-paths and fee information live on Questions");
  assert.ok(!settings.includes('data-i18n="settingsLanguage"') && !settings.includes('data-i18n="currency">Currency</h3>') && !settings.includes('data-i18n="amountFormat">Amount format</h3>') && !settings.includes('data-i18n="textSizeTitle">Text size</h3>') && !settings.includes('data-i18n="hideDigits">Hide balance</h3>'), "self-evident controls carry no repeated title heading (Language over EN/SW/AM, Amount format over sats/BTC, Currency over its select, Text size over A, Hide digits over the eye)");
  assert.ok(settings.includes('data-i18n="fees">Fees</h3>') && settings.includes('id="walletHeading"'), "Fees and Wallet headings stay: their controls do not say what they mean on their own");
  assert.ok(page.includes('id="langSwitcher" role="group" aria-label="Language"') && page.includes('id="unitSeg" role="group" aria-label="Amount format"'), "controls keep aria labels after their visible titles go");
  assert.ok((settings.match(/class="row-icon"/g) || []).length >= 3, "settings controls carry leading icons (currency, wallet, language)");
  assert.ok(page.includes(':root[data-theme="light"]') && page.includes('localStorage.getItem("yebente-theme")'), "light theme variables and the saved theme choice exist (benchmark: Phoenix and Zeus theme settings)");
  assert.ok(page.includes('class="eye-slash"') && page.includes('getElementById("walletHeadingRow")'), "eye-off slash and wallet heading row are wired to their toggles");
  assert.ok(!page.includes("background: var(--purple); color: var(--ivory)"), "no purple surface uses var(--ivory) text (it turns dark in light theme)");
  assert.ok(page.includes('id="eyeToggle" aria-label="Hide digits" aria-expanded="true"'), "hide-digits toggle starts expanded: the balance is visible by default (init collapses it only for a saved hidden preference)");
  const qStart = page.indexOf('id="screen-questions"');
  const questions = page.slice(qStart, page.indexOf('id="screen-settings"', qStart));
  assert.ok(questions.includes('join-paths') && questions.includes('id="feesAccrued"') && questions.includes('id="feesCollectAt"') && questions.includes('id="feesServiceVal"') && questions.includes('id="feesHeading"'), "Questions holds the join-paths text and the fees information");
  assert.ok(!questions.includes('id="collectAtSelect"') && settings.includes('id="collectAtSelect"'), "the collect-at control stays in Settings while its fee lines live on Questions");
  assert.ok(page.includes('getElementById("walletHeading")'), "wallet heading hides with the switcher when only one wallet exists");
  assert.ok(!page.includes("create a Lightning invoice under Receive"), "join-paths text no longer instructs the removed Lightning receive flow");
  assert.ok(page.includes("Each fee line is listed further down this screen."), "sending-cost answer points at the fees listing on this screen");
  for (const id of ["sendSegLn", "sendSegOn"]) assert.ok(page.includes(`id="${id}"`), `visible mode segment #${id}`);
  assert.ok(!page.includes('<button type="button" id="recvQrSymbol"'), "QR symbol is a badge, not a hidden mode-toggle button");
  assert.ok(page.includes('id="sendModeOnchain" hidden'), "send mode checkbox kept as the state carrier behind the segments");
  assert.ok(page.includes("syncUnitSeg"), "amount format segmented control stays in sync with the balance tap");
  const homeStart = page.indexOf('id="screen-home"');
  const home = page.slice(homeStart, page.indexOf('id="screen-receive"', homeStart));
  assert.ok(home.includes('id="unlockRow"') && home.includes('id="unlockBtn"'), "unlock action lives on Home where the locked state shows (not buried in Settings)");
  assert.ok(page.includes('loadBoardAddress(null).then('), "Receive loads and shows the on-chain address, then focuses its title (no amount autofocus)");
});

test("locked wallet lands focus on Unlock; successful unlock lands on Receive", () => {
  const page = read("selfcustody/index.html");
  assert.ok(page.includes('mode === "locked" && !wasLocked'), "setWalletUi focuses Unlock once when the wallet becomes locked (the row can sit below the fold)");
  assert.ok(page.includes('document.getElementById("unlockRow").hidden) document.getElementById("recvBtn").focus()'), "after a successful unlock, focus moves to Receive instead of vanishing to the body");
  assert.ok(!page.includes('href="/yebente/"'), "self-custody carries no custodial switcher link (the choice lives at /yebente)");
  assert.ok(read("yebente/app/index.html").includes('href="/self-custody/"'), "custodial shell Your keys switcher links straight to the slashed address");
  assert.ok(!page.includes('id="walletChoice"') && !page.includes('class="choice-card"'), "connect panel carries no wallet choice cards (the choice lives at /yebente)");
  assert.ok(!page.includes('data-i18n="custodialBtn"'), "connect panel has no Open custodial wallet button (the choice lives at /yebente)");
  const custPage = read("yebente/app/index.html");
  assert.ok(custPage.includes('id="holdChoice"') && custPage.includes("You are here") && custPage.includes("Two balances. They never merge."), "custodial hold-choice card badges the current pocket and states balances never merge");
  assert.ok(custPage.includes('href="/self-custody/?amt=1000"') && custPage.includes('id="holdChoiceDismiss"'), "hold-choice keeps the first-move deep link and its dismiss button");
  const ywSrc = read("lib/ywallet.js");
  const capOf = (name) => Number((ywSrc.match(new RegExp(`${name}: num\\("[A-Z_]+",\\s*([\\d_]+)\\)`)) || [])[1]?.replace(/_/g, ""));
  assert.ok(!custPage.includes("Needs your bridge today"), "stale bridge wording is gone from the hold-choice card (browser Spark runs in-page)");
  assert.ok(custPage.includes(`${capOf("maxPayment").toLocaleString("en-US")} sats per payment`) && custPage.includes(`${capOf("dailySend").toLocaleString("en-US")} sats per day`), "card caps match the enforced limits() defaults (UNI-05 guidance drift check)");
  assert.ok(custPage.includes("We charge nothing for the move"), "card states the zero Altradits fee on the first move");
  assert.ok(read("selfcustody/README.md").includes("are never summed"), "the never-blended invariant is written where wallet builders read it");
  const walletSrc = [read("lib/ywallet.js"), read("api/yebente.js"), read("selfcustody/assets/spark-wallet.js")].join("\n");
  assert.ok(!/totalBalance|combinedBalance|total_balance/i.test(walletSrc), "no combined-balance field: the two pockets are never summed (UNI-08)");
});

test("Receive shows the balance above the QR; amount entry lives on its own Create invoice page", () => {
  const page = read("selfcustody/index.html");
  const recvStart = page.indexOf('id="screen-receive"');
  const recv = page.slice(recvStart, page.indexOf('id="screen-send"', recvStart));
  for (const id of ["recvBalConv", "recvAmtSuffix", "recvBalText", "recvAmtView", "recvCreateBtn", "recvCreateOpen", "recvPaid", "recvPaidDone", "recvWaiting", "recvLoadError", "recvAddrStart", "recvCopyWrap", "recvUnitSatsBtn", "recvUnitUsdBtn", "recvReqAmt", "recvExpectCredit"])
    assert.ok(recv.includes(`id="${id}"`), `Receive carries #${id} (conversion visible where the amount is typed)`);
  assert.ok(recv.indexOf('id="recvBalConv"') > recv.indexOf('id="recvAmtView"'), "available conversion sits on the amount page under the input");
  assert.ok(page.includes("function syncRecvExpectCredit(") && page.includes('S.backend === "spark" && recvKind === "ln"') && page.includes("youReceive"), "amount page surfaces the expected Spark Lightning credit next to Create invoice");
  assert.ok(recv.includes('id="recvUnitSatsBtn"') && recv.includes('id="recvUnitUsdBtn"') && page.includes("function syncRecvUnitSeg("), "receive amount toggle carries sats and USD alternatives (amount defaults to the Settings currency)");
  assert.ok(page.includes('id="recvCreateBtn"') && page.includes("function showRecvPaid(") && page.includes("function startRecvWatch(") && page.includes("window.yeShowRecvQrView = showRecvQrView"), "Create invoice regenerates the QR; a payment collapses it to the paid check; the back handler reaches the QR view through the window hook");
  assert.ok(page.includes('class="mini-btn wide nav-btn" id="recvCreateOpen"') && page.includes('class="mini-btn wide nav-btn" id="recvCreateBtn"') && page.includes('class="mini-btn wide nav-btn" id="recvPaidDone"'), "journey buttons carry navigation icons beside their labels");
  assert.ok(page.includes("createAnotherInvoice") && page.includes("function syncRecvCreateLabel(") && !page.includes("feeRecvNote"), "opener switches to Create another invoice after an amount exists; amount page carries no fee note");
  assert.ok(page.includes("async function copyTextAggressive(text)") && page.includes("document.execCommand(\"copy\")") && page.indexOf('flashCheck(document.getElementById("recvCopy"), ".ic-copy")') < page.indexOf('copyTextAggressive(sparkCopyText || ((!wantSpark && S.recvBoardText') && page.includes('a.setAttribute("hidden", "")') && !page.includes("unflashCheck(out,"), "the tick shows on copy tap via the hidden attribute (SVG property toggle does not paint); the copy itself runs clipboard API then execCommand");
  assert.ok(page.includes("min(84vw, 58vh, 480px)"), "QR code uses the min(84vw,58vh) frame capped at 480px");
  assert.ok(page.includes(".mode-segments .big-choice { flex: 1; white-space: nowrap; }") && page.includes("#recvAmtView .field > .mode-segments { width: min(100%, 384px); }"), "segment choices never wrap and the Receive ones share one width");
  assert.ok(page.includes("#recvAmtView .amount-wrap .mode-segments { width: 7rem; }"), "sats and dollar toggle halves share one fixed width");
  assert.ok(page.includes('id="recvUnitSatsBtn" data-unit="sats"') && page.includes('id="recvUnitUsdBtn" data-unit="usd"') && page.includes('var recvAmtUnit = "cur"') && page.includes('recvAmtUnit === u ? "cur" : u'), "receive amount defaults to the Settings currency; toggle alternatives are sats and USD, tapping the active one returns to the local currency");
  assert.ok(recv.includes('id="recvBalText"') && recv.indexOf('id="recvBalText"') < recv.indexOf('id="recvQrWrap"'), "wallet balance sits above the QR code (rendered top-right)");
  assert.ok(!recv.includes('id="recvRate"') && !recv.includes('feeRecvNote'), "no rate line and no fee note on Receive");
  assert.ok(!page.includes("left: calc(100% + 0.5rem)"), "receive actions are not anchored off-screen");
  assert.ok(!page.includes("recv-fee-note") && recv.includes('for="recvAmt"'), "amount page carries no fee note, only its visible Amount label");
  assert.ok(page.includes('id="recvQrWrap"') && !page.includes('id="recvCopiedBadge"') && page.includes('id="recvAddrStart"') && page.includes('id="recvCopyWrap"') && page.includes('id="recvCopy"') && !page.includes('id="recvQrSymbol"') && !recv.includes('id="recvAddrType"') && !page.includes("recvInvoiceRow"), "address start and copy icon wrap together in the pill below the QR (no badge element, no QR symbol overlay, no invoice chrome)");
  assert.ok(page.includes(".recv-type-row { display: flex; align-items: center; justify-content: center;"), "pill and share are centre-aligned as one group above Create invoice");
  assert.ok(!page.includes(">Back</button>") && page.includes('class="back-btn logo-btn" data-go="home" data-from="receive"') && page.includes('class="back-btn logo-btn" data-go="home" data-from="send"') && page.includes('class="back-btn" data-go="home" data-from="receive"') && page.includes('class="back-btn" data-go="home" data-from="send"') && page.includes('classList.contains("logo-btn")'), "Receive and Send bars carry the Ye₿ente wordmark (straight home) beside the chevron (step back)");
  assert.ok(!page.includes('href="/yebente"') && !page.includes('altradits.com/yebente"'), "no no-slash yebente URL anywhere in the wallet page (a cached permanent redirect for it once emitted a server filesystem path)");
  assert.ok(!read("yebente/app/index.html").includes('altradits.com/yebente"'), "no no-slash yebente URL in the app page head either (og:url and canonical keep the trailing slash)");
  assert.ok(page.includes('id="recvAddrText"') && page.includes('class="icon-action addr-share" id="recvShare"'), "address box carries its text span and the share button sits at its end");
  assert.ok(!page.includes("recvOutOn") && !page.includes('id="recvOutLabel"'), "no rail caption on Receive; the QR is centred with the address immediately below");
  assert.ok(page.includes(".quick-chip { min-height: 44px") && page.includes(".addr-del { min-height: 44px; min-width: 44px"), "quick chips and address delete reach 44px targets");
  assert.ok(page.includes('id="sendAvail"') && page.includes('id="sendAmtEquiv"'), "send amount shows the available balance and a live fiat equivalent");
  assert.ok(page.includes("cfDestEl.textContent = destRaw ||") && page.includes("feeKnown || totalKnown"), "confirm shows the full destination and refuses unquoted fees");
  assert.ok(!recv.includes('id="recvConv"'), "typed-amount conversion is gone (only the available balance converts)");
  assert.ok(!page.includes('recvCurrencySelect'), "no currency selection on the main windows (Settings only)");
  assert.ok(page.includes("function updateRecvConv()"), "Receive conversion line updates live");
  assert.ok(page.includes("function syncRecvUnitSeg(") && page.includes("function validateRecvAmt()") && page.includes("recvAmtSatsNow() <= 0") && page.includes("recvAmtSatsExact"), "Receive amount validates against the canonical sats value (display conversions never feed back)");
  assert.ok(!page.includes('recvLnNote'), "invoice warning note removed with invoice receive (superseded by removal)");
  assert.ok(!page.includes('id="recvCreate"') && !page.includes('id="recvSegLn"') && !page.includes('recvLnurlBox'), "broken Lightning and LNURL receive removed; on-chain is the receive path");
  assert.ok(page.includes('id="screen-receive" role="dialog" aria-modal="true" aria-label="Receive"'), "Receive is a modal dialog slab (visually-hidden title kept inside)");
  assert.ok(!page.includes('class="suffix"> sats<') && recv.indexOf('id="recvBalText"') > recv.indexOf('id="recvQrView"') && recv.indexOf('id="recvBalText"') < recv.indexOf('id="recvQrWrap"'), "wallet balance sits above the QR code (top-right in sats); the centred line is the requested amount");
  assert.ok(page.includes("#0F1B2D") && page.includes("#F7931A") && page.includes("qrModules * 0.58") && page.includes('darkPath.setAttribute("stroke-linecap", "butt")') && !page.includes('darkPath.setAttribute("stroke-linecap", "round")'), "QR modules render dark on white with the orange stroke, centre wordmark plate and butt linecaps (round caps merged modules and made QRs unscannable)");
  assert.ok(page.includes('id="recvQrSpin"') && page.includes('id="recvWaiting"') && page.includes('id="recvLoadError"') && page.includes("paymentReceived"), "QR spinner, waiting-for-payment line, load-error panel and paid heading exist");
  assert.ok(recv.includes('data-amt="100"') && recv.includes('data-amt="5000"') && !recv.includes('data-amt="50000"'), "quick amounts are 100/500/1,000/5,000 sats");
  assert.ok(page.includes("showRecvLoadError") && page.includes('t("walletUnreachable")') && page.includes("recvRetryBtn"), "load failure shows the centred error panel with retry (bridge errors mapped, not raw)");
  assert.ok(page.includes("yeShowRecvAmtView") && page.includes("S.boardAmt > 0 && window.yeShowRecvAmtView"), "back steps invoice to amount view before exiting home");
  assert.ok(page.includes('id="recvPaidAmtNum"') && !page.includes('id="recvPaidWhen"'), "paid view counts up +N sats with no time line");
});

test("home conversion stays visible at zero balance, Receive balances are sats-only, currencies are findable in Settings", () => {
  const page = read("selfcustody/index.html");
  assert.ok(page.includes('if (S.hidden) { el.textContent = "\\u2022\\u2022\\u2022\\u2022"; el.hidden = false; return; }') && page.includes('if (S.confirmed === null || S.confirmed === undefined) { el.hidden = true; return; }'), "home balance conversion shows at zero balance once loaded; hidden digits mask it with bullets instead of hiding the line");
  assert.ok(page.includes('balEl.hidden = true;') && !page.includes('balEl.textContent = t("availableWord")'), "Receive Available line is gone entirely (no noise line under the amount, zero balance included)");
  const sStart = page.indexOf('id="screen-settings"');
  const settings = page.slice(sStart, page.indexOf("</main>", sStart));
  assert.ok(settings.indexOf('id="currencySelect"') < settings.indexOf('id="walletHeading"'), "currency sits above the wallet switcher in Settings");
  assert.ok(!settings.includes('id="settingsRate"'), "Settings carries no separate rate line (one global currency choice, conversion on Home and at transaction time)");
  for (const name of ["Kenya", "Uganda", "Tanzania", "Rwanda", "Burundi", "South Sudan", "Ethiopia", "Somalia", "DR Congo"])
    assert.ok(page.includes(name), `currency options name ${name} so East African currencies are findable`);
  assert.ok(page.includes('el.textContent = t("rateUnavailable")'), "home conversion failure is shown, not silently hidden");
  assert.ok(!page.includes('balEl.textContent = t("rateUnavailable")'), "Receive balances carry no fiat conversion that could fail (sats only, no equivalent)");
  const initAt = page.indexOf("async function initBridge()");
  const buildAt = page.indexOf("function buildCurrencySelects()");
  const callAt = page.indexOf("buildCurrencySelects();", initAt);
  const sessAt = page.indexOf('await fetch("/bridge/session")', initAt);
  assert.ok(buildAt > -1 && callAt > initAt && sessAt > callAt, "currency selects build before the session gate (hosted page shows them before pairing)");
  assert.ok(page.includes('host.innerHTML = ""'), "currency builder is idempotent across boot retries");
  assert.ok(page.includes('id="cfConv"'), "confirm box carries the transaction conversion line");
  assert.ok(page.includes("function updateSendConv()"), "send review conversion updates live");
  assert.ok(!page.includes('yeFmtInCurrency'), "invoice echo formatter removed with invoice receive");
  assert.ok(page.indexOf("var CUR_SYMBOLS = ") < page.indexOf("async function initBridge()"), "currency list lives in outer scope so the invoice echo can convert before boot completes");
});

test("a stale cached Spark adapter can never break PIN set or Lightning-address claim (#948)", () => {
  // A pre-fix service worker once served an old spark-wallet.js from cache, so
  // a.pinValid and a.registerLightningAddress were missing and setting a PIN
  // or claiming a name failed with "is not a function". The versioned import
  // bypasses any stale copy, the v18 cache drops the old one, and the page
  // now says "reload" instead of surfacing the raw error.
  const page = read("selfcustody/index.html");
  assert.match(page, /spark-wallet\.js\?v=16/, "adapter import carries the cache-busting version");
  assert.match(page, /typeof a\.pinValid !== "function"/, "PIN set/change guard the stale-adapter case");
  assert.match(page, /typeof a\.registerLightningAddress !== "function"/, "address claim guards the stale-adapter case");
  assert.match(page, /sparkStale:/, "stale-page message exists");
  assert.match(read("selfcustody/assets/spark-wallet.js"), /spark-sdk\.js\?v=10/, "SDK import carries the version too");
  assert.match(read("selfcustody/sw.js"), /CACHE_NAME = "wavelength-v40"/, "service worker cache bumped past the stale copy");
  const setRecvAt = page.indexOf("function setRecvOut");
  const setRecvBlock = page.slice(setRecvAt, page.indexOf("function loadRecvFx", setRecvAt));
  assert.match(setRecvBlock, /claimedLnName\(\)/, "Receive shows the claimed Lightning address first, not the raw spark1 address");
  assert.match(setRecvBlock, /"@altradits\.com"/, "claimed name is shown as name@altradits.com");
  assert.match(setRecvBlock, /lnurlForName\(claimedLn\)/, "second line shows the LNURL equivalent of the claimed address");
  assert.match(page, /S\.recvBoardText/, "pill copy target is tracked for the LNURL line");
});

test("settings are grouped controls: display group, wallet actions, danger last, fees heading scoped", () => {
  const page = read("selfcustody/index.html");
  assert.ok(page.includes('data-i18n="settingsDisplay"'), "display group heading groups the global display controls");
  assert.ok(page.includes('class="set-action danger" id="sparkForgetBtn"'), "forget wallet is a separated danger action");
  assert.ok(!page.includes('data-i18n="sparkEmailText"'), "email explanation paragraph left Settings for the guide");
  assert.ok(page.includes("self-custody-quickstart.md#email-backup"), "email backup text links to the guide section");
  assert.ok(page.includes("CUR_NAMES") && page.includes("Uganda"), "currency options keep country names so East African currencies stay findable");
  const feesAt = page.indexOf('id="feesBlock"');
  assert.ok(page.indexOf('data-i18n="fees"', feesAt) > feesAt && page.indexOf('data-i18n="fees"', feesAt) < page.indexOf('id="collectAtSelect"', feesAt), "fees heading hides with its block in Spark mode");
  assert.ok(page.includes('btn.querySelector("span")'), "PIN button label updates without wiping its icon");
});

test("collapsed activity rows show only sats and date/time; details keep fee and currency", () => {
  const page = read("selfcustody/index.html");
  const renderAt = page.indexOf("function renderActivity()");
  const renderBlock = page.slice(renderAt, page.indexOf("function renderRecent()", renderAt));
  assert.ok(!renderBlock.includes('eqSpan.className = "tx-equiv"'), "collapsed row carries no currency equivalent span");
  assert.match(renderBlock, /day \+ /, "collapsed sub-line shows the day label with the time");
  assert.equal((renderBlock.match(/data-equiv-sat/g) || []).length, 1, "exactly one equivalent span remains, in the expanded detail");
  const fillAt = page.indexOf("function fillEquivSpans()");
  const fillBlock = page.slice(fillAt, page.indexOf("window.yeFillEquivSpans", fillAt));
  assert.match(fillBlock, /if \(S\.hidden\)/, "hidden digits mask activity equivalents too");
});

test("Ndalashi Buyer App keeps DOM-only rendering, Bitcoin-only copy, and matching IDs across shops and orders", () => {
  const js = read("ndalashi/buyer.js");
  assert.doesNotMatch(js, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "buyer.js renders via DOM nodes only");
  assert.doesNotMatch(js, /m-?pesa/i, "buyer.js stays Bitcoin-only");
  assert.doesNotMatch(js, /\u2014/, "buyer.js has no em-dashes");
  const ids = [...new Set([...js.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]))];
  assert.ok(ids.length >= 25, "buyer.js references its page elements");
  for (const file of ["ndalashi/shops.html", "ndalashi/orders.html"]) {
    const html = read(file);
    assert.doesNotMatch(html, /m-?pesa/i, `${file} stays Bitcoin-only`);
    assert.doesNotMatch(html, /\u2014/, `${file} has no em-dashes`);
    assert.equal((html.match(/data-nav="/g) || []).length, 3, `${file} has 3 buyer tabs (Shops, Cart, My Orders)`);
    assert.ok(html.includes('id="cart-badge"'), `${file} carries live cart count badge`);
    for (const id of ids) {
      assert.ok(html.includes(`id="${id}"`), `${file} defines #${id} used by buyer.js`);
    }
  }
});

test("Ndalashi Spark shop auth is constant-time hashed, header-carried, and Seller Wallet neutralizes CSV exports", () => {
  const lib = read("lib/ndalashi.js");
  assert.match(lib, /crypto\.timingSafeEqual/, "lib/ndalashi.js compares Spark shop auth hashes in constant time");
  assert.match(lib, /ndauth:\$\{till\}/, "lib/ndalashi.js stores only hashed shop auth under ndauth:");
  const api = read("api/ndalashi.js");
  assert.match(api, /x-ndalashi-auth/, "api/ndalashi.js reads shop auth key from header");
  assert.doesNotMatch(api, /searchParams\.get\("shopKey"\)/, "api/ndalashi.js never reads shopKey from URL query strings");
  const app = read("ndalashi/app.js");
  assert.doesNotMatch(app, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "ndalashi/app.js renders via DOM nodes only");
  assert.match(app, /if \(\/\^\\s\*\[=\+\\-@\]\/\.test\(str\)/, "ndalashi/app.js neutralizes CSV spreadsheet formula prefixes");
  const walletJs = read("ndalashi/wallet.js");
  const html = read("ndalashi/index.html");
  assert.doesNotMatch(walletJs, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "ndalashi/wallet.js renders via DOM nodes only");
  assert.doesNotMatch(walletJs, /m-?pesa|withdraw\(/i, "ndalashi/wallet.js stays Lightning/Spark receive-and-send only");
  assert.match(walletJs, /date,time,type,amount_sats,fee_sats,status,note/, "Seller Wallet exports wallet history CSV");
  assert.match(walletJs, /w-send-preview[\s\S]*w-send-confirm/, "Seller Wallet enforces two-step review before confirm send");
  for (const [, id] of walletJs.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `ndalashi/wallet.js: #${id} exists in ndalashi/index.html`);
  assert.doesNotMatch(app, /data-ord-paid|ordPaidButton|markPaid:/, "ndalashi/app.js: no manual Mark paid button; buyer orders settle only from paid Lightning invoice");
  assert.match(lib, /Order can only be settled by its paid invoice/, "lib/ndalashi.js: Spark/invoiced orders require matching invoiceId to mark paid");
  assert.match(app, /if \(!wordsSaved\(\)\) \{\s*await openRecoveryBackup\(/, "ndalashi/app.js: opens 12 recovery words immediately after shop signup/publish");
  assert.match(read("ndalashi/index.html"), /<h1 class="nd-title">POS<\/h1>/, "Seller app heading is labeled POS");
  assert.ok(read("index.html").includes('<a href="/ndalashi">POS</a>'), "homepage top nav links /ndalashi as POS");
  assert.ok(read("selfcustody/index.html").includes('href="/ndalashi/shops"'), "Self-Custody wallet links to Buyer Shops");
  assert.ok(read("yebente/app/index.html").includes('href="/ndalashi/shops"'), "Custodial wallet links to Buyer Shops");
  assert.match(lib, /SAFE_MAP_HOSTS/, "lib/ndalashi.js validates delivery location pins against safe map hosts");
  assert.match(read("server.mjs"), /rel === "\/ndalashi\/shops\.html" && req\.method === "GET" && url\.searchParams\.get\("id"\)/, "server.mjs renders HTML-escaped OG previews for shared shop/item links");
  const rcJs = read("ndalashi/receipt.js");
  assert.doesNotMatch(rcJs, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "ndalashi/receipt.js renders via DOM nodes only");
  assert.doesNotMatch(rcJs, /\u2014/, "ndalashi/receipt.js has no em-dashes");
  assert.ok(rcJs.includes("/assets/logo.png"), "ndalashi/receipt.js includes Altradits logo letterhead");
  for (const p of ["ndalashi/index.html", "ndalashi/shops.html", "ndalashi/orders.html"]) {
    assert.ok(read(p).includes("/ndalashi/receipt.js"), `${p} loads shared confirmation receipt renderer`);
  }
  const lnMod = read("lib/lightning-address.mjs");
  assert.match(lnMod, /export async function mintOrderInvoiceFor\(/, "lib/lightning-address.mjs supports instant non-custodial order invoice minting");
  assert.match(lnMod, /export async function invoiceStatusFor\(/, "lib/lightning-address.mjs supports automated settlement checks");
  assert.doesNotMatch(app, /data-ord-accept|data-ord-decline|data-ord-release/, "ndalashi/app.js eliminates seller confirmation UI (paid-only orders)");
  assert.ok(app.includes("&paidOnly=1"), "ndalashi/app.js fetches paid-only orders so unpaid/fake clients never reach seller inbox");
  const buyerJs = read("ndalashi/buyer.js");
  assert.ok(buyerJs.includes('localStorage.getItem("ye-spark-wallet")') && buyerJs.includes("/self-custody/spark/#pay="), "ndalashi/buyer.js routes same-device Spark wallet buyers straight to wallet Send");
  const cpJs = read("selfcustody/assets/checkout-pay.js");
  assert.ok(read("selfcustody/index.html").includes("/self-custody/assets/checkout-pay.js"), "selfcustody/index.html loads checkout-pay handoff script");
  assert.match(cpJs, /BOLT11_RE/, "checkout-pay.js strictly validates BOLT11 invoice format");
  assert.match(cpJs, /history\.replaceState/, "checkout-pay.js scrubs the #pay fragment after reading");
  assert.doesNotMatch(cpJs, /sendConfirmBtn/, "checkout-pay.js never auto-confirms payments (user must review and confirm)");
  assert.ok(cpJs.includes("payBtn.click()"), "checkout-pay.js skips redundant Review click to open final Confirm & Pay directly");
  assert.ok(buyerJs.includes("Till.copyText(order.invoicePr)"), "ndalashi/buyer.js auto-copies invoice when opening QR screen");
  assert.ok(cpJs.includes("/ndalashi/orders?order="), "checkout-pay.js returns buyer to their Altradits order receipt once paid");
  assert.doesNotMatch(app, /localStorage\.clear\(|removeItem\(["']nd\.sales["']\)|removeItem\(["']nd\.seenPaidOrders["']\)/, "ndalashi/app.js never clears paid sales or paid order records");
  const clearFn = app.slice(app.indexOf("async function clearShopData(scope)"), app.indexOf("function orderBasketMap"));
  assert.ok(clearFn.length > 50, "clearShopData helper exists");
  assert.doesNotMatch(clearFn, /nd\.sales|nd\.seenPaidOrders|saveSales|sales\s*=|ye-spark-wallet|localStorage\.clear/, "clearShopData never touches paid sales, paid orders, or wallet keys");
  assert.doesNotMatch(walletJs, /localStorage\.clear\(|removeItem\(["']nd\.sales["']\)/, "ndalashi/wallet.js never clears transaction records");
  assert.ok(app.includes("async function clearShopData(scope)") && html.includes('id="clear-data-box"'), "POS lets shops clear non-transaction shop data while keeping paid transactions immutable");
  assert.ok(app.includes("function evalCalcExpr(raw)") && html.includes('id="quick-calc"'), "Quick sale includes safe inline calculator");
  assert.doesNotMatch(app, /\beval\s*\(|new\s+Function\b/, "ndalashi/app.js never uses eval or Function");
  assert.ok(rcJs.includes("paidToLabel") && rcJs.includes("paidFromLabel"), "ndalashi/receipt.js displays Paid to and Paid from payment addresses");
  assert.match(lib, /function cleanPayerAddress\(/, "lib/ndalashi.js strictly validates payerAddress");
  for (const p of ["ndalashi/index.html", "ndalashi/shops.html", "ndalashi/orders.html"]) {
    const h = read(p);
    assert.ok(h.includes("min-height:0") && h.includes("position:fixed;inset:0"), `${p}: shell overrides ktown 100vh min-height and pins cleanly to the live mobile viewport`);
  }
  const scSw = read("selfcustody/sw.js");
  assert.ok(scSw.indexOf('url.pathname === "/self-custody/assets/spark-sdk.js"') < scSw.indexOf('url.pathname.indexOf("/self-custody/assets/") === 0'), "6.7 MB versioned spark-sdk.js is served cache-first ahead of network-first adapter scripts");
  assert.doesNotMatch(read("selfcustody/.htaccess"), /FilesMatch[^>\n]*spark-sdk/, "selfcustody/.htaccess allows immutable caching of versioned spark-sdk.js?v=10");
  assert.ok(html.includes('id="backup-ln-box"') && app.includes("async function confirmBackupLightningAddress()"), "after confirming 12 recovery words, shopkeeper chooses and confirms a Lightning address");
  assert.ok(html.includes('id="btn-backup-send"') && app.includes('NdalashiWallet.open("send")'), "confirming the Lightning address offers direct handoff to Send sats");
  assert.ok(walletJs.includes("w-send-paste") && walletJs.includes("w-send-max") && walletJs.includes("w-recent-list"), "Seller Wallet Send includes 1-tap Paste, Max, and recent recipient chips");
  assert.match(walletJs, /if \(!clean \|\| \/\^lnbc\/i\.test\(clean\)\) return;/, "recent recipients skip one-time BOLT11 invoices");
  assert.ok(html.includes('id="pay-bal"') && html.includes('id="paid-bal"'), "POS counter-sale Receive and Paid screens show live wallet balance");
  const scPage = read("selfcustody/index.html");
  assert.ok(scPage.includes('id="recvTopBal"') && scPage.includes('id="sendTopBal"'), "Self-Custody wallet pins live balance in the top bar across Receive and Send");
  assert.doesNotMatch(scPage, /#sendAvail\s*\{\s*display:\s*none/, "Send balance is never hidden on short mobile screens");
  assert.ok(api.includes("rl:nd:ti:") && api.includes("rl:nd:tis:"), "api/ndalashi.js rate-limits delegated Staff-mode till invoices and status checks");
  assert.match(lib, /TILL_INV_KEY\(id\)/, "lib/ndalashi.js checks delegated till invoice ownership before polling status");
  assert.ok(app.includes("async function hideWalletForStaff(") && app.includes("sp.forgetWallet()") && app.includes("nd.ownerSparkHash"), "hiding the wallet for staff wipes on-device spending keys and binds owner unlock to the shop's owner Spark hash");
  assert.doesNotMatch(app, /staffShopKey/, "Staff mode never stores any shop auth secret in localStorage");
  assert.match(html, /id="owner-words" type="password"/, "owner 12-word unlock input is masked by default");
  assert.ok(walletJs.includes("ctx.isStaffMode && ctx.isStaffMode()"), "Seller Wallet refuses to open or send when in Staff mode");
  const teamJs = read("ndalashi/team.js");
  const tplJs = read("assets/ndalashi-templates.js");
  assert.doesNotMatch(teamJs, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "ndalashi/team.js renders via DOM nodes only");
  assert.doesNotMatch(teamJs, /\u2014/, "ndalashi/team.js has no em-dashes");
  assert.doesNotMatch(tplJs, /\u2014/, "assets/ndalashi-templates.js has no em-dashes");
  assert.doesNotMatch(tplJs, /wallet_send|recovery_words|clear_data/, "industry templates never grant wallet/send/clear rights to employees");
  assert.match(teamJs, /PBKDF2[\s\S]*AES-GCM/, "employee PINs are sealed with PBKDF2 + AES-GCM badges");
  assert.ok(teamJs.includes("if (ctx.isStaffMode() || getActiveStaff())"), "Owner Dashboard refuses Staff mode and employee sessions");
  assert.match(html, /id="staff-pin-input" type="password"/, "staff PIN entry input is masked");
  assert.match(html, /id="emp-pin" type="password"/, "employee PIN creation input is masked");
  for (const [, id] of teamJs.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `ndalashi/team.js: #${id} exists in ndalashi/index.html`);
  for (const k of ["rl:nd:opsd:", "rl:nd:opsr:", "rl:nd:opsc:", "rl:nd:opse:", "rl:nd:po:", "rl:nd:pol:", "rl:nd:poa:"])
    assert.ok(api.includes(k), `api/ndalashi.js rate-limits ${k}`);
  const restockJs = read("ndalashi/restock.js");
  assert.doesNotMatch(restockJs, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "ndalashi/restock.js renders via DOM nodes only");
  assert.doesNotMatch(restockJs, /\u2014/, "ndalashi/restock.js has no em-dashes");
  for (const [, id] of restockJs.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `ndalashi/restock.js: #${id} exists in ndalashi/index.html`);
  assert.match(lib, /Pay the supplier invoice before confirming delivery/, "lib/ndalashi.js requires Lightning payment confirmation before marking a restock delivered");
  assert.match(lib, /import\("\.\/email\.js"\)/, "lib/ndalashi.js emails suppliers on restock requests via lib/email.js");
  const brandJs = read("ndalashi/brand.js");
  assert.doesNotMatch(brandJs, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "ndalashi/brand.js renders via DOM nodes only");
  assert.doesNotMatch(brandJs, /\u2014/, "ndalashi/brand.js has no em-dashes");
  for (const [, id] of brandJs.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `ndalashi/brand.js: #${id} exists in ndalashi/index.html`);
  for (const k of ["rl:nd:brg:", "rl:nd:brs:", "rl:nd:brb:", "rl:nd:brt:", "rl:nd:brr:", "rl:nd:bat:", "rl:nd:batg:", "rl:nd:svcs:", "rl:nd:svcg:"])
    assert.ok(api.includes(k), `api/ndalashi.js rate-limits ${k}`);
  assert.match(lib, /export async function createRoyaltyInvoice\(/, "lib/ndalashi.js supports non-custodial Spark franchise royalty invoicing");
  const supplyJs = read("ndalashi/supply.js");
  assert.doesNotMatch(supplyJs, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "ndalashi/supply.js renders via DOM nodes only");
  assert.doesNotMatch(supplyJs, /\u2014/, "ndalashi/supply.js has no em-dashes");
  for (const [, id] of supplyJs.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `ndalashi/supply.js: #${id} exists in ndalashi/index.html`);
  assert.match(lib, /Wait for the buyer to pay the invoice before dispatching/, "lib/ndalashi.js refuses B2B dispatch before Lightning invoice payment");
  assert.match(lib, /export async function recordProductionBatch\(/, "lib/ndalashi.js records owner-authenticated manufacturer batches");
  const serviceJs = read("ndalashi/service.js");
  assert.doesNotMatch(serviceJs, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "ndalashi/service.js renders via DOM nodes only");
  assert.doesNotMatch(serviceJs, /\u2014/, "ndalashi/service.js has no em-dashes");
  assert.match(serviceJs, /SAFE_MAP_URL/, "ndalashi/service.js validates map pin links against trusted Google Maps hosts only");
  for (const [, id] of serviceJs.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `ndalashi/service.js: #${id} exists in ndalashi/index.html`);
  assert.match(lib, /export async function saveServiceTicket\(/, "lib/ndalashi.js persists service tickets cleanly");
  assert.match(lib, /async function recordProofOfTrade\(/, "lib/ndalashi.js tracks server-verified Proof-of-Trade settled orders");
  assert.ok(app.includes("function printCounterQrPoster()") && html.includes('id="btn-pub-poster"'), "Seller POS generates printable counter QR posters offline");
  const shopsHtml = read("ndalashi/shops.html");
  const ordersHtml = read("ndalashi/orders.html");
  for (const id of ["btn-buyer-wallet", "btn-shop-fav", "btn-shop-share", "shop-trust-bar", "btn-add-as-supplier", "sector-bar", "town-filter", "od-reorder"]) {
    assert.ok(shopsHtml.includes(`id="${id}"`), `ndalashi/shops.html carries #${id}`);
    assert.ok(ordersHtml.includes(`id="${id}"`), `ndalashi/orders.html carries #${id}`);
  }
});

test("Vuka live PWA: CSP parity on both stacks, slashed scope redirect, precached shell exists, zero DOM innerHTML injection", () => {
  const html = read("vuka/index.html");
  const ht = read("vuka/.htaccess");
  const rootHt = read(".htaccess");
  const srv = read("server.mjs");
  const sw = read("vuka/sw.js");
  const js = read("vuka/app.js");
  const man = JSON.parse(read("vuka/manifest.webmanifest"));
  const stripFrame = (x) => x.replace(/frame-ancestors 'none';?/, "").replace(/;\s*$/, "").trim();
  const metaCsp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const htCsp = ht.match(/Content-Security-Policy "([^"]+)"/)[1];
  assert.equal(stripFrame(htCsp), stripFrame(metaCsp), "vuka/.htaccess CSP matches vuka/index.html meta policy");
  assert.ok(rootHt.includes("RewriteRule ^vuka$ /vuka/ [R=301,L]"), ".htaccess redirects bare /vuka to /vuka/");
  assert.ok(srv.includes('url.pathname === "/vuka"'), "server.mjs redirects bare /vuka to /vuka/");
  assert.equal(man.scope, "/vuka/", "manifest scope matches slashed /vuka/ worker scope");
  assert.equal(man.start_url, "/vuka/", "manifest start_url matches slashed /vuka/");
  for (const icon of man.icons) assert.ok(fs.existsSync(path.join(root, icon.src.replace(/^\//, ""))), `Vuka manifest icon ships: ${icon.src}`);
  const shellBlock = sw.slice(sw.indexOf("const SHELL = ["), sw.indexOf("];", sw.indexOf("const SHELL = [")));
  for (const m of shellBlock.matchAll(/"(\/[^"]+)"/g)) {
    const p = m[1] === "/vuka/" ? "vuka/index.html" : m[1].replace(/^\//, "");
    assert.ok(fs.existsSync(path.join(root, p)), `vuka/sw.js precached asset exists: ${m[1]}`);
  }
  assert.doesNotMatch(js, /\.innerHTML\b|outerHTML\b|insertAdjacentHTML\b/, "vuka/app.js renders via DOM nodes and validated SVG only");
  for (const [, id] of js.matchAll(/\$\("([a-z-]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `vuka/app.js: #${id} exists in vuka/index.html`);
});

// Manual rails (GET /api/yebente/manual-rails): pay-by-hand instructions for
// the Help card when no automated rail can settle. Open data, no wallet needed.
// Every pattern below accepts its example number, every entry names its
// evidence, and nothing here can move money.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "altradits-manual-")));
for (const k of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "DATA_DIR"]) delete process.env[k];
Object.assign(process.env, { SITE_URL: "https://altradits.test" });

const api = await import("../api/yebente.js");

test("the Help card lists manual rails for Ethiopia, Tanzania and USSD fallbacks", async () => {
  const r = await api.GET(new Request("https://altradits.test/api/yebente/manual-rails"));
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(d.rails) && d.rails.length >= 5);
  for (const m of d.rails) {
    assert.ok(m.id && m.country && m.network && m.currency, m.id);
    assert.ok(Array.isArray(m.payer) && m.payer.length > 0, `${m.id}: payer steps`);
    assert.ok(Array.isArray(m.payee) && m.payee.length > 0, `${m.id}: evidence reminder`);
    assert.ok(m.example, `${m.id}: example shown`);
  }
  const ids = d.rails.map((m) => m.id);
  assert.ok(ids.includes("telebirr-manual"), "Ethiopia covered");
  assert.ok(ids.some((i) => i.startsWith("tz-")), "Tanzania covered");
  assert.ok(ids.some((i) => i.startsWith("machankura-")), "USSD fallback covered");
});

test("every pattern accepts its example and rejects a wrong country code", async () => {
  const d = await (await api.GET(new Request("https://altradits.test/api/yebente/manual-rails"))).json();
  for (const m of d.rails.filter((m) => m.pattern)) {
    const re = new RegExp(m.pattern);
    assert.ok(re.test(m.example), `${m.id}: ${m.example} must match ${m.pattern}`);
    assert.ok(!re.test(`+999${m.example.slice(4)}`), `${m.id}: wrong country must fail`);
  }
});

test("no manual entry moves money or names a secret", async () => {
  const d = await (await api.GET(new Request("https://altradits.test/api/yebente/manual-rails"))).json();
  const text = JSON.stringify(d.rails);
  assert.ok(!/key|secret|token|password|macaroon/i.test(text), "instructions only, no credentials");
});

test("the registry source is credited in the data file", async () => {
  const src = fs.readFileSync(new URL("../data/manual-rails.js", import.meta.url), "utf8");
  assert.match(src, /minmoto\/payment-channels/, "source linked");
  assert.match(src, /MIT/, "license named");
});

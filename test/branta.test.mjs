// Branta receive registration: mapping, fail-open paths, keyless skip.
// Run: node --test test/branta.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerTip, setBrantaFetch } from "../lib/branta.js";

const SAVED_KEY = process.env.BRANTA_API_KEY;
const SAVED_HMAC = process.env.BRANTA_HMAC_SECRET;
const withKey = () => { process.env.BRANTA_API_KEY = "test-key"; };
const restore = () => {
  if (SAVED_KEY === undefined) delete process.env.BRANTA_API_KEY;
  else process.env.BRANTA_API_KEY = SAVED_KEY;
  if (SAVED_HMAC === undefined) delete process.env.BRANTA_HMAC_SECRET;
  else process.env.BRANTA_HMAC_SECRET = SAVED_HMAC;
  setBrantaFetch(null);
};
const okReply = () => new Response(JSON.stringify({ destinations: [{ id: "d1", value: "b1", type: "bolt11" }] }), { status: 200 });

test("keyless or bad input skips without network", async () => {
  delete process.env.BRANTA_API_KEY;
  let called = 0;
  setBrantaFetch(async () => { called++; return okReply(); });
  assert.equal(await registerTip({ bolt11: "lnbc1fake", description: "d", ttlSeconds: 600 }), null);
  withKey();
  assert.equal(await registerTip({ bolt11: "", description: "d", ttlSeconds: 600 }), null);
  assert.equal(await registerTip({ bolt11: null, description: "d", ttlSeconds: 600 }), null);
  assert.equal(called, 0);
  restore();
});

test("success maps id, secret and verify URL", async () => {
  withKey();
  let seen;
  setBrantaFetch(async (url, opts) => {
    seen = { url: String(url), method: opts?.method, body: String(opts?.body || "") };
    return okReply();
  });
  const r = await registerTip({ bolt11: "lnbc1fake", description: "Support", ttlSeconds: 600 });
  assert.equal(r.id, "b1");
  assert.ok(r.secret.length > 0);
  assert.ok((r.verifyUrl || "").startsWith("https://"));
  assert.ok(seen.url.includes("guardrail.branta.pro"));
  assert.equal(seen.method, "POST");
  assert.ok(seen.body.includes('"type":"bolt11"'), "bolt11 destination registered");
  assert.ok(!seen.body.includes("lnbc1fake"), "invoice leaves encrypted");
  assert.ok(!seen.body.includes("Support"), "description leaves encrypted");
  restore();
});

test("failure and bad replies resolve null, never throw", async () => {
  withKey();
  setBrantaFetch(async () => { throw new Error("down"); });
  assert.equal(await registerTip({ bolt11: "lnbc1", description: "d", ttlSeconds: 600 }), null);
  setBrantaFetch(async () => new Response("nope", { status: 500 }));
  assert.equal(await registerTip({ bolt11: "lnbc1", description: "d", ttlSeconds: 600 }), null);
  setBrantaFetch(async () => new Response(JSON.stringify({ destinations: [] }), { status: 200 }));
  assert.equal(await registerTip({ bolt11: "lnbc1", description: "d", ttlSeconds: 600 }), null);
  restore();
});

test("errors never leak the key", async () => {
  withKey();
  setBrantaFetch(async () => { throw new Error("key test-key rejected"); });
  assert.equal(await registerTip({ bolt11: "lnbc1", description: "d", ttlSeconds: 600 }), null);
  restore();
});

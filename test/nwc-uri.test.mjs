// NWC connection strings: the exact parser the app ships, tested here.
// Valid vectors connect; every malformed shape fails with plain words.
// Run: node --test test/nwc-uri.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

const { parseNwcUri, nwcLabel, NWC_RELAYS } = await import("../yebente/src/services/nwcUri.js");

const PUB = "a".repeat(64);
const SEC = "b".repeat(64);
const good = () => `nostr+walletconnect://${PUB}?relay=${encodeURIComponent("wss://relay.getalby.com/v1")}&secret=${SEC}&lud16=me%40getalby.com`;

test("a good string parses to wallet, relays, secret and address", () => {
  const p = parseNwcUri(good());
  assert.equal(p.walletPubkey, PUB);
  assert.deepEqual(p.relays, ["wss://relay.getalby.com/v1"]);
  assert.equal(p.secret, SEC);
  assert.equal(p.lud16, "me@getalby.com");
  assert.equal(nwcLabel(p), "me@getalby.com");
});

test("every malformed shape fails with plain words", () => {
  const bad = (s) => assert.throws(() => parseNwcUri(s), Error);
  bad("");
  bad("https://example.com/x");
  bad(`nostr+walletconnect://short?relay=${encodeURIComponent("wss://relay.getalby.com/v1")}&secret=${SEC}`);
  bad(`nostr+walletconnect://${PUB}?secret=${SEC}`);
  bad(`nostr+walletconnect://${PUB}?relay=${encodeURIComponent("wss://relay.getalby.com/v1")}&secret=xyz`);
  bad(`nostr+walletconnect://${PUB}?relay=${encodeURIComponent("wss://evil.example.com")}&secret=${SEC}`);
  bad(`nostr+walletconnect://${PUB}?relay=${encodeURIComponent("ws://relay.getalby.com/v1")}&secret=${SEC}`);
  bad(`nostr+walletconnect://${PUB}?relay=${encodeURIComponent("wss://relay.getalby.com/v1")}&secret=${SEC}&lud16=not-an-address`);
});

test("the allowlist names exactly the CSP relays, and labels fall back", () => {
  assert.deepEqual(NWC_RELAYS, ["relay.getalby.com", "nos.lol", "relay.primal.net", "relay.snort.social"]);
  const p = parseNwcUri(`nostr+walletconnect://${PUB}?relay=${encodeURIComponent("wss://nos.lol")}&secret=${SEC}`);
  assert.equal(p.lud16, null);
  assert.equal(nwcLabel(p), "aaaaaaaa…aaaa");
  assert.equal(nwcLabel(null), "connected wallet");
});

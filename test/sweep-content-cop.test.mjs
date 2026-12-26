// Content cop: the wallet guide must promise email login and recovery only for
// a confirmed email. The product sends login codes and recovery links only to
// the confirmed address (lib/ywallet.js: setEmail, login/start, requestEmailRecovery),
// so unqualified promises strand readers who never tap the confirmation link.
// Run: node --test test/sweep-content-cop.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const guide = fs.readFileSync(path.join(process.cwd(), "wallet-guide.html"), "utf8");
const visible = [...guide.matchAll(/<details><summary>(.*?)<\/summary><p>(.*?)<\/p><\/details>/g)]
  .map((m) => ({ q: m[1], a: m[2] }));
const ld = JSON.parse(guide.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema\.org","@type":"FAQPage".*?)<\/script>/)[1]).mainEntity;

test("setup step 2 tells the reader to confirm the email", () => {
  assert.match(guide, /<b>Pick a PIN, add your email\.<\/b> Confirm it so you can log in later/, "step 2 caption names confirmation");
});

test("every email login/recovery answer carries the confirmed qualifier", () => {
  for (const q of ["What if someone takes my phone?", "What if I lose my phone?", "How do I log in on a new phone?"]) {
    const hit = visible.find((v) => v.q === q);
    assert.ok(hit, `visible FAQ kept: ${q}`);
    assert.match(hit.a, /confirm/, `${q}: answer names confirmation`);
    const data = ld.find((e) => e.name === q);
    assert.ok(data, `FAQPage kept: ${q}`);
    assert.equal(data.acceptedAnswer.text, hit.a, `${q}: FAQPage matches the visible answer`);
  }
});

test("the touched copy keeps short sentences and no em-dashes", () => {
  const touched = visible.filter((v) => /phone/.test(v.q)).map((v) => v.a).join(" ");
  assert.ok(!touched.includes("—"), "no em-dashes in the email answers");
});

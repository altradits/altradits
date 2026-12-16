// Trivia defaults (#749): with both switches unset, play refuses and only
// health answers. Retirement keeps this true until the code is removed.
// Run: node --test test/trivia-defaults.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

for (const k of ["TRIVIA", "TRIVIA_STAKES"]) delete process.env[k];
const { triviaOn, stakesOn, triviaHealth, requireTrivia } = await import("../lib/trivia.js");

test("unset switches: play refuses, health answers", () => {
  assert.equal(triviaOn(), false);
  assert.equal(stakesOn(), false);
  assert.throws(requireTrivia, /off/);
  const h = triviaHealth();
  assert.equal(h.ok, true);
  assert.equal(h.on, false);
  assert.equal(h.stakes, false);
});

test("stakes alone never open play", () => {
  process.env.TRIVIA_STAKES = "on";
  try {
    assert.equal(stakesOn(), true);
    assert.throws(requireTrivia, /off/, "TRIVIA unset still refuses");
  } finally { delete process.env.TRIVIA_STAKES; }
  assert.equal(stakesOn(), false);
});

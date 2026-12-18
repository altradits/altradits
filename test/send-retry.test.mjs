// Lightning sends never invite a blind retry: an answer lost to a timeout or
// a dropped connection may mean the money moved (a fresh invoice per try for
// addresses), so uncertain failures show Done with a History pointer while
// plain refusals keep their retry. Run: node --test test/send-retry.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("the built bundle carries both History pointers for uncertain sends", () => {
  const bundle = fs.readdirSync(path.join(ROOT, "yebente/app/assets")).find((f) => /^index-[\w-]+\.js$/.test(f));
  const hits = bundle && read(`yebente/app/assets/${bundle}`).match(/may have gone through/g);
  assert.ok(hits && hits.length >= 2, "the built bundle carries both History pointers");
  const js = bundle ? read(`yebente/app/assets/${bundle}`) : "";
  assert.ok(js.includes("cannot watch this invoice"), "untracked invoices get the plain note, not a forever spinner");
  assert.ok(js.includes("Waiting for payment"), "tracked invoices keep the spinner");
  assert.ok(js.includes("Remove this phone"), "per-device Remove buttons name their phone");
});

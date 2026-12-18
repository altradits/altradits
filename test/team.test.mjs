// The team roster: every department has a named head and staff with titles,
// contact, qualifications and an active email stamp; tasks pick the staff
// member whose jurisdiction matches, else the head.
// Run: node --test test/team.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { COMMS } from "../data/team-comms.js";
import { roster, pickAssignee, signatureFor, personFor } from "../lib/team.js";

const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");

test("every department outlines head and staff: names, titles, contact, qualifications, stamps", () => {
  const r = roster();
  assert.equal(r.departments.length, COMMS.length);
  for (const d of r.departments) {
    assert.match(d.address, /^[\w]+@altradits\.com$/, `${d.id}: department contact`);
    assert.ok(d.head.name && d.head.title, `${d.id}: head named with title`);
    assert.ok(d.head.qualifications.length >= 2, `${d.id}: head qualifications outlined`);
    assert.equal(d.head.stampActive, d.sendsAs, `${d.id}: head stamp state honest`);
    assert.ok(d.head.signature[0] === d.head.name && d.head.signature[2].includes(d.address), `${d.id}: head stamp carries name and contact`);
    assert.ok(d.staff.length >= 2, `${d.id}: staffed`);
    for (const s of d.staff) {
      assert.ok(s.name && s.title, `${d.id}/${s.name}: titled`);
      assert.ok(s.qualifications.length >= 1, `${d.id}/${s.name}: qualifications outlined`);
      assert.ok(s.signature[0] === s.name && s.signature[1].includes(s.title) && s.signature[2].includes(d.address), `${d.id}/${s.name}: own stamp active`);
    }
  }
});

test("assignment matches jurisdiction, heads take what nobody owns", () => {
  assert.equal(pickAssignee("tech", "channel balance monitoring on the node").assigneeName, "Nathan Getachew");
  assert.equal(pickAssignee("trust", "privacy request: delete my data").assigneeName, "Andrew Barasa");
  assert.equal(pickAssignee("personal", "travel options for the bootcamp venue").assigneeKind, "staff");
  const head = pickAssignee("tech", "zzzz qqqq unknown words");
  assert.equal(head.assigneeKind, "head");
  assert.equal(head.assigneeName, "Brian Otieno");
});

test("stamps fall back to the department head for unknown people", () => {
  assert.deepEqual(signatureFor("office"), signatureFor("office", "Nobody Here"));
  assert.equal(personFor("tech", "Nathan Getachew").kind, "staff");
  assert.equal(personFor("tech", "Brian Otieno").kind, "head");
});

test("docs/team.md stays in sync with the roster", () => {
  const doc = fs.readFileSync(path.join(root, "docs/team.md"), "utf8");
  for (const d of roster().departments) {
    assert.ok(doc.includes(d.address), `${d.id}: contact in doc`);
    assert.ok(doc.includes(d.head.name), `${d.id}: head in doc`);
    for (const s of d.staff) assert.ok(doc.includes(s.name), `${d.id}/${s.name} in doc`);
  }
});

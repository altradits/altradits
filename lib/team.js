// The Altradits team as one working roster: every department's head and
// staff with names, titles, contact, department and qualifications, plus
// the two things the work loops need: a named assignee per task (matched
// by jurisdiction) and a personal email stamp per person.
import { COMMS, commsFor } from "../data/team-comms.js";

const slug = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// One person's email stamp: name, title at Altradits, department contact.
export function signatureFor(deptId, personName) {
  const c = commsFor(deptId);
  if (personName) {
    const person = personName === c.head.name ? c.head : (c.staff || []).find((s) => s.name === personName);
    if (person) return [person.name, `${person.title}, Altradits`, `${c.address} · altradits.com`];
  }
  return c.signature;
}

export function personFor(deptId, personName) {
  const c = commsFor(deptId);
  if (!personName) return null;
  if (personName === c.head.name) return { ...c.head, kind: "head", department: c.id, departmentName: c.name, address: c.address };
  const s = (c.staff || []).find((x) => x.name === personName);
  return s ? { ...s, kind: "staff", department: c.id, departmentName: c.name, address: c.address } : null;
}

const words = (text) => new Set(String(text || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length > 3));

// Pick who works a task: the staff member whose jurisdiction best matches
// the task words. No match means the head takes it. Deterministic: equal
// scores keep roster order.
export function pickAssignee(deptId, text) {
  const c = commsFor(deptId);
  const want = words(text);
  let best = null;
  for (const s of c.staff || []) {
    const have = words(`${s.title} ${(s.jurisdiction || []).join(" ")}`);
    let score = 0;
    for (const w of want) if (have.has(w)) score++;
    if (score > 0 && (!best || score > best.score)) best = { person: s, score };
  }
  const p = best ? best.person : c.head;
  return {
    assigneeId: slug(p.name),
    assigneeName: p.name,
    assigneeTitle: p.title,
    assigneeKind: best ? "staff" : "head",
    department: c.id,
  };
}

// The full roster for the admin and docs/team.md: contact per department,
// every person with title and qualifications, stamp state per person.
export function roster() {
  return {
    generatedAt: new Date().toISOString(),
    departments: COMMS.map((c) => ({
      id: c.id,
      name: c.name,
      address: c.address,
      purpose: c.purpose,
      backup: c.backup,
      reportsTo: c.reportsTo,
      sendsAs: c.sendsAs !== false,
      sla: c.sla || null,
      head: {
        name: c.head.name,
        title: c.head.title,
        kind: "head",
        qualifications: c.head.qualifications || [],
        signature: signatureFor(c.id, c.head.name),
        stampActive: c.sendsAs !== false,
      },
      staff: (c.staff || []).map((s) => ({
        name: s.name,
        title: s.title,
        kind: "staff",
        qualifications: s.qualifications || s.jurisdiction || [],
        jurisdiction: s.jurisdiction || [],
        signature: signatureFor(c.id, s.name),
        stampActive: c.sendsAs !== false,
      })),
    })),
  };
}

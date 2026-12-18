// Student care team answers: deterministic FAQ matching over
// data/student-faq.js, signed by the named Community Care member who
// owns the topic. No AI model, no API key: the same question always gets
// the same approved answer, and unmatched questions are recorded for the
// weekly answer-bank review instead of being guessed.
import { STUDENT_FAQS } from "../data/student-faq.js";
import { commsFor } from "../data/team-comms.js";
import { signatureFor } from "./team.js";

const STOP = new Set(["what", "when", "does", "your", "wants", "want", "need", "really", "please", "tell", "about", "have", "with", "this", "that", "from", "into", "will", "would", "should", "could", "doesnt", "cant", "dont", "isn", "how", "why", "the", "and", "for", "you", "are", "was", "has", "its", "can", "get", "got"]);

const words = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w));

// Best questionnaire match, or null. Question words weigh most, then the
// answer text, then newlines in the question itself. Ties keep bank order.
export function searchFaq(text) {
  const want = new Set(words(text));
  if (!want.size) return null;
  let best = null;
  for (const entry of STUDENT_FAQS) {
    const q = new Set(words(entry.question));
    const a = new Set(words(entry.answer));
    let score = 0;
    for (const w of want) {
      if (q.has(w)) score += 3;
      if (a.has(w)) score += 2;
    }
    if (score >= 3 && (!best || score > best.score)) best = { entry, score };
  }
  return best?.entry || null;
}

// The student care team: Community Care (growth), its named members and
// their stamps. Samuel Bekele leads; Esther, Ivy and David answer.
export function studentTeam() {
  const c = commsFor("growth");
  const member = (p, kind) => ({ name: p.name, title: p.title, kind, signature: signatureFor("growth", p.name) });
  return {
    department: c.id,
    name: c.name,
    address: c.address,
    head: member(c.head, "head"),
    staff: (c.staff || []).map((s) => member(s, "staff")),
  };
}

export const FALLBACK_ANSWER = "Good question. It is not in our answer bank yet, so we have written it down for the student team to answer properly. For anything urgent, write through the contact form (Learning Bitcoin and students) and a person will reply. Meanwhile today's task keeps moving: one log a day, in public.";

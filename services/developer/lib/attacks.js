// Developer service security events, in the service's own store. The main
// app's Security watch keeps its own book; dev events live here until the
// Stan report reads them over HTTP (safe/dev status endpoint).
import { pushId, listIds, getMany, setJSON } from "./store.js";
import { newId } from "./http.js";

export async function recordAttack(kind, meta = {}) {
  const ev = { id: newId(), kind: String(kind).slice(0, 80), where: String(meta.where || "").slice(0, 120), detail: String(meta.detail || "").slice(0, 200), at: new Date().toISOString() };
  try {
    await setJSON(`attack-events:${ev.id}`, ev);
    await pushId("attack-events", ev.id);
  } catch { /* never block the caller */ }
  return ev;
}

export async function securityView(limit = 100) {
  const ids = await listIds("attack-events", Number(limit) || 100);
  const events = await getMany("attack-events", ids);
  return { events };
}

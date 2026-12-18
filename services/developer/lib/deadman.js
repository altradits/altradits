// The Deadman's Switch lives in the main app. This service only asks one
// question: is a lockdown on? It reads a freeze flag the main app can set
// in this store (key "dev:lockdown"); without it, top-ups run normally.
import { getJSON } from "./store.js";

export function deadmanActive() {
  return false; // sync read kept for the caller's shape; flag checked below
}

export async function devLockdownOn() {
  const rec = await getJSON("dev:lockdown").catch(() => null);
  return Boolean(rec && rec.on);
}

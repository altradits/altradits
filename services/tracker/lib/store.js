// Tracker service store: in-memory cache and rate counters. Single-process
// service, so process-local state is enough; a restart recomputes once.
const cache = new Map();
const counters = new Map();

export async function getJSON(key) {
  return cache.has(key) ? cache.get(key) : null;
}

export async function setJSON(key, value) {
  cache.set(key, value);
}

export async function hit(key, windowSeconds) {
  const now = Date.now();
  const w = counters.get(key);
  if (!w || now - w.t0 > windowSeconds * 1000) {
    counters.set(key, { t0: now, n: 1 });
    return 1;
  }
  w.n += 1;
  return w.n;
}

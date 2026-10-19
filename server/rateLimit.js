// Tiny in-memory sliding-window limiter, keyed by any string (here: user id).
function createRateLimiter({ limit, windowMs, now = Date.now }) {
  const hits = new Map(); // key -> [timestamps]
  return function allow(key) {
    const t = now();
    const recent = (hits.get(key) || []).filter((ts) => t - ts < windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(t);
    hits.set(key, recent);
    return true;
  };
}

module.exports = { createRateLimiter };

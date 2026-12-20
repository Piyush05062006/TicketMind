const Redis = require('ioredis');
require('dotenv').config();

/**
 * Shared Redis client used for:
 *   - rate limiting (brute-force protection on auth, spam protection on tickets)
 *   - JWT revocation list (logout actually invalidates the token)
 *   - caching ticket lists
 *
 * If REDIS_URL is not set or Redis is down, the app keeps working:
 * every helper below degrades gracefully (fail-open) and logs a warning.
 */
const REDIS_URL = process.env.REDIS_URL;

let client = null;
if (REDIS_URL) {
  client = new Redis(REDIS_URL, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: false,
  });
  client.on('ready', () => console.log('Redis connected'));
  client.on('error', (err) => console.warn('Redis error:', err.message));
} else {
  console.warn('REDIS_URL not set: rate limiting, token revocation and caching are disabled.');
}

const isReady = () => client !== null && client.status === 'ready';

async function safe(fn, fallback) {
  if (!isReady()) return fallback;
  try {
    return await fn(client);
  } catch (err) {
    console.warn('Redis op failed:', err.message);
    return fallback;
  }
}

module.exports = {
  isReady,
  /** Fixed-window counter. Returns { count, ttl } or null if Redis is unavailable. */
  incrWindow: (key, windowSec) =>
    safe(async (r) => {
      const [[, count], [, ttl]] = await r.multi().incr(key).ttl(key).exec();
      if (ttl < 0) await r.expire(key, windowSec);
      return { count, ttl: ttl < 0 ? windowSec : ttl };
    }, null),
  get: (key) => safe((r) => r.get(key), null),
  setEx: (key, seconds, value) => safe((r) => r.set(key, value, 'EX', seconds), null),
  del: (...keys) => safe((r) => r.del(...keys), null),
  exists: (key) => safe(async (r) => (await r.exists(key)) === 1, false),
};

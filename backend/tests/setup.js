// Shared test helpers: env, JWTs, and an in-memory Redis stand-in
process.env.JWT_SECRET = 'test-secret-'.padEnd(48, 'x');
process.env.INTERNAL_API_KEY = 'internal-key-'.padEnd(48, 'y');
process.env.CORS_ORIGINS = 'http://localhost:5173';

const jwt = require('jsonwebtoken');

const token = (id, role, extra = {}) =>
  jwt.sign(
    { id, role, company_id: 1, jti: `jti-${id}-${role}-${Math.random()}`, exp: Math.floor(Date.now() / 1000) + 3600, ...extra },
    process.env.JWT_SECRET
  );

function fakeRedis() {
  const store = new Map();
  return {
    store,
    isReady: () => true,
    incrWindow: async (key, windowSec) => {
      const count = (store.get(key) || 0) + 1;
      store.set(key, count);
      return { count, ttl: windowSec };
    },
    get: async (k) => store.get(k) ?? null,
    setEx: async (k, _s, v) => store.set(k, v),
    del: async (...keys) => keys.forEach((k) => store.delete(k)),
    exists: async (k) => store.has(k),
  };
}

module.exports = { token, fakeRedis };

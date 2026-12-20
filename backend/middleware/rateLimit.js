const redis = require('../redis');

/**
 * Redis-backed fixed-window rate limiter.
 * keyFn decides who is being limited (IP for login/signup, user id for authenticated routes).
 */
module.exports = function rateLimit({ name, limit, windowSec, keyFn = (req) => req.ip }) {
  return async (req, res, next) => {
    const result = await redis.incrWindow(`rl:${name}:${keyFn(req)}`, windowSec);
    if (!result) return next(); // Redis unavailable: fail open

    res.set('X-RateLimit-Limit', String(limit));
    res.set('X-RateLimit-Remaining', String(Math.max(0, limit - result.count)));

    if (result.count > limit) {
      res.set('Retry-After', String(result.ttl));
      return res.status(429).json({ message: `Too many requests. Try again in ${result.ttl}s.` });
    }
    next();
  };
};

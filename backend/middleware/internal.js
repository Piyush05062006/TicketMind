const crypto = require('crypto');

/**
 * Service-to-service auth for the AI service. Browsers never get this key, so
 * AI-only fields (priority, category, summary, transcript) can't be forged by customers.
 */
module.exports = function internalOnly(req, res, next) {
  const expected = process.env.INTERNAL_API_KEY;
  if (!expected) return res.status(503).json({ message: 'Internal API disabled' });

  const given = Buffer.from(req.header('X-Internal-Key') || '');
  const want = Buffer.from(expected);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    return res.status(401).json({ message: 'Invalid service key' });
  }
  next();
};

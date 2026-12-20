const jwt = require('jsonwebtoken');
const redis = require('../redis');

/** Verifies a JWT and checks the Redis revocation list. Throws on failure. Shared by HTTP + Socket.IO. */
async function verifyToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  // Every session belongs to one company; all queries are scoped by it
  if (!Number.isInteger(decoded.company_id)) throw new Error('no company');
  if (decoded.jti && (await redis.exists(`revoked:${decoded.jti}`))) {
    throw new Error('revoked');
  }
  return decoded;
}

/** Express middleware: requires a valid, non-revoked Bearer token. */
async function auth(req, res, next) {
  const [scheme, token] = (req.header('Authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ message: 'Access denied. No token provided.' });
  }
  try {
    req.user = await verifyToken(token);
  } catch (err) {
    const message = err.message === 'revoked' ? 'Session has been logged out.' : 'Invalid or expired token.';
    return res.status(401).json({ message });
  }
  next();
}

/** Use after auth: only lets the given roles through. */
auth.requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Access denied.' });
  }
  next();
};

auth.verifyToken = verifyToken;
module.exports = auth;

const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const db = require('../db');
const redis = require('../redis');
const auth = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');
const validate = require('../middleware/validate');

const router = express.Router();
const TOKEN_TTL_SEC = 2 * 60 * 60; // 2h

// The "company code": appears in signup links and on the login form
const companySlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'Company code: 3-40 letters, numbers or hyphens');

const accountFields = {
  full_name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72) // bcrypt only uses the first 72 bytes
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/[0-9]/, 'Password must contain a number'),
};

// NOTE: no `role` field anywhere. Customer signup only creates customers; registering a
// company creates its first admin; further admins are added by that company's admins.
const signupSchema = z.object({ company: companySlug, ...accountFields });
const registerCompanySchema = z.object({
  company_name: z.string().trim().min(2).max(100),
  company: companySlug,
  ...accountFields,
});

const loginSchema = z.object({
  company: companySlug,
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(72),
});

// Stops password brute-forcing / credential stuffing: per IP, and per email
const loginLimiterIp = rateLimit({ name: 'login-ip', limit: 20, windowSec: 15 * 60 });
const loginLimiterEmail = rateLimit({
  name: 'login-email',
  limit: 5,
  windowSec: 15 * 60,
  keyFn: (req) => `${req.body?.company || ''}:${String(req.body?.email || '').toLowerCase()}`,
});
const signupLimiter = rateLimit({ name: 'signup', limit: 5, windowSec: 60 * 60 });
const registerLimiter = rateLimit({ name: 'register-company', limit: 3, windowSec: 60 * 60 });
const lookupLimiter = rateLimit({ name: 'company-lookup', limit: 60, windowSec: 60 });

// Pre-computed hash so login takes the same time whether or not the email exists
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

// A business starts using TicketMind: creates the company and its first admin together
router.post('/register-company', registerLimiter, validate({ body: registerCompanySchema }), async (req, res) => {
  const { company_name, company, full_name, email, password } = req.body;
  const hashedPassword = await bcrypt.hash(password, 12);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query('INSERT INTO companies (name, slug) VALUES (?, ?)', [company_name, company]);
    await conn.query(
      `INSERT INTO users (company_id, full_name, email, password_hash, role) VALUES (?, ?, ?, ?, 'admin')`,
      [result.insertId, full_name, email, hashedPassword]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'That company code is already taken' });
    }
    throw err;
  } finally {
    conn.release();
  }
  res.status(201).json({ message: 'Company registered', company });
});

// Public: lets the signup page show which company the customer is joining
router.get('/company/:slug', lookupLimiter, async (req, res) => {
  const [rows] = await db.query('SELECT name, slug FROM companies WHERE slug = ?', [
    String(req.params.slug).toLowerCase(),
  ]);
  if (!rows[0]) return res.status(404).json({ message: 'Company not found' });
  res.json(rows[0]);
});

router.post('/signup', signupLimiter, validate({ body: signupSchema }), async (req, res) => {
  const { company, full_name, email, password } = req.body;
  const hashedPassword = await bcrypt.hash(password, 12);

  let result;
  try {
    [result] = await db.query(
      `INSERT INTO users (company_id, full_name, email, password_hash, role)
       SELECT id, ?, ?, ?, 'customer' FROM companies WHERE slug = ?`,
      [full_name, email, hashedPassword, company]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Email already exists' });
    }
    throw err;
  }
  if (result.affectedRows === 0) return res.status(404).json({ message: 'Company not found' });
  res.status(201).json({ message: 'User created successfully' });
});

router.post(
  '/login',
  loginLimiterIp,
  validate({ body: loginSchema }),
  loginLimiterEmail,
  async (req, res) => {
    const { company, email, password } = req.body;
    const [rows] = await db.query(
      `SELECT u.id, u.company_id, u.full_name, u.email, u.password_hash, u.role,
              c.name AS company_name, c.slug AS company_slug
       FROM users u JOIN companies c ON c.id = u.company_id
       WHERE c.slug = ? AND u.email = ?`,
      [company, email]
    );
    const user = rows[0];

    // Same error + same bcrypt cost for "no such user" and "wrong password" (no user enumeration)
    const isMatch = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role, company_id: user.company_id, jti: crypto.randomUUID() },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: TOKEN_TTL_SEC }
    );

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        company_id: user.company_id,
        company_name: user.company_name,
        company_slug: user.company_slug,
      },
    });
  }
);

// Revokes the token in Redis until it would have expired anyway
router.post('/logout', auth, async (req, res) => {
  const secondsLeft = req.user.exp - Math.floor(Date.now() / 1000);
  if (req.user.jti && secondsLeft > 0) {
    await redis.setEx(`revoked:${req.user.jti}`, secondsLeft, '1');
  }
  res.json({ message: 'Logged out' });
});

router.get('/me', auth, async (req, res) => {
  const [rows] = await db.query(
    `SELECT u.id, u.full_name, u.email, u.role, u.company_id, c.name AS company_name, c.slug AS company_slug
     FROM users u JOIN companies c ON c.id = u.company_id
     WHERE u.id = ? AND u.company_id = ?`,
    [req.user.id, req.user.company_id]
  );
  if (!rows[0]) return res.status(404).json({ message: 'User not found' });
  res.json(rows[0]);
});

module.exports = router;

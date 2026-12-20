const express = require('express');
const bcrypt = require('bcrypt');
const { z } = require('zod');
const db = require('../db');
const auth = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');
const validate = require('../middleware/validate');

// A company's admins manage their own support agents (no server access needed)
const router = express.Router();
router.use(auth, auth.requireRole('admin'));

const agentSchema = z.object({
  full_name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72)
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/[0-9]/, 'Password must contain a number'),
});

router.get('/', async (req, res) => {
  const [rows] = await db.query(
    `SELECT id, full_name, email, created_at FROM users
     WHERE company_id = ? AND role = 'admin' ORDER BY created_at, id`,
    [req.user.company_id]
  );
  res.json(rows);
});

router.post(
  '/',
  rateLimit({ name: 'team-add', limit: 20, windowSec: 60 * 60, keyFn: (req) => req.user.id }),
  validate({ body: agentSchema }),
  async (req, res) => {
    const { full_name, email, password } = req.body;
    const hash = await bcrypt.hash(password, 12);
    try {
      await db.query(
        `INSERT INTO users (company_id, full_name, email, password_hash, role) VALUES (?, ?, ?, ?, 'admin')`,
        [req.user.company_id, full_name, email, hash]
      );
    } catch (err) {
      // An existing account is never silently promoted or given a new password
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Email already exists' });
      throw err;
    }
    res.status(201).json({ message: 'Agent added' });
  }
);

module.exports = router;

const express = require('express');
const { z } = require('zod');
const db = require('../db');
const realtime = require('../realtime');
const internalOnly = require('../middleware/internal');
const validate = require('../middleware/validate');
const tickets = require('./tickets');

// Called only by the AI service (X-Internal-Key). company_id and customer_id come from the JWT the AI service verified.
const router = express.Router();
router.use(internalOnly);

const escalationSchema = z.object({
  company_id: z.number().int().positive(),
  customer_id: z.number().int().positive(),
  subject: z.string().trim().min(1).max(5000),
  category: z.enum(['orders', 'payments', 'refunds', 'account', 'technical', 'other']).default('other'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  ai_summary: z.string().trim().max(2000).optional(),
  transcript: z
    .array(z.object({ role: z.enum(['user', 'ai']), text: z.string().max(5000) }))
    .max(30)
    .default([]),
});

const aiEventSchema = z.object({
  company_id: z.number().int().positive(),
  user_id: z.number().int().positive(),
  escalated: z.boolean(),
  ticket_id: z.number().int().positive().nullable().optional(),
  latency_ms: z.number().int().min(0).max(600000),
  top_score: z.number().nullable().optional(),
});

router.post('/tickets', validate({ body: escalationSchema }), async (req, res) => {
  const { company_id, customer_id, subject, category, priority, ai_summary, transcript } = req.body;

  const [users] = await db.query(
    `SELECT id FROM users WHERE id = ? AND company_id = ? AND role = 'customer'`,
    [customer_id, company_id]
  );
  if (!users[0]) return res.status(404).json({ message: 'Customer not found' });

  const conn = await db.getConnection();
  let ticketId;
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO tickets (company_id, customer_id, subject, category, priority, ai_summary)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [company_id, customer_id, subject, category, priority, ai_summary || null]
    );
    ticketId = result.insertId;
    // Keep the AI conversation in the thread so the agent sees what was already tried
    for (const m of transcript) {
      await conn.query(
        'INSERT INTO messages (ticket_id, sender_id, message_body, is_ai_generated) VALUES (?, ?, ?, ?)',
        [ticketId, m.role === 'user' ? customer_id : null, m.text, m.role === 'ai']
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  const ticket = await tickets.loadTicket(ticketId, company_id);
  await tickets.invalidateCache(company_id);
  realtime.toAdmins(company_id, 'ticket:created', ticket);
  realtime.toUser(customer_id, 'ticket:created', ticket);
  res.status(201).json({ ticket_id: ticketId });
});

router.post('/ai-events', validate({ body: aiEventSchema }), async (req, res) => {
  const { company_id, user_id, escalated, ticket_id, latency_ms, top_score } = req.body;
  await db.query(
    `INSERT INTO ai_interactions (company_id, user_id, escalated, ticket_id, latency_ms, top_score)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [company_id, user_id, escalated, ticket_id ?? null, latency_ms, top_score ?? null]
  );
  res.status(201).json({ ok: true });
});

module.exports = router;

const express = require('express');
const { z } = require('zod');
const db = require('../db');
const realtime = require('../realtime');
const auth = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');
const validate = require('../middleware/validate');

const router = express.Router();

const ticketParam = z.object({ ticketId: z.coerce.number().int().positive() });
const messageSchema = z.object({
  message_body: z.string().trim().min(1, 'Message body cannot be empty.').max(5000),
});

/**
 * Loads the ticket and checks the caller may access it.
 * Admins can access any ticket of their own company; customers only their own tickets (prevents IDOR: guessing ticket ids).
 * Returns 404 (not 403) to customers so they can't probe which ticket ids exist.
 */
async function loadAccessibleTicket(req, res, next) {
  const [rows] = await db.query(
    'SELECT id, customer_id, status FROM tickets WHERE id = ? AND company_id = ?',
    [req.params.ticketId, req.user.company_id]
  );
  const ticket = rows[0];
  if (!ticket || (req.user.role !== 'admin' && ticket.customer_id !== req.user.id)) {
    return res.status(404).json({ message: 'Ticket not found.' });
  }
  req.ticket = ticket;
  next();
}

router.post(
  '/:ticketId',
  auth,
  rateLimit({ name: 'message', limit: 30, windowSec: 60, keyFn: (req) => req.user.id }),
  validate({ params: ticketParam, body: messageSchema }),
  loadAccessibleTicket,
  async (req, res) => {
    if (req.ticket.status === 'resolved') {
      return res.status(409).json({ message: 'Ticket is resolved; open a new one.' });
    }
    await db.query(
      'INSERT INTO messages (ticket_id, sender_id, message_body, is_ai_generated) VALUES (?, ?, ?, ?)',
      [req.ticket.id, req.user.id, req.body.message_body, false]
    );
    realtime.toTicket(req.ticket.id, 'message:new', { ticket_id: req.ticket.id });
    if (req.user.role === 'customer') realtime.toAdmins(req.user.company_id, 'ticket:activity', { ticket_id: req.ticket.id });
    res.status(201).json({ message: 'Message sent successfully!' });
  }
);

router.get(
  '/:ticketId',
  auth,
  validate({ params: ticketParam }),
  loadAccessibleTicket,
  async (req, res) => {
    const [messages] = await db.query(
      `SELECT m.id, m.message_body, m.is_ai_generated, m.created_at,
              COALESCE(u.full_name, 'TicketMind AI') AS full_name, COALESCE(u.role, 'ai') AS role
       FROM messages m
       LEFT JOIN users u ON m.sender_id = u.id
       WHERE m.ticket_id = ?
       ORDER BY m.created_at ASC, m.id ASC`,
      [req.ticket.id]
    );
    res.json(messages);
  }
);

module.exports = router;

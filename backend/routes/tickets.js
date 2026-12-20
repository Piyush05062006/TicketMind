const express = require('express');
const { z } = require('zod');
const db = require('../db');
const redis = require('../redis');
const realtime = require('../realtime');
const auth = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');
const validate = require('../middleware/validate');

const router = express.Router();
const CACHE_TTL_SEC = 60;

// Cache version bump = invalidate one company's cached ticket lists at once (O(1), no KEYS scan)
const versionKey = (companyId) => `cache:tickets:version:${companyId}`;
const cacheVersion = async (companyId) => (await redis.get(versionKey(companyId))) || '0';
const invalidate = async (companyId) => {
  await redis.setEx(versionKey(companyId), 7 * 24 * 3600, String(Date.now()));
  await redis.del(`cache:analytics:${companyId}`);
};

const STATUS_FILTERS = {
  active: ['open', 'in_progress'],
  open: ['open'],
  in_progress: ['in_progress'],
  resolved: ['resolved'],
  all: ['open', 'in_progress', 'resolved'],
};

const listQuery = z.object({
  status: z.enum(Object.keys(STATUS_FILTERS)).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const createSchema = z
  .object({
    title: z.string().trim().max(200).optional(),
    description: z.string().trim().max(5000).optional(),
    question: z.string().trim().max(5000).optional(),
  })
  .refine((b) => b.question || b.description || b.title, { message: 'Missing question or ticket content' });
const resolveSchema = z.object({
  admin_reply: z.string().trim().min(1, 'Reply cannot be empty').max(5000),
});

const TICKET_COLUMNS = `t.id, t.customer_id, t.subject, t.category, t.priority, t.ai_summary, t.status,
  t.assigned_admin_id, t.admin_reply, t.created_at, t.updated_at, t.resolved_at,
  c.full_name AS customer_name, a.full_name AS assigned_admin_name`;
const TICKET_JOINS = `FROM tickets t
  JOIN users c ON c.id = t.customer_id
  LEFT JOIN users a ON a.id = t.assigned_admin_id`;

// Always takes the company: another company's ticket behaves exactly like a missing one
async function loadTicket(id, companyId) {
  const [rows] = await db.query(
    `SELECT ${TICKET_COLUMNS} ${TICKET_JOINS} WHERE t.id = ? AND t.company_id = ?`,
    [id, companyId]
  );
  return rows[0];
}

// LIST: admins see every ticket of their company (default: active queue, urgent first); customers only their own.
router.get('/', auth, async (req, res) => {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid query parameters' });
  const { page, limit } = parsed.data;
  const isAdmin = req.user.role === 'admin';
  const status = parsed.data.status || (isAdmin ? 'active' : 'all');

  const companyId = req.user.company_id;
  const key = `cache:tickets:c${companyId}:v${await cacheVersion(companyId)}:${isAdmin ? 'admin' : `user:${req.user.id}`}:${status}:${page}:${limit}`;
  const cached = await redis.get(key);
  if (cached) {
    res.set('X-Cache', 'HIT');
    return res.json(JSON.parse(cached));
  }

  const where = ['t.company_id = ?', 't.status IN (?)'];
  const params = [companyId, STATUS_FILTERS[status]];
  if (!isAdmin) {
    where.push('t.customer_id = ?');
    params.push(req.user.id);
  }
  const order = isAdmin
    ? `FIELD(t.priority, 'urgent', 'high', 'medium', 'low'), t.created_at ASC`
    : 't.created_at DESC';

  const [rows] = await db.query(
    `SELECT ${TICKET_COLUMNS} ${TICKET_JOINS} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]
  );
  await redis.setEx(key, CACHE_TTL_SEC, JSON.stringify(rows));
  res.set('X-Cache', 'MISS');
  res.json(rows);
});

// DETAIL: same access rule as messages (404 for other people's tickets)
router.get('/:id', auth, validate({ params: idParam }), async (req, res) => {
  const ticket = await loadTicket(req.params.id, req.user.company_id);
  if (!ticket || (req.user.role !== 'admin' && ticket.customer_id !== req.user.id)) {
    return res.status(404).json({ message: 'Ticket not found' });
  }
  res.json(ticket);
});

// ASSIGN TO ME (admin): open -> in_progress
router.patch('/:id/assign', auth, auth.requireRole('admin'), validate({ params: idParam }), async (req, res) => {
  const { id } = req.params;
  const [result] = await db.query(
    `UPDATE tickets SET assigned_admin_id = ?, status = 'in_progress' WHERE id = ? AND company_id = ? AND status != 'resolved'`,
    [req.user.id, id, req.user.company_id]
  );
  if (result.affectedRows === 0) return res.status(409).json({ message: 'Ticket not found or already resolved' });

  const ticket = await loadTicket(id, req.user.company_id);
  await invalidate(req.user.company_id);
  realtime.toAdmins(req.user.company_id, 'ticket:updated', ticket);
  realtime.toUser(ticket.customer_id, 'ticket:updated', ticket);
  res.json(ticket);
});

// RESOLVE (admin): stores the reply on the ticket and in the thread
router.patch(
  '/:id',
  auth,
  auth.requireRole('admin'),
  validate({ params: idParam, body: resolveSchema }),
  async (req, res) => {
    const { id } = req.params;
    const existing = await loadTicket(id, req.user.company_id);
    if (!existing) return res.status(404).json({ message: 'Ticket not found' });
    if (existing.status === 'resolved') return res.status(409).json({ message: 'Ticket is already resolved' });

    await db.query(
      `UPDATE tickets SET status = 'resolved', admin_reply = ?, resolved_at = NOW(),
         assigned_admin_id = COALESCE(assigned_admin_id, ?) WHERE id = ? AND company_id = ?`,
      [req.body.admin_reply, req.user.id, id, req.user.company_id]
    );
    await db.query(
      'INSERT INTO messages (ticket_id, sender_id, message_body, is_ai_generated) VALUES (?, ?, ?, FALSE)',
      [id, req.user.id, req.body.admin_reply]
    );

    const ticket = await loadTicket(id, req.user.company_id);
    await invalidate(req.user.company_id);
    realtime.toAdmins(req.user.company_id, 'ticket:updated', ticket);
    realtime.toUser(ticket.customer_id, 'ticket:updated', ticket);
    realtime.toTicket(id, 'message:new', { ticket_id: id });
    res.json({ message: `Ticket #${id} successfully resolved`, ticket });
  }
);

// CREATE (customer, manual). AI escalations go through /api/internal/tickets instead.
router.post(
  '/',
  auth,
  auth.requireRole('customer'),
  rateLimit({ name: 'ticket-create', limit: 10, windowSec: 60 * 60, keyFn: (req) => req.user.id }),
  validate({ body: createSchema }),
  async (req, res) => {
    const { title, description, question } = req.body;
    const subject = question || [title, description].filter(Boolean).join(': ');
    const [result] = await db.query(`INSERT INTO tickets (company_id, customer_id, subject) VALUES (?, ?, ?)`, [
      req.user.company_id,
      req.user.id,
      subject,
    ]);
    const ticket = await loadTicket(result.insertId, req.user.company_id);
    await invalidate(req.user.company_id);
    realtime.toAdmins(req.user.company_id, 'ticket:created', ticket);
    res.status(201).json({ message: 'Ticket created successfully', ticket_id: result.insertId });
  }
);

router.invalidateCache = invalidate;
router.loadTicket = loadTicket;
module.exports = router;

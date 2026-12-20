const express = require('express');
const db = require('../db');
const redis = require('../redis');
const auth = require('../middleware/auth');

const router = express.Router();

// Admin dashboard metrics. Cached 60 s in Redis; invalidated whenever a ticket changes.
router.get('/', auth, auth.requireRole('admin'), async (req, res) => {
  const companyId = req.user.company_id;
  const cacheKey = `cache:analytics:${companyId}`;
  const cached = await redis.get(cacheKey);
  if (cached) return res.json(JSON.parse(cached));

  const [[byStatus], [[ai]], [[resolution]], [daily], [byCategory], [byPriority]] = await Promise.all([
    db.query(`SELECT status, COUNT(*) AS count FROM tickets WHERE company_id = ? GROUP BY status`, [companyId]),
    db.query(`SELECT COUNT(*) AS total, COALESCE(SUM(escalated), 0) AS escalated,
                     ROUND(AVG(latency_ms)) AS avg_latency_ms
              FROM ai_interactions WHERE company_id = ?`, [companyId]),
    db.query(`SELECT ROUND(AVG(TIMESTAMPDIFF(MINUTE, created_at, resolved_at)) / 60, 1) AS avg_hours
              FROM tickets WHERE company_id = ? AND status = 'resolved' AND resolved_at IS NOT NULL`, [companyId]),
    db.query(`SELECT DATE(created_at) AS day, COUNT(*) AS questions, COALESCE(SUM(escalated), 0) AS escalated
              FROM ai_interactions WHERE company_id = ? AND created_at >= CURDATE() - INTERVAL 13 DAY
              GROUP BY DATE(created_at) ORDER BY day`, [companyId]),
    db.query(`SELECT COALESCE(category, 'manual') AS category, COUNT(*) AS count
              FROM tickets WHERE company_id = ? GROUP BY COALESCE(category, 'manual') ORDER BY count DESC`, [companyId]),
    db.query(
      `SELECT priority, COUNT(*) AS count FROM tickets WHERE company_id = ? AND status != 'resolved' GROUP BY priority`,
      [companyId]
    ),
  ]);

  const total = Number(ai.total);
  const escalated = Number(ai.escalated);
  const statusCounts = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.count)]));

  // Fill missing days with zeros so the chart has an unbroken 14-day axis
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    const row = daily.find((r) => new Date(r.day).toISOString().slice(0, 10) === iso);
    days.push({ day: iso, questions: Number(row?.questions || 0), escalated: Number(row?.escalated || 0) });
  }

  const body = {
    tickets: {
      open: statusCounts.open || 0,
      in_progress: statusCounts.in_progress || 0,
      resolved: statusCounts.resolved || 0,
    },
    ai: {
      total_questions: total,
      answered_by_ai: total - escalated,
      escalated,
      deflection_rate: total ? Math.round(((total - escalated) / total) * 1000) / 10 : null,
      avg_latency_ms: ai.avg_latency_ms === null ? null : Number(ai.avg_latency_ms),
    },
    avg_resolution_hours: resolution.avg_hours === null ? null : Number(resolution.avg_hours),
    daily: days,
    by_category: byCategory.map((r) => ({ category: r.category, count: Number(r.count) })),
    open_by_priority: byPriority.map((r) => ({ priority: r.priority, count: Number(r.count) })),
  };

  await redis.setEx(cacheKey, 60, JSON.stringify(body));
  res.json(body);
});

module.exports = router;

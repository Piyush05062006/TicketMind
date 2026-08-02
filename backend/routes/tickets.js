const express = require('express');
const db = require('../db');
const auth = require('../middleware/auth'); 
const router = express.Router();

// GET TICKETS (Admins get all open tickets, Users get their own tickets)
router.get('/', auth, async (req, res) => {
  try {
    let results;
    if (req.user.role === 'admin') {
      [results] = await db.query(`SELECT * FROM tickets WHERE status = 'open' ORDER BY created_at DESC`);
    } else {
      [results] = await db.query(`SELECT * FROM tickets WHERE customer_id = ? ORDER BY created_at DESC`, [req.user.id]);
    }
    
    // Return array directly so React setTickets(data) works
    res.json(results || []);
  } catch (err) {
    console.error("Fetch Tickets Error:", err);
    res.status(500).json({ error: 'Database error' });
  }
});

// RESOLVE A TICKET (Admin only)
router.patch('/:id', auth, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Admin privileges required.' });
  }

  const ticketId = req.params.id;
  const { admin_reply } = req.body; 

  try {
    const [results] = await db.query(
      `UPDATE tickets SET status = 'resolved', admin_reply = ? WHERE id = ?`, 
      [admin_reply || 'No additional comments provided.', ticketId]
    );
    
    if (results.affectedRows === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }
    
    res.json({ message: `Ticket #${ticketId} successfully resolved` });
  } catch (err) {
    console.error("Resolve Ticket Error:", err);
    res.status(500).json({ error: 'Database error' });
  }
});

// CREATE / ESCALATE A TICKET (Accepts AI session or Direct Frontend Form)
router.post('/', auth, async (req, res) => {
  const customer_id = req.user.id; 
  const question = req.body.question || req.body.description || req.body.title;

  if (!question) {
    return res.status(400).json({ error: 'Missing question or ticket content' });
  }

  try {
    // Insert using the verified customer_id
    await db.query(`INSERT INTO tickets (customer_id, subject) VALUES (?, ?)`, [customer_id, question]);
    res.status(201).json({ message: 'Ticket created successfully' });
  } catch (err) {
    console.error("Ticket Insert Error:", err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
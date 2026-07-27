
const express = require('express');
const router = express.Router();
const db = require('../db');
const auth = require('../middleware/auth'); 

// POST: Create a new support ticket (Only logged-in users)
router.post('/', auth, async (req, res) => {
  const { subject } = req.body;
  const customer_id = req.user.id; // We get this from the JWT token!

  if (!subject) {
    return res.status(400).json({ error: 'Please provide a subject for the ticket.' });
  }

  try {
    await db.query(
      'INSERT INTO tickets (customer_id, subject, status, priority) VALUES (?, ?, ?, ?)',
      [customer_id, subject, 'open', 'unassigned']
    );

    res.status(201).json({ message: 'Ticket created successfully!' });
  } catch (error) {
    console.error('Error creating ticket:', error);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET: Fetch tickets
router.get('/', auth, async (req, res) => {
  try {
    let query = '';
    let params = [];

    if (req.user.role === 'customer') {
      query = 'SELECT * FROM tickets WHERE customer_id = ? ORDER BY created_at DESC';
      params = [req.user.id];
    } 
    // If the user is an agent or admin, show ALL open tickets
    else {
      query = 'SELECT * FROM tickets ORDER BY created_at DESC';
    }

    const [tickets] = await db.query(query, params);
    res.json(tickets);
  } catch (error) {
    console.error('Error fetching tickets:', error);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

module.exports = router;
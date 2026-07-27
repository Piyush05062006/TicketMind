const express = require('express');
const router = express.Router();
const db = require('../db');
const auth = require('../middleware/auth');

// POST: Send a new message in a ticket
router.post('/:ticketId', auth, async (req, res) => {
  const { message_body } = req.body;
  const { ticketId } = req.params;
  const sender_id = req.user.id;

  if (!message_body) {
    return res.status(400).json({ error: 'Message body cannot be empty.' });
  }

  try {
    const [ticket] = await db.query('SELECT * FROM tickets WHERE id = ?', [ticketId]);
    if (ticket.length === 0) {
      return res.status(404).json({ error: 'Ticket not found.' });
    }

    await db.query(
      'INSERT INTO messages (ticket_id, sender_id, message_body, is_ai_generated) VALUES (?, ?, ?, ?)',
      [ticketId, sender_id, message_body, false]
    );

    res.status(201).json({ message: 'Message sent successfully!' });
  } catch (error) {
    console.error('Error sending message:', error);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

//  Fetch all chat messages for a specific ticket
router.get('/:ticketId', auth, async (req, res) => {
  const { ticketId } = req.params;

  try {
    const [messages] = await db.query(
      `SELECT m.id, m.message_body, m.is_ai_generated, m.created_at, u.full_name, u.role 
       FROM messages m 
       JOIN users u ON m.sender_id = u.id 
       WHERE m.ticket_id = ? 
       ORDER BY m.created_at ASC`,
      [ticketId]
    );
    
    res.json(messages);
  } catch (error) {
    console.error('Error fetching messages:', error);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

module.exports = router;
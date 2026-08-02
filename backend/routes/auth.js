const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const db = require('../db'); 
const router = express.Router();

// SIGNUP ENDPOINT
router.post('/signup', async (req, res) => {
  const { full_name, email, password, role } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  const userRole = role === 'user' ? 'customer' : (role || 'customer');
  const fullName = full_name || 'New User';

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const [results] = await db.query(
      `INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)`,
      [fullName, email, hashedPassword, userRole]
    );
    
    res.status(201).json({ message: 'User created successfully' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ message: 'Email already exists' });
    }
    console.error("Signup Server Error:", err);
    res.status(500).json({ message: 'Server error' });
  }
});

// LOGIN ENDPOINT
router.post('/login', async (req, res) => {
  const { email, password, role } = req.body;
  const queryRole = role === 'user' ? 'customer' : (role || 'customer');

  try {
    const [results] = await db.query(`SELECT * FROM users WHERE email = ? AND role = ?`, [email, queryRole]);
    
    if (results.length === 0) return res.status(401).json({ message: 'Invalid credentials or role' });

    const user = results[0]; 
    const isMatch = await bcrypt.compare(password, user.password_hash);
    
    if (!isMatch) return res.status(401).json({ message: 'Invalid credentials' });

    const token = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '2h' });
    
    res.json({
      message: 'Login successful',
      token,
      user: { id: user.id, email: user.email, role: user.role }
    });
  } catch (err) {
    console.error("Login DB Error:", err);
    return res.status(500).json({ message: 'Database error' });
  }
});

module.exports = router;
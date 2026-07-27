const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();

// Middleware
app.use(cors()); //helps prevent running backend domain without frontend domain
app.use(express.json()); // Allows Express to parse JSON request bodies

// Mount Routes
const authRoutes = require('./routes/auth');
const ticketRoutes = require('./routes/tickets');
const messageRoutes = require('./routes/messages');

app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/messages', messageRoutes);


// A simple health-check endpoint
app.get('/', (req, res) => {
  res.json({ message: 'Welcome to the TicketMind API!' });
});

// Start the server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(` Server is running on port ${PORT}`);
});
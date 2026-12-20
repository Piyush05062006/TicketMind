const { Server } = require('socket.io');
const db = require('./db');
const { verifyToken } = require('./middleware/auth');
const logger = require('./logger');

/**
 * Socket.IO rooms:
 *   company:<id>:admins - one company's admins: new / updated tickets for the live queue
 *   user:<id>     - one customer: their tickets changing status
 *   ticket:<id>   - everyone viewing a ticket thread: new messages
 */
let io = null;

function init(httpServer, allowedOrigins) {
  io = new Server(httpServer, { cors: { origin: allowedOrigins } });

  // Same JWT + revocation check as the REST API, done once at handshake
  io.use(async (socket, next) => {
    try {
      socket.user = await verifyToken(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { id, role, company_id: companyId } = socket.user;
    socket.join(role === 'admin' ? `company:${companyId}:admins` : `user:${id}`);

    // Access check before joining a ticket room (same rule as GET /api/messages/:id)
    socket.on('ticket:join', async (ticketId, ack = () => {}) => {
      try {
        const [rows] = await db.query('SELECT customer_id FROM tickets WHERE id = ? AND company_id = ?', [
          Number(ticketId),
          companyId,
        ]);
        if (!rows[0] || (role !== 'admin' && rows[0].customer_id !== id)) return ack({ ok: false });
        socket.join(`ticket:${Number(ticketId)}`);
        ack({ ok: true });
      } catch (err) {
        logger.error({ err }, 'ticket:join failed');
        ack({ ok: false });
      }
    });
    socket.on('ticket:leave', (ticketId) => socket.leave(`ticket:${Number(ticketId)}`));
  });

  logger.info('Socket.IO ready');
  return io;
}

const emit = (room, event, payload) => io && io.to(room).emit(event, payload);

module.exports = {
  init,
  toAdmins: (companyId, event, payload) => emit(`company:${companyId}:admins`, event, payload),
  toUser: (userId, event, payload) => emit(`user:${userId}`, event, payload),
  toTicket: (ticketId, event, payload) => emit(`ticket:${ticketId}`, event, payload),
};

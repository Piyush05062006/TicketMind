require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const pinoHttp = require('pino-http');
const crypto = require('crypto');
const logger = require('./logger');

const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((o) => o.trim());

const app = express();
app.set('trust proxy', 1); // correct client IPs for rate limiting behind a proxy (Render/Railway/Nginx)
app.disable('x-powered-by');

app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) =>
      !origin || allowedOrigins.includes(origin) ? cb(null, true) : cb(new Error('CORS blocked')),
  })
);
app.use(express.json({ limit: '100kb' }));
// Every request gets an id (returned as X-Request-Id) so a log line can be traced end to end
app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const id = req.headers['x-request-id'] || crypto.randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    autoLogging: { ignore: (req) => req.url === '/health' },
  })
);

app.use('/api/auth', require('./routes/auth'));
app.use('/api/team', require('./routes/team'));
app.use('/api/tickets', require('./routes/tickets'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/internal', require('./routes/internal'));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', redis: require('./redis').isReady() });
});

app.use((req, res) => res.status(404).json({ message: 'Route not found' }));

// Central error handler: Express 5 forwards rejected async handlers here.
// Never leak stack traces or SQL errors to the client.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.message === 'CORS blocked') return res.status(403).json({ message: 'Origin not allowed' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Payload too large' });
  req.log.error({ err }, 'Unhandled error');
  res.status(500).json({ message: 'Internal server error', request_id: req.id });
});

module.exports = { app, allowedOrigins };

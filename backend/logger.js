const pino = require('pino');

// Structured JSON logs in production, pretty logs in development, silent in tests.
// Authorization headers and passwords are redacted so secrets never reach log files.
module.exports = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: ['req.headers.authorization', 'req.headers["x-internal-key"]', 'password', '*.password'],
  ...(!['production', 'test'].includes(process.env.NODE_ENV) && {
    transport: { target: 'pino-pretty', options: { colorize: true } },
  }),
});

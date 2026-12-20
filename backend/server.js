require('dotenv').config();
const http = require('http');
const logger = require('./logger');

for (const [name, min] of [['JWT_SECRET', 32], ['INTERNAL_API_KEY', 32]]) {
  if (!process.env[name] || process.env[name].length < min) {
    logger.fatal(`${name} must be set and at least ${min} characters long. Refusing to start.`);
    process.exit(1);
  }
}

const { app, allowedOrigins } = require('./app');
const realtime = require('./realtime');

const server = http.createServer(app);
realtime.init(server, allowedOrigins);

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => logger.info(`Server is running on port ${PORT}`));

// Graceful shutdown (hosting platforms send SIGTERM on deploy)
const shutdown = (signal) => {
  logger.info(`${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

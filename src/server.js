'use strict';
const http = require('node:http');
const config = require('./config').load();
const logger = require('./logger');
const { createHandler } = require('./app');
const { createClients } = require('./clients');

let shuttingDown = false;
const handler = createHandler({ clients: createClients(config), isReady: () => !shuttingDown });
const server = http.createServer(handler);

server.listen(config.port, () => logger.info('listening', { port: config.port }));

// Kubernetes sends SIGTERM before stopping a pod: report not ready, then finish open requests.
function shutdown() {
  shuttingDown = true;
  logger.info('shutting down');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

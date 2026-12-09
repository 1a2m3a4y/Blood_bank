const pino = require('pino');

function createLogger(serviceName) {
  return pino({
    name: serviceName,
    level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
    base: { service: serviceName },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

module.exports = { createLogger };

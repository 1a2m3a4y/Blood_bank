const constants = require('./constants');
const errors = require('./errors');
const { createLogger } = require('./logger');
const { requestLogger } = require('./httpLogger');
const pagination = require('./pagination');
const authMiddleware = require('./authMiddleware');
const { runMigrations } = require('./migrate');
const rabbitmq = require('./rabbitmq');
const { registerWithEureka, createEurekaDiscovery } = require('./eureka');

module.exports = {
  ...constants,
  ...errors,
  createLogger,
  requestLogger,
  ...pagination,
  ...authMiddleware,
  runMigrations,
  ...rabbitmq,
  registerWithEureka,
  createEurekaDiscovery,
};

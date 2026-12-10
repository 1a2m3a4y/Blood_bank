const path = require('path');
const { createLogger, runMigrations, EventBus, registerWithEureka } = require('@bloodlink/shared');
const config = require('./config');
const { createPool } = require('./models/db');
const { RequestRepository } = require('./repositories/requestRepository');
const { HttpDonorClient, HttpInventoryClient } = require('./services/clients');
const { startUnitConsumer } = require('./events/unitConsumer');
const { createApp } = require('./app');

async function start() {
  const logger = createLogger('request-service');
  const pool = createPool();
  await runMigrations(pool, path.join(__dirname, '..', 'migrations'), logger);

  const eventBus = new EventBus({
    serviceName: 'request-service',
    url: config.rabbitmqUrl,
    logger,
  });

  const requestRepo = new RequestRepository(pool);
  startUnitConsumer(eventBus, requestRepo, logger).catch((err) => {
    logger.warn({ err }, 'Could not start request RabbitMQ consumer yet');
  });

  const donorClient = new HttpDonorClient(config.donorServiceUrl);
  const inventoryClient = new HttpInventoryClient(config.inventoryServiceUrl);

  const app = createApp({
    requestRepo,
    donorClient,
    inventoryClient,
    eventBus,
    logger,
  });

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'Request & Matching service listening');
  });
  const eureka = registerWithEureka({ serviceName: 'request-service', port: config.port, logger });

  const shutdown = async () => {
    server.close();
    await eureka.stop();
    await eventBus.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start request-service:', err);
    process.exit(1);
  });
}

module.exports = { start };

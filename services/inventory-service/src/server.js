const path = require('path');
const { createLogger, runMigrations, EventBus, registerWithEureka } = require('@bloodlink/shared');
const config = require('./config');
const { createPool } = require('./models/db');
const { InventoryRepository } = require('./repositories/inventoryRepository');
const { runExpiryJob } = require('./jobs/expiry-job');
const { startMatchConsumer } = require('./events/matchConsumer');
const { createApp } = require('./app');

async function start() {
  const logger = createLogger('inventory-service');
  const pool = createPool();
  await runMigrations(pool, path.join(__dirname, '..', 'migrations'), logger);

  const eventBus = new EventBus({
    serviceName: 'inventory-service',
    url: config.rabbitmqUrl,
    logger,
  });

  const inventoryRepo = new InventoryRepository(pool);
  startMatchConsumer(eventBus, inventoryRepo, logger).catch((err) => {
    logger.warn({ err }, 'Could not start inventory RabbitMQ consumer yet');
  });

  const app = createApp({ inventoryRepo, eventBus, logger });

  const dailyTimer = setInterval(() => {
    runExpiryJob(inventoryRepo, eventBus, logger).catch((err) => {
      logger.error({ err }, 'Expiry job failed');
    });
  }, 24 * 60 * 60 * 1000);
  dailyTimer.unref();

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'Inventory service listening');
  });
  const eureka = registerWithEureka({ serviceName: 'inventory-service', port: config.port, logger });

  const shutdown = async () => {
    clearInterval(dailyTimer);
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
    console.error('Failed to start inventory-service:', err);
    process.exit(1);
  });
}

module.exports = { start };

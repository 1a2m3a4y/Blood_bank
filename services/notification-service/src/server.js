const path = require('path');
const { createLogger, runMigrations, EventBus, registerWithEureka } = require('@bloodlink/shared');
const config = require('./config');
const { createPool } = require('./models/db');
const { NotificationRepository } = require('./repositories/notificationRepository');
const { EmailProvider } = require('./providers/email');
const { NotificationService } = require('./services/notificationService');
const { startNotificationConsumer } = require('./events/notificationConsumer');
const { createApp } = require('./app');

async function start() {
  const logger = createLogger('notification-service');
  const pool = createPool();
  await runMigrations(pool, path.join(__dirname, '..', 'migrations'), logger);

  const eventBus = new EventBus({
    serviceName: 'notification-service',
    url: config.rabbitmqUrl,
    logger,
  });

  const notificationRepo = new NotificationRepository(pool);
  const emailProvider = new EmailProvider({ logger });
  const service = new NotificationService(notificationRepo, emailProvider);

  startNotificationConsumer(eventBus, service, logger).catch((err) => {
    logger.warn({ err }, 'Could not start notification RabbitMQ consumer yet');
  });

  // Auto-purge notifications older than 90 days
  const purgeTimer = setInterval(() => {
    notificationRepo.purgeOlderThanDays(90).catch((err) => {
      logger.error({ err }, 'Notification purge job failed');
    });
  }, 24 * 60 * 60 * 1000);
  purgeTimer.unref();

  const app = createApp({ notificationRepo, emailProvider, logger });
  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'Notification service listening');
  });
  const eureka = registerWithEureka({ serviceName: 'notification-service', port: config.port, logger });

  const shutdown = async () => {
    clearInterval(purgeTimer);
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
    console.error('Failed to start notification-service:', err);
    process.exit(1);
  });
}

module.exports = { start };

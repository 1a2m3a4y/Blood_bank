const path = require('path');
const { createLogger, runMigrations, EventBus, registerWithEureka } = require('@bloodlink/shared');
const config = require('./config');
const { createPool } = require('./models/db');
const { DonorRepository } = require('./repositories/donorRepository');
const { runEligibilityJob } = require('./jobs/eligibility-job');
const { createApp } = require('./app');

async function start() {
  const logger = createLogger('donor-service');
  const pool = createPool();
  await runMigrations(pool, path.join(__dirname, '..', 'migrations'), logger);

  const eventBus = new EventBus({
    serviceName: 'donor-service',
    url: config.rabbitmqUrl,
    logger,
  });

  const donorRepo = new DonorRepository(pool);
  const app = createApp({ donorRepo, eventBus, logger });

  const dailyTimer = setInterval(() => {
    runEligibilityJob(donorRepo, eventBus, logger).catch((err) => {
      logger.error({ err }, 'Eligibility job failed');
    });
  }, 24 * 60 * 60 * 1000);
  dailyTimer.unref();

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'Donor service listening');
  });
  const eureka = registerWithEureka({ serviceName: 'donor-service', port: config.port, logger });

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
    console.error('Failed to start donor-service:', err);
    process.exit(1);
  });
}

module.exports = { start };

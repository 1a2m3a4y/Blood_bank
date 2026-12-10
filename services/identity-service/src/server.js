const path = require('path');
const { createLogger, runMigrations, EventBus, registerWithEureka } = require('@bloodlink/shared');
const config = require('./config');
const { createPool } = require('./models/db');
const { UserRepository } = require('./repositories/userRepository');
const { createApp } = require('./app');

async function start() {
  const logger = createLogger('identity-service');
  const pool = createPool();
  await runMigrations(pool, path.join(__dirname, '..', 'migrations'), logger);

  const userRepo = new UserRepository(pool);
  const eventBus = new EventBus({serviceName:'identity-service',url:config.rabbitmqUrl,logger});
  const app = createApp({ userRepo, logger, eventBus });

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'Identity service listening');
  });
  const eureka = registerWithEureka({ serviceName: 'identity-service', port: config.port, logger });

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
    console.error('Failed to start identity-service:', err);
    process.exit(1);
  });
}

module.exports = { start };

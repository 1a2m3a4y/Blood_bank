const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const {
  createLogger,
  createErrorHandler,
  requestLogger,
  registerWithEureka,
  createEurekaDiscovery,
} = require('@bloodlink/shared');
const { gatewayAuth } = require('./middleware/auth');
const { getServiceTargets, mountProxies } = require('./routes/proxy');

function createGatewayApp({ targets, logger, rateLimitMax = 100, discovery } = {}) {
  const app = express();
  const log = logger || createLogger('gateway');

  app.use(requestLogger(log));
  app.use(cors());
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: rateLimitMax,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests, please try again later',
        },
      },
    })
  );

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'gateway' });
  });

  app.use(gatewayAuth);
  mountProxies(app, getServiceTargets(targets), discovery);

  app.use(createErrorHandler(log));
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const log = createLogger('gateway');
  const discovery = createEurekaDiscovery({ logger: log });
  const app = createGatewayApp({ logger: log, discovery });
  const server = app.listen(port, () => {
    log.info({ port }, 'API Gateway listening');
  });
  const eureka = registerWithEureka({ serviceName: 'gateway', port, logger: log });
  const shutdown = async () => {
    server.close();
    await discovery.stop();
    await eureka.stop();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { createGatewayApp };

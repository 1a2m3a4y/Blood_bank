const express = require('express');
const { createLogger, createErrorHandler, requestLogger } = require('@bloodlink/shared');
const { AuthService } = require('./services/authService');
const { createAuthController } = require('./controllers/authController');
const { createAuthRouter, createAdminRouter } = require('./routes/authRoutes');

function createApp({ userRepo, logger, commitmentChecker, eventBus } = {}) {
  const app = express();
  const log = logger || createLogger('identity-service');

  app.use(requestLogger(log));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'identity-service' });
  });

  const checkCommitments = commitmentChecker || (async (userId) => {
    const base=process.env.REQUEST_SERVICE_URL||'http://localhost:3004';
    const response=await fetch(`${base}/api/internal/users/${userId}/open-work`,{headers:{'x-internal-token':process.env.SERVICE_INTERNAL_TOKEN||''}});
    if(!response.ok) throw new Error('Could not verify open requests or volunteer commitments');
    return (await response.json()).has_open_work;
  });
  const authService = new AuthService(userRepo,{commitmentChecker:checkCommitments,eventBus});
  const controller = createAuthController(authService);
  app.use('/api/auth', createAuthRouter(controller));
  app.use('/api/admin', createAdminRouter(controller));

  app.use(createErrorHandler(log));
  return app;
}

module.exports = { createApp };

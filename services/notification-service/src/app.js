const express = require('express');
const { createLogger, createErrorHandler, requestLogger } = require('@bloodlink/shared');
const { NotificationService } = require('./services/notificationService');
const { EmailProvider } = require('./providers/email');
const { createNotificationController } = require('./controllers/notificationController');
const { createNotificationRouter } = require('./routes/notificationRoutes');

function createApp({ notificationRepo, emailProvider = null, logger } = {}) {
  const app = express();
  const log = logger || createLogger('notification-service');

  app.use(requestLogger(log));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'notification-service' });
  });

  const provider = emailProvider || new EmailProvider({ logger: log });
  const service = new NotificationService(notificationRepo, provider);
  const controller = createNotificationController(service);
  app.use('/api/notifications', createNotificationRouter(controller));

  app.use(createErrorHandler(log));
  return app;
}

module.exports = { createApp };

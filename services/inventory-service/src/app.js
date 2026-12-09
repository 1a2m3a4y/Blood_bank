const express = require('express');
const { createLogger, createErrorHandler, requestLogger } = require('@bloodlink/shared');
const { InventoryService } = require('./services/inventoryService');
const { createInventoryController } = require('./controllers/inventoryController');
const { createInventoryRouter } = require('./routes/inventoryRoutes');

function createApp({ inventoryRepo, eventBus = null, logger } = {}) {
  const app = express();
  const log = logger || createLogger('inventory-service');

  app.use(requestLogger(log));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'inventory-service' });
  });

  const inventoryService = new InventoryService(inventoryRepo, eventBus);
  const controller = createInventoryController(inventoryService);
  app.post('/api/internal/units/from-donation', (req,res,next) => {
    if (!process.env.SERVICE_INTERNAL_TOKEN || req.headers['x-internal-token'] !== process.env.SERVICE_INTERNAL_TOKEN) return res.status(403).json({error:{code:'FORBIDDEN',message:'Internal service access required'}});
    next();
  }, controller.addDonationUnit);
  app.use('/api/units', createInventoryRouter(controller));

  app.use(createErrorHandler(log));
  return app;
}

module.exports = { createApp };

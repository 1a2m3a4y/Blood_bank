const express = require('express');
const { createLogger, createErrorHandler, requestLogger } = require('@bloodlink/shared');
const { DonorService } = require('./services/donorService');
const { createDonorController } = require('./controllers/donorController');
const { createDonorRouter } = require('./routes/donorRoutes');

function createApp({ donorRepo, eventBus = null, logger } = {}) {
  const app = express();
  const log = logger || createLogger('donor-service');

  app.use(requestLogger(log));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'donor-service' });
  });

  const donorService = new DonorService(donorRepo, eventBus);
  const controller = createDonorController(donorService);
  app.post('/api/donors/internal/volunteer-donation', (req,res,next) => {
    if (!process.env.SERVICE_INTERNAL_TOKEN || req.headers['x-internal-token'] !== process.env.SERVICE_INTERNAL_TOKEN) return res.status(403).json({error:{code:'FORBIDDEN',message:'Internal service access required'}});
    req.user={id:req.body.bank_id,role:'BLOOD_BANK'}; next();
  }, controller.recordVolunteerDonation);
  app.post('/api/donors/internal/profiles', (req,res,next) => {
    if (!process.env.SERVICE_INTERNAL_TOKEN || req.headers['x-internal-token'] !== process.env.SERVICE_INTERNAL_TOKEN) return res.status(403).json({error:{code:'FORBIDDEN',message:'Internal service access required'}});
    next();
  }, controller.registerManaged);
  app.use('/api/donors', createDonorRouter(controller));

  app.use(createErrorHandler(log));
  return app;
}

module.exports = { createApp };

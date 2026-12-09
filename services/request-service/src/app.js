const express = require('express');
const { createLogger, createErrorHandler, requestLogger } = require('@bloodlink/shared');
const { MatchingEngine } = require('./services/matching');
const { RequestService } = require('./services/requestService');
const { createRequestController } = require('./controllers/requestController');
const { createRequestRouter, createBankRouter, createDonorWorkflowRouter } = require('./routes/requestRoutes');

function createApp({
  requestRepo,
  donorClient = null,
  inventoryClient = null,
  eventBus = null,
  logger,
} = {}) {
  const app = express();
  const log = logger || createLogger('request-service');

  app.use(requestLogger(log));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'request-service' });
  });
  app.get('/api/internal/users/:id/open-work',(req,res,next)=>{
    if(!process.env.SERVICE_INTERNAL_TOKEN||req.headers['x-internal-token']!==process.env.SERVICE_INTERNAL_TOKEN) return res.status(403).json({error:{code:'FORBIDDEN',message:'Internal service access required'}});
    next();
  },async(req,res,next)=>{try{res.json({has_open_work:await requestRepo.hasOpenWork(req.params.id)});}catch(e){next(e);}});

  const matchingEngine = new MatchingEngine({
    requestRepo,
    donorClient,
    inventoryClient,
    eventBus,
  });
  const requestService = new RequestService({
    requestRepo,
    matchingEngine,
    donorClient,
    inventoryClient,
    eventBus,
  });
  const controller = createRequestController(requestService);
  app.use('/api/requests', createRequestRouter(controller));
  app.use('/api/bank', createBankRouter(controller));
  app.use('/api/donor', createDonorWorkflowRouter(controller));

  app.use(createErrorHandler(log));
  return app;
}

module.exports = { createApp };

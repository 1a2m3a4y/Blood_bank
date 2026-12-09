const express = require('express');
const { authenticate, requireRole, ROLES } = require('@bloodlink/shared');
const {
  createRequestSchema,
  updateRequestSchema,
  validateBody,
} = require('../middleware/validate');

function createRequestRouter(controller) {
  const router = express.Router();

  router.post(
    '/',
    authenticate,
    requireRole(ROLES.HOSPITAL),
    validateBody(createRequestSchema),
    controller.create
  );

  router.get('/mine', authenticate, requireRole(ROLES.HOSPITAL), controller.list);
  router.get('/', authenticate, requireRole(ROLES.ADMIN,ROLES.HOSPITAL), controller.list);
  router.get('/:id', authenticate, requireRole(ROLES.ADMIN,ROLES.HOSPITAL,ROLES.BLOOD_BANK,ROLES.BLOOD_BANK_STAFF), controller.getById);
  router.post('/:id/cancel',authenticate,requireRole(ROLES.HOSPITAL),controller.cancel);
  router.patch(
    '/:id',
    authenticate,
    requireRole(ROLES.HOSPITAL, ROLES.ADMIN),
    validateBody(updateRequestSchema),
    controller.update
  );
  router.delete(
    '/:id',
    authenticate,
    requireRole(ROLES.HOSPITAL, ROLES.ADMIN),
    controller.cancel
  );

  return router;
}

function createBankRouter(controller) {
  const router=express.Router();
  router.use(authenticate,requireRole(ROLES.BLOOD_BANK,ROLES.BLOOD_BANK_STAFF));
  router.get('/requests/incoming',controller.incoming);
  router.get('/requests',controller.bankRequests);
  router.post('/requests/:id/accept',controller.acceptRequest);
  router.post('/requests/:id/reject',controller.rejectRequest);
  router.get('/requests/:id/volunteers',controller.volunteers);
  router.post('/volunteers/:id/confirm',controller.confirmVolunteer);
  router.post('/volunteers/:id/decline',controller.declineVolunteer);
  router.post('/volunteers/:id/donated',controller.donatedVolunteer);
  return router;
}

function createDonorWorkflowRouter(controller) {
  const router=express.Router();
  router.use(authenticate,requireRole(ROLES.DONOR));
  router.get('/requirements',controller.requirements);
  router.get('/volunteers/mine',controller.myVolunteers);
  router.post('/requests/:id/volunteer',controller.volunteer);
  router.post('/volunteers/:id/withdraw',controller.withdraw);
  return router;
}

module.exports = { createRequestRouter, createBankRouter, createDonorWorkflowRouter };

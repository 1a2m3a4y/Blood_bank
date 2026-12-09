const express = require('express');
const { authenticate, requireRole, ROLES } = require('@bloodlink/shared');
const {
  registerDonorSchema,
  updateDonorSchema,
  createDonationSchema,
  updateDonationSchema,
  validateBody,
} = require('../middleware/validate');

function createDonorRouter(controller) {
  const router = express.Router();

  router.post('/internal/volunteer-donation', authenticate, requireRole(ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF, ROLES.ADMIN), controller.recordVolunteerDonation);
  router.post('/', authenticate, validateBody(registerDonorSchema), controller.register);
  router.get('/me', authenticate, controller.me);
  router.get(
    '/',
    authenticate,
    requireRole(ROLES.ADMIN, ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF),
    controller.search
  );
  router.get('/:id', authenticate, controller.getById);
  router.patch('/:id', authenticate, validateBody(updateDonorSchema), controller.update);
  router.delete('/:id', authenticate, controller.deactivate);

  router.post('/:id/donations', authenticate, validateBody(createDonationSchema), controller.recordDonation);
  router.get('/:id/donations', authenticate, controller.listDonations);
  router.patch(
    '/:id/donations/:donationId',
    authenticate,
    validateBody(updateDonationSchema),
    controller.updateDonation
  );
  router.delete(
    '/:id/donations/:donationId',
    authenticate,
    requireRole(ROLES.ADMIN),
    controller.deleteDonation
  );
  router.get('/:id/eligibility', authenticate, controller.getEligibility);

  return router;
}

module.exports = { createDonorRouter };

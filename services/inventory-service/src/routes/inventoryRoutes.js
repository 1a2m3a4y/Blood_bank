const express = require('express');
const { authenticate, requireRole, ROLES } = require('@bloodlink/shared');
const {
  addUnitSchema,
  updateUnitSchema,
  allocateUnitsSchema,
  validateBody,
} = require('../middleware/validate');

function createInventoryRouter(controller) {
  const router = express.Router();

  router.post(
    '/',
    authenticate,
    requireRole(ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF, ROLES.ADMIN),
    validateBody(addUnitSchema),
    controller.addUnit
  );

  router.get('/', authenticate, controller.listUnits);

  router.post(
    '/allocate',
    authenticate,
    requireRole(ROLES.HOSPITAL, ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF, ROLES.ADMIN),
    validateBody(allocateUnitsSchema),
    controller.allocate
  );

  router.post(
    '/:id/release',
    authenticate,
    requireRole(ROLES.HOSPITAL, ROLES.BLOOD_BANK_STAFF, ROLES.ADMIN, ROLES.DONOR),
    controller.release
  );

  router.get('/:id', authenticate, controller.getUnit);

  router.patch(
    '/:id',
    authenticate,
    requireRole(ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF, ROLES.ADMIN),
    validateBody(updateUnitSchema),
    controller.updateUnit
  );

  router.delete(
    '/:id',
    authenticate,
    requireRole(ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF, ROLES.ADMIN),
    controller.deleteUnit
  );

  return router;
}

module.exports = { createInventoryRouter };

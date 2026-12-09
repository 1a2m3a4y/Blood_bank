const express = require('express');
const { authenticate, requireRole, ROLES } = require('@bloodlink/shared');
const {
  registerSchema,
  loginSchema,
  refreshSchema,
  updateUserSchema,
  createAdminUserSchema,
  roleSchema,
  statusSchema,
  changePasswordSchema,
  bootstrapAdminSchema,
  createFacilitySchema,
  validateBody,
} = require('../middleware/validate');

function createAuthRouter(controller) {
  const router = express.Router();

  router.post('/register', validateBody(registerSchema), controller.register);
  router.post('/bootstrap-admin',validateBody(bootstrapAdminSchema),controller.bootstrapAdmin);
  router.post('/login', validateBody(loginSchema), controller.login);
  router.post('/refresh', validateBody(refreshSchema), controller.refresh);
  router.get('/me', authenticate, controller.me);
  router.post('/change-password', authenticate, validateBody(changePasswordSchema), controller.changePassword);
  router.post('/internal/session', (req,res,next) => {
    if (!process.env.SERVICE_INTERNAL_TOKEN || req.headers['x-internal-token'] !== process.env.SERVICE_INTERNAL_TOKEN) return res.status(403).json({error:{code:'FORBIDDEN',message:'Internal service access required'}});
    next();
  }, controller.validateSession);

  // Admin & Facility Management
  router.get('/users', authenticate, requireRole(ROLES.ADMIN), controller.listUsers);
  router.get('/audit-logs', authenticate, requireRole(ROLES.ADMIN), controller.auditLogs);
  router.post('/users', authenticate, requireRole(ROLES.ADMIN), validateBody(createAdminUserSchema), controller.createManagedUser);
  router.patch(
    '/users/:id',
    authenticate,
    requireRole(ROLES.ADMIN),
    validateBody(updateUserSchema),
    controller.updateUser
  );
  router.patch('/users/:id/role', authenticate, requireRole(ROLES.ADMIN), validateBody(roleSchema), controller.changeRole);
  router.patch('/users/:id/status', authenticate, requireRole(ROLES.ADMIN), validateBody(statusSchema), controller.changeStatus);
  router.post('/users/:id/reset-password', authenticate, requireRole(ROLES.ADMIN), controller.resetPassword);
  router.delete('/users/:id', authenticate, requireRole(ROLES.ADMIN), controller.deleteUser);
  router.get('/facilities', authenticate, controller.listFacilities);
  router.post(
    '/facilities',
    authenticate,
    requireRole(ROLES.HOSPITAL, ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF, ROLES.ADMIN),
    validateBody(createFacilitySchema),
    controller.createFacility
  );
  router.patch(
    '/facilities/:id/verify',
    authenticate,
    requireRole(ROLES.ADMIN),
    controller.verifyFacility
  );

  return router;
}

function createAdminRouter(controller) {
  const router = express.Router();
  router.use(authenticate, requireRole(ROLES.ADMIN));
  router.get('/users', controller.listUsers);
  router.post('/users', validateBody(createAdminUserSchema), controller.createManagedUser);
  router.patch('/users/:id', validateBody(updateUserSchema), controller.updateUser);
  router.patch('/users/:id/role', validateBody(roleSchema), controller.changeRole);
  router.patch('/users/:id/status', validateBody(statusSchema), controller.changeStatus);
  router.post('/users/:id/reset-password', controller.resetPassword);
  router.delete('/users/:id', controller.deleteUser);
  router.get('/audit-logs', controller.auditLogs);
  return router;
}

module.exports = { createAuthRouter, createAdminRouter };

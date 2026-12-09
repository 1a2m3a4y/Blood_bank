const express = require('express');
const { authenticate } = require('@bloodlink/shared');

function createNotificationRouter(controller) {
  const router = express.Router();

  router.get('/', authenticate, controller.listOwn);
  router.patch('/:id/read', authenticate, controller.markRead);

  return router;
}

module.exports = { createNotificationRouter };

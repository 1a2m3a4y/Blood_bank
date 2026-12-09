const { parsePagination, paginatedResponse } = require('@bloodlink/shared');

function createNotificationController(notificationService) {
  return {
    async listOwn(req, res, next) {
      try {
        const pagination = parsePagination(req.query);
        const { items, total } = await notificationService.listOwn(req.user, pagination);
        res.status(200).json(paginatedResponse(items, total, pagination));
      } catch (err) {
        next(err);
      }
    },

    async markRead(req, res, next) {
      try {
        const notification = await notificationService.markRead(req.user, req.params.id);
        res.status(200).json({ notification });
      } catch (err) {
        next(err);
      }
    },
  };
}

module.exports = { createNotificationController };

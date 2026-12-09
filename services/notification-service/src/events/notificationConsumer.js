async function startNotificationConsumer(eventBus, notificationService, logger) {
  await eventBus.subscribe({
    queue: 'notification.all',
    routingKeys: ['#'],
    handler: async (event) => {
      await notificationService.handleEvent(event);
    },
  });
  if (logger) {
    logger.info('Notification RabbitMQ consumer subscribed to notification.all');
  }
}

module.exports = { startNotificationConsumer };

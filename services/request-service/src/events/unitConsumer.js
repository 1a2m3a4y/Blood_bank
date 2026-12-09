async function handleUnitEvent(event, requestRepo, logger) {
  if (!event || !event.event_id) return;
  const already = await requestRepo.isEventProcessed(event.event_id);
  if (already) return;

  if (event.event_type === 'unit.expired' && event.payload && event.payload.unit_id) {
    await requestRepo.expireUnitMatches(event.payload.unit_id);
  }

  await requestRepo.markEventProcessed(event.event_id);
  if (logger) {
    logger.info({ eventId: event.event_id, eventType: event.event_type }, 'Processed unit event');
  }
}

async function startUnitConsumer(eventBus, requestRepo, logger) {
  await eventBus.subscribe({
    queue: 'request.unit-events',
    routingKeys: ['unit.*'],
    handler: (event) => handleUnitEvent(event, requestRepo, logger),
  });
}

module.exports = { handleUnitEvent, startUnitConsumer };

const { UNIT_STATUSES } = require('@bloodlink/shared');

async function handleMatchEvent(event, inventoryRepo, logger) {
  if (!event || !event.event_id) return;
  const alreadyProcessed = await inventoryRepo.isEventProcessed(event.event_id);
  if (alreadyProcessed) {
    return;
  }

  const { event_type, payload } = event;
  if (event_type === 'match.accepted' && payload && payload.unit_id) {
    const unit = await inventoryRepo.findById(payload.unit_id);
    if (unit && unit.status === UNIT_STATUSES.AVAILABLE) {
      await inventoryRepo.updateStatusWithVersion(
        unit.id,
        { status: UNIT_STATUSES.RESERVED, version: unit.version },
        'match-consumer'
      );
    }
  } else if (event_type === 'match.declined' && payload && payload.unit_id) {
    const unit = await inventoryRepo.findById(payload.unit_id);
    if (unit && unit.status === UNIT_STATUSES.RESERVED) {
      await inventoryRepo.updateStatusWithVersion(
        unit.id,
        { status: UNIT_STATUSES.AVAILABLE, version: unit.version },
        'match-consumer'
      );
    }
  }

  await inventoryRepo.markEventProcessed(event.event_id);
  if (logger) {
    logger.info({ eventId: event.event_id, eventType: event_type }, 'Processed match event in inventory');
  }
}

async function startMatchConsumer(eventBus, inventoryRepo, logger) {
  await eventBus.subscribe({
    queue: 'inventory.match-events',
    routingKeys: ['match.*', 'request.created'],
    handler: (event) => handleMatchEvent(event, inventoryRepo, logger),
  });
}

module.exports = { handleMatchEvent, startMatchConsumer };

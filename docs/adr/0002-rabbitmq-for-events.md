# ADR-0002: RabbitMQ Topic Exchange for Domain Events

## Status
Accepted

## Context
Events such as `unit.expired`, `match.created`, `match.accepted`, and `request.fulfilled` must trigger downstream actions (emails, inventory state sync) without tightly coupling the publishing service to every consumer's availability.

## Decision
Use RabbitMQ 3 with a durable topic exchange `bloodlink.events`, service-owned queues (`request.unit-events`, `inventory.match-events`, `notification.all`), and a dead-letter exchange `bloodlink.dlx` (`bloodlink.dead-letters`). All events conform to versioned JSON schemas in `shared/event-contracts/` and carry `event_id` for idempotent consumption via `processed_events`.

## Consequences
- Consumers can fail or restart without dropping events.
- Duplicate deliveries are safely ignored via `processed_events`.
- Failed messages are preserved in `bloodlink.dead-letters` for inspection.

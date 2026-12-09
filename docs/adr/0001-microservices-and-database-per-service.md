# ADR-0001: Microservices and Database-per-Service

## Status
Accepted

## Context
BloodLink handles five distinct bounded contexts: identity/auth, donor eligibility, perishable blood inventory, emergency request matching, and notifications. Each has different consistency, scaling, and compliance requirements.

## Decision
Decompose the backend into five independent Node.js/Express services behind an API Gateway, where each service owns a dedicated PostgreSQL 16 database (`identity_db`, `donor_db`, `inventory_db`, `request_db`, `notification_db`). Services never read another service's database tables directly.

## Consequences
- Independent schema migrations and deployments per service.
- Cross-service workflows rely on well-defined REST contracts or RabbitMQ events rather than SQL joins.
- Local development runs 5 Postgres containers cleanly via Docker Compose.

# BloodLink Architecture

## Overview
BloodLink uses a database-per-service microservices architecture behind a single API Gateway:

1. **API Gateway (`:3000`)**: Verifies JWTs on protected routes, attaches `x-user-id`, `x-user-role`, `x-user-email` headers, enforces IP rate limits (100 req/min), and proxies requests to downstream services.
2. **Identity Service (`:3001`, `identity_db`)**: User registration, bcrypt password hashing, JWT & refresh-token rotation, role enforcement, and hospital/blood-bank facility verification.
3. **Donor Service (`:3002`, `donor_db`)**: Donor profiles with explicit consent, soft-delete deactivation, donation history, configurable eligibility waiting-period checks, and daily `donor.eligible` event job.
4. **Inventory Service (`:3003`, `inventory_db`)**: Blood-unit CRUD with audit logging, optimistic locking (`version`), atomic FEFO allocation (`FOR UPDATE SKIP LOCKED`), daily expiry & warning jobs, and RabbitMQ consumers for `match.accepted` / `match.declined`.
5. **Request & Matching Service (`:3004`, `request_db`)**: Idempotent blood requests (`Idempotency-Key`), component-specific database compatibility matrices, donor ranking by compatibility/city/distance, FEFO unit allocation, and match accept/decline lifecycle.
6. **Notification Service (`:3005`, `notification_db`)**: Consumes domain events from `notification.all`, sends emails via Nodemailer with exponential backoff retries, logs notifications, and auto-purges records older than 90 days.
7. **Eureka Registry (`:8761`)**: Standalone Spring Cloud Netflix Eureka server. The gateway and backend services register their container hostnames and health URLs, send heartbeats, and deregister on shutdown.

## Communication Patterns
- **Synchronous REST**: Gateway -> Services, and Request & Matching -> Donor / Inventory when immediate results are required during matching.
- **Asynchronous RabbitMQ (`bloodlink.events` topic exchange)**: All domain events (`donor.registered`, `donor.eligible`, `unit.added`, `unit.expiring`, `unit.expired`, `request.created`, `match.created`, `match.accepted`, `match.declined`, `request.fulfilled`). Failed messages route to `bloodlink.dlx` / `bloodlink.dead-letters`.

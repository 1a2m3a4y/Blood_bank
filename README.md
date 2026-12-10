# BloodLink

BloodLink is a web application for coordinating blood donation requests between hospitals, blood banks, and donors. Hospitals send requests to a selected blood bank. The bank reviews each request and may publish it to compatible local donors. Donors can volunteer, and the bank confirms schedules and records completed donations.

> **Prototype and privacy notice:** Use fake data only. Do not store real patient or donor records. A production deployment would require clinical validation, security review, and compliance with applicable health, privacy, and blood-transfusion regulations.

## Contents

- [Technology stack](#technology-stack)
- [Architecture and services](#architecture-and-services)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [Roles and workflows](#roles-and-workflows)
- [CRUD and API reference](#crud-and-api-reference)
- [Databases and data ownership](#databases-and-data-ownership)
- [Compatibility and safety rules](#compatibility-and-safety-rules)
- [Events and background work](#events-and-background-work)
- [Development commands](#development-commands)
- [Project structure](#project-structure)
- [Student project guide](README_STUDENT_GUIDE.md)
- [Related documentation](#related-documentation)

## Technology stack

| Area | Technologies |
|---|---|
| Web client | React 18, Vite 5, JavaScript, CSS |
| API services | Node.js, Express 4, JavaScript (CommonJS) |
| API validation | Zod schemas; shared JSON event contracts use Ajv |
| Databases | PostgreSQL 16, one database per service, `pg` Node client |
| Messaging | RabbitMQ topic exchange, `amqplib` |
| Authentication | JWT access/refresh tokens, `jsonwebtoken`, bcrypt password hashes |
| Gateway | Express, `http-proxy-middleware`, CORS, `express-rate-limit` |
| Logging | Pino |
| Email | Nodemailer with SMTP configuration |
| Containers | Docker and Docker Compose |
| Automated tests | Jest and Supertest |

## Architecture and services

The browser sends API calls to one gateway. The gateway authenticates protected requests, applies rate limiting, and routes each API prefix to its owning service. Services own their data and database; services do not share tables. They communicate with REST for immediate lookups and RabbitMQ for domain events.

| Service | Container port | Host port | Database | Responsibility |
|---|---:|---:|---|---|
| API Gateway | 3000 | 3010 by default | — | JWT/session checks, Eureka-based service routing with Compose URL fallback, CORS, rate limiting |
| Identity | 3001 | 3011 by default | `identity_db` | Accounts, passwords, roles, facilities, verification, audit logs |
| Donor | 3002 | 3002 | `donor_db` | Donor profiles, consent, eligibility, donation history |
| Inventory | 3003 | 3003 | `inventory_db` | Blood units, stock status, allocation, expiry |
| Request and Matching | 3004 | 3004 | `request_db` | Hospital requests, bank review, donor offers, compatibility and matching |
| Notification | 3005 | 3005 | `notification_db` | User notifications, email delivery, event de-duplication |
| Eureka Registry | 8761 | 8761 by default | — | Service registration and discovery dashboard |
| Frontend | 5173 (Vite) | 5173 | — | Browser application; run separately in development |

PostgreSQL, RabbitMQ, and Eureka are also started by Compose. Eureka is available at [http://localhost:8761](http://localhost:8761). The gateway and backend services register their container addresses there; the gateway looks up registered service instances when forwarding API calls and falls back to the Compose service URL if the registry has no entry. Direct REST calls between backend services currently use Compose service URLs. PostgreSQL host ports are 5433–5437 for the five service databases. RabbitMQ uses 5672 for AMQP and 15672 for its management UI.

The backend service ports are internal to the Compose network. Browser API requests go through `http://localhost:3010`.

## Run locally

### Requirements

- Docker Desktop with Docker Compose
- Node.js 20 or later and npm

### Start the backend

From the repository root:

```bash
cp .env.example .env
docker compose up --build -d
```

### Install JavaScript packages and start the frontend

In a second terminal, from the repository root:

```bash
npm install
npm --workspace=frontend run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies `/api` to `http://localhost:3010` by default. Set `BLOODLINK_API_TARGET` if the gateway is listening elsewhere.

### Add local demo data

Once the services are healthy:

```bash
npm run seed
```

The seed script bootstraps an administrator and creates example hospitals, blood banks, donors, and requests. It prints local demo credentials when it completes. All seeded information is fake; do not reuse these credentials outside a local development environment.

### Check service status

```bash
docker compose ps
docker compose logs -f eureka-server gateway identity-service donor-service inventory-service request-service notification-service
```

Open the Eureka dashboard at [http://localhost:8761](http://localhost:8761) to see the registered services. To print the registry as JSON in another terminal:

```bash
curl -H 'Accept: application/json' http://localhost:8761/eureka/apps
```

The service containers log `Registered service with Eureka` after registration succeeds. Their heartbeat renewals run every 30 seconds. Eureka exposes its own readiness endpoint at `http://localhost:8761/actuator/health`.

Health checks are available at `http://localhost:3010/health` for the gateway and at each service's internal `/health` route inside the Compose network.

### Stop the application

```bash
docker compose down
```

To also delete all local database and RabbitMQ volumes (this permanently removes local data):

```bash
docker compose down -v
```

## Configuration

Copy `.env.example` to `.env` before starting Compose. Important settings:

| Variable | Purpose |
|---|---|
| `GATEWAY_HOST_PORT`, `IDENTITY_HOST_PORT`, `EUREKA_HOST_PORT` | Host ports for the gateway, identity service, and Eureka dashboard |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | Signing keys for access and refresh tokens; replace defaults outside local development |
| `SERVICE_INTERNAL_TOKEN` | Shared token for service-only endpoints |
| `BOOTSTRAP_ADMIN_KEY` | Key used by the seed script to create the first administrator |
| `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_URL` | RabbitMQ credentials and connection URL |
| `*_DATABASE_URL` | Database URL for each service; Compose defaults target the internal database containers |
| `DONOR_WAITING_DAYS` | Default minimum time between donations; default is 90 days |
| `UNIT_WHOLE_BLOOD_EXPIRY_DAYS` | Default whole-blood inventory shelf life; default is 35 days |
| `UNIT_EXPIRING_WARNING_DAYS` | How early inventory emits an expiry warning; default is 7 days |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Optional SMTP delivery settings |
| `LOG_LEVEL`, `NODE_ENV` | Logging verbosity and runtime mode |

Compose supplies container-to-container URLs. When running a service directly on the host, use host database and RabbitMQ ports and update its `DATABASE_URL`/`RABBITMQ_URL` accordingly.

## Roles and workflows

- **Administrator:** creates and manages accounts, sets up and verifies facilities, resets passwords, and reviews audit logs. Admin-created accounts receive a temporary password and must change it on first sign-in.
- **Hospital:** selects a verified blood bank and creates a request for 1–20 units. It can view and cancel its own requests and track request status and confirmed schedules.
- **Blood bank staff:** reviews requests addressed to that bank, accepts and publishes or rejects them, reviews donor offers, confirms a schedule, records completed donations, and manages its inventory.
- **Donor:** registers a profile with explicit consent, sees compatible published requests in their city, offers to donate, withdraws an unconfirmed offer, and checks eligibility, schedules, and donation history.

Main request flow:

```text
Hospital submits → Blood bank reviews → Bank publishes → Donor volunteers
                 → Bank confirms time/place → Bank records donation → Request/history update
```

Request statuses are `SUBMITTED`, `PUBLISHED`, `PARTIALLY_FULFILLED`, `FULFILLED`, `REJECTED`, `CANCELLED`, and `EXPIRED`. Volunteer statuses are `VOLUNTEERED`, `CONFIRMED`, `DECLINED`, `DONATED`, and `WITHDRAWN`.

## CRUD and API reference

All paths below are exposed through the gateway at `http://localhost:3010`. Protected routes require `Authorization: Bearer <access-token>`. The gateway routes each prefix to its owning service. Request and response schemas are also documented in `docs/api/*.yaml`.

### Identity and facilities — Identity Service

| Method | Path | Operation | Access |
|---|---|---|---|
| `POST` | `/api/auth/register` | Create a donor login account | Public |
| `POST` | `/api/auth/login` | Authenticate and receive access/refresh tokens | Public |
| `POST` | `/api/auth/refresh` | Rotate a refresh token | Public with refresh token |
| `GET` | `/api/auth/me` | Read the signed-in account | Any signed-in user |
| `POST` | `/api/auth/change-password` | Change password | Signed-in user |
| `GET` | `/api/auth/facilities` | List/search registered facilities | Signed-in user |
| `POST` | `/api/auth/facilities` | Register a facility | Hospital, blood bank, or admin |
| `PATCH` | `/api/auth/facilities/:id/verify` | Verify or unverify a facility | Admin |
| `GET` | `/api/admin/users` | Search/list accounts | Admin |
| `POST` | `/api/admin/users` | Create a managed account (and donor profile for donor role) | Admin |
| `PATCH` | `/api/admin/users/:id` | Edit user or facility details | Admin |
| `PATCH` | `/api/admin/users/:id/role` | Change account role | Admin |
| `PATCH` | `/api/admin/users/:id/status` | Enable or disable account | Admin |
| `POST` | `/api/admin/users/:id/reset-password` | Issue a temporary password | Admin |
| `DELETE` | `/api/admin/users/:id` | Soft-delete an account | Admin |
| `GET` | `/api/admin/audit-logs` | Read administrative audit history | Admin |

Public registration creates a donor login. The donor completes the donor profile in the app after signing in. Admin-created donor accounts receive a linked donor profile during account creation.

### Donor profile and donation history — Donor Service

| Method | Path | Operation | Access |
|---|---|---|---|
| `POST` | `/api/donors` | Create the signed-in donor profile; consent is required | Signed-in user |
| `GET` | `/api/donors/me` | Read the signed-in user's donor profile | Signed-in user |
| `GET` | `/api/donors` | Search donors | Admin or blood-bank staff |
| `GET` | `/api/donors/:id` | Read a donor profile | Signed-in user (service policy applies) |
| `PATCH` | `/api/donors/:id` | Update donor details | Signed-in user (must own profile or be authorized) |
| `DELETE` | `/api/donors/:id` | Deactivate donor profile | Signed-in user (must own profile or be authorized) |
| `POST` | `/api/donors/:id/donations` | Record a donation | Signed-in user (bank workflow uses internal route) |
| `GET` | `/api/donors/:id/donations` | Read donation history | Signed-in user (must own profile or be authorized) |
| `PATCH` | `/api/donors/:id/donations/:donationId` | Correct a donation record | Authorized user |
| `DELETE` | `/api/donors/:id/donations/:donationId` | Remove a donation record | Admin |
| `GET` | `/api/donors/:id/eligibility` | Check waiting-period eligibility | Signed-in user |

Completed donations from the bank workflow are linked to the volunteer record to avoid duplicate history entries.

### Requests, bank workflow, donor offers — Request and Matching Service

| Method | Path | Operation | Access |
|---|---|---|---|
| `POST` | `/api/requests` | Create a hospital request; send an `Idempotency-Key` header | Hospital |
| `GET` | `/api/requests` | List visible requests | Hospital or admin |
| `GET` | `/api/requests/mine` | List the hospital's own requests | Hospital |
| `GET` | `/api/requests/:id` | Read an authorized request and status history | Hospital, addressed bank, or admin |
| `PATCH` | `/api/requests/:id` | Update allowed request fields | Owning hospital or admin |
| `POST` | `/api/requests/:id/cancel` | Cancel an open request | Owning hospital |
| `DELETE` | `/api/requests/:id` | Cancel an open request (delete alias) | Owning hospital |
| `GET` | `/api/bank/requests/incoming` | List requests awaiting bank review | Addressed blood bank |
| `GET` | `/api/bank/requests` | List requests addressed to the bank | Addressed blood bank |
| `POST` | `/api/bank/requests/:id/accept` | Accept and publish a request to eligible donors | Addressed blood bank |
| `POST` | `/api/bank/requests/:id/reject` | Reject request with a reason | Addressed blood bank |
| `GET` | `/api/bank/requests/:id/volunteers` | Review donor offers for a request | Addressed blood bank |
| `POST` | `/api/bank/volunteers/:id/confirm` | Confirm offer and set schedule/location | Addressed blood bank |
| `POST` | `/api/bank/volunteers/:id/decline` | Decline offer with a reason | Addressed blood bank |
| `POST` | `/api/bank/volunteers/:id/donated` | Mark confirmed offer as completed and record donation | Addressed blood bank |
| `GET` | `/api/donor/requirements` | List published, compatible, local requirements | Donor |
| `POST` | `/api/donor/requests/:id/volunteer` | Offer to donate to a request | Donor |
| `GET` | `/api/donor/volunteers/mine` | List the donor's offers and their statuses | Donor |
| `POST` | `/api/donor/volunteers/:id/withdraw` | Withdraw an unconfirmed offer | Donor |

The bank must publish a request before donors can see it. Donor contact details are sent to the bank after volunteering; hospitals do not receive donor profiles. An `Idempotency-Key` prevents accidental duplicate hospital requests.

### Blood inventory — Inventory Service

| Method | Path | Operation | Access |
|---|---|---|---|
| `POST` | `/api/units` | Add a collected unit to inventory | Blood bank or admin |
| `GET` | `/api/units` | List units with optional blood-group, status, and bank filters | Signed-in user |
| `GET` | `/api/units/:id` | Read a unit by ID | Signed-in user |
| `PATCH` | `/api/units/:id` | Change unit status using its version | Blood bank or admin |
| `DELETE` | `/api/units/:id` | Remove/deactivate a unit | Blood bank or admin |
| `POST` | `/api/units/allocate` | Allocate available units matching groups and component | Hospital, blood bank, or admin |
| `POST` | `/api/units/:id/release` | Release a reserved unit | Hospital, blood-bank staff, admin, or donor |

Unit states include `AVAILABLE`, `RESERVED`, `USED`, `EXPIRED`, and `DISCARDED`. Updates use optimistic version checks. Allocation is atomic and orders units by earliest expiry first (FEFO).

### Notifications — Notification Service

| Method | Path | Operation | Access |
|---|---|---|---|
| `GET` | `/api/notifications` | List notifications for the signed-in user | Signed-in user |
| `PATCH` | `/api/notifications/:id/read` | Mark an owned notification as read | Owner or admin |

## Databases and data ownership

| Database | Owner | Main records |
|---|---|---|
| `identity_db` | Identity | users, hashed credentials, refresh tokens, facilities, audit logs |
| `donor_db` | Donor | donor profiles, consent, eligibility configuration, donation records |
| `inventory_db` | Inventory | blood units, status/version, expiry configuration, inventory audit records |
| `request_db` | Request and Matching | hospital requests, compatibility matrices, matches, volunteers, status history |
| `notification_db` | Notification | notifications and processed event IDs |

Each service applies ordered SQL files in its `migrations/` directory at startup. IDs are shared between services as references; services do not perform cross-database foreign keys. Sensitive account actions use audit logging, and passwords are stored as bcrypt hashes.

## Compatibility and safety rules

Matching is a conservative software shortlist, not a transfusion decision. The request database stores compatibility rows per component:

- `PACKED_RED_CELLS` uses the ABO/Rh red-cell compatibility matrix.
- `WHOLE_BLOOD`, `PLATELETS`, and `PLASMA` use exact blood-group matches for automated donor discovery in this prototype. This deliberately avoids treating red-cell rules as valid for every product.
- The server checks compatibility again when a donor volunteers; hiding a request in the UI is not the only safeguard.
- A blood bank must review each offer and independently confirm clinical suitability and any required testing before scheduling or transfusion.
- Donor waiting-period eligibility is checked server-side before an offer is accepted. The default waiting period is 90 days.

Compatibility guidance and database rows require review by qualified transfusion-medicine staff before production use.

## Events and background work

RabbitMQ carries events through the `bloodlink.events` topic exchange. Consumers validate event contracts and de-duplicate processed event IDs where needed. Event-driven behavior includes:

- Donor registration and eligibility notifications.
- Hospital request submitted/published/rejected/fulfilled notifications.
- Donor volunteer, confirmation, decline, and completed-donation notifications.
- Inventory unit added, expiring, and expired notifications.
- Inventory consumption of match acceptance/decline events.

The notification worker can send email using SMTP settings and stores an in-app notification record. The donor and inventory services run daily eligibility and expiry jobs. RabbitMQ dead-letter queues are configured for messages that cannot be processed.

## Development commands

```bash
npm install                 # install all workspace dependencies
npm test                    # run service and shared Jest suites
npm run test:e2e             # run end-to-end suite
npm --workspace=frontend run build  # produce the frontend production bundle
npm --workspace=frontend run dev    # run Vite on port 5173
docker compose up --build -d # build and start backend dependencies/services
docker compose down          # stop containers and keep local volumes
npm run seed                 # create demo accounts and requests
```

Each backend workspace also provides `npm --workspace=services/<service> run dev` for Node's watch mode. The service port and database URL must point to reachable host ports when running outside Compose.

## Project structure

```text
frontend/                    React/Vite web interface
gateway/                     API gateway and proxy routes
services/eureka-server/      Eureka service registry and dashboard
services/identity-service/   Accounts, roles, facility administration
services/donor-service/      Donor profiles and donation history
services/inventory-service/ Blood-unit stock and allocation
services/request-service/   Requests, bank workflow, compatibility, matching
services/notification-service In-app and email notifications
shared/                      Shared auth, errors, events, constants, DB helpers
docs/api/                    OpenAPI specifications by service
docs/adr/                    Architecture decision records
scripts/                     Demo data seed and service helpers
tests/e2e/                   Cross-service end-to-end tests
```

## Related documentation

- [Student project guide: stack, databases, microservices, and following data through APIs](README_STUDENT_GUIDE.md)
- [Architecture notes](docs/architecture.md)
- [Business rules](docs/business-rules.md)
- [API specifications](docs/api/)
- [Architecture decisions](docs/adr/)

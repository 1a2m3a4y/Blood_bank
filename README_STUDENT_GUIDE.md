# BloodLink: Student Project Guide

This guide explains the technology stack, microservice layout, databases, and how to follow data through the frontend and APIs. It is intended for project demonstrations and viva questions.

> **Demo data only:** This is a software prototype. Use fake donor, hospital, and patient-reference data. Do not enter real medical or personal records.

## What the project does

BloodLink connects hospitals, blood banks, and donors. A hospital submits a request to a selected blood bank. The bank reviews and publishes it. Compatible local donors can volunteer, and the bank can confirm a schedule and record a completed donation. Blood units are tracked separately as inventory.

## Technology stack

| Technology | Where it is used | What it does here |
|---|---|---|
| React 18 | `frontend/` | Builds the sign-in, donor, hospital, blood-bank, and admin screens from reusable components. |
| Vite 5 | `frontend/` | Runs the development server on port 5173, refreshes the UI during development, and proxies `/api` calls to the gateway. |
| JavaScript | Frontend, gateway, and services | Implements UI behavior and backend request handling. The Node workspaces use CommonJS modules. |
| Node.js 20 | Gateway and business services | Runs the JavaScript backend applications. |
| Express 4 | Gateway and business services | Defines HTTP routes and middleware such as authentication, validation, and request logging. |
| Zod | Service route validation | Checks incoming request bodies and reports invalid fields before business logic runs. |
| PostgreSQL 16 and `pg` | Five service databases | Stores durable relational records. Each business service owns its own database. |
| RabbitMQ and `amqplib` | `infra/rabbitmq/`, services | Carries asynchronous domain events, such as request and donation workflow updates, to interested services. |
| JWT and `jsonwebtoken` | Identity service and gateway | Issues and checks bearer tokens so protected APIs know the signed-in user and role. |
| bcrypt | Identity service | Stores password hashes rather than plain-text passwords. |
| API Gateway and `http-proxy-middleware` | `gateway/` | Gives the browser one API entry point, applies authentication/rate limits, and forwards each API path to its owning service. |
| Eureka / Spring Cloud Netflix | `services/eureka-server/` and shared Node client | Keeps a registry of running service instances. The gateway uses it to resolve service addresses. Eureka does not store BloodLink records. |
| Pino | Shared logging and services | Writes structured logs with fields such as method, path, HTTP status, and duration. Request bodies are not logged. |
| Ajv and JSON Schema | `shared/event-contracts/` | Validates the shape of RabbitMQ event messages. |
| Nodemailer and SMTP | Notification service | Can send email when SMTP settings are configured; in-app notifications are stored by the notification service. |
| Docker Compose | `docker-compose.yml` | Starts the databases, RabbitMQ, Eureka, gateway, and Node services as local containers. |
| Jest and Supertest | Service test workspaces | Provide automated tests for service logic and HTTP endpoints. |

The backend is mostly Node.js/Express. Eureka is the Java/Spring Cloud component in this project.

## How the microservices fit together

```mermaid
flowchart LR
  Browser[React browser app :5173] -->|/api requests| Vite[Vite proxy]
  Vite --> Gateway[API Gateway :3010]
  Eureka[Eureka registry :8761] -. service lookup .-> Gateway
  Gateway --> Identity[Identity service]
  Gateway --> Donor[Donor service]
  Gateway --> Inventory[Inventory service]
  Gateway --> Request[Request and matching service]
  Gateway --> Notification[Notification service]
  Identity --> IdentityDB[(identity_db)]
  Donor --> DonorDB[(donor_db)]
  Inventory --> InventoryDB[(inventory_db)]
  Request --> RequestDB[(request_db)]
  Notification --> NotificationDB[(notification_db)]
  Identity -. events .-> MQ[RabbitMQ]
  Donor -. events .-> MQ
  Request -. events .-> MQ
  Inventory -. events .-> MQ
  MQ -. events .-> Notification
```

The usual path for a webpage action is:

1. A React screen calls a function in `frontend/src/api/client.js`.
2. The browser sends an HTTP request to `/api/...`. During local development, Vite forwards it to the gateway at `http://localhost:3010`.
3. The gateway applies shared authentication and routes the URL prefix to a service. It looks up registered services in Eureka, with a Compose service URL as a fallback.
4. The owning service validates the request, checks the user's role, runs its business logic, and reads or writes its own PostgreSQL database.
5. The service returns an HTTP response. When another service needs to react asynchronously, the service can publish an event to RabbitMQ.
6. The gateway returns the response to React, which updates the page.

For example, a hospital's `POST /api/requests` is handled by the Request and Matching Service and saved in `request_db`. That service publishes a `request.submitted` event to RabbitMQ. The bank's decision and the donor's volunteer action are later API operations; they update the request workflow and can cause notifications.

Some immediate service-to-service lookups use REST over the Compose network. The Request Service, for example, calls the Donor and Inventory services. Eureka is service discovery; RabbitMQ is asynchronous messaging. Neither is a business-record database.

## Service and database ownership

| Service | Main responsibility | Database | Example API paths through the gateway |
|---|---|---|---|
| Identity | Accounts, roles, facilities, login, audit events | `identity_db` | `/api/auth/...`, `/api/admin/...` |
| Donor | Donor profile, availability, eligibility, donation history | `donor_db` | `/api/donors/...` |
| Inventory | Blood units, status, allocation, expiry | `inventory_db` | `/api/units/...` |
| Request and Matching | Hospital requests, bank decisions, volunteers, request history | `request_db` | `/api/requests/...`, `/api/bank/...`, `/api/donor/...` |
| Notification | In-app notifications and processed event IDs | `notification_db` | `/api/notifications/...` |
| API Gateway | Authentication checks and routing | None | All browser API calls pass through this service. |
| Eureka Registry | Service-instance addresses and availability | None | Dashboard: `http://localhost:8761/` |

The databases run in separate PostgreSQL containers. A service is the owner of its tables; other services do not read or write those tables directly. Services can refer to another service's record by ID and use that service's API or a RabbitMQ event when they need its data. This keeps data ownership clear and prevents a change to one service's schema from silently breaking every other service.

The Compose host ports for the databases are 5433–5437. Services connect to their databases using Docker service names and port 5432 inside the Compose network. The browser should use the gateway APIs rather than connect directly to PostgreSQL.

## How to demonstrate data tracking

“Tracking data” means following a record through the API and checking its current state. It does not mean tracking people in the background. Use fake data and the permissions for the appropriate role.

### 1. Start the backend and frontend

From the project directory:

```bash
docker compose up --build -d
npm --workspace=frontend run dev -- --host 0.0.0.0
```

Open `http://localhost:5173/` for the website. The gateway is at `http://localhost:3010`, and the Eureka dashboard is at `http://localhost:8761/`.

To follow backend requests in a terminal:

```bash
docker compose logs -f --tail=100 gateway identity-service donor-service inventory-service request-service notification-service
```

The gateway and services log request metadata such as `method`, `path`, `status`, and `durationMs`. For a form submission, look for its `POST` or `PATCH` path in the gateway and then the owning service. Repeated `GET /health` entries are container health checks, not form submissions. Request bodies are intentionally not printed in these logs.

You can also open the browser's Developer Tools, select **Network**, and filter for `/api`. That shows the exact method, URL, status, and response for the frontend action.

### 2. Find which service owns the data

Start from the data you want:

| Data to follow | Service | Create or update API | Read it back |
|---|---|---|---|
| Login/account | Identity | `POST /api/auth/register`; admin-managed users use `POST /api/admin/users` | `GET /api/auth/me` or admin user search |
| Donor profile | Donor | `POST /api/donors`; `PATCH /api/donors/:id` | `GET /api/donors/me` or authorized `GET /api/donors/:id` |
| Donation history | Donor | Bank workflow records completed donations | `GET /api/donors/:id/donations` |
| Blood unit | Inventory | `POST /api/units`; `PATCH /api/units/:id` | `GET /api/units` or `GET /api/units/:id` |
| Hospital request | Request and Matching | `POST /api/requests`; workflow updates use bank or hospital routes | `GET /api/requests/mine` or `GET /api/requests/:id` |
| Donor offer | Request and Matching | `POST /api/donor/requests/:id/volunteer` | `GET /api/donor/volunteers/mine` or the bank's volunteers route |
| Notification | Notification | Created in response to workflow events; mark read with `PATCH /api/notifications/:id/read` | `GET /api/notifications` |

The browser only sees the gateway prefix. For example, `/api/units` is forwarded to the Inventory Service. The route definitions in `gateway/src/routes/proxy.js` show this mapping.

### 3. Make an authenticated API request

Most read/write routes require a bearer token. Seed demo accounts with fake data if needed:

```bash
npm run seed
```

The seed command prints the local demo credentials. Use a hospital account for hospital requests, a donor account for donor actions, and a blood-bank account for bank actions. Copy the `accessToken` from the login response into a shell variable:

```bash
API_BASE='http://localhost:3010'

curl -sS -X POST "$API_BASE/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"PASTE_DEMO_EMAIL","password":"PASTE_DEMO_PASSWORD"}'
```

Then set the token returned by login and read the signed-in account:

```bash
export BLOODLINK_TOKEN='PASTE_ACCESS_TOKEN'

curl -i "$API_BASE/api/auth/me" \
  -H "Authorization: Bearer $BLOODLINK_TOKEN"
```

`GET` reads data. `POST` creates a record or performs an action. `PATCH` changes selected fields. `DELETE` often cancels or deactivates a record according to the route's business rules. Always use the role that owns the operation.

### 4. Example: create and retrieve a hospital request

Sign in with a **hospital** account. First list verified blood banks in the hospital's city:

```bash
curl -sS "$API_BASE/api/auth/facilities?type=BLOOD_BANK&verified=true&city=Bengaluru" \
  -H "Authorization: Bearer $BLOODLINK_TOKEN"
```

From the result, copy the selected bank's `owner_user_id` (that is the `blood_bank_id` expected by the request API). Set a future ISO-8601 date; this command uses Node.js to generate one seven days from now:

```bash
BLOODLINK_BANK_ID='PASTE_OWNER_USER_ID'
BLOODLINK_NEEDED_BY=$(node -p "new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()")
```

Create a fake request. The `Idempotency-Key` is required and prevents a retry from creating a duplicate request:

```bash
curl -i -X POST "$API_BASE/api/requests" \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $BLOODLINK_TOKEN" \
  -H 'Idempotency-Key: class-demo-request-001' \
  --data "{\"blood_group\":\"O+\",\"component\":\"WHOLE_BLOOD\",\"units_requested\":1,\"urgency\":\"ROUTINE\",\"needed_by\":\"$BLOODLINK_NEEDED_BY\",\"blood_bank_id\":\"$BLOODLINK_BANK_ID\",\"city\":\"Bengaluru\",\"patient_ref\":\"DEMO-001\"}"
```

The response should be `201 Created` and include a `request.id`. The request is owned by the Request and Matching Service and stored in `request_db`. Retrieve it with the ID from the response:

```bash
BLOODLINK_REQUEST_ID='PASTE_REQUEST_ID'

curl -i "$API_BASE/api/requests/$BLOODLINK_REQUEST_ID" \
  -H "Authorization: Bearer $BLOODLINK_TOKEN"
```

You can also call `GET /api/requests/mine` to list the signed-in hospital's requests. In the terminal, expect a gateway log for `POST /api/requests` and a corresponding log from `request-service`. The GET call is a separate read operation and should log `GET /api/requests/<id>`.

### 5. Example: create and retrieve a donor profile

Public signup creates the donor's login account. A donor then signs in and creates a profile with explicit consent. Use a fresh demo donor account that does not already have a profile:

Before running the next commands, sign in as that donor and replace `BLOODLINK_TOKEN` with the donor's `accessToken`. The hospital token from the previous example is for hospital-only operations.

```bash
curl -i -X POST "$API_BASE/api/donors" \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $BLOODLINK_TOKEN" \
  --data '{"full_name":"Demo Donor A","blood_group":"O+","dob":"1998-03-12","phone":"9000000001","city":"Bengaluru","is_available":true,"consent_given":true}'
```

The donor service validates the payload and stores the profile in `donor_db`. Retrieve it through the API:

```bash
curl -i "$API_BASE/api/donors/me" \
  -H "Authorization: Bearer $BLOODLINK_TOKEN"
```

For the full UI flow, register/sign in on the website, submit a form, then refresh the relevant page or select **Refresh**. The frontend makes a separate `GET` request to reload the saved record.

## How to trace an API operation in the code

When a teacher gives you a data question, follow this path:

1. **Find the frontend call** in `frontend/src/api/client.js` (for example `createRequest` or `getMyDonor`). The page component calls that function when the user submits or opens a record.
2. **Find the gateway mapping** in `gateway/src/routes/proxy.js`. This tells you which service receives the URL prefix.
3. **Find the service route** in `services/<service>/src/routes/`. The route shows the HTTP method, authentication, and role checks.
4. **Find validation and business logic** in the service's middleware, controller, and `services/` layer.
5. **Find persistence** in the service repository and its `migrations/` folder. This identifies the owning database and table.
6. **Run the operation**, watch gateway/service logs, note the returned record ID, and issue the matching `GET` API to retrieve it.

For example, the hospital form calls `api.createRequest` in `frontend/src/api/client.js`; the gateway maps `/api/requests` to Request and Matching; `requestRoutes.js` checks the hospital role and validates the body; the controller calls `RequestService`; `RequestRepository` stores the request and its initial status history in `request_db`.

## If a teacher asks you to track a new kind of data

First clarify whether the teacher wants to **retrieve an existing kind of record** or **add a new kind of record/field**.

- If the data already exists, use its owning service's `GET` endpoint, with filters and pagination where supported. Display it in the frontend if requested. Do not query another service's database directly.
- If it is a new field on an existing record, add a database migration and update the owning service's Zod schema, repository, business logic, controller/route, API documentation, and frontend client/UI as needed.
- If it is a genuinely separate business area, give it a clear owning service and database, add its Compose service and gateway route, and use REST for immediate lookups or RabbitMQ contracts for asynchronous events.
- Keep authorization and validation in place. Do not log passwords, tokens, contact details, or medical details. Use fake values in class demonstrations.

The existing API only accepts fields defined by its validation schema; arbitrary JSON fields will not automatically be stored. Eureka does not track application records—it tracks service instances. Pino logs show request metadata; use the API response or a follow-up `GET` to inspect the actual record.

## Common responses while demonstrating

| HTTP status | Meaning in this project |
|---:|---|
| `200` | Read or update completed. |
| `201` | A new record was created. |
| `400` | The request body or workflow state did not pass validation. |
| `401` | Missing, invalid, or expired token. |
| `403` | The token is valid, but the user's role or ownership does not allow this operation. |
| `404` | The requested record was not found or is not visible to this user. |
| `409` | A conflict, such as a duplicate action or stale version, occurred. |

## Useful links and commands

- Website: `http://localhost:5173/`
- API gateway health: `http://localhost:3010/health`
- Eureka dashboard: `http://localhost:8761/`
- API specifications: [`docs/api/`](docs/api/)
- Architecture notes: [`docs/architecture.md`](docs/architecture.md)

```bash
docker compose ps
docker compose logs -f --tail=100 gateway identity-service donor-service inventory-service request-service notification-service
docker compose down
```

The root [`README.md`](README.md) contains the complete API catalog, role workflows, compatibility rules, and local development instructions.

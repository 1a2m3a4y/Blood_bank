const crypto = require('crypto');
const { RED_CELL_COMPATIBILITY, eventContracts } = require('@bloodlink/shared');

const { createApp: createIdentityApp } = require('../../services/identity-service/src/app');
const { createApp: createDonorApp } = require('../../services/donor-service/src/app');
const { createApp: createInventoryApp } = require('../../services/inventory-service/src/app');
const { handleMatchEvent } = require('../../services/inventory-service/src/events/matchConsumer');
const { createApp: createRequestApp } = require('../../services/request-service/src/app');
const { HttpDonorClient, HttpInventoryClient } = require('../../services/request-service/src/services/clients');
const { createApp: createNotificationApp } = require('../../services/notification-service/src/app');
const { NotificationService } = require('../../services/notification-service/src/services/notificationService');
const { createGatewayApp } = require('../../gateway/src/index');

function createInMemoryRepos() {
  const users = new Map();
  const tokens = new Map();
  const facilities = new Map();
  const userRepo = {
    async createUser({ email, passwordHash, role }) {
      const id = crypto.randomUUID();
      const u = { id, email: email.toLowerCase(), password_hash: passwordHash, role, is_active: true, created_at: new Date().toISOString() };
      users.set(id, u);
      return { id: u.id, email: u.email, role: u.role, is_active: u.is_active, created_at: u.created_at };
    },
    async findByEmail(email) {
      for (const u of users.values()) if (u.email === email.toLowerCase()) return u;
      return null;
    },
    async findById(id) {
      const u = users.get(id);
      return u ? { id: u.id, email: u.email, role: u.role, is_active: u.is_active, created_at: u.created_at } : null;
    },
    async saveRefreshToken({ userId, tokenHash, expiresAt }) {
      const id = crypto.randomUUID();
      const t = { id, user_id: userId, token_hash: tokenHash, expires_at: expiresAt, revoked_at: null };
      tokens.set(id, t);
      return t;
    },
    async findActiveRefreshToken(userId, tokenHash) {
      for (const t of tokens.values()) {
        if (t.user_id === userId && t.token_hash === tokenHash && !t.revoked_at && t.expires_at > new Date()) return t;
      }
      return null;
    },
    async revokeRefreshToken(id) {
      const t = tokens.get(id);
      if (t) t.revoked_at = new Date();
    },
    async createFacility({ ownerUserId, name, type, city }) {
      const id = crypto.randomUUID();
      const f = { id, owner_user_id: ownerUserId, name, type, city, verified: false, created_at: new Date().toISOString() };
      facilities.set(id, f);
      return f;
    },
    async listFacilities({ limit, offset }) {
      const all = Array.from(facilities.values());
      return { items: all.slice(offset, offset + limit), total: all.length };
    },
    async verifyFacility(id, verified = true) {
      const f = facilities.get(id);
      if (!f) return null;
      f.verified = verified;
      return f;
    },
  };

  const donors = new Map();
  const donations = new Map();
  const donorRepo = {
    async createDonor(data) {
      const id = crypto.randomUUID();
      const d = { id, ...data, deleted_at: null, created_at: new Date().toISOString() };
      donors.set(id, d);
      return d;
    },
    async findById(id) {
      const d = donors.get(id);
      return d && !d.deleted_at ? d : null;
    },
    async findByUserId(userId) {
      for (const d of donors.values()) if (d.user_id === userId && !d.deleted_at) return d;
      return null;
    },
    async search({ bloodGroup, bloodGroups, city, availableOnly, limit, offset }) {
      const items = Array.from(donors.values()).filter((d) => {
        if (d.deleted_at) return false;
        if (bloodGroups && bloodGroups.length && !bloodGroups.includes(d.blood_group)) return false;
        if (bloodGroup && d.blood_group !== bloodGroup) return false;
        if (city && d.city.toLowerCase() !== city.toLowerCase()) return false;
        if (availableOnly && !d.is_available) return false;
        return true;
      });
      return { items: items.slice(offset, offset + limit), total: items.length };
    },
    async getWaitingDays() { return 90; },
    async updateDonor(id, fields) {
      const d = donors.get(id);
      if (!d) return null;
      Object.assign(d, fields);
      return d;
    },
  };

  const units = new Map();
  const invProcessed = new Set();
  const inventoryRepo = {
    async getExpiryDays() { return 35; },
    async createUnit(data) {
      const id = crypto.randomUUID();
      const u = { id, ...data, status: 'AVAILABLE', deleted_at: null, version: 1, created_at: new Date().toISOString() };
      units.set(id, u);
      return { ...u };
    },
    async findById(id) {
      const u = units.get(id);
      return u && !u.deleted_at ? { ...u } : null;
    },
    async listUnits({ bloodGroup, status, limit, offset }) {
      const items = Array.from(units.values()).filter((u) => {
        if (u.deleted_at) return false;
        if (bloodGroup && u.blood_group !== bloodGroup) return false;
        if (status && u.status !== status) return false;
        return true;
      });
      return { items: items.slice(offset, offset + limit), total: items.length };
    },
    async updateStatusWithVersion(id, { status, version }) {
      const u = units.get(id);
      if (!u || u.deleted_at) return { notFound: true };
      if (u.version !== version) return { conflict: true };
      u.status = status;
      u.version += 1;
      return { unit: { ...u } };
    },
    async allocateAvailableUnits({ bloodGroups, component, quantity, referenceDate }) {
      const matched = Array.from(units.values())
        .filter((u) => !u.deleted_at && u.status === 'AVAILABLE' && bloodGroups.includes(u.blood_group) && u.component === component && u.expires_on >= referenceDate)
        .sort((a, b) => a.expires_on.localeCompare(b.expires_on))
        .slice(0, quantity);
      for (const u of matched) {
        u.status = 'RESERVED';
        u.version += 1;
      }
      return matched.map((u) => ({ ...u }));
    },
    async isEventProcessed(id) { return invProcessed.has(id); },
    async markEventProcessed(id) { invProcessed.add(id); },
  };

  const requests = new Map();
  const matches = new Map();
  const requestRepo = {
    async getCompatibleDonorGroups(rg) { return RED_CELL_COMPATIBILITY[rg] || []; },
    async findByIdempotencyKey(key) {
      for (const r of requests.values()) if (r.idempotency_key === key) return { ...r };
      return null;
    },
    async createRequest(data) {
      const id = crypto.randomUUID();
      const r = { id, fulfilled_quantity: 0, ...data, created_at: new Date().toISOString() };
      requests.set(id, r);
      return { ...r };
    },
    async findRequestById(id) { return requests.has(id) ? { ...requests.get(id) } : null; },
    async updateRequest(id, fields) {
      const r = requests.get(id);
      if (!r) return null;
      Object.assign(r, fields);
      return { ...r };
    },
    async createMatch(data) {
      const id = crypto.randomUUID();
      const m = { id, ...data, created_at: new Date().toISOString() };
      matches.set(id, m);
      return { ...m };
    },
    async findMatchById(id) { return matches.has(id) ? { ...matches.get(id) } : null; },
    async listMatchesByRequest(reqId) { return Array.from(matches.values()).filter((m) => m.request_id === reqId); },
    async listMatchesByDonorUser(uid) { return Array.from(matches.values()).filter((m) => m.donor_user_id === uid); },
    async updateMatchStatus(id, status) {
      const m = matches.get(id);
      if (!m) return null;
      m.status = status;
      return { ...m };
    },
  };

  const notifications = new Map();
  const notifProcessed = new Set();
  const notificationRepo = {
    async createNotification(data) {
      const id = crypto.randomUUID();
      const n = { id, ...data, read_at: null, sent_at: new Date().toISOString(), created_at: new Date().toISOString() };
      notifications.set(id, n);
      return { ...n };
    },
    async listByRecipient(rid, { limit, offset }) {
      const items = Array.from(notifications.values()).filter((n) => n.recipient_id === rid);
      return { items: items.slice(offset, offset + limit), total: items.length };
    },
    async findById(id) { return notifications.get(id) || null; },
    async markAsRead(id) {
      const n = notifications.get(id);
      if (!n) return null;
      n.read_at = new Date().toISOString();
      return { ...n };
    },
    async isEventProcessed(id) { return notifProcessed.has(id); },
    async markEventProcessed(id) { notifProcessed.add(id); },
  };

  return { userRepo, donorRepo, inventoryRepo, requestRepo, notificationRepo };
}

describe('BloodLink End-to-End Flow', () => {
  const servers = [];
  let gatewayUrl;
  const publishedEvents = [];

  beforeAll(async () => {
    const repos = createInMemoryRepos();
    const notificationService = new NotificationService(repos.notificationRepo, {
      sendWithRetry: async () => ({ success: true }),
    });

    const eventBus = {
      async publish(eventType, payload) {
        const event = {
          event_id: crypto.randomUUID(),
          event_type: eventType,
          occurred_at: new Date().toISOString(),
          version: '1.0',
          payload,
        };
        const validation = eventContracts.validateEvent(eventType, event);
        if (!validation.valid) {
          throw new Error(`Contract violation for ${eventType}: ${validation.errors.join(', ')}`);
        }
        publishedEvents.push(event);
        await notificationService.handleEvent(event);
        if (eventType.startsWith('match.')) {
          await handleMatchEvent(event, repos.inventoryRepo);
        }
        return event;
      },
    };

    const listen = (app) =>
      new Promise((resolve) => {
        const srv = app.listen(0, '127.0.0.1', () => {
          servers.push(srv);
          resolve(`http://127.0.0.1:${srv.address().port}`);
        });
      });

    const identityUrl = await listen(createIdentityApp({ userRepo: repos.userRepo }));
    const donorUrl = await listen(createDonorApp({ donorRepo: repos.donorRepo, eventBus }));
    const inventoryUrl = await listen(createInventoryApp({ inventoryRepo: repos.inventoryRepo, eventBus }));
    const requestUrl = await listen(
      createRequestApp({
        requestRepo: repos.requestRepo,
        donorClient: new HttpDonorClient(donorUrl),
        inventoryClient: new HttpInventoryClient(inventoryUrl),
        eventBus,
      })
    );
    const notificationUrl = await listen(
      createNotificationApp({ notificationRepo: repos.notificationRepo })
    );

    gatewayUrl = await listen(
      createGatewayApp({
        targets: {
          identity: identityUrl,
          donor: donorUrl,
          inventory: inventoryUrl,
          request: requestUrl,
          notification: notificationUrl,
        },
      })
    );
  });

  afterAll(async () => {
    await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  });

  test('full flow: register -> add unit -> critical request -> match -> accept -> unit reserved & notified', async () => {
    const apiCall = async (path, { method = 'GET', token, body, headers = {} } = {}) => {
      const res = await fetch(`${gatewayUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const json = await res.json();
      return { status: res.status, body: json };
    };

    // 1. Register hospital, blood bank staff, and donor
    const hospReg = await apiCall('/api/auth/register', {
      method: 'POST',
      body: { email: 'hosp.e2e@local', password: 'Password123!', role: 'HOSPITAL' },
    });
    expect(hospReg.status).toBe(201);

    const bankReg = await apiCall('/api/auth/register', {
      method: 'POST',
      body: { email: 'bank.e2e@local', password: 'Password123!', role: 'BLOOD_BANK_STAFF' },
    });
    expect(bankReg.status).toBe(201);

    const donorReg = await apiCall('/api/auth/register', {
      method: 'POST',
      body: { email: 'donor.e2e@local', password: 'Password123!', role: 'DONOR' },
    });
    expect(donorReg.status).toBe(201);

    // 2. Register donor profile
    const donorProf = await apiCall('/api/donors', {
      method: 'POST',
      token: donorReg.body.accessToken,
      body: {
        full_name: 'E2E Donor',
        blood_group: 'O-',
        dob: '1994-06-01',
        phone: '9876543210',
        city: 'Bengaluru',
        consent_given: true,
      },
    });
    expect(donorProf.status).toBe(201);

    // 3. Add one O- blood unit
    const unitRes = await apiCall('/api/units', {
      method: 'POST',
      token: bankReg.body.accessToken,
      body: {
        blood_group: 'O-',
        component: 'WHOLE_BLOOD',
        collected_on: new Date().toISOString().slice(0, 10),
        bank_id: 'bank-e2e',
      },
    });
    expect(unitRes.status).toBe(201);
    const unitId = unitRes.body.unit.id;

    // 4. Hospital creates CRITICAL request for O-, quantity 2
    const reqRes = await apiCall('/api/requests', {
      method: 'POST',
      token: hospReg.body.accessToken,
      headers: { 'Idempotency-Key': 'e2e-critical-1' },
      body: {
        blood_group: 'O-',
        quantity: 2,
        urgency: 'CRITICAL',
        city: 'Bengaluru',
      },
    });
    expect(reqRes.status).toBe(201);
    const requestId = reqRes.body.request.id;

    // 5. Inspect matches
    const matchesRes = await apiCall(`/api/requests/${requestId}/matches`, {
      token: hospReg.body.accessToken,
    });
    expect(matchesRes.status).toBe(200);
    const donorMatch = matchesRes.body.matches.find((m) => m.match_type === 'DONOR');
    const unitMatch = matchesRes.body.matches.find((m) => m.match_type === 'UNIT');
    expect(donorMatch).toBeDefined();
    expect(unitMatch.unit_id).toBe(unitId);

    // 6. Donor accepts match
    const acceptRes = await apiCall(`/api/requests/matches/${donorMatch.id}/accept`, {
      method: 'POST',
      token: donorReg.body.accessToken,
    });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.match.status).toBe('ACCEPTED');

    // 7. Confirm unit status is RESERVED in Inventory & request is FULFILLED
    const unitAfter = await apiCall(`/api/units/${unitId}`, {
      token: bankReg.body.accessToken,
    });
    expect(unitAfter.status).toBe(200);
    expect(unitAfter.body.unit.status).toBe('RESERVED');

    const reqAfter = await apiCall(`/api/requests/${requestId}`, {
      token: hospReg.body.accessToken,
    });
    expect(reqAfter.body.request.status).toBe('FULFILLED');

    // 8. Confirm notifications were logged for donor and hospital
    const donorNotifs = await apiCall('/api/notifications', {
      token: donorReg.body.accessToken,
    });
    expect(donorNotifs.status).toBe(200);
    expect(donorNotifs.body.data.length).toBeGreaterThanOrEqual(2); // donor.registered + match.created

    const hospNotifs = await apiCall('/api/notifications', {
      token: hospReg.body.accessToken,
    });
    expect(hospNotifs.status).toBe(200);
    expect(hospNotifs.body.data.some((n) => n.subject.includes('Fulfilled'))).toBe(true);

    // All emitted events matched JSON schema contracts!
    expect(publishedEvents.length).toBeGreaterThanOrEqual(5);
  });
});

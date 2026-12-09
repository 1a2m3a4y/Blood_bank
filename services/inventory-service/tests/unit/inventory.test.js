const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { getJwtSecret } = require('@bloodlink/shared');
const { createApp } = require('../../src/app');
const { runExpiryJob } = require('../../src/jobs/expiry-job');
const { handleMatchEvent } = require('../../src/events/matchConsumer');

function makeToken(role = 'BLOOD_BANK_STAFF') {
  return jwt.sign({ sub: crypto.randomUUID(), email: 'staff@bank.local', role }, getJwtSecret());
}

class InMemoryInventoryRepo {
  constructor() {
    this.units = new Map();
    this.auditLogs = [];
    this.processedEvents = new Set();
    this.expiryConfig = { WHOLE_BLOOD: 35, RED_CELLS: 42 };
  }

  async getExpiryDays(component = 'WHOLE_BLOOD') {
    return this.expiryConfig[component] || 35;
  }

  async createUnit(data, actorId) {
    const id = crypto.randomUUID();
    const unit = {
      id,
      blood_group: data.blood_group,
      component: data.component,
      collected_on: data.collected_on,
      expires_on: data.expires_on,
      status: 'AVAILABLE',
      bank_id: data.bank_id,
      deleted_at: null,
      version: 1,
      created_at: new Date().toISOString(),
    };
    this.units.set(id, unit);
    this.auditLogs.push({ entity_id: id, action: 'CREATE', actor_id: actorId });
    return { ...unit };
  }

  async findById(id) {
    const u = this.units.get(id);
    return u && !u.deleted_at ? { ...u } : null;
  }

  async listUnits({ bloodGroup, bloodGroups, status, bankId, limit, offset }) {
    const filtered = Array.from(this.units.values())
      .filter((u) => {
        if (u.deleted_at) return false;
        if (bloodGroups && bloodGroups.length && !bloodGroups.includes(u.blood_group)) return false;
        if (bloodGroup && u.blood_group !== bloodGroup) return false;
        if (status && u.status !== status) return false;
        if (bankId && u.bank_id !== bankId) return false;
        return true;
      })
      .sort((a, b) => a.expires_on.localeCompare(b.expires_on));
    return { items: filtered.slice(offset, offset + limit), total: filtered.length };
  }

  async updateStatusWithVersion(id, { status, version }, actorId) {
    const u = this.units.get(id);
    if (!u || u.deleted_at) return { notFound: true };
    if (u.version !== version) return { conflict: true, currentVersion: u.version };
    const previousStatus = u.status;
    u.status = status;
    u.version += 1;
    this.auditLogs.push({ entity_id: id, action: 'STATUS_CHANGE', actor_id: actorId });
    return { unit: { ...u }, previousStatus };
  }

  async softDeleteUnit(id, actorId) {
    const u = this.units.get(id);
    if (!u || u.deleted_at) return null;
    u.deleted_at = new Date().toISOString();
    u.version += 1;
    this.auditLogs.push({ entity_id: id, action: 'SOFT_DELETE', actor_id: actorId });
    return { id: u.id, deleted_at: u.deleted_at };
  }

  async allocateAvailableUnits({ bloodGroups, component, quantity, referenceDate }) {
    const eligible = Array.from(this.units.values())
      .filter(
        (u) =>
          !u.deleted_at &&
          u.status === 'AVAILABLE' &&
          bloodGroups.includes(u.blood_group) &&
          u.component === (component || 'WHOLE_BLOOD') &&
          u.expires_on >= referenceDate
      )
      .sort((a, b) => a.expires_on.localeCompare(b.expires_on))
      .slice(0, quantity);

    const reserved = [];
    for (const u of eligible) {
      u.status = 'RESERVED';
      u.version += 1;
      reserved.push({ ...u });
    }
    return reserved;
  }

  async markExpiredUnits(referenceDate) {
    const expired = [];
    for (const u of this.units.values()) {
      if (!u.deleted_at && ['AVAILABLE', 'RESERVED'].includes(u.status) && u.expires_on < referenceDate) {
        u.status = 'EXPIRED';
        u.version += 1;
        expired.push({ ...u });
      }
    }
    return expired;
  }

  async findExpiringSoonUnits(referenceDate, warningDays) {
    const limitDate = new Date(Date.parse(referenceDate + 'T00:00:00Z') + warningDays * 86400000)
      .toISOString()
      .slice(0, 10);
    return Array.from(this.units.values()).filter(
      (u) =>
        !u.deleted_at &&
        u.status === 'AVAILABLE' &&
        u.expires_on >= referenceDate &&
        u.expires_on <= limitDate
    );
  }

  async isEventProcessed(eventId) {
    return this.processedEvents.has(eventId);
  }

  async markEventProcessed(eventId) {
    this.processedEvents.add(eventId);
  }
}

describe('Inventory Service API', () => {
  let app;
  let repo;
  let events;

  beforeEach(() => {
    repo = new InMemoryInventoryRepo();
    events = [];
    const mockBus = {
      publish: async (type, payload) => events.push({ type, payload }),
    };
    app = createApp({ inventoryRepo: repo, eventBus: mockBus });
  });

  test('adds blood unit with configurable expiry and publishes unit.added', async () => {
    const token = makeToken('BLOOD_BANK_STAFF');
    const res = await request(app)
      .post('/api/units')
      .set('Authorization', `Bearer ${token}`)
      .send({
        blood_group: 'O-',
        component: 'WHOLE_BLOOD',
        collected_on: '2026-12-01',
        bank_id: 'bank-blr-1',
      });

    expect(res.status).toBe(201);
    expect(res.body.unit.expires_on).toBe('2027-01-05');
    expect(res.body.unit.version).toBe(1);
    expect(events.some((e) => e.type === 'unit.added')).toBe(true);
  });

  test('returns 409 Conflict on stale unit version update', async () => {
    const token = makeToken('BLOOD_BANK_STAFF');
    const created = await request(app)
      .post('/api/units')
      .set('Authorization', `Bearer ${token}`)
      .send({
        blood_group: 'A+',
        collected_on: '2026-12-01',
        bank_id: 'bank-blr-1',
      });
    const unitId = created.body.unit.id;

    const firstUpdate = await request(app)
      .patch(`/api/units/${unitId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'RESERVED', version: 1 });
    expect(firstUpdate.status).toBe(200);
    expect(firstUpdate.body.unit.version).toBe(2);

    const staleUpdate = await request(app)
      .patch(`/api/units/${unitId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'USED', version: 1 });
    expect(staleUpdate.status).toBe(409);
    expect(staleUpdate.body.error.code).toBe('STALE_VERSION_CONFLICT');
  });

  test('allocates units FEFO and never allocates expired units or double-allocates', async () => {
    const staffToken = makeToken('BLOOD_BANK_STAFF');
    const hospToken = makeToken('HOSPITAL');

    // Expired unit
    await request(app)
      .post('/api/units')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        blood_group: 'O-',
        collected_on: '2026-10-01',
        expires_on: '2026-11-15',
        bank_id: 'bank-1',
      });

    // Sooner expiring valid unit
    const sooner = await request(app)
      .post('/api/units')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        blood_group: 'O-',
        collected_on: '2026-11-20',
        expires_on: '2027-01-01',
        bank_id: 'bank-1',
      });

    // Later expiring valid unit
    await request(app)
      .post('/api/units')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        blood_group: 'O-',
        collected_on: '2026-11-28',
        expires_on: '2027-01-10',
        bank_id: 'bank-1',
      });

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/units/allocate')
        .set('Authorization', `Bearer ${hospToken}`)
        .send({ bloodGroups: ['O-'], component: 'WHOLE_BLOOD', quantity: 1 }),
      request(app)
        .post('/api/units/allocate')
        .set('Authorization', `Bearer ${hospToken}`)
        .send({ bloodGroups: ['O-'], component: 'WHOLE_BLOOD', quantity: 1 }),
    ]);

    const allocatedIds = [
      ...r1.body.units.map((u) => u.id),
      ...r2.body.units.map((u) => u.id),
    ];
    expect(allocatedIds.length).toBe(2);
    expect(new Set(allocatedIds).size).toBe(2);
    expect(allocatedIds[0]).toBe(sooner.body.unit.id);
  });

  test('expiry job marks expired units and emits unit.expired & unit.expiring', async () => {
    await repo.createUnit(
      { blood_group: 'B+', component: 'WHOLE_BLOOD', collected_on: '2026-10-01', expires_on: '2026-11-30', bank_id: 'b1' },
      'seed'
    );
    await repo.createUnit(
      { blood_group: 'B+', component: 'WHOLE_BLOOD', collected_on: '2026-11-01', expires_on: '2026-12-05', bank_id: 'b1' },
      'seed'
    );

    const bus = { publish: async (type, payload) => events.push({ type, payload }) };
    const result = await runExpiryJob(repo, bus, null, '2026-12-01');

    expect(result.expiredUnits.length).toBe(1);
    expect(result.expiringSoon.length).toBe(1);
    expect(events.some((e) => e.type === 'unit.expired')).toBe(true);
    expect(events.some((e) => e.type === 'unit.expiring')).toBe(true);
  });

  test('match event consumer reserves and releases units idempotently', async () => {
    const unit = await repo.createUnit(
      { blood_group: 'O+', component: 'WHOLE_BLOOD', collected_on: '2026-12-01', expires_on: '2027-01-05', bank_id: 'b1' },
      'seed'
    );
    const acceptId = crypto.randomUUID();
    await handleMatchEvent(
      { event_id: acceptId, event_type: 'match.accepted', payload: { unit_id: unit.id } },
      repo
    );
    expect((await repo.findById(unit.id)).status).toBe('RESERVED');

    // Duplicate event is ignored
    await handleMatchEvent(
      { event_id: acceptId, event_type: 'match.accepted', payload: { unit_id: unit.id } },
      repo
    );
    expect((await repo.findById(unit.id)).version).toBe(2);

    // Declined releases unit back to AVAILABLE
    await handleMatchEvent(
      { event_id: crypto.randomUUID(), event_type: 'match.declined', payload: { unit_id: unit.id } },
      repo
    );
    expect((await repo.findById(unit.id)).status).toBe('AVAILABLE');
  });
});

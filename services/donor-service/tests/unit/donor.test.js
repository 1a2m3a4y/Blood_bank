const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { getJwtSecret } = require('@bloodlink/shared');
const { createApp } = require('../../src/app');

function makeToken(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role }, getJwtSecret());
}

class InMemoryDonorRepo {
  constructor() {
    this.donors = new Map();
    this.donations = new Map();
    this.waitingDays = { WHOLE_BLOOD: 90, RED_CELLS: 90 };
  }

  async createDonor(data) {
    const id = crypto.randomUUID();
    const donor = {
      id,
      ...data,
      deleted_at: null,
      created_at: new Date().toISOString(),
    };
    this.donors.set(id, donor);
    return donor;
  }

  async findById(id) {
    const d = this.donors.get(id);
    return d && !d.deleted_at ? d : null;
  }

  async findByUserId(userId) {
    for (const d of this.donors.values()) {
      if (d.user_id === userId && !d.deleted_at) return d;
    }
    return null;
  }

  async search({ bloodGroup, bloodGroups, city, availableOnly, limit, offset }) {
    const filtered = Array.from(this.donors.values()).filter((d) => {
      if (d.deleted_at) return false;
      if (bloodGroups && bloodGroups.length && !bloodGroups.includes(d.blood_group)) return false;
      if (bloodGroup && d.blood_group !== bloodGroup) return false;
      if (city && d.city.toLowerCase() !== city.toLowerCase()) return false;
      if (availableOnly && !d.is_available) return false;
      return true;
    });
    return { items: filtered.slice(offset, offset + limit), total: filtered.length };
  }

  async updateDonor(id, fields) {
    const d = await this.findById(id);
    if (!d) return null;
    Object.assign(d, fields);
    return d;
  }

  async softDeleteDonor(id) {
    const d = await this.findById(id);
    if (!d) return null;
    d.deleted_at = new Date().toISOString();
    d.is_available = false;
    return { id: d.id, deleted_at: d.deleted_at };
  }

  async getWaitingDays(component = 'WHOLE_BLOOD') {
    return this.waitingDays[component] || 90;
  }

  async createDonation({ donor_id, donated_on, component, location, notes }) {
    const id = crypto.randomUUID();
    const donation = {
      id,
      donor_id,
      donated_on,
      component: component || 'WHOLE_BLOOD',
      location: location || null,
      notes: notes || null,
      created_at: new Date().toISOString(),
    };
    this.donations.set(id, donation);
    const d = this.donors.get(donor_id);
    if (d && (!d.last_donation_date || donated_on > d.last_donation_date)) {
      d.last_donation_date = donated_on;
    }
    return donation;
  }

  async listDonations(donorId, { limit, offset }) {
    const items = Array.from(this.donations.values()).filter((x) => x.donor_id === donorId);
    return { items: items.slice(offset, offset + limit), total: items.length };
  }

  async findDonationById(id) {
    return this.donations.get(id) || null;
  }

  async updateDonation(id, fields) {
    const d = this.donations.get(id);
    if (!d) return null;
    Object.assign(d, fields);
    return d;
  }

  async deleteDonation(id) {
    const existed = this.donations.delete(id);
    return existed ? { id } : null;
  }
}

describe('Donor Service API', () => {
  let app;
  let publishedEvents;

  const donor1 = { id: crypto.randomUUID(), email: 'd1@example.com', role: 'DONOR' };
  const donor2 = { id: crypto.randomUUID(), email: 'd2@example.com', role: 'DONOR' };
  const hospital = { id: crypto.randomUUID(), email: 'hosp@example.com', role: 'HOSPITAL' };

  beforeEach(() => {
    publishedEvents = [];
    const mockBus = {
      publish: async (type, payload) => {
        publishedEvents.push({ type, payload });
      },
    };
    app = createApp({ donorRepo: new InMemoryDonorRepo(), eventBus: mockBus });
  });

  test('registers donor, publishes event, and checks eligibility', async () => {
    const token1 = makeToken(donor1);
    const res = await request(app)
      .post('/api/donors')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        full_name: 'Aarav Sharma',
        blood_group: 'O-',
        dob: '1995-05-14',
        phone: '9876543210',
        city: 'Bengaluru',
        consent_given: true,
      });

    expect(res.status).toBe(201);
    expect(res.body.donor.blood_group).toBe('O-');
    expect(publishedEvents.length).toBe(1);
    expect(publishedEvents[0].type).toBe('donor.registered');

    const elig = await request(app)
      .get(`/api/donors/${res.body.donor.id}/eligibility`)
      .set('Authorization', `Bearer ${token1}`);
    expect(elig.status).toBe(200);
    expect(elig.body.eligibility.eligible).toBe(true);
    expect(elig.body.eligibility.waitingDays).toBe(90);
  });

  test('validates blood group, phone, and consent', async () => {
    const token1 = makeToken(donor1);
    const bad = await request(app)
      .post('/api/donors')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        full_name: 'Bad',
        blood_group: 'INVALID',
        dob: '1995-05-14',
        phone: '12345',
        city: 'Pune',
        consent_given: false,
      });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('blocks donating twice within the 90-day waiting period', async () => {
    const token1 = makeToken(donor1);
    const reg = await request(app)
      .post('/api/donors')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        full_name: 'Riya Patel',
        blood_group: 'A+',
        dob: '1997-03-20',
        phone: '9123456789',
        city: 'Mumbai',
        consent_given: true,
      });

    const donorId = reg.body.donor.id;

    const first = await request(app)
      .post(`/api/donors/${donorId}/donations`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ donated_on: '2026-09-21', location: 'Mumbai Central Bank' });
    expect(first.status).toBe(201);

    // 30 days later -> within 90 day window -> Next eligible date is 2026-12-20
    const second = await request(app)
      .post(`/api/donors/${donorId}/donations`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ donated_on: '2026-10-21', location: 'Mumbai Central Bank' });

    expect(second.status).toBe(400);
    expect(second.body.error.code).toBe('DONOR_NOT_ELIGIBLE');
    expect(second.body.error.message).toBe('Next eligible date is 2026-12-20');
  });

  test('forbids reading or editing another donor record', async () => {
    const token1 = makeToken(donor1);
    const token2 = makeToken(donor2);

    const reg = await request(app)
      .post('/api/donors')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        full_name: 'Kiran Nair',
        blood_group: 'B+',
        dob: '1992-01-10',
        phone: '9988776655',
        city: 'Kochi',
        consent_given: true,
      });

    const readOther = await request(app)
      .get(`/api/donors/${reg.body.donor.id}`)
      .set('Authorization', `Bearer ${token2}`);
    expect(readOther.status).toBe(403);

    const patchOther = await request(app)
      .patch(`/api/donors/${reg.body.donor.id}`)
      .set('Authorization', `Bearer ${token2}`)
      .send({ city: 'Delhi' });
    expect(patchOther.status).toBe(403);

    // Hospitals never receive donor profiles before bank confirmation.
    const hospToken = makeToken(hospital);
    const search = await request(app)
      .get('/api/donors?bloodGroup=B%2B&city=Kochi')
      .set('Authorization', `Bearer ${hospToken}`);
    expect(search.status).toBe(403);
  });

  test('soft deletes donor cleanly', async () => {
    const token1 = makeToken(donor1);
    const reg = await request(app)
      .post('/api/donors')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        full_name: 'Soft Delete',
        blood_group: 'O+',
        dob: '1990-02-02',
        phone: '9000011111',
        city: 'Chennai',
        consent_given: true,
      });

    const del = await request(app)
      .delete(`/api/donors/${reg.body.donor.id}`)
      .set('Authorization', `Bearer ${token1}`);
    expect(del.status).toBe(200);

    const after = await request(app)
      .get(`/api/donors/${reg.body.donor.id}`)
      .set('Authorization', `Bearer ${token1}`);
    expect(after.status).toBe(404);
  });
});

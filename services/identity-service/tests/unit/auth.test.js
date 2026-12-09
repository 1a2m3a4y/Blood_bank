const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('@bloodlink/shared');
const { createApp } = require('../../src/app');

class InMemoryUserRepo {
  constructor() {
    this.users = new Map();
    this.tokens = new Map();
    this.facilities = new Map();
  }

  async createUser({ email, passwordHash, role }) {
    const id = crypto.randomUUID();
    const user = {
      id,
      email: email.toLowerCase(),
      password_hash: passwordHash,
      role,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    this.users.set(id, user);
    return { id: user.id, email: user.email, role: user.role, is_active: user.is_active, created_at: user.created_at };
  }

  async findByEmail(email) {
    for (const u of this.users.values()) {
      if (u.email === email.toLowerCase()) return u;
    }
    return null;
  }

  async findById(id) {
    const u = this.users.get(id);
    if (!u) return null;
    return { id: u.id, email: u.email, role: u.role, is_active: u.is_active, created_at: u.created_at };
  }

  async listUsers({ limit, offset }) {
    const all = Array.from(this.users.values()).map((u) => ({
      id: u.id, email: u.email, role: u.role, is_active: u.is_active, created_at: u.created_at,
    }));
    return { items: all.slice(offset, offset + limit), total: all.length };
  }

  async updateUser(id, fields) {
    const u = this.users.get(id);
    if (!u) return null;
    Object.assign(u, fields);
    return this.findById(id);
  }

  async saveRefreshToken({ userId, tokenHash, expiresAt }) {
    const id = crypto.randomUUID();
    const t = { id, user_id: userId, token_hash: tokenHash, expires_at: expiresAt, revoked_at: null };
    this.tokens.set(id, t);
    return t;
  }

  async findActiveRefreshToken(userId, tokenHash) {
    for (const t of this.tokens.values()) {
      if (t.user_id === userId && t.token_hash === tokenHash && !t.revoked_at && t.expires_at > new Date()) {
        return t;
      }
    }
    return null;
  }

  async revokeRefreshToken(id) {
    const t = this.tokens.get(id);
    if (t) t.revoked_at = new Date();
  }

  async createFacility({ ownerUserId, name, type, city }) {
    const id = crypto.randomUUID();
    const f = { id, owner_user_id: ownerUserId, name, type, city, verified: false, created_at: new Date().toISOString() };
    this.facilities.set(id, f);
    return f;
  }

  async listFacilities({ limit, offset }) {
    const all = Array.from(this.facilities.values());
    return { items: all.slice(offset, offset + limit), total: all.length };
  }

  async verifyFacility(id, verified = true) {
    const f = this.facilities.get(id);
    if (!f) return null;
    f.verified = verified;
    return f;
  }
}

function roleToken(role) { return jwt.sign({sub:crypto.randomUUID(),email:`${role.toLowerCase()}@test.local`,role},getJwtSecret()); }

describe('Identity Service API', () => {
  let app;

  beforeEach(() => {
    app = createApp({ userRepo: new InMemoryUserRepo() });
  });

  test('health check returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  test('registers a new donor and fetches /me', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .send({ email: 'donor@example.com', password: 'password123', role: 'DONOR' });

    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe('donor@example.com');
    expect(reg.body.user.password_hash).toBeUndefined();
    expect(reg.body.accessToken).toBeDefined();

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);

    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('donor@example.com');
  });

  test('rejects duplicate email registration with 409', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({ email: 'dup@example.com', password: 'password123' });

    const dup = await request(app)
      .post('/api/auth/register')
      .send({ email: 'dup@example.com', password: 'password123' });

    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  test('logs in with valid password and rejects wrong password', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({ email: 'user@example.com', password: 'secretPassword1' });

    const ok = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'secretPassword1' });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeDefined();

    const bad = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'wrong' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  test('rotates refresh token cleanly', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .send({ email: 'rot@example.com', password: 'secretPassword1' });

    const ref1 = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: reg.body.refreshToken });
    expect(ref1.status).toBe(200);
    expect(ref1.body.accessToken).toBeDefined();

    // Reusing old refresh token must fail
    const refReuse = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: reg.body.refreshToken });
    expect(refReuse.status).toBe(401);
  });

  test('allows ADMIN to verify facilities and forbids DONOR', async () => {
    const hospitalToken=roleToken('HOSPITAL');
    const adminToken=roleToken('ADMIN');
    const donorToken=roleToken('DONOR');

    const created = await request(app)
      .post('/api/auth/facilities')
      .set('Authorization', `Bearer ${hospitalToken}`)
      .send({ name: 'City Care Hospital', type: 'HOSPITAL', city: 'Bengaluru' });
    expect(created.status).toBe(201);
    expect(created.body.facility.verified).toBe(false);

    const forbidden = await request(app)
      .patch(`/api/auth/facilities/${created.body.facility.id}/verify`)
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ verified: true });
    expect(forbidden.status).toBe(403);

    const verified = await request(app)
      .patch(`/api/auth/facilities/${created.body.facility.id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verified: true });
    expect(verified.status).toBe(200);
    expect(verified.body.facility.verified).toBe(true);
  });
});

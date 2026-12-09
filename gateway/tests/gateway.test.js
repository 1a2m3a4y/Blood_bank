const http = require('http');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { getJwtSecret } = require('@bloodlink/shared');
const { createGatewayApp } = require('../src/index');

describe('API Gateway', () => {
  let mockServer;
  let mockPort;
  let receivedHeaders;
  let app;

  beforeAll(async () => {
    mockServer = http.createServer((req, res) => {
      receivedHeaders = req.headers;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ proxiedUrl: req.url }));
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    mockPort = mockServer.address().port;

    app = createGatewayApp({
      targets: {
        identity: `http://127.0.0.1:${mockPort}`,
        donor: `http://127.0.0.1:${mockPort}`,
        inventory: `http://127.0.0.1:${mockPort}`,
        request: `http://127.0.0.1:${mockPort}`,
        notification: `http://127.0.0.1:${mockPort}`,
      },
    });
  });

  afterAll(async () => {
    await new Promise((resolve) => mockServer.close(resolve));
  });

  test('health endpoint is public', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.service).toBe('gateway');
  });

  test('rejects unauthenticated requests to protected routes', async () => {
    const res = await request(app).get('/api/donors/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  test('allows public login route without JWT', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(200);
    expect(res.body.proxiedUrl).toBe('/api/auth/login');
  });

  test('verifies JWT and forwards x-user-* headers downstream', async () => {
    const userId = crypto.randomUUID();
    const token = jwt.sign({ sub: userId, email: 'd@local', role: 'DONOR' }, getJwtSecret());
    const res = await request(app)
      .get('/api/donors/me')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.proxiedUrl).toBe('/api/donors/me');
    expect(receivedHeaders['x-user-id']).toBe(userId);
    expect(receivedHeaders['x-user-role']).toBe('DONOR');
  });
});

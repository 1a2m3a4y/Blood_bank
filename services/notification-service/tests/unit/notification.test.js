const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { getJwtSecret } = require('@bloodlink/shared');
const { createApp } = require('../../src/app');
const { NotificationService } = require('../../src/services/notificationService');

function makeToken(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role }, getJwtSecret());
}

class InMemoryNotificationRepo {
  constructor() {
    this.items = new Map();
    this.processedEvents = new Set();
  }

  async createNotification(data) {
    const id = crypto.randomUUID();
    const n = {
      id,
      ...data,
      read_at: null,
      sent_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    this.items.set(id, n);
    return { ...n };
  }

  async listByRecipient(recipientId, { limit, offset }) {
    const filtered = Array.from(this.items.values()).filter((n) => n.recipient_id === recipientId);
    return { items: filtered.slice(offset, offset + limit), total: filtered.length };
  }

  async findById(id) {
    const n = this.items.get(id);
    return n ? { ...n } : null;
  }

  async markAsRead(id) {
    const n = this.items.get(id);
    if (!n) return null;
    n.read_at = new Date().toISOString();
    return { ...n };
  }

  async isEventProcessed(id) {
    return this.processedEvents.has(id);
  }

  async markEventProcessed(id) {
    this.processedEvents.add(id);
  }
}

describe('Notification Service', () => {
  const user1 = { id: crypto.randomUUID(), email: 'u1@local', role: 'DONOR' };
  const user2 = { id: crypto.randomUUID(), email: 'u2@local', role: 'DONOR' };

  test('processes events idempotently with retry and serves own notifications', async () => {
    const repo = new InMemoryNotificationRepo();
    let attempts = 0;
    const flakyEmail = {
      sendWithRetry: async () => {
        attempts += 1;
        return { success: true };
      },
    };
    const service = new NotificationService(repo, flakyEmail);
    const app = createApp({ notificationRepo: repo, emailProvider: flakyEmail });

    const eventId = crypto.randomUUID();
    const event = {
      event_id: eventId,
      event_type: 'match.created',
      occurred_at: new Date().toISOString(),
      version: '1.0',
      payload: {
        match_id: crypto.randomUUID(),
        request_id: crypto.randomUUID(),
        donor_id: crypto.randomUUID(),
        donor_user_id: user1.id,
        blood_group: 'O-',
        urgency: 'CRITICAL',
      },
    };

    const created = await service.handleEvent(event);
    expect(created.status).toBe('SENT');
    // Duplicate event ignored
    const duplicate = await service.handleEvent(event);
    expect(duplicate).toBeNull();
    expect(attempts).toBe(1);

    const token1 = makeToken(user1);
    const token2 = makeToken(user2);

    const list = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${token1}`);
    expect(list.status).toBe(200);
    expect(list.body.data.length).toBe(1);

    // Other user cannot mark as read
    const forbidden = await request(app)
      .patch(`/api/notifications/${created.id}/read`)
      .set('Authorization', `Bearer ${token2}`);
    expect(forbidden.status).toBe(403);

    const read = await request(app)
      .patch(`/api/notifications/${created.id}/read`)
      .set('Authorization', `Bearer ${token1}`);
    expect(read.status).toBe(200);
    expect(read.body.notification.read_at).toBeTruthy();
  });
});

const crypto = require('crypto');
const { eventContracts, parsePagination, paginatedResponse, ValidationError } = require('../index');

describe('shared event contracts', () => {
  const sampleBase = (eventType, payload) => ({
    event_id: crypto.randomUUID(),
    event_type: eventType,
    occurred_at: new Date().toISOString(),
    version: '1.0',
    payload,
  });

  test('validates all 10 event schemas', () => {
    const samples = {
      'donor.registered': {
        donor_id: crypto.randomUUID(),
        user_id: crypto.randomUUID(),
        full_name: 'Aarav Sharma',
        blood_group: 'O-',
        city: 'Bengaluru',
      },
      'donor.eligible': {
        donor_id: crypto.randomUUID(),
        user_id: crypto.randomUUID(),
        blood_group: 'A+',
        eligible_since: '2026-12-01',
      },
      'unit.added': {
        unit_id: crypto.randomUUID(),
        blood_group: 'B+',
        component: 'WHOLE_BLOOD',
        expires_on: '2027-01-05',
        bank_id: 'bank-001',
      },
      'unit.expiring': {
        unit_id: crypto.randomUUID(),
        blood_group: 'O+',
        expires_on: '2026-12-07',
        bank_id: 'bank-001',
        days_remaining: 6,
      },
      'unit.expired': {
        unit_id: crypto.randomUUID(),
        blood_group: 'AB-',
        expires_on: '2026-11-30',
        bank_id: 'bank-001',
      },
      'request.created': {
        request_id: crypto.randomUUID(),
        hospital_id: crypto.randomUUID(),
        blood_group: 'O-',
        component: 'RED_CELLS',
        quantity: 2,
        urgency: 'CRITICAL',
      },
      'match.created': {
        match_id: crypto.randomUUID(),
        request_id: crypto.randomUUID(),
        donor_id: crypto.randomUUID(),
        unit_id: crypto.randomUUID(),
        blood_group: 'O-',
        urgency: 'CRITICAL',
      },
      'match.accepted': {
        match_id: crypto.randomUUID(),
        request_id: crypto.randomUUID(),
        donor_id: crypto.randomUUID(),
        unit_id: crypto.randomUUID(),
      },
      'match.declined': {
        match_id: crypto.randomUUID(),
        request_id: crypto.randomUUID(),
        donor_id: crypto.randomUUID(),
        unit_id: crypto.randomUUID(),
      },
      'request.fulfilled': {
        request_id: crypto.randomUUID(),
        hospital_id: crypto.randomUUID(),
        blood_group: 'O-',
        quantity: 2,
      },
    };

    for (const [type, payload] of Object.entries(samples)) {
      const res = eventContracts.validateEvent(type, sampleBase(type, payload));
      expect(res.valid).toBe(true);
    }
  });

  test('rejects invalid blood_group in event payload', () => {
    const res = eventContracts.validateEvent(
      'donor.registered',
      sampleBase('donor.registered', {
        donor_id: crypto.randomUUID(),
        user_id: crypto.randomUUID(),
        full_name: 'Test',
        blood_group: 'XYZ',
        city: 'Pune',
      })
    );
    expect(res.valid).toBe(false);
  });
});

describe('shared pagination & errors', () => {
  test('caps pagination limit at 100', () => {
    const p = parsePagination({ page: '2', limit: '500' });
    expect(p).toEqual({ page: 2, limit: 100, offset: 100 });
    const resp = paginatedResponse(['a'], 1, p);
    expect(resp.pagination.totalPages).toBe(1);
  });

  test('formats ValidationError properly', () => {
    const err = new ValidationError('Invalid input', 'INVALID_INPUT');
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('INVALID_INPUT');
  });
});

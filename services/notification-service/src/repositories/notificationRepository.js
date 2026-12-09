class NotificationRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async createNotification({ recipient_id, channel, subject, body, status, event_id }) {
    const { rows } = await this.pool.query(
      `INSERT INTO notifications (recipient_id, channel, subject, body, status, event_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [recipient_id, channel || 'EMAIL', subject, body, status || 'SENT', event_id || null]
    );
    return rows[0];
  }

  async listByRecipient(recipientId, { limit, offset }) {
    const { rows } = await this.pool.query(
      `SELECT * FROM notifications
       WHERE recipient_id = $1
       ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [recipientId, limit, offset]
    );
    const countRes = await this.pool.query(
      'SELECT COUNT(*)::int AS total FROM notifications WHERE recipient_id = $1',
      [recipientId]
    );
    return { items: rows, total: countRes.rows[0].total };
  }

  async findById(id) {
    const { rows } = await this.pool.query('SELECT * FROM notifications WHERE id = $1', [id]);
    return rows[0] || null;
  }

  async markAsRead(id) {
    const { rows } = await this.pool.query(
      'UPDATE notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 RETURNING *',
      [id]
    );
    return rows[0] || null;
  }

  async purgeOlderThanDays(days = 90) {
    const { rowCount } = await this.pool.query(
      `DELETE FROM notifications WHERE created_at < NOW() - ($1 || ' days')::interval`,
      [days]
    );
    return rowCount;
  }

  async isEventProcessed(eventId) {
    const { rows } = await this.pool.query(
      'SELECT 1 FROM processed_events WHERE event_id = $1',
      [eventId]
    );
    return rows.length > 0;
  }

  async markEventProcessed(eventId) {
    await this.pool.query(
      'INSERT INTO processed_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [eventId]
    );
  }
}

module.exports = { NotificationRepository };

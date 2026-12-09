class InventoryRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async getExpiryDays(component = 'WHOLE_BLOOD') {
    const { rows } = await this.pool.query(
      'SELECT expiry_days FROM component_expiry_config WHERE component = $1',
      [component]
    );
    return rows[0] ? rows[0].expiry_days : null;
  }

  async createUnit(data, actorId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO blood_units (blood_group, component, collected_on, expires_on, status, bank_id, blood_bank_id, source_volunteer_id)
         VALUES ($1, $2, $3, $4, 'AVAILABLE', $5, $6, $7)
         ON CONFLICT (source_volunteer_id) WHERE source_volunteer_id IS NOT NULL DO NOTHING RETURNING *`,
        [data.blood_group, data.component, data.collected_on, data.expires_on, String(data.bank_id), data.bank_id, data.source_volunteer_id || null]
      );
      if (!rows[0] && data.source_volunteer_id) {
        const existing=await client.query('SELECT * FROM blood_units WHERE source_volunteer_id=$1',[data.source_volunteer_id]);
        await client.query('COMMIT'); return existing.rows[0];
      }
      const unit = rows[0];
      await client.query(
        `INSERT INTO audit_log (entity, entity_id, action, actor_id, details)
         VALUES ('blood_unit', $1, 'CREATE', $2, $3)`,
        [unit.id, actorId, JSON.stringify({ blood_group: unit.blood_group, expires_on: unit.expires_on })]
      );
      await client.query('COMMIT');
      return unit;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async findById(id) {
    const { rows } = await this.pool.query(
      'SELECT * FROM blood_units WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );
    return rows[0] || null;
  }

  async listUnits({ bloodGroup, bloodGroups, status, bankId, limit, offset }) {
    const conditions = ['deleted_at IS NULL'];
    const values = [];
    let idx = 1;

    if (bloodGroups && bloodGroups.length > 0) {
      conditions.push(`blood_group = ANY($${idx++})`);
      values.push(bloodGroups);
    } else if (bloodGroup) {
      conditions.push(`blood_group = $${idx++}`);
      values.push(bloodGroup);
    }

    if (status) {
      conditions.push(`status = $${idx++}`);
      values.push(status);
    }
    if (bankId) {
      conditions.push(`bank_id = $${idx++}`);
      values.push(bankId);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;
    const { rows } = await this.pool.query(
      `SELECT * FROM blood_units ${where} ORDER BY expires_on ASC, created_at DESC LIMIT $${idx++} OFFSET $${idx}`,
      [...values, limit, offset]
    );
    const countRes = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM blood_units ${where}`,
      values
    );
    return { items: rows, total: countRes.rows[0].total };
  }

  /**
   * Optimistic locking update: checks WHERE id = $1 AND version = $2.
   * Returns { conflict: true } if unit exists but version is stale.
   */
  async updateStatusWithVersion(id, { status, version }, actorId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        'SELECT * FROM blood_units WHERE id = $1 AND deleted_at IS NULL',
        [id]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        await client.query('ROLLBACK');
        return { notFound: true };
      }

      const { rows } = await client.query(
        `UPDATE blood_units
         SET status = $1, version = version + 1
         WHERE id = $2 AND version = $3 AND deleted_at IS NULL
         RETURNING *`,
        [status, id, version]
      );

      if (rows.length === 0) {
        await client.query('ROLLBACK');
        return { conflict: true, currentVersion: existing.version };
      }

      await client.query(
        `INSERT INTO audit_log (entity, entity_id, action, actor_id, details)
         VALUES ('blood_unit', $1, 'STATUS_CHANGE', $2, $3)`,
        [id, actorId, JSON.stringify({ from: existing.status, to: status, version: rows[0].version })]
      );

      await client.query('COMMIT');
      return { unit: rows[0], previousStatus: existing.status };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async softDeleteUnit(id, actorId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `UPDATE blood_units SET deleted_at = NOW(), version = version + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, deleted_at`,
        [id]
      );
      if (rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        `INSERT INTO audit_log (entity, entity_id, action, actor_id, details)
         VALUES ('blood_unit', $1, 'SOFT_DELETE', $2, '{}'::jsonb)`,
        [id, actorId]
      );
      await client.query('COMMIT');
      return rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * FEFO atomic allocation using FOR UPDATE SKIP LOCKED.
   */
  async allocateAvailableUnits({ bloodGroups, component, quantity, actorId, referenceDate }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: candidates } = await client.query(
        `SELECT id, blood_group, expires_on, bank_id, version
         FROM blood_units
         WHERE blood_group = ANY($1)
           AND component = $2
           AND status = 'AVAILABLE'
           AND expires_on >= $3::date
           AND deleted_at IS NULL
         ORDER BY expires_on ASC
         LIMIT $4
         FOR UPDATE SKIP LOCKED`,
        [bloodGroups, component || 'WHOLE_BLOOD', referenceDate, quantity]
      );

      if (candidates.length === 0) {
        await client.query('COMMIT');
        return [];
      }

      const ids = candidates.map((c) => c.id);
      const { rows: updated } = await client.query(
        `UPDATE blood_units
         SET status = 'RESERVED', version = version + 1
         WHERE id = ANY($1)
         RETURNING *`,
        [ids]
      );

      for (const unit of updated) {
        await client.query(
          `INSERT INTO audit_log (entity, entity_id, action, actor_id, details)
           VALUES ('blood_unit', $1, 'ALLOCATE_RESERVE', $2, $3)`,
          [unit.id, actorId || 'request-service', JSON.stringify({ status: 'RESERVED' })]
        );
      }

      await client.query('COMMIT');
      return updated;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async markExpiredUnits(referenceDate) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `UPDATE blood_units
         SET status = 'EXPIRED', version = version + 1
         WHERE status IN ('AVAILABLE', 'RESERVED')
           AND expires_on < $1::date
           AND deleted_at IS NULL
         RETURNING *`,
        [referenceDate]
      );

      for (const unit of rows) {
        await client.query(
          `INSERT INTO audit_log (entity, entity_id, action, actor_id, details)
           VALUES ('blood_unit', $1, 'AUTO_EXPIRE', 'expiry-job', $2)`,
          [unit.id, JSON.stringify({ expires_on: unit.expires_on })]
        );
      }

      await client.query('COMMIT');
      return rows;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async findExpiringSoonUnits(referenceDate, warningDays) {
    const { rows } = await this.pool.query(
      `SELECT * FROM blood_units
       WHERE status = 'AVAILABLE'
         AND deleted_at IS NULL
         AND expires_on >= $1::date
         AND expires_on <= ($1::date + ($2 || ' days')::interval)::date
       ORDER BY expires_on ASC`,
      [referenceDate, warningDays]
    );
    return rows;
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

module.exports = { InventoryRepository };

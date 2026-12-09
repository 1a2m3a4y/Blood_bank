class DonorRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async createDonor(data) {
    const { rows } = await this.pool.query(
      `INSERT INTO donors
        (user_id, full_name, blood_group, dob, phone, city, lat, lng, last_donation_date, is_available, consent_given_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        data.user_id,
        data.full_name,
        data.blood_group,
        data.dob,
        data.phone,
        data.city,
        data.lat ?? null,
        data.lng ?? null,
        data.last_donation_date ?? null,
        data.is_available ?? true,
        data.consent_given_at || new Date(),
      ]
    );
    return rows[0];
  }

  async findById(id) {
    const { rows } = await this.pool.query(
      'SELECT * FROM donors WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );
    return rows[0] || null;
  }

  async findByUserId(userId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM donors WHERE user_id = $1 AND deleted_at IS NULL',
      [userId]
    );
    return rows[0] || null;
  }

  async search({ bloodGroup, bloodGroups, city, availableOnly, limit, offset }) {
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

    if (city) {
      conditions.push(`LOWER(city) = LOWER($${idx++})`);
      values.push(city);
    }

    if (availableOnly) {
      conditions.push('is_available = TRUE');
    }

    const where = `WHERE ${conditions.join(' AND ')}`;
    const { rows } = await this.pool.query(
      `SELECT * FROM donors ${where} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx}`,
      [...values, limit, offset]
    );
    const countRes = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM donors ${where}`,
      values
    );
    return { items: rows, total: countRes.rows[0].total };
  }

  async updateDonor(id, fields) {
    const allowed = ['full_name', 'phone', 'city', 'lat', 'lng', 'is_available', 'last_donation_date'];
    const updates = [];
    const values = [];
    let idx = 1;

    for (const key of allowed) {
      if (fields[key] !== undefined) {
        updates.push(`${key} = $${idx++}`);
        values.push(fields[key]);
      }
    }

    if (updates.length === 0) return this.findById(id);

    values.push(id);
    const { rows } = await this.pool.query(
      `UPDATE donors SET ${updates.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL RETURNING *`,
      values
    );
    return rows[0] || null;
  }

  async softDeleteDonor(id) {
    const { rows } = await this.pool.query(
      `UPDATE donors SET deleted_at = NOW(), is_available = FALSE
       WHERE id = $1 AND deleted_at IS NULL RETURNING id, deleted_at`,
      [id]
    );
    return rows[0] || null;
  }

  async getWaitingDays(component = 'WHOLE_BLOOD') {
    const { rows } = await this.pool.query(
      'SELECT waiting_days FROM eligibility_config WHERE component = $1',
      [component]
    );
    return rows[0] ? rows[0].waiting_days : null;
  }

  async createDonation({ donor_id, donated_on, component, location, notes, volunteer_id = null }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO donations (donor_id, donated_on, component, location, notes, volunteer_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (volunteer_id) WHERE volunteer_id IS NOT NULL DO NOTHING RETURNING *`,
        [donor_id, donated_on, component || 'WHOLE_BLOOD', location || null, notes || null, volunteer_id]
      );
      if (!rows[0] && volunteer_id) {
        const existing=await client.query('SELECT * FROM donations WHERE volunteer_id=$1',[volunteer_id]);
        await client.query('COMMIT'); return existing.rows[0];
      }
      await client.query(
        `UPDATE donors
         SET last_donation_date = GREATEST(COALESCE(last_donation_date, $1::date), $1::date)
         WHERE id = $2`,
        [donated_on, donor_id]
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

  async findDonationByVolunteer(volunteerId) {
    const {rows}=await this.pool.query('SELECT * FROM donations WHERE volunteer_id=$1',[volunteerId]); return rows[0]||null;
  }

  async listDonations(donorId, { limit, offset }) {
    const { rows } = await this.pool.query(
      `SELECT * FROM donations WHERE donor_id = $1
       ORDER BY donated_on DESC, created_at DESC LIMIT $2 OFFSET $3`,
      [donorId, limit, offset]
    );
    const countRes = await this.pool.query(
      'SELECT COUNT(*)::int AS total FROM donations WHERE donor_id = $1',
      [donorId]
    );
    return { items: rows, total: countRes.rows[0].total };
  }

  async findDonationById(donationId) {
    const { rows } = await this.pool.query('SELECT * FROM donations WHERE id = $1', [donationId]);
    return rows[0] || null;
  }

  async updateDonation(donationId, fields) {
    const allowed = ['location', 'notes'];
    const updates = [];
    const values = [];
    let idx = 1;
    for (const key of allowed) {
      if (fields[key] !== undefined) {
        updates.push(`${key} = $${idx++}`);
        values.push(fields[key]);
      }
    }
    if (updates.length === 0) return this.findDonationById(donationId);
    values.push(donationId);
    const { rows } = await this.pool.query(
      `UPDATE donations SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
      values
    );
    return rows[0] || null;
  }

  async deleteDonation(donationId) {
    const { rows } = await this.pool.query(
      'DELETE FROM donations WHERE id = $1 RETURNING id',
      [donationId]
    );
    return rows[0] || null;
  }

  async findNewlyEligibleDonors(waitingDays, targetDateStr) {
    const { rows } = await this.pool.query(
      `SELECT * FROM donors
       WHERE deleted_at IS NULL
         AND is_available = TRUE
         AND last_donation_date = ($1::date - ($2 || ' days')::interval)::date`,
      [targetDateStr, waitingDays]
    );
    return rows;
  }
}

module.exports = { DonorRepository };

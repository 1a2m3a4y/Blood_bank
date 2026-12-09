const SAFE_USER_COLUMNS = `u.id, u.email, u.full_name, u.phone, u.role, u.is_active,
  u.must_change_password, u.created_at, u.deleted_at, o.name AS organisation_name,
  o.city, o.address, o.licence_number, o.phone AS organisation_phone`;

async function upsertOrganisationFacility(client, userId, kind, org) {
  await client.query(
    `INSERT INTO organisations (user_id, kind, name, licence_number, city, address, phone)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (user_id) DO UPDATE SET kind=EXCLUDED.kind, name=EXCLUDED.name,
       licence_number=EXCLUDED.licence_number, city=EXCLUDED.city,
       address=EXCLUDED.address, phone=EXCLUDED.phone`,
    [userId, kind, org.name, org.licence_number || null, org.city, org.address || null, org.phone || null]
  );
  const existing = await client.query('SELECT id FROM facilities WHERE owner_user_id=$1 ORDER BY created_at LIMIT 1', [userId]);
  if (existing.rows[0]) {
    await client.query(
      `UPDATE facilities SET name=$1, type=$2, city=$3, licence_number=$4,
         address=$5, phone=$6, verified=CASE WHEN type<>$2 THEN FALSE ELSE verified END
       WHERE owner_user_id=$7`,
      [org.name, kind, org.city, org.licence_number || null, org.address || null, org.phone || null, userId]
    );
  } else {
    await client.query(
      `INSERT INTO facilities (owner_user_id,name,type,city,licence_number,address,phone)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [userId, org.name, kind, org.city, org.licence_number || null, org.address || null, org.phone || null]
    );
  }
}

class UserRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async countActiveAdmins() { const {rows}=await this.pool.query("SELECT COUNT(*)::int AS total FROM users WHERE role='ADMIN' AND is_active=TRUE AND deleted_at IS NULL");return rows[0].total; }

  async createUser({ email, passwordHash, role, fullName = '', phone = null, mustChangePassword = false }) {
    const { rows } = await this.pool.query(
      `INSERT INTO users (email, password_hash, role, full_name, phone, must_change_password)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, full_name, phone, role, is_active, must_change_password, created_at`,
      [email.toLowerCase(), passwordHash, role, fullName, phone, mustChangePassword]
    );
    return rows[0];
  }

  async findByEmail(email) {
    const { rows } = await this.pool.query(
      `SELECT id, email, password_hash, full_name, phone, role, is_active,
              must_change_password, token_version, created_at
       FROM users WHERE LOWER(email) = LOWER($1) AND deleted_at IS NULL`,
      [email]
    );
    return rows[0] || null;
  }

  async findById(id) {
    const { rows } = await this.pool.query(
      `SELECT id, email, full_name, phone, role, is_active, must_change_password,
              token_version, created_at, deleted_at
       FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [id]
    );
    return rows[0] || null;
  }

  async validateSession({ id, tokenVersion }) {
    const { rows } = await this.pool.query(
      `SELECT id, email, role, is_active, must_change_password, token_version
       FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [id]
    );
    const user = rows[0];
    if (!user || !user.is_active || Number(user.token_version) !== Number(tokenVersion)) return null;
    return user;
  }

  async listUsers({ limit, offset, role, status, q }) {
    const conditions = ['u.deleted_at IS NULL'];
    const values = [];
    let index = 1;
    if (role) { conditions.push(`u.role = $${index++}`); values.push(role); }
    if (status === 'active') conditions.push('u.is_active = TRUE');
    if (status === 'disabled') conditions.push('u.is_active = FALSE');
    if (q) {
      conditions.push(`(u.email ILIKE $${index} OR u.full_name ILIKE $${index})`);
      values.push(`%${q}%`);
      index += 1;
    }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const { rows } = await this.pool.query(
      `SELECT ${SAFE_USER_COLUMNS}
       FROM users u LEFT JOIN organisations o ON o.user_id = u.id
       ${where} ORDER BY u.created_at DESC LIMIT $${index++} OFFSET $${index}`,
      [...values, limit, offset]
    );
    const count = await this.pool.query(`SELECT COUNT(*)::int AS total FROM users u ${where}`, values);
    return { items: rows, total: count.rows[0].total };
  }

  async createManagedUser({ email, passwordHash, fullName, phone, role, organisation, actorId }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, must_change_password)
         VALUES ($1, $2, $3, $4, $5, TRUE, TRUE)
         RETURNING id, email, full_name, phone, role, is_active, must_change_password, created_at`,
        [email.toLowerCase(), passwordHash, fullName, phone || null, role]
      );
      const user = rows[0];
      let org = null;
      if (organisation) {
        const kind = role === 'BLOOD_BANK_STAFF' ? 'BLOOD_BANK' : role;
        const created = await client.query(
          `INSERT INTO organisations (user_id, kind, name, licence_number, city, address, phone)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [user.id, kind, organisation.name, organisation.licence_number || null, organisation.city, organisation.address || null, organisation.phone || phone || null]
        );
        org = created.rows[0];
        await client.query(
          `INSERT INTO facilities (owner_user_id, name, type, city, licence_number, address, phone)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [user.id, org.name, kind, org.city, org.licence_number, org.address, org.phone]
        );
      }
      await this.writeAudit(client, actorId, 'USER_CREATED', 'user', user.id, null, { email: user.email, full_name: fullName, role, organisation: org });
      await client.query('COMMIT');
      return { user, organisation: org };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally { client.release(); }
  }

  async updateManagedUser(id, fields, actorId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const beforeResult = await client.query(`SELECT ${SAFE_USER_COLUMNS} FROM users u LEFT JOIN organisations o ON o.user_id = u.id WHERE u.id = $1 AND u.deleted_at IS NULL FOR UPDATE OF u`, [id]);
      const before = beforeResult.rows[0];
      if (!before) { await client.query('ROLLBACK'); return null; }
      await client.query(
        `UPDATE users SET full_name = COALESCE($1, full_name), phone = COALESCE($2, phone)
         WHERE id = $3`,
        [fields.full_name ?? null, fields.phone ?? null, id]
      );
      if (fields.organisation && ['HOSPITAL', 'BLOOD_BANK'].includes(before.role)) {
        const org = {
          name: fields.organisation.name || before.organisation_name || before.full_name,
          licence_number: fields.organisation.licence_number ?? before.licence_number,
          city: fields.organisation.city || before.city,
          address: fields.organisation.address ?? before.address,
          phone: fields.organisation.phone || before.organisation_phone || before.phone,
        };
        if (!org.name || !org.city) throw new Error('Organisation name and city are required');
        await upsertOrganisationFacility(client, id, before.role, org);
      } else if (fields.organisation) {
        throw new Error('Only hospital and blood bank accounts can have organisation details');
      }
      const afterResult = await client.query(`SELECT ${SAFE_USER_COLUMNS} FROM users u LEFT JOIN organisations o ON o.user_id = u.id WHERE u.id = $1`, [id]);
      const after = afterResult.rows[0];
      await this.writeAudit(client, actorId, 'USER_UPDATED', 'user', id, before, after);
      await client.query('COMMIT');
      return after;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally { client.release(); }
  }

  async changeUserRole(id, role, actorId, organisation) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(82041)');
      const { rows } = await client.query(
        `SELECT u.id, u.role, u.is_active, u.full_name, u.phone,
                o.name AS organisation_name, o.licence_number, o.city, o.address,
                o.phone AS organisation_phone
         FROM users u LEFT JOIN organisations o ON o.user_id=u.id
         WHERE u.id=$1 AND u.deleted_at IS NULL FOR UPDATE OF u`, [id]);
      const before = rows[0];
      if (!before) { await client.query('ROLLBACK'); return null; }
      if (before.role === 'ADMIN' && role !== 'ADMIN' && before.is_active) {
        const count = await client.query(`SELECT COUNT(*)::int AS total FROM users WHERE role = 'ADMIN' AND is_active = TRUE AND deleted_at IS NULL`);
        if (count.rows[0].total <= 1) { await client.query('ROLLBACK'); return { lastAdmin: true }; }
      }
      await client.query('UPDATE users SET role = $1, token_version = token_version + 1 WHERE id = $2', [role, id]);
      if (['HOSPITAL', 'BLOOD_BANK'].includes(role)) {
        const org = {
          name: organisation?.name || before.organisation_name,
          licence_number: organisation?.licence_number ?? before.licence_number,
          city: organisation?.city || before.city,
          address: organisation?.address ?? before.address,
          phone: organisation?.phone || before.organisation_phone || before.phone,
        };
        if (!org.name || !org.city) throw new Error('Organisation name and city are required for this role');
        await upsertOrganisationFacility(client, id, role, org);
      }
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      await this.writeAudit(client, actorId, 'USER_ROLE_CHANGED', 'user', id, before, { role });
      await client.query('COMMIT');
      return { id, role };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally { client.release(); }
  }

  async setUserStatus(id, isActive, actorId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(82041)');
      const { rows } = await client.query('SELECT id, role, is_active FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      const before = rows[0];
      if (!before) { await client.query('ROLLBACK'); return null; }
      if (!isActive && before.role === 'ADMIN' && before.is_active) {
        const count = await client.query(`SELECT COUNT(*)::int AS total FROM users WHERE role = 'ADMIN' AND is_active = TRUE AND deleted_at IS NULL`);
        if (count.rows[0].total <= 1) { await client.query('ROLLBACK'); return { lastAdmin: true }; }
      }
      const { rows: updated } = await client.query(
        `UPDATE users SET is_active = $1, token_version = token_version + 1
         WHERE id = $2 RETURNING id, email, role, is_active`, [isActive, id]
      );
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      await this.writeAudit(client, actorId, isActive ? 'USER_ENABLED' : 'USER_DISABLED', 'user', id, before, updated[0]);
      await client.query('COMMIT');
      return updated[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally { client.release(); }
  }

  async replacePassword(id, passwordHash, actorId, action = 'PASSWORD_RESET') {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT id, email FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!rows[0]) { await client.query('ROLLBACK'); return null; }
      await client.query(
        `UPDATE users SET password_hash = $1, must_change_password = TRUE, token_version = token_version + 1 WHERE id = $2`,
        [passwordHash, id]
      );
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      await this.writeAudit(client, actorId, action, 'user', id, null, { email: rows[0].email, must_change_password: true });
      await client.query('COMMIT');
      return { id, email: rows[0].email, must_change_password: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally { client.release(); }
  }

  async changePassword(id, currentPasswordHash, nextPasswordHash) {
    const { rows } = await this.pool.query(
      `UPDATE users SET password_hash = $2, must_change_password = FALSE, token_version = token_version + 1
       WHERE id = $1 AND password_hash = $3 AND is_active = TRUE AND deleted_at IS NULL
       RETURNING id, email, role, is_active, must_change_password, token_version, created_at`,
      [id, nextPasswordHash, currentPasswordHash]
    );
    return rows[0] || null;
  }

  async softDeleteUser(id, actorId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(82041)');
      const { rows } = await client.query('SELECT id, email, role, is_active FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      const before = rows[0];
      if (!before) { await client.query('ROLLBACK'); return null; }
      if (before.role === 'ADMIN' && before.is_active) {
        const count = await client.query(`SELECT COUNT(*)::int AS total FROM users WHERE role = 'ADMIN' AND is_active = TRUE AND deleted_at IS NULL`);
        if (count.rows[0].total <= 1) { await client.query('ROLLBACK'); return { lastAdmin: true }; }
      }
      const { rows: updated } = await client.query(
        `UPDATE users SET is_active = FALSE, deleted_at = NOW(), token_version = token_version + 1
         WHERE id = $1 RETURNING id, email, role, is_active, deleted_at`, [id]
      );
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      await this.writeAudit(client, actorId, 'USER_DELETED', 'user', id, before, updated[0]);
      await client.query('COMMIT');
      return updated[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally { client.release(); }
  }

  async listAuditLogs({ limit, offset, actor, action }) {
    const conditions = [];
    const values = [];
    let index = 1;
    if (actor) { conditions.push(`actor_id = $${index++}`); values.push(actor); }
    if (action) { conditions.push(`action = $${index++}`); values.push(action); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await this.pool.query(`SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT $${index++} OFFSET $${index}`, [...values, limit, offset]);
    const count = await this.pool.query(`SELECT COUNT(*)::int AS total FROM audit_logs ${where}`, values);
    return { items: rows, total: count.rows[0].total };
  }

  async writeAudit(client, actorId, action, targetType, targetId, before, after) {
    await client.query(
      `INSERT INTO audit_logs (actor_id, action, target_type, target_id, before_json, after_json)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
      [actorId, action, targetType, targetId, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null]
    );
  }

  async saveRefreshToken({ userId, tokenHash, expiresAt }) {
    const { rows } = await this.pool.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3) RETURNING id, user_id, expires_at`,
      [userId, tokenHash, expiresAt]
    );
    return rows[0];
  }

  async findActiveRefreshToken(userId, tokenHash) {
    const { rows } = await this.pool.query(
      `SELECT id, user_id, token_hash, expires_at, revoked_at FROM refresh_tokens
       WHERE user_id = $1 AND token_hash = $2 AND revoked_at IS NULL AND expires_at > NOW()`, [userId, tokenHash]
    );
    return rows[0] || null;
  }

  async revokeRefreshToken(id) { await this.pool.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1', [id]); }

  async createFacility({ ownerUserId, name, type, city, licence_number, address, phone }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO facilities (owner_user_id, name, type, city, licence_number, address, phone)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, owner_user_id, name, type, city, licence_number, address, phone, verified, created_at`,
        [ownerUserId || null, name, type, city, licence_number || null, address || null, phone || null]
      );
      if (ownerUserId) await client.query(
        `INSERT INTO organisations (user_id, kind, name, licence_number, city, address, phone)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (user_id) DO UPDATE SET
         name=EXCLUDED.name, licence_number=EXCLUDED.licence_number, city=EXCLUDED.city, address=EXCLUDED.address, phone=EXCLUDED.phone`,
        [ownerUserId, type, name, licence_number || null, city, address || null, phone || null]
      );
      await client.query('COMMIT');
      return rows[0];
    } catch (err) { await client.query('ROLLBACK'); throw err; }
    finally { client.release(); }
  }

  async listFacilities({ type, verified, city, limit, offset }) {
    const conditions = [];
    const values = [];
    let index = 1;
    if (type) { conditions.push(`type = $${index++}`); values.push(type); }
    if (typeof verified === 'boolean') { conditions.push(`verified = $${index++}`); values.push(verified); }
    if (city) { conditions.push(`LOWER(city) = LOWER($${index++})`); values.push(city); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await this.pool.query(
      `SELECT id, owner_user_id, name, type, city, licence_number, address, phone, verified, created_at
       FROM facilities ${where} ORDER BY created_at DESC LIMIT $${index++} OFFSET $${index}`,
      [...values, limit, offset]
    );
    const count = await this.pool.query(`SELECT COUNT(*)::int AS total FROM facilities ${where}`, values);
    return { items: rows, total: count.rows[0].total };
  }

  async verifyFacility(id, verified = true, actorId = null) {
    const client=await this.pool.connect();
    try { await client.query('BEGIN');
      const {rows}=await client.query('UPDATE facilities SET verified=$1 WHERE id=$2 RETURNING id,owner_user_id,name,type,city,licence_number,address,phone,verified,created_at',[verified,id]);
      if(rows[0]&&actorId) await this.writeAudit(client,actorId,verified?'FACILITY_VERIFIED':'FACILITY_UNVERIFIED','facility',id,null,rows[0]);
      await client.query('COMMIT');return rows[0]||null;
    } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
  }
}

module.exports = { UserRepository };

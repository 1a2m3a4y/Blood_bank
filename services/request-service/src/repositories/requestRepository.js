class RequestRepository {
  constructor(pool) {
    this.pool = pool;
  }

  canonicalComponent(component) {
    return component === 'RED_CELLS' ? 'PACKED_RED_CELLS' : (component || 'PACKED_RED_CELLS');
  }

  async getCompatibleDonorGroups(recipientGroup, component = 'PACKED_RED_CELLS') {
    const { rows } = await this.pool.query(
      'SELECT donor_group FROM component_blood_compatibility WHERE component = $1 AND recipient_group = $2 ORDER BY donor_group',
      [this.canonicalComponent(component), recipientGroup]
    );
    return rows.map((r) => r.donor_group);
  }

  async getCompatibleRecipientGroups(donorGroup, component = 'PACKED_RED_CELLS') {
    const { rows } = await this.pool.query(
      'SELECT recipient_group FROM component_blood_compatibility WHERE component = $1 AND donor_group = $2 ORDER BY recipient_group',
      [this.canonicalComponent(component), donorGroup]
    );
    return rows.map((r) => r.recipient_group);
  }

  async getCompatibleRequirements(donorGroup) {
    const { rows } = await this.pool.query(
      'SELECT component, recipient_group FROM component_blood_compatibility WHERE donor_group = $1 ORDER BY component, recipient_group',
      [donorGroup]
    );
    const groups = rows.reduce((result, row) => {
      (result[row.component] ||= []).push(row.recipient_group);
      return result;
    }, {});
    groups.RED_CELLS = [...(groups.PACKED_RED_CELLS || [])];
    return groups;
  }

  async hasOpenWork(userId) {
    const {rows}=await this.pool.query(`SELECT EXISTS(
      SELECT 1 FROM blood_requests WHERE (hospital_id=$1 OR blood_bank_id=$1) AND status IN ('SUBMITTED','PUBLISHED','PARTIALLY_FULFILLED')
      UNION ALL SELECT 1 FROM volunteers WHERE donor_user_id=$1 AND status IN ('VOLUNTEERED','CONFIRMED')
    ) AS open_work`,[userId]); return Boolean(rows[0]?.open_work);
  }

  async findByIdempotencyKey(key) {
    if (!key) return null;
    const { rows } = await this.pool.query(
      'SELECT * FROM blood_requests WHERE idempotency_key = $1',
      [key]
    );
    return rows[0] || null;
  }

  async createWorkflowRequest(data) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO blood_requests (hospital_id,blood_bank_id,bank_name,bank_phone,bank_address,bank_city,blood_group,component,quantity,units_requested,units_confirmed,urgency,needed_by,patient_ref,notes,city,status,idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,0,$10,$11,$12,$13,$14,'SUBMITTED',$15) RETURNING *`,
        [data.hospital_id,data.blood_bank_id,data.bank_name,data.bank_phone,data.bank_address,data.bank_city,data.blood_group,data.component,data.units_requested,data.urgency,data.needed_by,data.patient_ref,data.notes,data.city,data.idempotency_key]
      );
      const request = rows[0];
      await client.query('INSERT INTO request_status_history(request_id,from_status,to_status,actor_id,note) VALUES($1,NULL,$2,$3,$4)', [request.id,'SUBMITTED',data.hospital_id,'Request submitted to blood bank']);
      await client.query('COMMIT');
      return request;
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  }

  async getWorkflowRequest(id) {
    const { rows } = await this.pool.query('SELECT * FROM blood_requests WHERE id=$1',[id]);
    if (!rows[0]) return null;
    const history = await this.pool.query('SELECT * FROM request_status_history WHERE request_id=$1 ORDER BY created_at ASC',[id]);
    const volunteers = await this.pool.query("SELECT id,status,scheduled_at,location,donor_name,donor_phone,donor_city,decline_reason,created_at FROM volunteers WHERE request_id=$1 AND status IN ('CONFIRMED','DONATED') ORDER BY created_at",[id]);
    return { ...rows[0], history: history.rows, confirmed_volunteers: volunteers.rows };
  }

  async listWorkflowRequests({ status, hospitalId, bankId, publishedOnly, city, bloodGroups, compatibleRequirements, limit, offset }) {
    const where = []; const values = []; let n=1;
    if (status) { where.push(`status=$${n++}`); values.push(status); }
    if (hospitalId) { where.push(`hospital_id=$${n++}`); values.push(hospitalId); }
    if (bankId) { where.push(`blood_bank_id=$${n++}`); values.push(bankId); }
    if (publishedOnly) { where.push("status IN ('PUBLISHED','PARTIALLY_FULFILLED')"); }
    if (city) { where.push(`LOWER(COALESCE(NULLIF(BTRIM(bank_city), ''), NULLIF(BTRIM(city), ''))) = LOWER(BTRIM($${n}))`); values.push(city); n++; }
    if (bloodGroups) { where.push(`blood_group=ANY($${n++})`); values.push(bloodGroups); }
    if (compatibleRequirements) {
      const branches = Object.entries(compatibleRequirements).filter(([, groups]) => groups.length).map(([component, groups]) => {
        const componentIndex = n++; values.push(component);
        const groupsIndex = n++; values.push(groups);
        return `(component=$${componentIndex} AND blood_group=ANY($${groupsIndex}))`;
      });
      where.push(branches.length ? `(${branches.join(' OR ')})` : 'FALSE');
    }
    const clause=where.length?`WHERE ${where.join(' AND ')}`:'';
    const { rows }=await this.pool.query(`SELECT * FROM blood_requests ${clause} ORDER BY created_at DESC LIMIT $${n++} OFFSET $${n}`,[...values,limit,offset]);
    const count=await this.pool.query(`SELECT COUNT(*)::int total FROM blood_requests ${clause}`,values);
    return {items:rows,total:count.rows[0].total};
  }

  async bankTransition(id, bankId, actorId, toStatus, note) {
    const client=await this.pool.connect();
    try { await client.query('BEGIN');
      const locked=await client.query('SELECT * FROM blood_requests WHERE id=$1 AND blood_bank_id=$2 FOR UPDATE',[id,bankId]);
      const req=locked.rows[0]; if(!req){await client.query('ROLLBACK'); return {notFound:true};}
      if(req.status!=='SUBMITTED'){await client.query('ROLLBACK'); return {invalid:true,status:req.status};}
      await client.query('UPDATE blood_requests SET status=$1,rejection_reason=$2,version=version+1,updated_at=NOW() WHERE id=$3',[toStatus,toStatus==='REJECTED'?note:null,id]);
      await client.query('INSERT INTO request_status_history(request_id,from_status,to_status,actor_id,note) VALUES($1,$2,$3,$4,$5)',[id,req.status,toStatus,actorId,note||null]);
      await client.query('COMMIT'); return {request:{...req,status:toStatus,rejection_reason:toStatus==='REJECTED'?note:null}};
    } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
  }

  async volunteer({requestId,bankId,donorId,donorUserId,bloodGroup,name,phone,email,city}) {
    const client=await this.pool.connect();
    try { await client.query('BEGIN'); const q=await client.query('SELECT * FROM blood_requests WHERE id=$1 AND blood_bank_id=$2 FOR UPDATE',[requestId,bankId]);
      const req=q.rows[0]; if(!req){await client.query('ROLLBACK');return {notFound:true};}
      if(!['PUBLISHED','PARTIALLY_FULFILLED'].includes(req.status)||req.units_confirmed>=req.units_requested){await client.query('ROLLBACK');return {invalid:true};}
      const {rows}=await client.query(`INSERT INTO volunteers(request_id,donor_id,donor_user_id,blood_bank_id,blood_group,donor_name,donor_phone,donor_email,donor_city,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'VOLUNTEERED') RETURNING *`,[requestId,donorId,donorUserId,bankId,bloodGroup,name,phone,email,city]);
      await client.query('COMMIT');return {volunteer:rows[0]};
    } catch(e){await client.query('ROLLBACK');if(e.code==='23505') return {duplicate:true};throw e;} finally{client.release();}
  }

  async listVolunteers(requestId, bankId) {
    const {rows}=await this.pool.query('SELECT v.* FROM volunteers v JOIN blood_requests r ON r.id=v.request_id WHERE v.request_id=$1 AND r.blood_bank_id=$2 ORDER BY v.created_at',[requestId,bankId]); return rows;
  }

  async getVolunteerForBank(id,bankId) {
    const {rows}=await this.pool.query('SELECT v.*,r.blood_group AS request_blood_group,r.component,r.bank_name,r.hospital_id FROM volunteers v JOIN blood_requests r ON r.id=v.request_id WHERE v.id=$1 AND v.blood_bank_id=$2',[id,bankId]); return rows[0]||null;
  }

  async updateVolunteer(id, bankId, status, data={}) {
    const client=await this.pool.connect();
    try {await client.query('BEGIN'); const q=await client.query('SELECT v.*,r.status request_status,r.units_requested,r.units_confirmed FROM volunteers v JOIN blood_requests r ON r.id=v.request_id WHERE v.id=$1 AND v.blood_bank_id=$2 FOR UPDATE OF v,r',[id,bankId]);
      const v=q.rows[0]; if(!v){await client.query('ROLLBACK');return {notFound:true};}
      const allowed=status==='CONFIRMED'?v.status==='VOLUNTEERED'&&v.units_confirmed<v.units_requested:status==='DECLINED'?v.status==='VOLUNTEERED':status==='DONATED'?v.status==='CONFIRMED':false;
      if(!allowed){await client.query('ROLLBACK');return {invalid:true};}
      if(status==='DONATED'){
        const qty=Number(v.units_confirmed)+1; const reqStatus=qty>=Number(v.units_requested)?'FULFILLED':'PARTIALLY_FULFILLED';
        await client.query('UPDATE blood_requests SET units_confirmed=$1,fulfilled_quantity=$1,status=$2,version=version+1,updated_at=NOW() WHERE id=$3',[qty,reqStatus,v.request_id]);
        await client.query('INSERT INTO request_status_history(request_id,from_status,to_status,actor_id,note) VALUES($1,$2,$3,$4,$5)',[v.request_id,v.request_status,reqStatus,bankId,'Donation recorded']);
      }
      const {rows}=await client.query('UPDATE volunteers SET status=$1,scheduled_at=COALESCE($2,scheduled_at),location=COALESCE($3,location),decline_reason=COALESCE($4,decline_reason),updated_at=NOW() WHERE id=$5 RETURNING *',[status,data.scheduled_at||null,data.location||null,data.reason||null,id]);
      await client.query('COMMIT');return {volunteer:rows[0],requestStatus:status==='DONATED'?(Number(v.units_confirmed)+1>=Number(v.units_requested)?'FULFILLED':'PARTIALLY_FULFILLED'):v.request_status,requestId:v.request_id,confirmedUnits:status==='DONATED'?Number(v.units_confirmed)+1:Number(v.units_confirmed),requestedUnits:Number(v.units_requested)};
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }

  async listMyVolunteers(userId) { const {rows}=await this.pool.query(`SELECT v.*,r.blood_group request_blood_group,r.component,r.urgency,r.needed_by,r.bank_name,r.units_requested,r.units_confirmed,CASE WHEN v.status='CONFIRMED' THEN r.bank_phone ELSE NULL END bank_phone,CASE WHEN v.status='CONFIRMED' THEN r.bank_address ELSE NULL END bank_address FROM volunteers v JOIN blood_requests r ON r.id=v.request_id WHERE v.donor_user_id=$1 ORDER BY v.created_at DESC`,[userId]);return rows; }

  async withdrawVolunteer(id,userId) { const {rows}=await this.pool.query("UPDATE volunteers SET status='WITHDRAWN',updated_at=NOW() WHERE id=$1 AND donor_user_id=$2 AND status='VOLUNTEERED' RETURNING *",[id,userId]);return rows[0]||null; }

  async cancelWorkflowRequest(id,hospitalId,actorId) {
    const client=await this.pool.connect();
    try { await client.query('BEGIN'); const q=await client.query('SELECT * FROM blood_requests WHERE id=$1 AND hospital_id=$2 FOR UPDATE',[id,hospitalId]); const req=q.rows[0];
      if(!req){await client.query('ROLLBACK');return {notFound:true};}
      if(['FULFILLED','CANCELLED','REJECTED','EXPIRED'].includes(req.status)){await client.query('ROLLBACK');return {invalid:true,status:req.status};}
      await client.query("UPDATE blood_requests SET status='CANCELLED',version=version+1,updated_at=NOW() WHERE id=$1",[id]);
      await client.query("UPDATE volunteers SET status='WITHDRAWN',updated_at=NOW() WHERE request_id=$1 AND status='VOLUNTEERED'",[id]);
      await client.query("INSERT INTO request_status_history(request_id,from_status,to_status,actor_id,note) VALUES($1,$2,'CANCELLED',$3,'Cancelled by hospital')",[id,req.status,actorId]);
      await client.query('COMMIT');return {request:{...req,status:'CANCELLED'}};
    } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
  }

  async createRequest(data) {
    const { rows } = await this.pool.query(
      `INSERT INTO blood_requests
        (hospital_id, blood_group, component, quantity, urgency, needed_by, city, lat, lng, status, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        data.hospital_id,
        data.blood_group,
        data.component || 'WHOLE_BLOOD',
        data.quantity,
        data.urgency,
        data.needed_by || null,
        data.city || null,
        data.lat ?? null,
        data.lng ?? null,
        data.status || 'PENDING',
        data.idempotency_key || null,
      ]
    );
    return rows[0];
  }

  async findRequestById(id) {
    const { rows } = await this.pool.query('SELECT * FROM blood_requests WHERE id = $1', [id]);
    return rows[0] || null;
  }

  async listRequests({ status, hospitalId, limit, offset }) {
    const conditions = [];
    const values = [];
    let idx = 1;
    if (status) {
      conditions.push(`status = $${idx++}`);
      values.push(status);
    }
    if (hospitalId) {
      conditions.push(`hospital_id = $${idx++}`);
      values.push(hospitalId);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await this.pool.query(
      `SELECT * FROM blood_requests ${where} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx}`,
      [...values, limit, offset]
    );
    const countRes = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM blood_requests ${where}`,
      values
    );
    return { items: rows, total: countRes.rows[0].total };
  }

  async updateRequest(id, fields) {
    const allowed = ['urgency', 'quantity', 'status', 'fulfilled_quantity', 'needed_by'];
    const updates = [];
    const values = [];
    let idx = 1;
    for (const key of allowed) {
      if (fields[key] !== undefined) {
        updates.push(`${key} = $${idx++}`);
        values.push(fields[key]);
      }
    }
    if (updates.length === 0) return this.findRequestById(id);
    values.push(id);
    const { rows } = await this.pool.query(
      `UPDATE blood_requests SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
      values
    );
    return rows[0] || null;
  }

  async createMatch(data) {
    const { rows } = await this.pool.query(
      `INSERT INTO matches
        (request_id, donor_id, donor_user_id, unit_id, blood_group, match_type, score, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        data.request_id,
        data.donor_id || null,
        data.donor_user_id || null,
        data.unit_id || null,
        data.blood_group,
        data.match_type,
        data.score ?? 0,
        data.status || 'PENDING',
        data.expires_at,
      ]
    );
    return rows[0];
  }

  async findMatchById(matchId) {
    const { rows } = await this.pool.query('SELECT * FROM matches WHERE id = $1', [matchId]);
    return rows[0] || null;
  }

  async listMatchesByRequest(requestId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM matches WHERE request_id = $1 ORDER BY score DESC, created_at ASC',
      [requestId]
    );
    return rows;
  }

  async listMatchesByDonorUser(donorUserId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM matches WHERE donor_user_id = $1 ORDER BY created_at DESC',
      [donorUserId]
    );
    return rows;
  }

  async updateMatchStatus(matchId, status) {
    const { rows } = await this.pool.query(
      'UPDATE matches SET status = $1 WHERE id = $2 RETURNING *',
      [status, matchId]
    );
    return rows[0] || null;
  }

  async expireUnitMatches(unitId) {
    const { rows } = await this.pool.query(
      `UPDATE matches SET status = 'EXPIRED'
       WHERE unit_id = $1 AND status = 'PENDING'
       RETURNING *`,
      [unitId]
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

module.exports = { RequestRepository };

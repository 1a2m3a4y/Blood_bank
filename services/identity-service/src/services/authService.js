const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const {
  ConflictError,
  UnauthorizedError,
  NotFoundError,
  ForbiddenError,
  ROLES,
} = require('@bloodlink/shared');
const config = require('../config');

class AuthService {
  constructor(userRepo, options = {}) {
    this.userRepo = userRepo;
    this.jwtSecret = options.jwtSecret || config.jwtSecret;
    this.jwtRefreshSecret = options.jwtRefreshSecret || config.jwtRefreshSecret;
    this.jwtExpiresIn = options.jwtExpiresIn || config.jwtExpiresIn;
    this.jwtRefreshExpiresIn = options.jwtRefreshExpiresIn || config.jwtRefreshExpiresIn;
    this.bcryptRounds = options.bcryptRounds || config.bcryptRounds;
    this.commitmentChecker = options.commitmentChecker || null;
    this.eventBus = options.eventBus || null;
  }

  hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }

  issueTokens(user) {
    const accessToken = jwt.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
      token_version: user.token_version || 0,
      must_change_password: Boolean(user.must_change_password),
    }, this.jwtSecret, { expiresIn: this.jwtExpiresIn });
    const refreshToken = jwt.sign(
      { sub: user.id, jti: crypto.randomUUID(), type: 'refresh' },
      this.jwtRefreshSecret,
      { expiresIn: this.jwtRefreshExpiresIn }
    );
    return { accessToken, refreshToken };
  }

  async saveRefresh(user, tokens) {
    await this.userRepo.saveRefreshToken({
      userId: user.id,
      tokenHash: this.hashToken(tokens.refreshToken),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
  }

  async register({ email, password, full_name = '', phone = null }) {
    const existing = await this.userRepo.findByEmail(email);
    if (existing) throw new ConflictError('Email is already registered', 'EMAIL_ALREADY_EXISTS');
    const passwordHash = await bcrypt.hash(password, this.bcryptRounds);
    const user = await this.userRepo.createUser({ email, passwordHash, role: ROLES.DONOR, fullName: full_name, phone });
    const tokens = this.issueTokens(user);
    await this.saveRefresh(user, tokens);
    return { user, ...tokens };
  }

  async bootstrapAdmin({email,full_name,phone}) {
    if(await this.userRepo.countActiveAdmins()) throw new ConflictError('An active administrator already exists','ADMIN_ALREADY_BOOTSTRAPPED');
    const temporary_password=crypto.randomBytes(12).toString('base64url');
    const passwordHash=await bcrypt.hash(temporary_password,this.bcryptRounds);
    const user=await this.userRepo.createUser({email,passwordHash,role:ROLES.ADMIN,fullName:full_name,phone,mustChangePassword:true});
    return {user,temporary_password};
  }

  async login({ email, password }) {
    const user = await this.userRepo.findByEmail(email);
    if (!user) throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    if (!user.is_active) throw new ForbiddenError('Account is deactivated', 'ACCOUNT_DEACTIVATED');
    if (!(await bcrypt.compare(password, user.password_hash))) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }
    const safeUser = {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      phone: user.phone,
      role: user.role,
      is_active: user.is_active,
      must_change_password: user.must_change_password,
      token_version: user.token_version,
      created_at: user.created_at,
    };
    const tokens = this.issueTokens(safeUser);
    await this.saveRefresh(safeUser, tokens);
    return { user: safeUser, ...tokens };
  }

  async refresh({ refreshToken }) {
    let payload;
    try { payload = jwt.verify(refreshToken, this.jwtRefreshSecret); }
    catch (_err) { throw new UnauthorizedError('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN'); }
    const stored = await this.userRepo.findActiveRefreshToken(payload.sub, this.hashToken(refreshToken));
    if (!stored) throw new UnauthorizedError('Refresh token revoked or not found', 'INVALID_REFRESH_TOKEN');
    const user = await this.userRepo.findById(payload.sub);
    if (!user || !user.is_active) throw new UnauthorizedError('User not active', 'INVALID_REFRESH_TOKEN');
    await this.userRepo.revokeRefreshToken(stored.id);
    const tokens = this.issueTokens(user);
    await this.saveRefresh(user, tokens);
    return { user, ...tokens };
  }

  async getMe(userId) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    return user;
  }

  async validateSession({ id, tokenVersion }) { return this.userRepo.validateSession({ id, tokenVersion }); }

  async listUsers(filters) { return this.userRepo.listUsers(filters); }

  async createManagedUser(actor, data) {
    const temporaryPassword = crypto.randomBytes(12).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, this.bcryptRounds);
    const created = await this.userRepo.createManagedUser({
      email: data.email,
      passwordHash,
      fullName: data.full_name,
      phone: data.phone,
      role: data.role,
      organisation: data.organisation,
      actorId: actor.id,
    });
    if(data.role===ROLES.DONOR) {
      const donorUrl=process.env.DONOR_SERVICE_URL||'http://localhost:3002';
      try {
        const response=await fetch(`${donorUrl}/api/donors/internal/profiles`,{method:'POST',headers:{'content-type':'application/json','x-internal-token':process.env.SERVICE_INTERNAL_TOKEN||''},body:JSON.stringify({user_id:created.user.id,full_name:data.full_name,phone:data.phone,...data.donor})});
        if(!response.ok) throw new Error(`Donor profile service returned ${response.status}`);
      } catch(err) {
        await this.userRepo.setUserStatus(created.user.id,false,actor.id);
        throw new Error('Donor profile could not be created; the new account was disabled. Please retry.');
      }
    }
    return { ...created, temporary_password: temporaryPassword };
  }

  async updateUser(actor, id, fields) {
    const updated = await this.userRepo.updateManagedUser(id, fields, actor.id);
    if (!updated) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    return updated;
  }

  async changeUserRole(actor, id, role, organisation) {
    if (actor.id === id && role !== ROLES.ADMIN) throw new ForbiddenError('You cannot demote your own account', 'SELF_ROLE_CHANGE');
    const user = await this.userRepo.findById(id);
    if (!user) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    if (user.role !== role && this.commitmentChecker && await this.commitmentChecker(id)) {
      throw new ConflictError('This user has open requests or volunteer commitments', 'USER_HAS_OPEN_COMMITMENTS');
    }
    const updated = await this.userRepo.changeUserRole(id, role, actor.id, organisation);
    if (updated?.lastAdmin) throw new ConflictError('At least one active Admin must remain', 'LAST_ACTIVE_ADMIN');
    if (!updated) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    if(this.eventBus) this.eventBus.publish('user.role_changed',{user_id:id,email:user.email,role});
    return updated;
  }

  async setUserStatus(actor, id, isActive) {
    if (actor.id === id && !isActive) throw new ForbiddenError('You cannot disable your own account', 'SELF_DISABLE');
    const updated = await this.userRepo.setUserStatus(id, isActive, actor.id);
    if (updated?.lastAdmin) throw new ConflictError('At least one active Admin must remain', 'LAST_ACTIVE_ADMIN');
    if (!updated) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    if(this.eventBus&&!isActive) this.eventBus.publish('user.disabled',{user_id:id,email:updated.email});
    return updated;
  }

  async resetPassword(actor, id) {
    const temporaryPassword = crypto.randomBytes(12).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, this.bcryptRounds);
    const user = await this.userRepo.replacePassword(id, passwordHash, actor.id);
    if (!user) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    return { user, temporary_password: temporaryPassword };
  }

  async deleteUser(actor, id) {
    if (actor.id === id) throw new ForbiddenError('You cannot delete your own account', 'SELF_DELETE');
    const user = await this.userRepo.softDeleteUser(id, actor.id);
    if (user?.lastAdmin) throw new ConflictError('At least one active Admin must remain', 'LAST_ACTIVE_ADMIN');
    if (!user) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    if(this.eventBus) this.eventBus.publish('user.disabled',{user_id:id,email:user.email});
    return user;
  }

  async listAuditLogs(filters) { return this.userRepo.listAuditLogs(filters); }

  async changePassword(actor, { current_password, new_password }) {
    const user = await this.userRepo.findByEmail(actor.email);
    if (!user || !(await bcrypt.compare(current_password, user.password_hash))) {
      throw new UnauthorizedError('Current password is incorrect', 'INVALID_CREDENTIALS');
    }
    const passwordHash = await bcrypt.hash(new_password, this.bcryptRounds);
    const updated = await this.userRepo.changePassword(actor.id, user.password_hash, passwordHash);
    if (!updated) throw new ConflictError('Password could not be changed; sign in again and retry', 'PASSWORD_CHANGE_CONFLICT');
    const tokens = this.issueTokens(updated);
    await this.saveRefresh(updated, tokens);
    return { user: updated, ...tokens };
  }

  async createFacility(data) { return this.userRepo.createFacility(data); }
  async listFacilities(filters) { return this.userRepo.listFacilities(filters); }

  async verifyFacility(actor, id, verified) {
    const updated = await this.userRepo.verifyFacility(id, verified, actor.id);
    if (!updated) throw new NotFoundError('Facility not found', 'FACILITY_NOT_FOUND');
    return updated;
  }
}

module.exports = { AuthService };

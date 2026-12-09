const { parsePagination, paginatedResponse } = require('@bloodlink/shared');

function createAuthController(authService) {
  return {
    async register(req, res, next) {
      try {
        const result = await authService.register(req.validatedBody);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
    async bootstrapAdmin(req,res,next) {
      try {
        if(!process.env.BOOTSTRAP_ADMIN_KEY||req.headers['x-bootstrap-key']!==process.env.BOOTSTRAP_ADMIN_KEY) return res.status(403).json({error:{code:'FORBIDDEN',message:'Bootstrap access denied'}});
        res.status(201).json(await authService.bootstrapAdmin(req.body));
      } catch(err){next(err);}
    },

    async login(req, res, next) {
      try {
        const result = await authService.login(req.validatedBody);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async refresh(req, res, next) {
      try {
        const result = await authService.refresh(req.validatedBody);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async me(req, res, next) {
      try {
        const user = await authService.getMe(req.user.id);
        res.status(200).json({ user });
      } catch (err) {
        next(err);
      }
    },

    async listUsers(req, res, next) {
      try {
        const pagination = parsePagination(req.query);
        const { items, total } = await authService.listUsers({ ...pagination, role: req.query.role, status: req.query.status, q: req.query.q });
        res.status(200).json(paginatedResponse(items, total, pagination));
      } catch (err) {
        next(err);
      }
    },

    async createManagedUser(req, res, next) {
      try { res.status(201).json(await authService.createManagedUser(req.user, req.validatedBody)); }
      catch (err) { next(err); }
    },

    async updateUser(req, res, next) {
      try {
        const user = await authService.updateUser(req.user, req.params.id, req.validatedBody);
        res.status(200).json({ user });
      } catch (err) {
        next(err);
      }
    },

    async changeRole(req, res, next) {
      try { res.status(200).json({ user: await authService.changeUserRole(req.user, req.params.id, req.validatedBody.role, req.validatedBody.organisation) }); }
      catch (err) { next(err); }
    },
    async changeStatus(req, res, next) {
      try { res.status(200).json({ user: await authService.setUserStatus(req.user, req.params.id, req.validatedBody.is_active) }); }
      catch (err) { next(err); }
    },
    async resetPassword(req, res, next) {
      try { res.status(200).json(await authService.resetPassword(req.user, req.params.id)); }
      catch (err) { next(err); }
    },
    async deleteUser(req, res, next) {
      try { res.status(200).json({ user: await authService.deleteUser(req.user, req.params.id) }); }
      catch (err) { next(err); }
    },
    async auditLogs(req, res, next) {
      try {
        const pagination = parsePagination(req.query);
        const { items, total } = await authService.listAuditLogs({ ...pagination, actor: req.query.actor, action: req.query.action });
        res.status(200).json(paginatedResponse(items, total, pagination));
      } catch (err) { next(err); }
    },
    async changePassword(req, res, next) {
      try { res.status(200).json(await authService.changePassword(req.user, req.validatedBody)); }
      catch (err) { next(err); }
    },
    async validateSession(req, res, next) {
      try {
        const user = await authService.validateSession({ id: req.body.id, tokenVersion: req.body.token_version });
        if (!user) return res.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Session revoked or account disabled' } });
        return res.status(200).json({ user });
      } catch (err) { next(err); }
    },

    async createFacility(req, res, next) {
      try {
        const facility = await authService.createFacility({
          ownerUserId: req.user.id,
          ...req.validatedBody,
        });
        res.status(201).json({ facility });
      } catch (err) {
        next(err);
      }
    },

    async listFacilities(req, res, next) {
      try {
        const pagination = parsePagination(req.query);
        const verified =
          req.query.verified === 'true'
            ? true
            : req.query.verified === 'false'
            ? false
            : undefined;
        const { items, total } = await authService.listFacilities({
          type: req.query.type,
          verified,
          city: req.query.city,
          ...pagination,
        });
        res.status(200).json(paginatedResponse(items, total, pagination));
      } catch (err) {
        next(err);
      }
    },

    async verifyFacility(req, res, next) {
      try {
        const verified = req.body && typeof req.body.verified === 'boolean' ? req.body.verified : true;
        const facility = await authService.verifyFacility(req.user, req.params.id, verified);
        res.status(200).json({ facility });
      } catch (err) {
        next(err);
      }
    },
  };
}

module.exports = { createAuthController };

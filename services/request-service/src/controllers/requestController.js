const { parsePagination, paginatedResponse } = require('@bloodlink/shared');

function createRequestController(requestService) {
  return {
    async create(req, res, next) {
      try {
        const idempotencyKey = req.headers['idempotency-key']
          ? String(req.headers['idempotency-key'])
          : undefined;
        const result = await requestService.createRequest(
          req.user,
          req.validatedBody,
          idempotencyKey
        );
        const status = result.idempotentHit ? 200 : 201;
        res.status(status).json({
          request: result.request,
          matches: result.matches,
          idempotentHit: result.idempotentHit,
        });
      } catch (err) {
        next(err);
      }
    },

    async list(req, res, next) {
      try {
        const pagination = parsePagination(req.query);
        const { items, total } = await requestService.listRequests(req.user, {
          status: req.query.status,
          ...pagination,
        });
        res.status(200).json(paginatedResponse(items, total, pagination));
      } catch (err) {
        next(err);
      }
    },

    async getById(req, res, next) {
      try {
        const request = await requestService.workflowRequest(req.user, req.params.id);
        res.status(200).json({ request });
      } catch (err) {
        next(err);
      }
    },

    async update(req, res, next) {
      try {
        const request = await requestService.updateRequest(
          req.user,
          req.params.id,
          req.validatedBody
        );
        res.status(200).json({ request });
      } catch (err) {
        next(err);
      }
    },

    async cancel(req, res, next) {
      try {
        const request = await requestService.cancelWorkflowRequest(req.user, req.params.id);
        res.status(200).json({ request });
      } catch (err) {
        next(err);
      }
    },

    async listMatches(req, res, next) {
      try {
        const matches = await requestService.listMatches(req.params.id);
        res.status(200).json({ matches });
      } catch (err) {
        next(err);
      }
    },

    async myMatches(req, res, next) {
      try {
        const matches = await requestService.listMyMatches(req.user);
        res.status(200).json({ matches });
      } catch (err) {
        next(err);
      }
    },

    async acceptMatch(req, res, next) {
      try {
        const match = await requestService.acceptMatch(req.user, req.params.id);
        res.status(200).json({ match });
      } catch (err) {
        next(err);
      }
    },

    async declineMatch(req, res, next) {
      try {
        const match = await requestService.declineMatch(req.user, req.params.id);
        res.status(200).json({ match });
      } catch (err) {
        next(err);
      }
    },
    async incoming(req,res,next) { try { const p=parsePagination(req.query); const {items,total}=await requestService.bankList(req.user,{...p,status:'SUBMITTED'}); res.json(paginatedResponse(items,total,p)); } catch(e){next(e);} },
    async bankRequests(req,res,next) { try { const p=parsePagination(req.query); const {items,total}=await requestService.bankList(req.user,p); res.json(paginatedResponse(items,total,p)); } catch(e){next(e);} },
    async acceptRequest(req,res,next) { try { res.json({request:await requestService.bankDecide(req.user,req.params.id,true)}); } catch(e){next(e);} },
    async rejectRequest(req,res,next) { try { res.json({request:await requestService.bankDecide(req.user,req.params.id,false,req.body.reason)}); } catch(e){next(e);} },
    async volunteers(req,res,next) { try { res.json({volunteers:await requestService.getBankVolunteers(req.user,req.params.id)}); } catch(e){next(e);} },
    async confirmVolunteer(req,res,next) { try { res.json({volunteer:await requestService.bankVolunteerAction(req.user,req.params.id,'CONFIRMED',req.body)}); } catch(e){next(e);} },
    async declineVolunteer(req,res,next) { try { res.json({volunteer:await requestService.bankVolunteerAction(req.user,req.params.id,'DECLINED',req.body)}); } catch(e){next(e);} },
    async donatedVolunteer(req,res,next) { try { res.json({volunteer:await requestService.bankVolunteerAction(req.user,req.params.id,'DONATED',req.body)}); } catch(e){next(e);} },
    async requirements(req,res,next) { try { const p=parsePagination(req.query); const {items,total}=await requestService.donorRequirements(req.user,p); res.json(paginatedResponse(items,total,p)); } catch(e){next(e);} },
    async volunteer(req,res,next) { try { res.status(201).json({volunteer:await requestService.donorVolunteer(req.user,req.params.id)}); } catch(e){next(e);} },
    async withdraw(req,res,next) { try { res.json({volunteer:await requestService.donorWithdraw(req.user,req.params.id)}); } catch(e){next(e);} },
    async myVolunteers(req,res,next) { try { const p=parsePagination(req.query); const items=await requestService.donorVolunteers(req.user); const start=p.offset; res.json(paginatedResponse(items.slice(start,start+p.limit),items.length,p)); } catch(e){next(e);} },
  };
}

module.exports = { createRequestController };

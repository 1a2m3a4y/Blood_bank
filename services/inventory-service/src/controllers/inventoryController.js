const { parsePagination, paginatedResponse } = require('@bloodlink/shared');

function createInventoryController(inventoryService) {
  return {
    async addDonationUnit(req,res,next) {
      try { const unit=await inventoryService.addUnit({id:req.body.bank_id,role:'BLOOD_BANK'},req.body); res.status(201).json({unit}); }
      catch(err){next(err);}
    },
    async addUnit(req, res, next) {
      try {
        const unit = await inventoryService.addUnit(req.user, ['BLOOD_BANK','BLOOD_BANK_STAFF'].includes(req.user.role) ? { ...req.validatedBody, bank_id: req.user.id } : req.validatedBody);
        res.status(201).json({ unit });
      } catch (err) {
        next(err);
      }
    },

    async listUnits(req, res, next) {
      try {
        const pagination = parsePagination(req.query);
        const bloodGroups = req.query.bloodGroups
          ? String(req.query.bloodGroups).split(',').map((s) => s.trim()).filter(Boolean)
          : undefined;
        const { items, total } = await inventoryService.listUnits({
          bloodGroup: req.query.bloodGroup,
          bloodGroups,
          status: req.query.status,
          bankId: ['BLOOD_BANK','BLOOD_BANK_STAFF'].includes(req.user.role) ? req.user.id : req.query.bankId,
          ...pagination,
        });
        res.status(200).json(paginatedResponse(items, total, pagination));
      } catch (err) {
        next(err);
      }
    },

    async getUnit(req, res, next) {
      try {
        const unit = await inventoryService.getUnit(req.params.id);
        res.status(200).json({ unit });
      } catch (err) {
        next(err);
      }
    },

    async updateUnit(req, res, next) {
      try {
        const unit = await inventoryService.updateUnitStatus(
          req.user,
          req.params.id,
          req.validatedBody
        );
        res.status(200).json({ unit });
      } catch (err) {
        next(err);
      }
    },

    async deleteUnit(req, res, next) {
      try {
        const result = await inventoryService.deleteUnit(req.user, req.params.id);
        res.status(200).json({ deleted: true, ...result });
      } catch (err) {
        next(err);
      }
    },

    async allocate(req, res, next) {
      try {
        const units = await inventoryService.allocateUnits(req.user, req.validatedBody);
        res.status(200).json({ units });
      } catch (err) {
        next(err);
      }
    },

    async release(req, res, next) {
      try {
        const unit = await inventoryService.releaseUnit(req.user, req.params.id);
        res.status(200).json({ unit });
      } catch (err) {
        next(err);
      }
    },
  };
}

module.exports = { createInventoryController };

const { parsePagination, paginatedResponse } = require('@bloodlink/shared');

function createDonorController(donorService) {
  return {
    async register(req, res, next) {
      try {
        const donor = await donorService.registerDonor(req.user, req.validatedBody);
        res.status(201).json({ donor });
      } catch (err) {
        next(err);
      }
    },
    async recordVolunteerDonation(req,res,next) {
      try { const donation=await donorService.recordVolunteerDonation(req.user,req.body); res.status(201).json({donation}); }
      catch(err){next(err);}
    },
    async registerManaged(req,res,next) { try { res.status(201).json({donor:await donorService.registerManagedDonor(req.body)}); } catch(err){next(err);} },

    async me(req, res, next) {
      try {
        const donor = await donorService.getMyProfile(req.user);
        res.status(200).json({ donor });
      } catch (err) {
        next(err);
      }
    },

    async search(req, res, next) {
      try {
        const pagination = parsePagination(req.query);
        const bloodGroups = req.query.bloodGroups
          ? String(req.query.bloodGroups).split(',').map((s) => s.trim()).filter(Boolean)
          : undefined;
        const { items, total } = await donorService.searchDonors({
          bloodGroup: req.query.bloodGroup,
          bloodGroups,
          city: req.query.city,
          availableOnly: req.query.availableOnly === 'true',
          eligibleOnly: req.query.eligibleOnly === 'true',
          ...pagination,
        });
        res.status(200).json(paginatedResponse(items, total, pagination));
      } catch (err) {
        next(err);
      }
    },

    async getById(req, res, next) {
      try {
        const donor = await donorService.getDonor(req.user, req.params.id);
        res.status(200).json({ donor });
      } catch (err) {
        next(err);
      }
    },

    async update(req, res, next) {
      try {
        const donor = await donorService.updateDonor(req.user, req.params.id, req.validatedBody);
        res.status(200).json({ donor });
      } catch (err) {
        next(err);
      }
    },

    async deactivate(req, res, next) {
      try {
        const result = await donorService.deactivateDonor(req.user, req.params.id);
        res.status(200).json({ deleted: true, ...result });
      } catch (err) {
        next(err);
      }
    },

    async recordDonation(req, res, next) {
      try {
        const donation = await donorService.recordDonation(req.user, req.params.id, req.validatedBody);
        res.status(201).json({ donation });
      } catch (err) {
        next(err);
      }
    },

    async listDonations(req, res, next) {
      try {
        const pagination = parsePagination(req.query);
        const { items, total } = await donorService.listDonations(req.user, req.params.id, pagination);
        res.status(200).json(paginatedResponse(items, total, pagination));
      } catch (err) {
        next(err);
      }
    },

    async updateDonation(req, res, next) {
      try {
        const donation = await donorService.updateDonation(
          req.user,
          req.params.id,
          req.params.donationId,
          req.validatedBody
        );
        res.status(200).json({ donation });
      } catch (err) {
        next(err);
      }
    },

    async deleteDonation(req, res, next) {
      try {
        await donorService.deleteDonation(req.user, req.params.id, req.params.donationId);
        res.status(200).json({ deleted: true });
      } catch (err) {
        next(err);
      }
    },

    async getEligibility(req, res, next) {
      try {
        const eligibility = await donorService.getEligibility(req.user, req.params.id);
        res.status(200).json({ eligibility });
      } catch (err) {
        next(err);
      }
    },
  };
}

module.exports = { createDonorController };

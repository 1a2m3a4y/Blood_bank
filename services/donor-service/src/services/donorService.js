const {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  ROLES,
} = require('@bloodlink/shared');
const config = require('../config');

function toDateOnlyString(input) {
  if (!input) return null;
  if (typeof input === 'string') {
    return input.slice(0, 10);
  }
  return input.toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDays(laterStr, earlierStr) {
  const [y1, m1, d1] = laterStr.split('-').map(Number);
  const [y2, m2, d2] = earlierStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t1 - t2) / (24 * 60 * 60 * 1000));
}

class DonorService {
  constructor(donorRepo, eventBus = null) {
    this.donorRepo = donorRepo;
    this.eventBus = eventBus;
  }

  canReadDonor(actor, donor) {
    if (!actor) return false;
    if ([ROLES.ADMIN, ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF].includes(actor.role)) {
      return true;
    }
    return donor.user_id === actor.id;
  }

  canWriteDonor(actor, donor) {
    if (!actor) return false;
    if (actor.role === ROLES.ADMIN) return true;
    return donor.user_id === actor.id;
  }

  async registerDonor(actor, data) {
    const existing = await this.donorRepo.findByUserId(actor.id);
    if (existing) {
      throw new ConflictError('Donor profile already exists for this user', 'DONOR_ALREADY_EXISTS');
    }

    if (!data.consent_given) {
      throw new ValidationError('Explicit consent is required to register as a donor', 'CONSENT_REQUIRED');
    }

    const donor = await this.donorRepo.createDonor({
      user_id: actor.id,
      full_name: data.full_name,
      blood_group: data.blood_group,
      dob: data.dob,
      phone: data.phone,
      city: data.city,
      lat: data.lat,
      lng: data.lng,
      last_donation_date: data.last_donation_date || null,
      is_available: data.is_available ?? true,
      consent_given_at: new Date(),
    });

    if (this.eventBus) {
      await this.eventBus.publish('donor.registered', {
        donor_id: donor.id,
        user_id: donor.user_id,
        full_name: donor.full_name,
        blood_group: donor.blood_group,
        city: donor.city,
        email: actor.email || undefined,
      });
    }

    return donor;
  }

  async registerManagedDonor(data) {
    const existing=await this.donorRepo.findByUserId(data.user_id);
    if(existing) return existing;
    return this.donorRepo.createDonor({user_id:data.user_id,full_name:data.full_name,blood_group:data.blood_group,dob:data.dob,phone:data.phone,city:data.city,is_available:true,consent_given_at:new Date()});
  }

  async getDonor(actor, id) {
    const donor = await this.donorRepo.findById(id);
    if (!donor) {
      throw new NotFoundError('Donor not found', 'DONOR_NOT_FOUND');
    }
    if (!this.canReadDonor(actor, donor)) {
      throw new ForbiddenError('Cannot access another donor record', 'FORBIDDEN');
    }
    return donor;
  }

  async getMyProfile(actor) {
    const donor = await this.donorRepo.findByUserId(actor.id);
    if (!donor) {
      throw new NotFoundError('Donor profile not found', 'DONOR_NOT_FOUND');
    }
    return donor;
  }

  async searchDonors(filters) {
    const result = await this.donorRepo.search(filters);
    if (filters.eligibleOnly) {
      const waitingDays = (await this.donorRepo.getWaitingDays('WHOLE_BLOOD')) || config.defaultWaitingDays;
      const today = toDateOnlyString(new Date());
      const eligibleItems = result.items.filter((d) => {
        const status = this.computeEligibility(d, waitingDays, today);
        return status.eligible;
      });
      return { items: eligibleItems, total: eligibleItems.length };
    }
    return result;
  }

  async updateDonor(actor, id, fields) {
    const donor = await this.donorRepo.findById(id);
    if (!donor) {
      throw new NotFoundError('Donor not found', 'DONOR_NOT_FOUND');
    }
    if (!this.canWriteDonor(actor, donor)) {
      throw new ForbiddenError('Cannot edit another donor record', 'FORBIDDEN');
    }
    return this.donorRepo.updateDonor(id, fields);
  }

  async deactivateDonor(actor, id) {
    const donor = await this.donorRepo.findById(id);
    if (!donor) {
      throw new NotFoundError('Donor not found', 'DONOR_NOT_FOUND');
    }
    if (!this.canWriteDonor(actor, donor)) {
      throw new ForbiddenError('Cannot deactivate another donor record', 'FORBIDDEN');
    }
    return this.donorRepo.softDeleteDonor(id);
  }

  computeEligibility(donor, waitingDays, referenceDateStr = toDateOnlyString(new Date())) {
    const lastStr = toDateOnlyString(donor.last_donation_date);
    if (!lastStr) {
      return {
        donorId: donor.id,
        eligible: true,
        waitingDays,
        lastDonationDate: null,
        nextEligibleDate: null,
        daysRemaining: 0,
      };
    }

    const nextEligibleDate = addDays(lastStr, waitingDays);
    const daysRemaining = Math.max(0, diffDays(nextEligibleDate, referenceDateStr));
    return {
      donorId: donor.id,
      eligible: daysRemaining === 0,
      waitingDays,
      lastDonationDate: lastStr,
      nextEligibleDate,
      daysRemaining,
    };
  }

  async getEligibility(actor, id, referenceDateStr) {
    const donor = await this.getDonor(actor, id);
    const waitingDays = (await this.donorRepo.getWaitingDays('WHOLE_BLOOD')) || config.defaultWaitingDays;
    return this.computeEligibility(donor, waitingDays, referenceDateStr);
  }

  async recordDonation(actor, id, data) {
    const donor = await this.donorRepo.findById(id);
    if (!donor) {
      throw new NotFoundError('Donor not found', 'DONOR_NOT_FOUND');
    }
    if (
      actor.role !== ROLES.ADMIN &&
      actor.role !== ROLES.BLOOD_BANK && actor.role !== ROLES.BLOOD_BANK_STAFF &&
      donor.user_id !== actor.id
    ) {
      throw new ForbiddenError('Cannot record donation for another donor', 'FORBIDDEN');
    }

    const component = data.component || 'WHOLE_BLOOD';
    const waitingDays = (await this.donorRepo.getWaitingDays(component)) || config.defaultWaitingDays;
    const donatedOn = toDateOnlyString(data.donated_on);
    const eligibility = this.computeEligibility(donor, waitingDays, donatedOn);

    if (!eligibility.eligible) {
      throw new ValidationError(
        `Next eligible date is ${eligibility.nextEligibleDate}`,
        'DONOR_NOT_ELIGIBLE'
      );
    }

    return this.donorRepo.createDonation({
      donor_id: donor.id,
      donated_on: donatedOn,
      component,
      location: data.location,
      notes: data.notes,
    });
  }

  async recordVolunteerDonation(actor, { volunteer_id, donor_user_id, donated_on, component, location }) {
    if (![ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF, ROLES.ADMIN].includes(actor.role)) throw new ForbiddenError('Only a blood bank can record a confirmed donation','FORBIDDEN');
    const donor=await this.donorRepo.findByUserId(donor_user_id);
    if(!donor) throw new NotFoundError('Donor profile not found','DONOR_NOT_FOUND');
    const date=toDateOnlyString(donated_on||new Date());
    return this.donorRepo.createDonation({donor_id:donor.id,donated_on:date,component,location,volunteer_id});
  }

  async listDonations(actor, id, pagination) {
    await this.getDonor(actor, id);
    return this.donorRepo.listDonations(id, pagination);
  }

  async updateDonation(actor, donorId, donationId, fields) {
    const donor = await this.donorRepo.findById(donorId);
    if (!donor) {
      throw new NotFoundError('Donor not found', 'DONOR_NOT_FOUND');
    }
    if (actor.role !== ROLES.ADMIN && actor.role !== ROLES.BLOOD_BANK && actor.role !== ROLES.BLOOD_BANK_STAFF && donor.user_id !== actor.id) {
      throw new ForbiddenError('Cannot modify another donor donation', 'FORBIDDEN');
    }

    const donation = await this.donorRepo.findDonationById(donationId);
    if (!donation || donation.donor_id !== donorId) {
      throw new NotFoundError('Donation not found', 'DONATION_NOT_FOUND');
    }

    const hoursSinceCreated = (Date.now() - new Date(donation.created_at).getTime()) / (1000 * 60 * 60);
    if (hoursSinceCreated > 24 && actor.role !== ROLES.ADMIN) {
      throw new ForbiddenError('Donations can only be corrected within 24 hours', 'CORRECTION_WINDOW_EXPIRED');
    }

    return this.donorRepo.updateDonation(donationId, fields);
  }

  async deleteDonation(actor, donorId, donationId) {
    if (actor.role !== ROLES.ADMIN) {
      throw new ForbiddenError('Only Admin can delete donation records', 'FORBIDDEN');
    }
    const donation = await this.donorRepo.findDonationById(donationId);
    if (!donation || donation.donor_id !== donorId) {
      throw new NotFoundError('Donation not found', 'DONATION_NOT_FOUND');
    }
    return this.donorRepo.deleteDonation(donationId);
  }
}

module.exports = { DonorService, toDateOnlyString, addDays, diffDays };

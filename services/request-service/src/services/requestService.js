const {
  ForbiddenError,
  ConflictError,
  NotFoundError,
  ValidationError,
  REQUEST_STATUSES,
  MATCH_STATUSES,
  ROLES,
} = require('@bloodlink/shared');

class RequestService {
  constructor({ requestRepo, matchingEngine, donorClient, inventoryClient, eventBus }) {
    this.requestRepo = requestRepo;
    this.matchingEngine = matchingEngine;
    this.donorClient = donorClient;
    this.inventoryClient = inventoryClient;
    this.eventBus = eventBus;
  }

  async createRequest(actor, data, idempotencyKey) {
    if (!idempotencyKey) throw new ValidationError('Idempotency-Key header is required', 'IDEMPOTENCY_KEY_REQUIRED');
    const units = data.units_requested || data.quantity;
    if (idempotencyKey) {
      const existing = await this.requestRepo.findByIdempotencyKey(idempotencyKey);
      if (existing) {
        return { request: existing, matches: [], idempotentHit: true };
      }
    }

    const created = await this.requestRepo.createWorkflowRequest({
      hospital_id: actor.id,
      blood_bank_id: data.blood_bank_id,
      bank_name: data.bank_name || null,
      bank_phone: data.bank_phone || null,
      bank_address: data.bank_address || null,
      bank_city: data.bank_city || null,
      blood_group: data.blood_group,
      component: data.component || 'WHOLE_BLOOD',
      units_requested: units,
      urgency: data.urgency,
      needed_by: data.needed_by,
      patient_ref: data.patient_ref || null,
      notes: data.notes || null,
      city: data.city || null,
      idempotency_key: idempotencyKey,
    });

    if (this.eventBus) await this.eventBus.publish('request.submitted', { request_id: created.id, hospital_id: actor.id, blood_bank_id: created.blood_bank_id });
    return { request: created, matches: [], idempotentHit: false };
  }

  async listRequests(actor, filters) {
    const query = { ...filters };
    if (actor.role === ROLES.HOSPITAL) {
      query.hospitalId = actor.id;
    } else if ([ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF].includes(actor.role)) {
      query.bankId = actor.id;
    }
    return this.requestRepo.listWorkflowRequests({ ...query, hospitalId: query.hospitalId, bankId: query.bankId });
  }

  async workflowRequest(actor, id) {
    const req = await this.requestRepo.getWorkflowRequest(id);
    if (!req) throw new NotFoundError('Blood request not found','REQUEST_NOT_FOUND');
    if (actor.role === ROLES.HOSPITAL && req.hospital_id !== actor.id) throw new ForbiddenError('Cannot view another hospital request','FORBIDDEN');
    if ([ROLES.BLOOD_BANK, ROLES.BLOOD_BANK_STAFF].includes(actor.role) && req.blood_bank_id !== actor.id) throw new ForbiddenError('Cannot view another bank request','FORBIDDEN');
    return req;
  }

  async bankList(actor, filters) {
    return this.requestRepo.listWorkflowRequests({ ...filters, bankId: actor.id, status: filters.status });
  }

  async bankDecide(actor,id,accept,reason) {
    if (!accept && !reason?.trim()) throw new ValidationError('A rejection reason is required','REJECTION_REASON_REQUIRED');
    const result=await this.requestRepo.bankTransition(id,actor.id,actor.id,accept?'PUBLISHED':'REJECTED',reason);
    if(result.notFound) throw new NotFoundError('Request not found for this blood bank','REQUEST_NOT_FOUND');
    if(result.invalid) throw new ValidationError(`Request is already ${result.status}`,'INVALID_REQUEST_STATE');
    if(this.eventBus) await this.eventBus.publish(accept?'request.published':'request.rejected',{request_id:id,blood_bank_id:actor.id,hospital_id:result.request.hospital_id,reason:reason||undefined});
    return result.request;
  }

  async getBankVolunteers(actor,id) {
    await this.workflowRequest(actor,id);
    return this.requestRepo.listVolunteers(id,actor.id);
  }

  async bankVolunteerAction(actor,id,status,data) {
    if(status==='DECLINED'&&!data.reason?.trim()) throw new ValidationError('A decline reason is required','DECLINE_REASON_REQUIRED');
    if(status==='CONFIRMED'&&(!data.scheduled_at||!data.location?.trim())) throw new ValidationError('Schedule and location are required','SCHEDULE_REQUIRED');
    let donationVolunteer=null;
    if(status==='DONATED') {
      const volunteer=await this.requestRepo.getVolunteerForBank(id,actor.id);
      if(!volunteer) throw new NotFoundError('Volunteer not found for this bank','VOLUNTEER_NOT_FOUND');
      if(volunteer.status!=='CONFIRMED') throw new ValidationError('Only confirmed volunteers can be marked donated','INVALID_VOLUNTEER_STATE');
      donationVolunteer=volunteer;
      const donatedOn=new Date().toISOString().slice(0,10);
      await this.donorClient.recordDonation({volunteer_id:id,donor_user_id:volunteer.donor_user_id,donated_on:donatedOn,component:volunteer.component,location:volunteer.location,bank_id:actor.id});
      await this.inventoryClient.addDonationUnit({bank_id:actor.id,blood_group:volunteer.blood_group,component:volunteer.component,collected_on:donatedOn,source_volunteer_id:id});
    }
    const result=await this.requestRepo.updateVolunteer(id,actor.id,status,data);
    if(result.notFound) throw new NotFoundError('Volunteer not found for this bank','VOLUNTEER_NOT_FOUND');
    if(result.invalid) throw new ValidationError('This volunteer cannot move to the requested status','INVALID_VOLUNTEER_STATE');
    if(this.eventBus) await this.eventBus.publish(`volunteer.${status.toLowerCase()}`,{volunteer_id:id,request_id:result.requestId||donationVolunteer?.request_id,blood_bank_id:actor.id,donor_user_id:result.volunteer.donor_user_id,donor_email:result.volunteer.donor_email,scheduled_at:result.volunteer.scheduled_at,location:result.volunteer.location,reason:result.volunteer.decline_reason});
    if(status==='DONATED'&&result.requestStatus==='FULFILLED'&&this.eventBus) await this.eventBus.publish('request.fulfilled',{request_id:result.requestId,hospital_id:donationVolunteer?.hospital_id,blood_group:donationVolunteer?.request_blood_group,quantity:result.requestedUnits});
    return result.volunteer;
  }

  async donorRequirements(actor,filters) {
    const donor=this.donorClient ? await this.donorClient.getMyProfile(actor) : null;
    if(!donor) throw new NotFoundError('Donor profile not found','DONOR_NOT_FOUND');
    const compatibleRequirements=await this.requestRepo.getCompatibleRequirements(donor.blood_group);
    const result=await this.requestRepo.listWorkflowRequests({ ...filters, publishedOnly:true, city:donor.city, compatibleRequirements });
    return { ...result, items:result.items.map(r=>({id:r.id,blood_bank_id:r.blood_bank_id,bank_name:r.bank_name,city:r.bank_city||r.city,blood_group:r.blood_group,component:r.component,units_requested:r.units_requested,units_confirmed:r.units_confirmed,urgency:r.urgency,needed_by:r.needed_by,status:r.status})) };
  }

  async donorVolunteer(actor,requestId) {
    const profile=this.donorClient ? await this.donorClient.getMyProfile(actor) : null;
    if(!profile) throw new NotFoundError('Donor profile not found','DONOR_NOT_FOUND');
    const eligibility=await this.donorClient.getEligibility(actor,profile.id);
    if(!eligibility.eligible) throw new ValidationError(`You can donate again on ${eligibility.nextEligibleDate}`,'DONOR_NOT_ELIGIBLE');
    const req=await this.requestRepo.getWorkflowRequest(requestId);
    if(!req) throw new NotFoundError('Requirement not found','REQUEST_NOT_FOUND');
    if(!['PUBLISHED','PARTIALLY_FULFILLED'].includes(req.status)) throw new ValidationError('This requirement is no longer open','INVALID_REQUEST_STATE');
    const requestCity=(req.bank_city||req.city||'').trim().toLowerCase();
    const donorCity=(profile.city||'').trim().toLowerCase();
    if(requestCity&&donorCity&&requestCity!==donorCity) throw new ForbiddenError('This requirement is outside your city','CITY_MISMATCH');
    const compatible=(await this.requestRepo.getCompatibleDonorGroups(req.blood_group,req.component)).includes(profile.blood_group);
    if(!compatible) throw new ForbiddenError('Your blood type is not compatible with this requirement','BLOOD_GROUP_MISMATCH');
    const created=await this.requestRepo.volunteer({requestId,bankId:req.blood_bank_id,donorId:profile.id,donorUserId:actor.id,bloodGroup:profile.blood_group,name:profile.full_name,phone:profile.phone,email:actor.email,city:profile.city});
    if(created.duplicate) throw new ConflictError('You have already volunteered for this requirement','DUPLICATE_VOLUNTEER');
    if(created.invalid) throw new ValidationError('This requirement is no longer accepting volunteers','INVALID_REQUEST_STATE');
    if(this.eventBus) await this.eventBus.publish('volunteer.created',{volunteer_id:created.volunteer.id,request_id:requestId,blood_bank_id:req.blood_bank_id});
    return created.volunteer;
  }

  async donorWithdraw(actor,id) {
    const volunteer=await this.requestRepo.withdrawVolunteer(id,actor.id);
    if(!volunteer) throw new ValidationError('Only your unconfirmed volunteer records can be withdrawn','INVALID_VOLUNTEER_STATE');
    return volunteer;
  }

  async donorVolunteers(actor) { return this.requestRepo.listMyVolunteers(actor.id); }

  async cancelWorkflowRequest(actor,id) {
    const result=await this.requestRepo.cancelWorkflowRequest(id,actor.id,actor.id);
    if(result.notFound) throw new NotFoundError('Request not found','REQUEST_NOT_FOUND');
    if(result.invalid) throw new ValidationError(`Cannot cancel request in status ${result.status}`,'INVALID_REQUEST_STATE');
    return result.request;
  }

  async getRequest(id) {
    const req = await this.requestRepo.findRequestById(id);
    if (!req) {
      throw new NotFoundError('Blood request not found', 'REQUEST_NOT_FOUND');
    }
    return req;
  }

  async updateRequest(actor, id, fields) {
    const existing = await this.getRequest(id);
    if (actor.role !== ROLES.ADMIN && existing.hospital_id !== actor.id) {
      throw new ForbiddenError('Cannot update another hospital request', 'FORBIDDEN');
    }
    if ([REQUEST_STATUSES.FULFILLED, REQUEST_STATUSES.CANCELLED, REQUEST_STATUSES.EXPIRED].includes(existing.status)) {
      throw new ValidationError(`Cannot modify request in status ${existing.status}`, 'INVALID_REQUEST_STATE');
    }
    if (fields.quantity !== undefined && existing.status !== 'SUBMITTED') throw new ValidationError('Units cannot be changed after the bank publishes the request','UNITS_LOCKED');
    return this.requestRepo.updateRequest(id, fields);
  }

  async cancelRequest(actor, id) {
    const existing = await this.getRequest(id);
    if (actor.role !== ROLES.ADMIN && existing.hospital_id !== actor.id) {
      throw new ForbiddenError('Cannot cancel another hospital request', 'FORBIDDEN');
    }
    if (existing.status === REQUEST_STATUSES.FULFILLED) {
      throw new ValidationError('Cannot cancel an already fulfilled request', 'INVALID_REQUEST_STATE');
    }
    const matches = await this.requestRepo.listMatchesByRequest(id);
    for (const m of matches) {
      if (m.unit_id && this.inventoryClient) {
        try {
          await this.inventoryClient.releaseUnit({ unitId: m.unit_id, actor });
        } catch (_err) {
          // best effort release; unit release also happens via events
        }
      }
      if (m.status === MATCH_STATUSES.PENDING) {
        await this.requestRepo.updateMatchStatus(m.id, MATCH_STATUSES.EXPIRED);
      }
    }
    return this.requestRepo.updateRequest(id, { status: REQUEST_STATUSES.CANCELLED });
  }

  async listMatches(requestId) {
    await this.getRequest(requestId);
    return this.requestRepo.listMatchesByRequest(requestId);
  }

  async listMyMatches(actor) {
    return this.requestRepo.listMatchesByDonorUser(actor.id);
  }

  async acceptMatch(actor, matchId) {
    const match = await this.requestRepo.findMatchById(matchId);
    if (!match) {
      throw new NotFoundError('Match not found', 'MATCH_NOT_FOUND');
    }
    if (
      actor.role === ROLES.DONOR &&
      match.donor_user_id &&
      match.donor_user_id !== actor.id
    ) {
      throw new ForbiddenError('Cannot accept another donor match', 'FORBIDDEN');
    }
    if (match.status !== MATCH_STATUSES.PENDING) {
      throw new ValidationError(`Match is already ${match.status}`, 'INVALID_MATCH_STATE');
    }

    const updatedMatch = await this.requestRepo.updateMatchStatus(matchId, MATCH_STATUSES.ACCEPTED);
    const parentReq = await this.requestRepo.findRequestById(match.request_id);

    if (this.eventBus) {
      await this.eventBus.publish('match.accepted', {
        match_id: updatedMatch.id,
        request_id: updatedMatch.request_id,
        donor_id: updatedMatch.donor_id,
        unit_id: updatedMatch.unit_id,
        hospital_id: parentReq ? parentReq.hospital_id : null,
      });
    }

    if (parentReq && ![REQUEST_STATUSES.CANCELLED, REQUEST_STATUSES.EXPIRED].includes(parentReq.status)) {
      const nextFulfilled = Math.min(parentReq.quantity, (parentReq.fulfilled_quantity || 0) + 1);
      const nextStatus =
        nextFulfilled >= parentReq.quantity
          ? REQUEST_STATUSES.FULFILLED
          : REQUEST_STATUSES.PARTIALLY_FULFILLED;

      await this.requestRepo.updateRequest(parentReq.id, {
        fulfilled_quantity: nextFulfilled,
        status: nextStatus,
      });

      if (nextStatus === REQUEST_STATUSES.FULFILLED && this.eventBus) {
        await this.eventBus.publish('request.fulfilled', {
          request_id: parentReq.id,
          hospital_id: parentReq.hospital_id,
          blood_group: parentReq.blood_group,
          quantity: parentReq.quantity,
        });
      }
    }

    return updatedMatch;
  }

  async declineMatch(actor, matchId) {
    const match = await this.requestRepo.findMatchById(matchId);
    if (!match) {
      throw new NotFoundError('Match not found', 'MATCH_NOT_FOUND');
    }
    if (
      actor.role === ROLES.DONOR &&
      match.donor_user_id &&
      match.donor_user_id !== actor.id
    ) {
      throw new ForbiddenError('Cannot decline another donor match', 'FORBIDDEN');
    }
    if (match.status !== MATCH_STATUSES.PENDING) {
      throw new ValidationError(`Match is already ${match.status}`, 'INVALID_MATCH_STATE');
    }

    const updatedMatch = await this.requestRepo.updateMatchStatus(matchId, MATCH_STATUSES.DECLINED);

    if (this.eventBus) {
      await this.eventBus.publish('match.declined', {
        match_id: updatedMatch.id,
        request_id: updatedMatch.request_id,
        donor_id: updatedMatch.donor_id,
        unit_id: updatedMatch.unit_id,
      });
    }

    return updatedMatch;
  }
}

module.exports = { RequestService };

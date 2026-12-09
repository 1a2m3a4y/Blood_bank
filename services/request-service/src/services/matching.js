const { REQUEST_STATUSES } = require('@bloodlink/shared');

function haversineKm(lat1, lng1, lat2, lng2) {
  if (
    typeof lat1 !== 'number' ||
    typeof lng1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lng2 !== 'number'
  ) {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function rankDonorCandidate(request, donor) {
  let score = 50;
  if (donor.blood_group === request.blood_group) {
    score += 30;
  }
  if (request.city && donor.city && donor.city.toLowerCase() === request.city.toLowerCase()) {
    score += 20;
  }
  const distKm = haversineKm(request.lat, request.lng, donor.lat, donor.lng);
  if (distKm !== null) {
    score += Math.max(0, 25 - distKm * 0.5);
  }
  return Math.round(score * 100) / 100;
}

function computeMatchExpiry(urgency) {
  const hours = urgency === 'CRITICAL' ? 1 : urgency === 'URGENT' ? 4 : 24;
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

class MatchingEngine {
  constructor({ requestRepo, donorClient, inventoryClient, eventBus }) {
    this.requestRepo = requestRepo;
    this.donorClient = donorClient;
    this.inventoryClient = inventoryClient;
    this.eventBus = eventBus;
  }

  async runForRequest(request, actor) {
    const compatibleGroups = await this.requestRepo.getCompatibleDonorGroups(request.blood_group, request.component);
    const expiresAt = computeMatchExpiry(request.urgency);
    const createdMatches = [];

    // 1. Allocate available compatible blood units (FEFO via Inventory Service)
    let allocatedUnits = [];
    if (this.inventoryClient) {
      try {
        allocatedUnits = await this.inventoryClient.allocateUnits({
          bloodGroups: compatibleGroups,
          component: request.component,
          quantity: request.quantity,
          actor,
        });
      } catch (_err) {
        allocatedUnits = [];
      }
    }

    for (const unit of allocatedUnits) {
      const match = await this.requestRepo.createMatch({
        request_id: request.id,
        unit_id: unit.id,
        blood_group: unit.blood_group,
        match_type: 'UNIT',
        score: unit.blood_group === request.blood_group ? 100 : 90,
        status: 'ACCEPTED',
        expires_at: expiresAt,
      });
      createdMatches.push(match);
    }

    // 2. Find and rank compatible eligible donors
    let donors = [];
    if (this.donorClient) {
      try {
        donors = await this.donorClient.searchCompatibleDonors({
          bloodGroups: compatibleGroups,
          city: request.city,
          actor,
        });
      } catch (_err) {
        donors = [];
      }
    }

    const rankedDonors = donors
      .map((donor) => ({ donor, score: rankDonorCandidate(request, donor) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(5, request.quantity * 3));

    for (const { donor, score } of rankedDonors) {
      const match = await this.requestRepo.createMatch({
        request_id: request.id,
        donor_id: donor.id,
        donor_user_id: donor.user_id,
        blood_group: donor.blood_group,
        match_type: 'DONOR',
        score,
        status: 'PENDING',
        expires_at: expiresAt,
      });
      createdMatches.push(match);

      if (this.eventBus) {
        await this.eventBus.publish('match.created', {
          match_id: match.id,
          request_id: request.id,
          donor_id: donor.id,
          donor_user_id: donor.user_id,
          unit_id: null,
          blood_group: donor.blood_group,
          urgency: request.urgency,
          expires_at: expiresAt,
        });
      }
    }

    const unitFulfilled = allocatedUnits.length;
    let newStatus = REQUEST_STATUSES.MATCHING;
    if (unitFulfilled >= request.quantity) {
      newStatus = REQUEST_STATUSES.FULFILLED;
    } else if (unitFulfilled > 0) {
      newStatus = REQUEST_STATUSES.PARTIALLY_FULFILLED;
    }

    const updatedRequest = await this.requestRepo.updateRequest(request.id, {
      status: newStatus,
      fulfilled_quantity: unitFulfilled,
    });

    if (newStatus === REQUEST_STATUSES.FULFILLED && this.eventBus) {
      await this.eventBus.publish('request.fulfilled', {
        request_id: request.id,
        hospital_id: request.hospital_id,
        blood_group: request.blood_group,
        quantity: request.quantity,
      });
    }

    return { request: updatedRequest, matches: createdMatches };
  }
}

module.exports = { MatchingEngine, haversineKm, rankDonorCandidate };

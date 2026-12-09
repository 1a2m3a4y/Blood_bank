const config = require('../config');

function buildAuthHeaders(actor) {
  return {
    'content-type': 'application/json',
    'x-user-id': actor.id,
    'x-user-role': actor.role,
    ...(actor.email ? { 'x-user-email': actor.email } : {}),
  };
}

class HttpDonorClient {
  constructor(baseUrl = config.donorServiceUrl) {
    this.baseUrl = baseUrl;
  }

  async searchCompatibleDonors({ bloodGroups, city, actor }) {
    const params = new URLSearchParams({
      bloodGroups: bloodGroups.join(','),
      availableOnly: 'true',
      eligibleOnly: 'true',
      limit: '50',
    });
    if (city) params.set('city', city);

    const res = await fetch(`${this.baseUrl}/api/donors?${params.toString()}`, {
      headers: buildAuthHeaders(actor),
    });
    if (!res.ok) return [];
    const body = await res.json();
    return body.data || [];
  }

  async getMyProfile(actor) {
    const res = await fetch(`${this.baseUrl}/api/donors/me`, { headers: buildAuthHeaders(actor) });
    if (!res.ok) throw new Error('Donor profile is unavailable');
    return (await res.json()).donor;
  }

  async getEligibility(actor, donorId) {
    const res = await fetch(`${this.baseUrl}/api/donors/${donorId}/eligibility`, { headers: buildAuthHeaders(actor) });
    if (!res.ok) throw new Error('Donor eligibility could not be checked');
    return (await res.json()).eligibility;
  }

  async recordDonation(data) {
    const res=await fetch(`${this.baseUrl}/api/donors/internal/volunteer-donation`,{method:'POST',headers:{'content-type':'application/json','x-internal-token':process.env.SERVICE_INTERNAL_TOKEN||''},body:JSON.stringify(data)});
    if(!res.ok) throw new Error('Donation history could not be recorded');
    return (await res.json()).donation;
  }
}

class HttpInventoryClient {
  constructor(baseUrl = config.inventoryServiceUrl) {
    this.baseUrl = baseUrl;
  }

  async allocateUnits({ bloodGroups, component, quantity, actor }) {
    const res = await fetch(`${this.baseUrl}/api/units/allocate`, {
      method: 'POST',
      headers: buildAuthHeaders(actor),
      body: JSON.stringify({ bloodGroups, component, quantity }),
    });
    if (!res.ok) return [];
    const body = await res.json();
    return body.units || [];
  }

  async releaseUnit({ unitId, actor }) {
    await fetch(`${this.baseUrl}/api/units/${unitId}/release`, {
      method: 'POST',
      headers: buildAuthHeaders(actor),
    });
  }

  async addDonationUnit(data) {
    const res=await fetch(`${this.baseUrl}/api/internal/units/from-donation`,{method:'POST',headers:{'content-type':'application/json','x-internal-token':process.env.SERVICE_INTERNAL_TOKEN||''},body:JSON.stringify(data)});
    if(!res.ok) throw new Error('Inventory unit could not be created');
    return (await res.json()).unit;
  }
}

module.exports = { HttpDonorClient, HttpInventoryClient };

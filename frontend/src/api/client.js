const API_BASE = import.meta.env.VITE_API_URL || '';

function getToken() {
  return localStorage.getItem('bloodlink_token');
}

export function setToken(token) {
  if (token) {
    localStorage.setItem('bloodlink_token', token);
  } else {
    localStorage.removeItem('bloodlink_token');
  }
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export const api = {
  // Identity
  register: (body) => request('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  me: () => request('/api/auth/me'),
  listUsers: (filters = {}) => request(`/api/admin/users?${new URLSearchParams(filters)}`),
  createManagedUser: (body) => request('/api/admin/users', { method: 'POST', body: JSON.stringify(body) }),
  updateManagedUser: (id, body) => request(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  changeUserRole: (id, role, organisation) => request(`/api/admin/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role, ...(organisation ? { organisation } : {}) }) }),
  changeUserStatus: (id, is_active) => request(`/api/admin/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ is_active }) }),
  resetUserPassword: (id) => request(`/api/admin/users/${id}/reset-password`, { method: 'POST' }),
  deleteUser: (id) => request(`/api/admin/users/${id}`, { method: 'DELETE' }),
  listAuditLogs: (filters = {}) => request(`/api/admin/audit-logs?${new URLSearchParams(filters)}`),
  changePassword: (body) => request('/api/auth/change-password', { method: 'POST', body: JSON.stringify(body) }),
  listFacilities: (filters = {}) => {
    const query = new URLSearchParams(filters).toString();
    return request(`/api/auth/facilities${query ? `?${query}` : ''}`);
  },
  createFacility: (body) => request('/api/auth/facilities', { method: 'POST', body: JSON.stringify(body) }),
  verifyFacility: (id, verified) =>
    request(`/api/auth/facilities/${id}/verify`, { method: 'PATCH', body: JSON.stringify({ verified }) }),

  // Donor
  registerDonor: (body) => request('/api/donors', { method: 'POST', body: JSON.stringify(body) }),
  getMyDonor: () => request('/api/donors/me'),
  updateDonor: (id, body) => request(`/api/donors/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  getEligibility: (id) => request(`/api/donors/${id}/eligibility`),
  getDonations: (id) => request(`/api/donors/${id}/donations`),

  // Inventory
  listUnits: (params = '') => request(`/api/units${params ? `?${params}` : ''}`),
  addUnit: (body) => request('/api/units', { method: 'POST', body: JSON.stringify(body) }),
  updateUnit: (id, body) => request(`/api/units/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteUnit: (id) => request(`/api/units/${id}`, { method: 'DELETE' }),

  // Requests & Matches
  createRequest: (body, idempotencyKey) =>
    request('/api/requests', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
      body: JSON.stringify(body),
    }),
  listRequests: () => request('/api/requests'),
  cancelRequest: (id) => request(`/api/requests/${id}/cancel`, { method: 'POST' }),
  getRequest: (id) => request(`/api/requests/${id}`),
  listBankFacilities: (city) => request(`/api/auth/facilities?type=BLOOD_BANK&verified=true&city=${encodeURIComponent(city)}&limit=100`),
  bankIncoming: () => request('/api/bank/requests/incoming?limit=100'),
  bankRequests: () => request('/api/bank/requests?limit=100'),
  acceptRequest: (id) => request(`/api/bank/requests/${id}/accept`, { method: 'POST' }),
  rejectRequest: (id, reason) => request(`/api/bank/requests/${id}/reject`, { method: 'POST', body: JSON.stringify({reason}) }),
  bankVolunteers: (id) => request(`/api/bank/requests/${id}/volunteers`),
  confirmVolunteer: (id, body) => request(`/api/bank/volunteers/${id}/confirm`, { method: 'POST', body: JSON.stringify(body) }),
  declineVolunteer: (id, reason) => request(`/api/bank/volunteers/${id}/decline`, { method: 'POST', body: JSON.stringify({reason}) }),
  markDonated: (id) => request(`/api/bank/volunteers/${id}/donated`, { method: 'POST' }),
  donorRequirements: () => request('/api/donor/requirements?limit=100'),
  volunteerForRequest: (id) => request(`/api/donor/requests/${id}/volunteer`, { method: 'POST' }),
  withdrawVolunteer: (id) => request(`/api/donor/volunteers/${id}/withdraw`, { method: 'POST' }),
  myVolunteers: () => request('/api/donor/volunteers/mine?limit=100'),
  getMatches: (requestId) => request(`/api/requests/${requestId}/matches`),
  myMatches: () => request('/api/requests/matches/mine'),
  acceptMatch: (matchId) => request(`/api/requests/matches/${matchId}/accept`, { method: 'POST' }),
  declineMatch: (matchId) => request(`/api/requests/matches/${matchId}/decline`, { method: 'POST' }),

  // Notifications
  listNotifications: () => request('/api/notifications'),
  markNotificationRead: (id) => request(`/api/notifications/${id}/read`, { method: 'PATCH' }),
};

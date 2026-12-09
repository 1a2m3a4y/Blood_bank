const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

const ROLES = {
  DONOR: 'DONOR',
  HOSPITAL: 'HOSPITAL',
  BLOOD_BANK: 'BLOOD_BANK',
  // Kept while existing accounts and clients migrate from the original prototype role.
  BLOOD_BANK_STAFF: 'BLOOD_BANK_STAFF',
  ADMIN: 'ADMIN',
};

const ALL_ROLES = Object.values(ROLES);

const URGENCY_LEVELS = {
  CRITICAL: 'CRITICAL',
  URGENT: 'URGENT',
  ROUTINE: 'ROUTINE',
};

const ALL_URGENCY_LEVELS = Object.values(URGENCY_LEVELS);

const UNIT_STATUSES = {
  AVAILABLE: 'AVAILABLE',
  RESERVED: 'RESERVED',
  USED: 'USED',
  EXPIRED: 'EXPIRED',
  DISCARDED: 'DISCARDED',
};

const ALL_UNIT_STATUSES = Object.values(UNIT_STATUSES);

const REQUEST_STATUSES = {
  SUBMITTED: 'SUBMITTED',
  PUBLISHED: 'PUBLISHED',
  PENDING: 'PENDING',
  MATCHING: 'MATCHING',
  PARTIALLY_FULFILLED: 'PARTIALLY_FULFILLED',
  FULFILLED: 'FULFILLED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
};

const ALL_REQUEST_STATUSES = Object.values(REQUEST_STATUSES);

const MATCH_STATUSES = {
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  DECLINED: 'DECLINED',
  EXPIRED: 'EXPIRED',
};

const ALL_MATCH_STATUSES = Object.values(MATCH_STATUSES);

const COMPONENTS = {
  WHOLE_BLOOD: 'WHOLE_BLOOD',
  PACKED_RED_CELLS: 'PACKED_RED_CELLS',
  PLATELETS: 'PLATELETS',
  PLASMA: 'PLASMA',
  // Legacy storage value retained for existing inventory and donation records.
  RED_CELLS: 'RED_CELLS',
};

const ALL_COMPONENTS = Object.values(COMPONENTS);

const VOLUNTEER_STATUSES = {
  VOLUNTEERED: 'VOLUNTEERED',
  CONFIRMED: 'CONFIRMED',
  DECLINED: 'DECLINED',
  DONATED: 'DONATED',
  WITHDRAWN: 'WITHDRAWN',
};

const ALL_VOLUNTEER_STATUSES = Object.values(VOLUNTEER_STATUSES);

// Red-cell compatibility map (canonical reference; Request & Matching Service stores this in DB)
const RED_CELL_COMPATIBILITY = {
  'O-': ['O-'],
  'O+': ['O-', 'O+'],
  'A-': ['O-', 'A-'],
  'A+': ['O-', 'O+', 'A-', 'A+'],
  'B-': ['O-', 'B-'],
  'B+': ['O-', 'O+', 'B-', 'B+'],
  'AB-': ['O-', 'A-', 'B-', 'AB-'],
  'AB+': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
};

module.exports = {
  BLOOD_GROUPS,
  ROLES,
  ALL_ROLES,
  URGENCY_LEVELS,
  ALL_URGENCY_LEVELS,
  UNIT_STATUSES,
  ALL_UNIT_STATUSES,
  REQUEST_STATUSES,
  ALL_REQUEST_STATUSES,
  MATCH_STATUSES,
  ALL_MATCH_STATUSES,
  COMPONENTS,
  ALL_COMPONENTS,
  VOLUNTEER_STATUSES,
  ALL_VOLUNTEER_STATUSES,
  RED_CELL_COMPATIBILITY,
};

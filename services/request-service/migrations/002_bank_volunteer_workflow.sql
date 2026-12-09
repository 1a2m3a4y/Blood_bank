ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS blood_bank_id UUID;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS units_requested INTEGER;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS units_confirmed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS patient_ref TEXT;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE blood_requests SET units_requested = quantity WHERE units_requested IS NULL;
UPDATE blood_requests SET units_confirmed = fulfilled_quantity WHERE fulfilled_quantity > 0;

ALTER TABLE blood_requests DROP CONSTRAINT IF EXISTS blood_requests_status_check;
ALTER TABLE blood_requests ADD CONSTRAINT blood_requests_status_check CHECK (status IN (
  'SUBMITTED', 'PUBLISHED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'REJECTED', 'CANCELLED', 'EXPIRED',
  'PENDING', 'MATCHING'
));
ALTER TABLE blood_requests ADD CONSTRAINT blood_requests_quantity_cap CHECK (quantity BETWEEN 1 AND 50);
ALTER TABLE blood_requests ADD CONSTRAINT blood_requests_confirmed_cap
  CHECK (units_confirmed >= 0 AND (units_requested IS NULL OR units_confirmed <= units_requested));

CREATE TABLE IF NOT EXISTS request_status_history (
  id BIGSERIAL PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id UUID NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS volunteers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
  donor_id UUID NOT NULL,
  donor_user_id UUID NOT NULL,
  blood_bank_id UUID NOT NULL,
  blood_group TEXT NOT NULL CHECK (blood_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  status TEXT NOT NULL DEFAULT 'VOLUNTEERED' CHECK (status IN (
    'VOLUNTEERED', 'CONFIRMED', 'DECLINED', 'DONATED', 'WITHDRAWN'
  )),
  scheduled_at TIMESTAMPTZ,
  location TEXT,
  decline_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (request_id, donor_id)
);

CREATE INDEX IF NOT EXISTS idx_requests_bank_status ON blood_requests(blood_bank_id, status);
CREATE INDEX IF NOT EXISTS idx_volunteers_request_status ON volunteers(request_id, status);
CREATE INDEX IF NOT EXISTS idx_volunteers_donor_user ON volunteers(donor_user_id, created_at DESC);

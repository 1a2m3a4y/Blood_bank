CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS blood_compatibility (
  recipient_group TEXT NOT NULL CHECK (recipient_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  donor_group TEXT NOT NULL CHECK (donor_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  PRIMARY KEY (recipient_group, donor_group)
);

-- Canonical red-cell compatibility lookup table (Section 5)
INSERT INTO blood_compatibility (recipient_group, donor_group) VALUES
  ('O-', 'O-'),
  ('O+', 'O-'), ('O+', 'O+'),
  ('A-', 'O-'), ('A-', 'A-'),
  ('A+', 'O-'), ('A+', 'O+'), ('A+', 'A-'), ('A+', 'A+'),
  ('B-', 'O-'), ('B-', 'B-'),
  ('B+', 'O-'), ('B+', 'O+'), ('B+', 'B-'), ('B+', 'B+'),
  ('AB-', 'O-'), ('AB-', 'A-'), ('AB-', 'B-'), ('AB-', 'AB-'),
  ('AB+', 'O-'), ('AB+', 'O+'), ('AB+', 'A-'), ('AB+', 'A+'), ('AB+', 'B-'), ('AB+', 'B+'), ('AB+', 'AB-'), ('AB+', 'AB+')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS blood_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hospital_id UUID NOT NULL,
  blood_group TEXT NOT NULL CHECK (blood_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  component TEXT NOT NULL DEFAULT 'WHOLE_BLOOD',
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  fulfilled_quantity INTEGER NOT NULL DEFAULT 0,
  urgency TEXT NOT NULL CHECK (urgency IN ('CRITICAL', 'URGENT', 'ROUTINE')),
  needed_by TIMESTAMPTZ,
  city TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'MATCHING', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED', 'EXPIRED')),
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
  donor_id UUID,
  donor_user_id UUID,
  unit_id UUID,
  blood_group TEXT NOT NULL,
  match_type TEXT NOT NULL CHECK (match_type IN ('UNIT', 'DONOR')),
  score DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_request ON matches(request_id);
CREATE INDEX IF NOT EXISTS idx_matches_donor_user ON matches(donor_user_id);

CREATE TABLE IF NOT EXISTS processed_events (
  event_id UUID PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS donors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  blood_group TEXT NOT NULL CHECK (blood_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  dob DATE NOT NULL,
  phone TEXT NOT NULL,
  city TEXT NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  last_donation_date DATE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  consent_given_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_donors_blood_city ON donors(blood_group, city) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS donations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  donor_id UUID NOT NULL REFERENCES donors(id) ON DELETE CASCADE,
  donated_on DATE NOT NULL,
  component TEXT NOT NULL DEFAULT 'WHOLE_BLOOD',
  location TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS eligibility_config (
  component TEXT PRIMARY KEY,
  waiting_days INTEGER NOT NULL CHECK (waiting_days > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO eligibility_config (component, waiting_days)
VALUES ('WHOLE_BLOOD', 90), ('RED_CELLS', 90)
ON CONFLICT (component) DO NOTHING;

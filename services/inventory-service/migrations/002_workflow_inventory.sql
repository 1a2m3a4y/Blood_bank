ALTER TABLE blood_units ADD COLUMN IF NOT EXISTS blood_bank_id UUID;
ALTER TABLE blood_units ADD COLUMN IF NOT EXISTS source_volunteer_id UUID;
ALTER TABLE blood_units ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS idx_units_source_volunteer
  ON blood_units(source_volunteer_id) WHERE source_volunteer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_units_bank_group_status
  ON blood_units(blood_bank_id, blood_group, status) WHERE deleted_at IS NULL;

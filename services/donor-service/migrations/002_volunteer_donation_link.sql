ALTER TABLE donations ADD COLUMN IF NOT EXISTS volunteer_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS idx_donations_volunteer_id
  ON donations(volunteer_id) WHERE volunteer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_donors_city_available
  ON donors(city, is_available) WHERE deleted_at IS NULL;

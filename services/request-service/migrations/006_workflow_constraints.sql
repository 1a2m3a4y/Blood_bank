ALTER TABLE blood_requests ALTER COLUMN units_requested SET NOT NULL;
ALTER TABLE blood_requests ADD CONSTRAINT blood_requests_workflow_units_check
  CHECK (units_requested BETWEEN 1 AND 20) NOT VALID;
ALTER TABLE blood_requests ADD CONSTRAINT blood_requests_workflow_component_check
  CHECK (component IN ('WHOLE_BLOOD','PACKED_RED_CELLS','PLATELETS','PLASMA')) NOT VALID;
CREATE INDEX IF NOT EXISTS idx_requests_bank_status_created
  ON blood_requests(blood_bank_id,status,created_at DESC);

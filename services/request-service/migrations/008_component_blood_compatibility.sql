-- Keep component compatibility separate from the red-cell-only legacy table.
CREATE TABLE IF NOT EXISTS component_blood_compatibility (
  component TEXT NOT NULL CHECK (component IN ('WHOLE_BLOOD','PACKED_RED_CELLS','PLATELETS','PLASMA')),
  recipient_group TEXT NOT NULL CHECK (recipient_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  donor_group TEXT NOT NULL CHECK (donor_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  PRIMARY KEY (component, recipient_group, donor_group)
);

-- Packed red cells use the established ABO/Rh red-cell compatibility matrix.
INSERT INTO component_blood_compatibility (component, recipient_group, donor_group)
SELECT 'PACKED_RED_CELLS', recipient_group, donor_group
FROM blood_compatibility
ON CONFLICT DO NOTHING;

-- Whole blood, platelets, and plasma use exact ABO/Rh matches for automated
-- donor discovery. This intentionally conservative shortlist avoids applying
-- red-cell rules to other components; the blood bank still confirms suitability.
INSERT INTO component_blood_compatibility (component, recipient_group, donor_group)
SELECT component, blood_group, blood_group
FROM unnest(ARRAY['WHOLE_BLOOD','PLATELETS','PLASMA']::TEXT[]) AS component
CROSS JOIN unnest(ARRAY['O-','O+','A-','A+','B-','B+','AB-','AB+']::TEXT[]) AS blood_group
ON CONFLICT DO NOTHING;

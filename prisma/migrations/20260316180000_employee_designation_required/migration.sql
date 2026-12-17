-- Designation is required for every employee (API already enforced on create).
UPDATE "employees"
SET "designation" = 'Staff'
WHERE "designation" IS NULL OR btrim("designation") = '';

ALTER TABLE "employees"
  ALTER COLUMN "designation" SET NOT NULL;

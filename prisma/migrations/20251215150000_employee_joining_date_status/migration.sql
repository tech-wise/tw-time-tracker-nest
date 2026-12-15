-- Existing rows get a placeholder: the day they were created and PERMANENT. Correct them with PATCH /employees/{id}.
ALTER TABLE "employees" ADD COLUMN "joining_date" DATE;
ALTER TABLE "employees" ADD COLUMN "employment_status" VARCHAR(20);

UPDATE "employees" SET "joining_date" = ("created_at" AT TIME ZONE 'UTC')::date, "employment_status" = 'PERMANENT';

ALTER TABLE "employees" ALTER COLUMN "joining_date" SET NOT NULL;
ALTER TABLE "employees" ALTER COLUMN "employment_status" SET NOT NULL;
ALTER TABLE "employees" ADD CONSTRAINT "employees_employment_status_check" CHECK ("employment_status" IN ('PERMANENT', 'CONTRACT', 'PROBATION'));

-- The emergency contact's names become optional. Existing contacts keep their names.
ALTER TABLE "employee_emergency_contacts"
  ALTER COLUMN "first_name" DROP NOT NULL,
  ALTER COLUMN "last_name" DROP NOT NULL;

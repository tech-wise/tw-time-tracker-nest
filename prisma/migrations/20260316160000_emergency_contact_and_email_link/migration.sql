-- Fail when a linked login email does not match the employee email (required before dropping user_id).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "employees" e
    JOIN "users" u ON u."id" = e."user_id"
    WHERE e."user_id" IS NOT NULL
      AND lower(u."email") <> lower(e."email")
  ) THEN
    RAISE EXCEPTION 'employees.user_id email mismatch: every linked user.email must equal employee.email before migration';
  END IF;
END $$;

-- Emergency contact (1:1 with employee).
CREATE TABLE "employee_emergency_contacts" (
  "id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "first_name" VARCHAR(100) NOT NULL,
  "last_name" VARCHAR(100) NOT NULL,
  "phone_number" VARCHAR(20) NOT NULL,
  "contact_employee_code" VARCHAR(20),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "employee_emergency_contacts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "employee_emergency_contacts_employee_id_key" ON "employee_emergency_contacts"("employee_id");

ALTER TABLE "employee_emergency_contacts"
  ADD CONSTRAINT "employee_emergency_contacts_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Drop employees.user_id; link User → Employee by email instead.
ALTER TABLE "employees" DROP CONSTRAINT IF EXISTS "employees_user_id_fkey";
DROP INDEX IF EXISTS "employees_user_id_key";
ALTER TABLE "employees" DROP COLUMN IF EXISTS "user_id";

ALTER TABLE "users"
  ADD CONSTRAINT "users_email_employee_email_fkey"
  FOREIGN KEY ("email") REFERENCES "employees"("email") ON DELETE RESTRICT ON UPDATE CASCADE;

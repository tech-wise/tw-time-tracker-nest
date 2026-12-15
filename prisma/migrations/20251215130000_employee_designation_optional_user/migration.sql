-- An employee can exist before it has a user account.
ALTER TABLE "employees" ALTER COLUMN "user_id" DROP NOT NULL;

-- Deleting a user leaves the employee in place.
ALTER TABLE "employees" DROP CONSTRAINT "employees_user_id_fkey";
ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Free-text job title.
ALTER TABLE "employees" ADD COLUMN "designation" VARCHAR(100);

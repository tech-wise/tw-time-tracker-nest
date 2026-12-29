-- Optional relationship of the emergency contact to the employee. Existing contacts keep NULL.
ALTER TABLE "employee_emergency_contacts" ADD COLUMN "relationship" VARCHAR(20);

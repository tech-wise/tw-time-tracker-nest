-- Whole number each employee uses as the user ID on the attendance machine.
CREATE SEQUENCE "employees_employee_number_seq" AS INTEGER;

ALTER TABLE "employees" ADD COLUMN "employee_number" INTEGER;

-- Existing employees are numbered from 1 in the order they were added.
UPDATE "employees"
SET "employee_number" = "ordered"."number"
FROM (
    SELECT "id", ROW_NUMBER() OVER (ORDER BY "created_at", "employee_id") AS "number"
    FROM "employees"
) AS "ordered"
WHERE "employees"."id" = "ordered"."id";

-- The next employee continues after the highest number.
SELECT setval('"employees_employee_number_seq"', COALESCE(MAX("employee_number"), 0) + 1, false) FROM "employees";

ALTER TABLE "employees"
    ALTER COLUMN "employee_number" SET DEFAULT nextval('"employees_employee_number_seq"'),
    ALTER COLUMN "employee_number" SET NOT NULL;

ALTER SEQUENCE "employees_employee_number_seq" OWNED BY "employees"."employee_number";

-- CreateIndex
CREATE UNIQUE INDEX "employees_employee_number_key" ON "employees"("employee_number");

-- Two leaving statuses join the list.
ALTER TABLE "employees" DROP CONSTRAINT "employees_employment_status_check";
ALTER TABLE "employees" ADD CONSTRAINT "employees_employment_status_check" CHECK ("employment_status" IN ('PERMANENT', 'CONTRACT', 'PROBATION', 'TERMINATED', 'RESIGNED'));

-- One row per status change. "employees.employment_status" always equals the newest row's status.
CREATE TABLE "employee_status_history" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "from_status" VARCHAR(20),
    "status" VARCHAR(20) NOT NULL,
    "effective_date" DATE NOT NULL,
    "reason" VARCHAR(255),
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_status_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "employee_status_history_status_check" CHECK ("status" IN ('PERMANENT', 'CONTRACT', 'PROBATION', 'TERMINATED', 'RESIGNED')),
    CONSTRAINT "employee_status_history_from_status_check" CHECK ("from_status" IS NULL OR "from_status" IN ('PERMANENT', 'CONTRACT', 'PROBATION', 'TERMINATED', 'RESIGNED'))
);

CREATE INDEX "employee_status_history_employee_id_effective_date_idx" ON "employee_status_history"("employee_id", "effective_date");

ALTER TABLE "employee_status_history" ADD CONSTRAINT "employee_status_history_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employee_status_history" ADD CONSTRAINT "employee_status_history_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Every existing employee gets the opening row: the current status from the joining date.
INSERT INTO "employee_status_history" ("id", "employee_id", "from_status", "status", "effective_date", "reason")
SELECT gen_random_uuid(), "id", NULL, "employment_status", "joining_date", 'Opening status' FROM "employees";

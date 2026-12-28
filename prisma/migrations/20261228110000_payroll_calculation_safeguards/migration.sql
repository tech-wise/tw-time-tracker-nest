-- Existing drafts have no fingerprint, so they must be recalculated before they can be finalized.
ALTER TABLE "payroll_periods" ADD COLUMN "calculation_fingerprint" CHAR(64);

CREATE TABLE "payroll_skipped_employees" (
    "payroll_period_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "reason" VARCHAR(30) NOT NULL,

    CONSTRAINT "payroll_skipped_employees_pkey" PRIMARY KEY ("payroll_period_id", "employee_id"),
    CONSTRAINT "payroll_skipped_employees_reason_check" CHECK ("reason" IN ('NO_SALARY_RATE', 'EXCLUDED_FROM_PAYROLL'))
);

CREATE INDEX "payroll_skipped_employees_employee_id_idx" ON "payroll_skipped_employees"("employee_id");

ALTER TABLE "payroll_skipped_employees" ADD CONSTRAINT "payroll_skipped_employees_payroll_period_id_fkey" FOREIGN KEY ("payroll_period_id") REFERENCES "payroll_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll_skipped_employees" ADD CONSTRAINT "payroll_skipped_employees_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

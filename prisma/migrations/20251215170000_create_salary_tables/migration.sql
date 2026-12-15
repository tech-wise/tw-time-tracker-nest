-- Salary lives in its own tables. No salary column exists on users, employees, or attendance.
CREATE TABLE "salary_rates" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "set_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salary_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "salary_rates_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "salary_rates_currency_code_check" CHECK ("currency_code" ~ '^[A-Z]{3}$'),
    CONSTRAINT "salary_rates_period_check" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from")
);

CREATE INDEX "salary_rates_employee_id_effective_from_idx" ON "salary_rates"("employee_id", "effective_from");
-- One open rate per employee.
CREATE UNIQUE INDEX "salary_rates_one_open_per_employee_idx" ON "salary_rates"("employee_id") WHERE "effective_to" IS NULL;

CREATE TABLE "payroll_periods" (
    "id" UUID NOT NULL,
    "year" SMALLINT NOT NULL,
    "month" SMALLINT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    "finalized_at" TIMESTAMPTZ(6),
    "finalized_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_periods_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payroll_periods_month_check" CHECK ("month" BETWEEN 1 AND 12),
    CONSTRAINT "payroll_periods_status_check" CHECK ("status" IN ('DRAFT', 'FINALIZED'))
);

CREATE UNIQUE INDEX "payroll_periods_year_month_key" ON "payroll_periods"("year", "month");

CREATE TABLE "payslips" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "payroll_period_id" UUID NOT NULL,
    "salary_rate_id" UUID NOT NULL,
    "base_amount" DECIMAL(12,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "working_days" DECIMAL(4,1) NOT NULL,
    "payable_days" DECIMAL(4,1) NOT NULL,
    "unpaid_days" DECIMAL(4,1) NOT NULL,
    "net_amount" DECIMAL(12,2) NOT NULL,
    "calculated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payslips_employee_id_payroll_period_id_key" ON "payslips"("employee_id", "payroll_period_id");
CREATE INDEX "payslips_payroll_period_id_idx" ON "payslips"("payroll_period_id");

ALTER TABLE "salary_rates" ADD CONSTRAINT "salary_rates_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "salary_rates" ADD CONSTRAINT "salary_rates_set_by_user_id_fkey" FOREIGN KEY ("set_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_finalized_by_user_id_fkey" FOREIGN KEY ("finalized_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_payroll_period_id_fkey" FOREIGN KEY ("payroll_period_id") REFERENCES "payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_salary_rate_id_fkey" FOREIGN KEY ("salary_rate_id") REFERENCES "salary_rates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

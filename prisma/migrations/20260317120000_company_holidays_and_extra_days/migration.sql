-- Company public/company holidays (non-working days beyond weekends).
CREATE TABLE "company_holidays" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "company_holidays_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "company_holidays_date_key" ON "company_holidays"("date");

-- Extra days worked on weekends/holidays, persisted on payslips for audit.
ALTER TABLE "payslips" ADD COLUMN "extra_days" DECIMAL(4,1) NOT NULL DEFAULT 0;

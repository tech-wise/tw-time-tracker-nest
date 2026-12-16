-- Permanent exceptions use NULL ends_on; temporary ones set both bounds.
CREATE TABLE "employee_exceptions" (
  "id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "type" VARCHAR(40) NOT NULL,
  "starts_on" DATE NOT NULL,
  "ends_on" DATE,
  "note" VARCHAR(255),
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "employee_exceptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "employee_exceptions_employee_id_type_idx" ON "employee_exceptions"("employee_id", "type");
CREATE INDEX "employee_exceptions_type_starts_on_ends_on_idx" ON "employee_exceptions"("type", "starts_on", "ends_on");

ALTER TABLE "employee_exceptions"
  ADD CONSTRAINT "employee_exceptions_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

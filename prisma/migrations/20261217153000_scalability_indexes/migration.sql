-- Indexes that help dashboard/payroll filters, auth cleanup, and job claim lookups.
CREATE INDEX IF NOT EXISTS "employees_employment_status_idx" ON "employees"("employment_status");
CREATE INDEX IF NOT EXISTS "login_attempts_created_at_idx" ON "login_attempts"("created_at");
CREATE INDEX IF NOT EXISTS "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");
CREATE INDEX IF NOT EXISTS "job_runs_queue_status_next_retry_at_idx" ON "job_runs"("queue", "status", "next_retry_at");
CREATE INDEX IF NOT EXISTS "job_runs_finished_at_idx" ON "job_runs"("finished_at");

-- Trigram indexes for ILIKE '%term%' employee search (attendance log joins employees too).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS "employees_first_name_trgm_idx" ON "employees" USING gin ("first_name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "employees_last_name_trgm_idx" ON "employees" USING gin ("last_name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "employees_email_trgm_idx" ON "employees" USING gin ("email" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "employees_employee_id_trgm_idx" ON "employees" USING gin ("employee_id" gin_trgm_ops);

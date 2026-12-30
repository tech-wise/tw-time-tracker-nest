-- Singleton machine attendance rules for device punches and dashboard late counts.
CREATE TABLE "machine_attendance_rules" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "late_after" VARCHAR(5) NOT NULL,
  "half_day_min_hours" INTEGER NOT NULL,
  "full_day_min_hours" INTEGER NOT NULL,
  "late_arrival_after" VARCHAR(5) NOT NULL,
  "repeat_scan_minutes" INTEGER NOT NULL,
  "edit_deadline_day" INTEGER NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "machine_attendance_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "machine_attendance_rules_singleton" CHECK ("id" = 1)
);
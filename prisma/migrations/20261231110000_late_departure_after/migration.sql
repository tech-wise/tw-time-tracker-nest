-- Dashboard late-departure cutoff (check-out after this time counts as late sitting).
ALTER TABLE "machine_attendance_rules" ADD COLUMN "late_departure_after" VARCHAR(5) NOT NULL DEFAULT '18:00';
-- Dashboard overtime: minutes worked above this many hours count as overtime.
ALTER TABLE "machine_attendance_rules" ADD COLUMN "overtime_after_hours" INTEGER NOT NULL DEFAULT 9;
-- Drop the legacy CHECK first so rows can be remapped, then map statuses, then add the v2 CHECK.
ALTER TABLE "attendance_records" DROP CONSTRAINT IF EXISTS "attendance_records_status_check";

UPDATE "attendance_records"
SET "status" = CASE "status"
  WHEN 'PRESENT' THEN 'FULL_ONSITE'
  WHEN 'WORK_FROM_HOME' THEN 'FULL_WFH'
  WHEN 'HALF_DAY_ON_SITE' THEN 'HALF_ONSITE'
  WHEN 'HALF_DAY_WORK_FROM_HOME' THEN 'HALF_WFH'
  WHEN 'HALF_DAY' THEN 'HALF_ONSITE'
  WHEN 'LEAVE' THEN 'LEAVE'
  ELSE "status"
END;

ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_status_check" CHECK (
  "status" IN (
    'FULL_ONSITE',
    'HALF_ONSITE',
    'HALF_WFH',
    'FULL_WFH',
    'LEAVE',
    'HALF_ONSITE_HALF_WFH'
  )
);

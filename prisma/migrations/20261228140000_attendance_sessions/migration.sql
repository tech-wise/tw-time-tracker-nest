-- Device check-in/check-out sessions alongside attendance_records. attendance_records itself is unchanged.
CREATE TABLE "attendance_sessions" (
    "id" UUID NOT NULL,
    "attendance_record_id" UUID NOT NULL,
    "check_in_at" TIMESTAMPTZ(6) NOT NULL,
    "check_out_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "attendance_sessions_attendance_record_id_check_in_at_key" ON "attendance_sessions"("attendance_record_id", "check_in_at");

-- At most one open session per attendance day.
CREATE UNIQUE INDEX "attendance_sessions_attendance_record_id_open_key"
  ON "attendance_sessions"("attendance_record_id")
  WHERE "check_out_at" IS NULL;

ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_attendance_record_id_fkey" FOREIGN KEY ("attendance_record_id") REFERENCES "attendance_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing device days become one session each.
INSERT INTO "attendance_sessions" ("id", "attendance_record_id", "check_in_at", "check_out_at", "created_at", "updated_at")
SELECT gen_random_uuid(), "id", "check_in_at", "check_out_at", "created_at", "updated_at"
FROM "attendance_records"
WHERE "source" = 'DEVICE' AND "check_in_at" IS NOT NULL;

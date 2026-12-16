-- Admin/CEO comments on an attendance record. Removed with the attendance row.
CREATE TABLE "attendance_comments" (
    "id" UUID NOT NULL,
    "attendance_record_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_comments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "attendance_comments_attendance_record_id_created_at_idx" ON "attendance_comments"("attendance_record_id", "created_at");
CREATE INDEX "attendance_comments_author_id_idx" ON "attendance_comments"("author_id");

ALTER TABLE "attendance_comments" ADD CONSTRAINT "attendance_comments_attendance_record_id_fkey" FOREIGN KEY ("attendance_record_id") REFERENCES "attendance_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_comments" ADD CONSTRAINT "attendance_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

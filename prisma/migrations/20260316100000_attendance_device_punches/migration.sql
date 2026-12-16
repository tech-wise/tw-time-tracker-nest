-- AlterTable
ALTER TABLE "attendance_records" ADD COLUMN "check_in_at" TIMESTAMPTZ(6);
ALTER TABLE "attendance_records" ADD COLUMN "check_out_at" TIMESTAMPTZ(6);

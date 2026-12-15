// Purpose: Turn an attendance status code into the label people read.
// Boundary: Pure lookup. The codes live in types/ and the rule for which code applies is the caller's.
import { ATTENDANCE_STATUSES, AttendanceStatus, AttendanceStatusOption } from "../types";

const LABELS: Record<AttendanceStatus, string> = {
  PRESENT: "Present, on site",
  WORK_FROM_HOME: "Work from home",
  LEAVE: "On leave",
  HALF_DAY: "Half day",
  HALF_DAY_WORK_FROM_HOME: "Half day, work from home",
  HALF_DAY_ON_SITE: "Half day, on site",
};

export function labelFor(status: AttendanceStatus): string {
  return LABELS[status];
}

// Every status with its label, in the order the codes are declared.
export function statusOptions(): AttendanceStatusOption[] {
  return ATTENDANCE_STATUSES.map((status) => ({ status, label: LABELS[status] }));
}

// Purpose: Turn an attendance status code into the label people read.
// Boundary: Pure lookup. The codes live in types/ and the rule for which code applies is the caller's.
import { ATTENDANCE_STATUSES, AttendanceStatus, AttendanceStatusOption } from "../types";

const LABELS: Record<AttendanceStatus, string> = {
  FULL_ONSITE: "Full on-site",
  HALF_ONSITE: "Half on-site",
  HALF_WFH: "Half WFH",
  FULL_WFH: "Full WFH",
  LEAVE: "Leave",
  HALF_ONSITE_HALF_WFH: "Half on-site / half WFH",
};

export function labelFor(status: AttendanceStatus): string {
  return LABELS[status];
}

// Every status with its label, in the order the codes are declared.
export function statusOptions(): AttendanceStatusOption[] {
  return ATTENDANCE_STATUSES.map((status) => ({ status, label: LABELS[status] }));
}

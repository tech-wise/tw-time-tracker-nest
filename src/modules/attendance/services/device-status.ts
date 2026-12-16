// Purpose: Turn biometric check-in and check-out wall-clock minutes into an attendance status using ATTENDANCE_RULES cutoffs.
// Boundary: Pure. DEVICE punches only — never used for admin MANUAL marks. No database and no clock. Callers supply minutes-from-midnight in the company time zone.
import { AttendanceStatus } from "../types";

export type DeviceAttendanceRules = {
  // First punch after this minute counts as late (half day until rules say leave).
  lateAfterMinutes: number;
  // Second punch before this minute counts as early leave (half day unless duration is leave).
  earlyLeaveBeforeMinutes: number;
  // An in/out span at most this long is leave for the day.
  minDurationMinutes: number;
};

// With only an in punch: late → HALF_DAY, otherwise PRESENT. With both: short span → LEAVE, else late or early → HALF_DAY, else PRESENT.
export function deriveDeviceStatus(checkInMinutes: number, checkOutMinutes: number | null, rules: DeviceAttendanceRules): AttendanceStatus {
  if (checkOutMinutes === null) {
    return checkInMinutes > rules.lateAfterMinutes ? "HALF_DAY" : "PRESENT";
  }
  const duration = checkOutMinutes - checkInMinutes;
  if (duration <= rules.minDurationMinutes) {
    return "LEAVE";
  }
  if (checkInMinutes > rules.lateAfterMinutes || checkOutMinutes < rules.earlyLeaveBeforeMinutes) {
    return "HALF_DAY";
  }
  return "PRESENT";
}

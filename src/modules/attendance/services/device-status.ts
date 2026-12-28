// Purpose: Turn a biometric day's check-in and check-out into an attendance status using MACHINE_ATTENDANCE_RULES.
// Boundary: Pure. DEVICE punches only — never used for admin MANUAL marks. No database and no clock. Callers supply the instants and the company time zone.
import { minutesInZone } from "../../../common/calendar";
import { parseClockTime } from "../../../config/attendance.config";
import { MACHINE_ATTENDANCE_RULES } from "../../../config/machine-attendance.rules";
import { AttendanceStatus } from "../types";

export type DeviceAttendanceRules = Pick<
  typeof MACHINE_ATTENDANCE_RULES,
  "leaveMaxHours" | "lateArrivalAfter" | "lateArrivalFullDayHours" | "earlyLeaveUntil" | "shortDayMaxHours"
>;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

// Milliseconds since midnight on the company wall clock.
function wallClockMs(instant: Date, timeZone: string): number {
  return minutesInZone(instant, timeZone) * MINUTE_MS + instant.getUTCSeconds() * 1000 + instant.getUTCMilliseconds();
}

function cutoffMs(name: string, value: string): number {
  return parseClockTime(`MACHINE_ATTENDANCE_RULES.${name}`, value) * MINUTE_MS;
}

// checkOutAt is null before the first check-out. The span is the exact time between the two instants.
export function deriveDeviceStatus(
  checkInAt: Date,
  checkOutAt: Date | null,
  timeZone: string,
  rules: DeviceAttendanceRules = MACHINE_ATTENDANCE_RULES,
): AttendanceStatus {
  const late = wallClockMs(checkInAt, timeZone) > cutoffMs("lateArrivalAfter", rules.lateArrivalAfter);
  if (checkOutAt === null) {
    return late ? "HALF_ONSITE" : "FULL_ONSITE";
  }
  const durationMs = checkOutAt.getTime() - checkInAt.getTime();
  if (durationMs <= rules.leaveMaxHours * HOUR_MS) {
    return "LEAVE";
  }
  if (late) {
    return durationMs >= rules.lateArrivalFullDayHours * HOUR_MS ? "FULL_ONSITE" : "HALF_ONSITE";
  }
  const early = wallClockMs(checkOutAt, timeZone) <= cutoffMs("earlyLeaveUntil", rules.earlyLeaveUntil);
  return early && durationMs <= rules.shortDayMaxHours * HOUR_MS ? "HALF_ONSITE" : "FULL_ONSITE";
}

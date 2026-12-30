// Purpose: Turn a biometric day's check-in and check-out into an attendance status using MACHINE_ATTENDANCE_RULES.
// Boundary: Pure. DEVICE punches only — never used for admin MANUAL marks. No database and no clock. Callers supply the instants and the company time zone.
import { minutesInZone } from "../../../common/calendar";
import { parseClockTime } from "../../../config/attendance.config";
import { MACHINE_ATTENDANCE_RULES } from "../../../config/machine-attendance.rules";
import { AttendanceStatus } from "../types";

export type DurationStatusTier = "LEAVE" | "HALF" | "FULL";

export type DeviceAttendanceRules = Pick<
  typeof MACHINE_ATTENDANCE_RULES,
  "halfDayMinHours" | "fullDayMinHours" | "lateArrivalAfter"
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

function durationHoursMs(hours: number): number {
  return hours * HOUR_MS;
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
  if (durationMs < durationHoursMs(rules.halfDayMinHours)) {
    return "LEAVE";
  }
  if (durationMs < durationHoursMs(rules.fullDayMinHours)) {
    return "HALF_ONSITE";
  }
  return "FULL_ONSITE";
}

// Maps a manual attendance status to the duration band used for check-in/out validation.
export function durationTierForManualStatus(status: AttendanceStatus): DurationStatusTier {
  if (status === "LEAVE") {
    return "LEAVE";
  }
  if (status === "HALF_ONSITE" || status === "HALF_WFH" || status === "HALF_ONSITE_HALF_WFH") {
    return "HALF";
  }
  return "FULL";
}

export function durationTierFromDeviceStatus(status: AttendanceStatus): DurationStatusTier {
  if (status === "LEAVE") {
    return "LEAVE";
  }
  if (status === "HALF_ONSITE") {
    return "HALF";
  }
  return "FULL";
}
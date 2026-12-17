// Purpose: Decide when an attendance mark on a weekend or company holiday counts as an Extra Day.
// Boundary: Pure. Holidays are a Set of YYYY-MM-DD; does not load the calendar.
import { isNonWorkingDay } from "../../../common/calendar";
import { AttendanceStatus } from "../types";

/** Work marks that count as Extra Day when they fall on a non-working day. LEAVE does not. */
export const EXTRA_DAY_WORK_STATUSES: ReadonlySet<AttendanceStatus> = new Set([
  "FULL_ONSITE",
  "HALF_ONSITE",
  "FULL_WFH",
  "HALF_WFH",
  "HALF_ONSITE_HALF_WFH",
]);

export function isExtraDayWorkStatus(status: AttendanceStatus): boolean {
  return EXTRA_DAY_WORK_STATUSES.has(status);
}

/** True when the mark is a work status on a weekend or company holiday. */
export function isExtraDay(date: string, status: AttendanceStatus, holidays: ReadonlySet<string>): boolean {
  return isNonWorkingDay(date, holidays) && isExtraDayWorkStatus(status);
}

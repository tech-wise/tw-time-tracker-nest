// Purpose: Hold attendance product rules that change with HR policy, not with the deployment environment.
// Boundary: Office hours are the company day. Machine punch cutoffs live in machine-attendance.rules.ts.
// Admin MANUAL marks (PUT /employees/{id}/attendance/{date}) set the status as sent — those cutoffs are not applied.
// Manual marks still store check-in/out (default office hours when omitted, except LEAVE). Time zone and device webhook secret stay in the environment.
import { MACHINE_ATTENDANCE_RULES } from "./machine-attendance.rules";

export const ATTENDANCE_RULES = {
  // Company office day in APP_TIMEZONE (used as default check-in/out for non-LEAVE manual marks).
  officeStart: "09:00",
  officeEnd: "18:00",
  // Dashboard overtime threshold is overtimeAfterHours in machine_attendance_rules (default 9h, same as former 09:00–18:00 span).
  // Dashboard late departures use lateDepartureAfter in machine_attendance_rules (default 18:00, editable in admin UI).
  // Default employee attendance window when from/to are omitted (days before today, inclusive of today → 31 calendar days).
  defaultRangeDays: 30,
  // Hard cap on from..to span for GET employee attendance.
  maxRangeDays: 366,
  // Attendance marks, device punches, and holiday edits for a calendar day stays open through this day-of-month in the following month
  // (December days editable through 2 January; locked from 3 January).
  // Change editDeadlineDay in machine-attendance.rules.ts.
  unmarkedEditGraceDay: MACHINE_ATTENDANCE_RULES.editDeadlineDay,
  // PUT /attendance/bulk: max distinct employee ids in one request (matches list pageSize max).
  maxBulkMarkEmployees: 100,
  // Only these role slugs may add an attendance comment.
  commentAuthorRoleSlugs: ["CEO", "ADMINISTRATOR"],
  // Authors may delete their own comment only within this many hours of createdAt.
  ownCommentDeleteWindowHours: 24,
} satisfies {
  officeStart: string;
  officeEnd: string;
  defaultRangeDays: number;
  maxRangeDays: number;
  unmarkedEditGraceDay: number;
  maxBulkMarkEmployees: number;
  commentAuthorRoleSlugs: readonly string[];
  ownCommentDeleteWindowHours: number;
};

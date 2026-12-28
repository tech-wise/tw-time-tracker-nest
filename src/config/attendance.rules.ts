// Purpose: Hold attendance product rules that change with HR policy, not with the deployment environment.
// Boundary: Office hours are the company day. lateAfter / earlyLeaveBefore / minDurationMinutes apply only to biometric DEVICE punches.
// Admin MANUAL marks (PUT /employees/{id}/attendance/{date}) set the status as sent — those cutoffs are not applied.
// Manual marks still store check-in/out (default office hours when omitted, except LEAVE). Time zone and device webhook secret stay in the environment.
export const ATTENDANCE_RULES = {
  // Company office day in APP_TIMEZONE (used as default check-in/out for non-LEAVE manual marks).
  officeStart: "09:00",
  officeEnd: "18:00",
  // DEVICE only: in after this wall-clock time counts as late / half day until other rules apply.
  // Dashboard "Late arrivals" uses the same cutoff (check-in past 09:15).
  lateAfter: "09:15",
  // Dashboard overtime: labour beyond 9 hours (check-out minus check-in). A late arrival that leaves late is not overtime unless the day exceeds 9 hours.
  // Dashboard late departures: check-out after officeEnd (past 18:00), including a late arrival that stays late.
  // DEVICE only: out before this wall-clock time counts as half day unless the span is leave.
  earlyLeaveBefore: "18:00",
  // DEVICE only: in/out span at most this many minutes counts as leave for the day.
  minDurationMinutes: 120,
  // DEVICE only: a punch within this many minutes of check-in is a repeat scan and is ignored.
  repeatScanMinutes: 5,
  // Default employee attendance window when from/to are omitted (days before today, inclusive of today → 31 calendar days).
  defaultRangeDays: 30,
  // Hard cap on from..to span for GET employee attendance.
  maxRangeDays: 366,
  // Attendance marks, device punches, and holiday edits for a calendar day stays open through this day-of-month in the following month
  // (December days editable through 2 January; locked from 3 January).
  unmarkedEditGraceDay: 2,
  // PUT /attendance/bulk: max distinct employee ids in one request (matches list pageSize max).
  maxBulkMarkEmployees: 100,
  // Only these role slugs may add an attendance comment.
  commentAuthorRoleSlugs: ["CEO", "ADMINISTRATOR"],
  // Authors may delete their own comment only within this many hours of createdAt.
  ownCommentDeleteWindowHours: 24,
} satisfies {
  officeStart: string;
  officeEnd: string;
  lateAfter: string;
  earlyLeaveBefore: string;
  minDurationMinutes: number;
  repeatScanMinutes: number;
  defaultRangeDays: number;
  maxRangeDays: number;
  unmarkedEditGraceDay: number;
  maxBulkMarkEmployees: number;
  commentAuthorRoleSlugs: readonly string[];
  ownCommentDeleteWindowHours: number;
};

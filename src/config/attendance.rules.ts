// Purpose: Hold attendance product rules that change with HR policy, not with the deployment environment.
// Boundary: lateAfter / earlyLeaveBefore / minDurationMinutes apply only to biometric DEVICE punches.
// Admin MANUAL marks (PUT /employees/{id}/attendance/{date}) set the status as sent — those cutoffs are not applied.
// Time zone and device webhook secret stay in the environment.
export const ATTENDANCE_RULES = {
  // DEVICE only: in after this wall-clock time (APP_TIMEZONE) counts as half day until other rules apply.
  lateAfter: "11:00",
  // DEVICE only: out before this wall-clock time counts as half day unless the span is leave.
  earlyLeaveBefore: "16:30",
  // DEVICE only: in/out span at most this many minutes counts as leave for the day.
  minDurationMinutes: 120,
  // Default employee attendance window when from/to are omitted (days before today, inclusive of today → 31 calendar days).
  defaultRangeDays: 30,
  // Hard cap on from..to span for GET employee attendance.
  maxRangeDays: 366,
} satisfies {
  lateAfter: string;
  earlyLeaveBefore: string;
  minDurationMinutes: number;
  defaultRangeDays: number;
  maxRangeDays: number;
};

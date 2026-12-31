// Purpose: Default machine attendance rules for the database seed and cold-start fallback before the singleton row loads.
// Boundary: Values only. Runtime rules come from machine_attendance_rules (MachineAttendanceRulesService). Logic is in device-status.ts.
//
// Which value to change:
//   - Dashboard late arrival count: lateAfter
//   - Dashboard late departure count: lateDepartureAfter
//   - Dashboard overtime threshold (hours at site before extra minutes count): overtimeAfterHours
//   - Completed day shorter than this is leave: halfDayMinHours
//   - Half day: span ≥ halfDayMinHours and < fullDayMinHours
//   - Full day minimum duration: fullDayMinHours
//   - Check-in with no check-out yet: lateArrivalAfter
//   - API punch dedupe (not editable in admin UI; K50 handles repeats on device): repeatScanMinutes
//   - Last day to edit last month's attendance: editDeadlineDay
//
// Times are 24-hour "HH:MM" in APP_TIMEZONE (Asia/Karachi). A day's length runs from the first check-in to the latest check-out.
export const MACHINE_ATTENDANCE_RULES = {
  // Only for the dashboard late count: a check-in after this time is counted as late. It does not change any status.
  lateAfter: "09:30",
  // Only for the dashboard late-departure card: a check-out after this time counts as late sitting. It does not change attendance status.
  lateDepartureAfter: "18:00",
  // Dashboard overtime: (check-out − check-in) above this many hours counts as overtime (default matches former 09:00–18:00 span).
  overtimeAfterHours: 9,
  // A completed day shorter than this is leave (< halfDayMinHours).
  halfDayMinHours: 3,
  // A completed day this long or longer is a full day (≥ fullDayMinHours). From halfDayMinHours up to this is half day.
  fullDayMinHours: 6,
  // The arrival time after which the first check-in is provisionally a half day when there is no check-out yet.
  lateArrivalAfter: "11:00",
  // Server-side dedupe window for webhook/API punches only (fixed; not exposed in attendance rules UI).
  repeatScanMinutes: 5,
  // Last month's attendance can be changed through this day of the next month. Also applies to manual marks and holiday edits.
  editDeadlineDay: 2,
};
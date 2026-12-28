// Purpose: Hold the times and durations used for attendance machine punches and the dashboard late count.
// Boundary: Values only. The logic is in src/modules/attendance/services/device-status.ts. Restart the API after a change.
//
// Which value to change:
//   - Dashboard late count: lateAfter
//   - Day counted as leave: leaveMaxHours
//   - Half day for a late check-in: lateArrivalAfter
//   - Late check-in that still earns a full day: lateArrivalFullDayHours
//   - Leaving early: earlyLeaveUntil and shortDayMaxHours
//   - Check-in with no check-out yet: lateArrivalAfter
//   - Ignored double scans: repeatScanMinutes
//   - Last day to edit last month's attendance: editDeadlineDay
//
// Times are 24-hour "HH:MM" in APP_TIMEZONE (Asia/Karachi). A day's length runs from the first check-in to the latest check-out.
export const MACHINE_ATTENDANCE_RULES = {
  // Only for the dashboard late count: a check-in after this time is counted as late. It does not change any status.
  lateAfter: "09:30",
  // A day this long or shorter is leave.
  leaveMaxHours: 2,
  // The arrival time after which the first check-in is marked as a half day.
  lateArrivalAfter: "11:00",
  // A late arrival becomes a full day when the day is at least this long.
  lateArrivalFullDayHours: 8,
  // Leaving at or before this time is early.
  earlyLeaveUntil: "16:00",
  // An on-time arrival that leaves early is a half day when the day is this long or shorter.
  shortDayMaxHours: 6,
  // A scan this soon after the previous one is ignored.
  repeatScanMinutes: 5,
  // Last month's attendance can be changed through this day of the next month. Also applies to manual marks and holiday edits.
  editDeadlineDay: 2,
};

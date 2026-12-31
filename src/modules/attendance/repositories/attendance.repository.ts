// Purpose: List the database operations attendance services may call.
// Boundary: No SQL. PrismaAttendanceRepository is the only implementation and delegates to the Prisma query files. Day-board, unmarked, dashboard card, and insight paths join employees in SQL so filters/aggregates stay in the database.
import {
  AddAttendanceCommentCommand,
  AttendanceCommentView,
  AttendanceLogQuery,
  AttendanceRecordView,
  AttendanceSessionView,
  AttendanceStatus,
  DailyAttendanceEmployee,
  MarkAttendanceWrite,
  UpdateAttendanceCommentCommand,
} from "../types";

export type AttendanceLogListResult = {
  items: Array<{ employee: DailyAttendanceEmployee; record: AttendanceRecordView }>;
  total: number;
};

/** Pre-aggregated dashboard card counts for one from..to window (SQL-side). */
export type DashboardPeriodAggregate = {
  rosterCount: number;
  /** Expected working employee-days in the window, skipping days before each employee's joining date and unmarked days covered by an ATTENDANCE_WITHOUT_TIMES exception. */
  expectedSlots: number;
  presentCount: number;
  presentPeople: number;
  onLeaveCount: number;
  onLeavePeople: number;
  wfhCount: number;
  wfhPeople: number;
  lateCount: number;
  latePeople: number;
  timedCount: number;
  onTimeCount: number;
  /** Attendance rows whose date is an expected working day on or after the employee's joining date. */
  markedOnExpectedDays: number;
  unmarkedPeople: number;
  extraDaysCount: number;
  extraDaysPeople: number;
  overtimeCount: number;
  overtimePeople: number;
  overtimeMinutes: number;
  lateSittingCount: number;
  lateSittingPeople: number;
};

export type LeanAttendanceMark = {
  employeeId: string;
  date: string;
  status: AttendanceStatus;
};

export type UnmarkedEmployeeListResult = {
  items: Array<{ employee: DailyAttendanceEmployee; unmarkedDates: string[] }>;
  total: number;
};

export type DashboardInsightDailyRow = {
  date: string;
  averageArrivalMinutes: number | null;
  averageDepartureMinutes: number | null;
  averageDurationMinutes: number | null;
  sampleSize: number;
};

export type DashboardInsightAggregate = {
  averageArrivalMinutes: number | null;
  averageDepartureMinutes: number | null;
  averageDurationMinutes: number | null;
  daily: DashboardInsightDailyRow[];
};

export type DashboardInsightEmployeeRow = {
  employee: DailyAttendanceEmployee;
  valueMinutes: number;
};

export type DevicePunchWrite = {
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  // Null when the day is stored without times.
  checkInAt: Date | null;
  checkOutAt: Date | null;
  // The device row the caller read, or null when the day was unmarked.
  previous: { checkInAt: Date | null; checkOutAt: Date | null } | null;
  // The stored sessions the caller read, oldest first.
  previousSessions: AttendanceSessionView[];
  // A device day stored without sessions. Written as the first session before `session` is applied.
  legacySession?: { checkInAt: Date; checkOutAt: Date | null };
  // OPEN starts a session; CLOSE ends the open one; null stores the day without a session.
  session: { kind: "OPEN"; checkInAt: Date } | { kind: "CLOSE"; checkOutAt: Date } | null;
};

export abstract class AttendanceRepository {
  abstract upsert(command: MarkAttendanceWrite): Promise<AttendanceRecordView>;
  abstract remove(employeeId: string, date: string): Promise<boolean>;
  abstract listForEmployee(employeeId: string, from: string, to: string): Promise<AttendanceRecordView[]>;
  // Marks for many employees in one range query (empty ids → empty result).
  abstract listForEmployees(employeeIds: string[], from: string, to: string): Promise<AttendanceRecordView[]>;
  // Lean marks for payroll / unmarked: employeeId + date + status only (no marker join).
  abstract listLeanStatusMarks(employeeIds: string[], from: string, to: string): Promise<LeanAttendanceMark[]>;
  abstract listOnDate(employeeIds: string[], date: string): Promise<AttendanceRecordView[]>;
  // Day board with optional status filter — pagination and total are correct in SQL.
  abstract listDailyBoard(query: {
    date: string;
    page: number;
    pageSize: number;
    departmentId?: string;
    departmentIds?: string[];
    employeeIds?: string[];
    statuses?: readonly AttendanceStatus[];
    search?: string;
  }): Promise<{ items: Array<{ employee: DailyAttendanceEmployee; record: AttendanceRecordView | null }>; total: number }>;
  // Unmarked employee-date rows (anti-join), paginated. Days covered by an ATTENDANCE_WITHOUT_TIMES exception are left out.
  abstract listUnmarkedEmployees(query: {
    from: string;
    to: string;
    expectedDays: readonly string[];
    page: number;
    pageSize: number;
    departmentIds?: string[];
    employeeIds?: string[];
    search?: string;
    sortBy?: string;
    sortDir?: string;
  }): Promise<UnmarkedEmployeeListResult>;
  // One page of dashboard card drill-down rows, plus the full matching count.
  abstract listDashboardCardRows(query: {
    card: string;
    from: string;
    to: string;
    expectedDays: readonly string[];
    holidayDays: readonly string[];
    timeZone: string;
    lateAfterMinutes: number;
    lateDepartureAfterMinutes: number;
    overtimeThresholdMinutes: number;
    page: number;
    pageSize: number;
    sortBy?: string;
    sortDir?: string;
  }): Promise<{
    total: number;
    items: Array<{
      employee: DailyAttendanceEmployee;
      date: string | null;
      detail: string | null;
      status?: AttendanceStatus | null;
      arrivalMinutes?: number | null;
      departureMinutes?: number | null;
      overtimeMinutes?: number | null;
    }>;
  }>;
  // Insight medians by day + overall (percentile_cont in SQL).
  abstract aggregateInsightSeries(query: {
    from: string;
    to: string;
    workingDays: readonly string[];
    timeZone: string;
  }): Promise<DashboardInsightAggregate>;
  // One page of per-employee insight medians, sorted ascending, plus the full matching count.
  abstract listInsightEmployeeAverages(query: {
    from: string;
    to: string;
    metric: "arrival" | "departure" | "duration";
    timeZone: string;
    page: number;
    pageSize: number;
    sortBy?: string;
    sortDir?: string;
  }): Promise<{ total: number; items: DashboardInsightEmployeeRow[] }>;
  // Marked attendance rows in a date range, newest day first, with employee + department for the log screen.
  abstract listLog(
    query: AttendanceLogQuery & {
      excludeEmploymentStatuses?: readonly string[];
      excludeEmployeeIds?: readonly string[];
    },
  ): Promise<AttendanceLogListResult>;
  // All marked rows in a date range (no pagination), for dashboard aggregates.
  abstract listInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceLogListResult["items"]>;
  // Lean range load for dashboard cards/insights: no marker join and no employee payload.
  abstract listMarksInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceRecordView[]>;
  // One SQL aggregate for dashboard summary cards (no row materialization in Node).
  abstract aggregateDashboardPeriod(query: {
    from: string;
    to: string;
    expectedDays: readonly string[];
    holidayDays: readonly string[];
    timeZone: string;
    lateAfterMinutes: number;
    lateDepartureAfterMinutes: number;
    overtimeThresholdMinutes: number;
  }): Promise<DashboardPeriodAggregate>;
  // Extra-day marks with employee payload (for the summary chart), newest first.
  // Omit limit to return every Extra Day mark in the range.
  abstract listExtraDayMarks(query: {
    from: string;
    to: string;
    holidayDays: readonly string[];
    limit?: number;
  }): Promise<AttendanceLogListResult["items"]>;
  // Null when the employee has no mark for that date.
  abstract findOnDate(employeeId: string, date: string): Promise<AttendanceRecordView | null>;
  // Creates or updates the device mark for the day and its session, if any, together. Fails when the day or its sessions changed since they were read, including a MANUAL mark.
  abstract writeDevicePunch(command: DevicePunchWrite): Promise<AttendanceRecordView>;
  // Device sessions for that employee and date, oldest first. Empty when there are none.
  abstract listSessions(employeeId: string, date: string): Promise<AttendanceSessionView[]>;
  // Null when there is no attendance row for that employee and date.
  abstract findRecordId(employeeId: string, date: string): Promise<string | null>;
  abstract addComment(command: AddAttendanceCommentCommand & { attendanceRecordId: string }): Promise<AttendanceCommentView>;
  abstract listComments(attendanceRecordId: string): Promise<AttendanceCommentView[]>;
  abstract findCommentById(commentId: string): Promise<AttendanceCommentView | null>;
  abstract updateComment(command: UpdateAttendanceCommentCommand): Promise<AttendanceCommentView>;
  abstract removeComment(commentId: string): Promise<boolean>;
}

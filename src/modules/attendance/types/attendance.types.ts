// Purpose: Declare the attendance statuses, the stored record, and the views and commands the attendance use cases share.
// Boundary: No Prisma models and no HTTP types. Dates are plain YYYY-MM-DD strings. The employee shape comes from the employees module's public types.
import { EmployeeView } from "../../employees/types";

export const ATTENDANCE_STATUSES = [
  "FULL_ONSITE",
  "HALF_ONSITE",
  "HALF_WFH",
  "FULL_WFH",
  "LEAVE",
  "HALF_ONSITE_HALF_WFH",
] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

// MANUAL is a person marking it. DEVICE is a biometric punch (first thumb in, second thumb out).
export const ATTENDANCE_SOURCES = ["MANUAL", "DEVICE"] as const;

export type AttendanceSource = (typeof ATTENDANCE_SOURCES)[number];

export type AttendanceStatusOption = {
  status: AttendanceStatus;
  label: string;
};

export type MarkedBy = {
  id: string;
  name: string;
};

export type AttendanceRecordView = {
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  note: string | null;
  source: AttendanceSource;
  checkInAt: string | null;
  checkOutAt: string | null;
  markedBy: MarkedBy | null;
  updatedAt: string;
};

export type AttendanceEntry = AttendanceRecordView & { label: string };

export type MarkAttendanceCommand = {
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  note?: string | null;
  // Optional HH:MM wall-clock times in the company time zone. The service turns these into instants before the repository writes them.
  checkInTime?: string | null;
  checkOutTime?: string | null;
  checkInAt?: Date | null;
  checkOutAt?: Date | null;
  markedById: string;
};

// Same status/times for many employees on one calendar day (admin day grid).
export type BulkMarkAttendanceCommand = {
  date: string;
  employeeIds: readonly string[];
  status: AttendanceStatus;
  note?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  markedById: string;
};

export type BulkMarkSkipped = {
  employeeId: string;
  reason: string;
};

export type BulkMarkAttendanceResult = {
  date: string;
  items: AttendanceEntry[];
  skipped: BulkMarkSkipped[];
};

export type MarkAttendanceWrite = {
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  note?: string | null;
  markedById: string;
  checkInAt: Date | null;
  checkOutAt: Date | null;
};

export type DevicePunchCommand = {
  employeeCode?: string;
  email?: string;
  punchedAt: Date;
};

export const DEVICE_PUNCH_KINDS = ["IN", "OUT", "IGNORED"] as const;

export type DevicePunchKind = (typeof DEVICE_PUNCH_KINDS)[number];

// IGNORED is a repeat scan soon after the latest punch, or a later scan on a day stored without times; the attendance is returned unchanged.
export type DevicePunchResult = {
  punch: DevicePunchKind;
  attendance: AttendanceEntry;
};

// One device check-in/check-out pair. checkOutAt is null while the session is open.
export type AttendanceSessionView = {
  id: string;
  attendanceRecordId: string;
  checkInAt: string;
  checkOutAt: string | null;
};

export const ZKTECO_PUNCH_OUTCOMES = ["RECORDED", "UNKNOWN_USER", "DUPLICATE", "MANUAL_MARK", "IGNORED", "REFUSED"] as const;

export type ZktecoPunchOutcome = (typeof ZKTECO_PUNCH_OUTCOMES)[number];

// punchedAt is the machine wall clock as YYYY-MM-DD HH:MM:SS.
export type ZktecoPunchCommand = {
  deviceSerial: string;
  deviceUserId: string;
  punchedAt: string;
};

// reason is set only for REFUSED.
export type ZktecoPunchResult = {
  outcome: ZktecoPunchOutcome;
  reason: string | null;
};

export type AttendanceSummary = Record<AttendanceStatus, number>;

export type EmployeeAttendance = {
  employeeId: string;
  from: string;
  to: string;
  items: AttendanceEntry[];
  summary: AttendanceSummary;
};

export type DailyAttendanceQuery = {
  date?: string;
  page: number;
  pageSize: number;
  // Prefer departmentIds; departmentId kept for backward compatibility.
  departmentId?: string;
  departmentIds?: string[];
  employeeIds?: string[];
  statuses?: AttendanceStatus[];
  search?: string;
};

export const ATTENDANCE_SORT_DIRECTIONS = ["asc", "desc"] as const;
export type AttendanceSortDirection = (typeof ATTENDANCE_SORT_DIRECTIONS)[number];
export const ATTENDANCE_LOG_SORT_FIELDS = [
  "date",
  "employeeId",
  "name",
  "department",
  "designation",
  "status",
  "checkIn",
  "checkOut",
  "source",
] as const;
export type AttendanceLogSortField = (typeof ATTENDANCE_LOG_SORT_FIELDS)[number];
export const UNMARKED_SORT_FIELDS = ["date", "employeeId", "name", "department", "designation"] as const;
export type UnmarkedSortField = (typeof UNMARKED_SORT_FIELDS)[number];
export const DASHBOARD_CARD_SORT_FIELDS = ["name", "employeeId", "date", "designation", "department", "detail"] as const;
export type DashboardCardSortField = (typeof DASHBOARD_CARD_SORT_FIELDS)[number];
export const DASHBOARD_INSIGHT_SORT_FIELDS = ["name", "designation", "department", "value"] as const;
export type DashboardInsightSortField = (typeof DASHBOARD_INSIGHT_SORT_FIELDS)[number];

export type UnmarkedAttendanceQuery = {
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
  departmentIds?: string[];
  employeeIds?: string[];
  search?: string;
  sortBy?: UnmarkedSortField;
  sortDir?: AttendanceSortDirection;
};

export type AttendanceLogQuery = {
  from: string;
  to: string;
  page: number;
  pageSize: number;
  departmentIds?: string[];
  employeeIds?: string[];
  statuses?: AttendanceStatus[];
  search?: string;
  sortBy?: AttendanceLogSortField;
  sortDir?: AttendanceSortDirection;
};

export type AttendanceLogRow = {
  employee: DailyAttendanceEmployee;
  attendance: AttendanceEntry;
};

export type AttendanceLogPage = {
  from: string;
  to: string;
  items: AttendanceLogRow[];
  page: number;
  pageSize: number;
  total: number;
};

export const DASHBOARD_CARD_KEYS = [
  "total",
  "marked",
  "present",
  "on_leave",
  "wfh",
  "unknown",
  "extra_days",
  "overtime",
  "late",
  "late_sitting",
] as const;
export type DashboardCardKey = (typeof DASHBOARD_CARD_KEYS)[number];

export const DASHBOARD_PERIODS = [
  "today",
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "this_year",
  "custom",
] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export const DASHBOARD_INSIGHT_PERIODS = [
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "this_year",
  "custom",
] as const;
export type DashboardInsightPeriod = (typeof DASHBOARD_INSIGHT_PERIODS)[number];

export type DashboardEmployeeRow = {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  designation: string;
  departmentName: string | null;
  /** ISO date when the row is a specific attendance mark or unmarked day. */
  date?: string | null;
  detail?: string | null;
};

export type DashboardSummaryCard = {
  key: DashboardCardKey;
  label: string;
  /** Mark count (or employee count for `total`). */
  count: number;
  /** Unique employees contributing to `count` (same as count for `total`). */
  people: number;
  /** Absolute change vs the previous equal-length period (`current - prior`). */
  delta: number;
  /** Total overtime minutes in the period. Present on the `overtime` card only. */
  minutes?: number;
  /** Short rule label for the card (from machine attendance rules). */
  hint?: string;
};

/** Current machine rules used to compute dashboard late, overtime, and punctuality metrics. */
export type DashboardRuleThresholds = {
  lateAfter: string;
  lateArrivalAfter: string;
  lateDepartureAfter: string;
  overtimeAfterHours: number;
};

export type DashboardMixSlice = {
  key: "present" | "wfh" | "on_leave" | "unknown";
  label: string;
  count: number;
  percent: number | null;
};

export type DashboardExtraDayEmployee = {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  designation: string;
  departmentName: string | null;
  detail?: string | null;
};

export type DashboardExtraDayPoint = {
  date: string;
  /** Extra Day marks on this date. */
  count: number;
  /** Unique employees with an Extra Day mark on this date. */
  people: number;
  employees: DashboardExtraDayEmployee[];
};

export type DashboardSummary = {
  period: DashboardPeriod;
  from: string;
  to: string;
  asOf: string;
  /** Saved machine rules driving SQL for this summary (same values as attendance rules admin). */
  thresholds: DashboardRuleThresholds;
  cards: DashboardSummaryCard[];
  /** Marked expected-working-day slots / expected slots (weekends and holidays excluded). */
  coveragePercent: number | null;
  /** On-time check-ins / timed check-ins. */
  punctualityPercent: number | null;
  /** (Present + WFH) marks / expected working-day slots. */
  healthPercent: number | null;
  mix: DashboardMixSlice[];
  /** Work marks on weekends or company holidays. Null when the range is a single expected working day (e.g. Today on a weekday). */
  extraDays: {
    from: string;
    to: string;
    items: DashboardEmployeeRow[];
    /** One point per date that had Extra Day work, oldest first. */
    series: DashboardExtraDayPoint[];
  } | null;
};

export type DashboardCardEmployees = {
  period: DashboardPeriod;
  card: DashboardCardKey;
  from: string;
  to: string;
  asOf: string;
  page: number;
  pageSize: number;
  total: number;
  items: DashboardEmployeeRow[];
};

export type DashboardInsightPoint = {
  date: string;
  /** Median punch minutes from midnight (company TZ). Field name kept for API stability. */
  averageArrivalMinutes: number | null;
  averageDepartureMinutes: number | null;
  averageDurationMinutes: number | null;
  sampleSize: number;
};

export type DashboardInsights = {
  period: DashboardInsightPeriod;
  from: string;
  to: string;
  /** Median across punches in range (not mean) — resists outlier late punches. */
  averageArrivalMinutes: number | null;
  averageDepartureMinutes: number | null;
  averageDurationMinutes: number | null;
  series: DashboardInsightPoint[];
};

export type DashboardInsightMetric = "arrival" | "departure" | "duration";

export type DashboardInsightEmployees = {
  period: DashboardInsightPeriod;
  metric: DashboardInsightMetric;
  from: string;
  to: string;
  page: number;
  pageSize: number;
  total: number;
  items: Array<DashboardEmployeeRow & { valueMinutes: number | null; valueLabel: string }>;
};

export type UnmarkedAttendanceRow = {
  employee: DailyAttendanceEmployee;
  unmarkedDates: string[];
};

export type UnmarkedAttendancePage = {
  from: string;
  to: string;
  items: UnmarkedAttendanceRow[];
  page: number;
  pageSize: number;
  total: number;
};

export type DailyAttendanceEmployee = Pick<EmployeeView, "id" | "employeeId" | "firstName" | "lastName" | "designation" | "department">;

export type DailyAttendanceRow = {
  employee: DailyAttendanceEmployee;
  attendance: AttendanceEntry | null;
};

export type DailyAttendancePage = {
  date: string;
  items: DailyAttendanceRow[];
  page: number;
  pageSize: number;
  total: number;
};

export type AttendanceCommentAuthor = {
  id: string;
  name: string;
};

export type AttendanceCommentView = {
  id: string;
  attendanceRecordId: string;
  employeeId: string;
  date: string;
  body: string;
  author: AttendanceCommentAuthor;
  createdAt: string;
  updatedAt: string;
};

export type AddAttendanceCommentCommand = {
  employeeId: string;
  date: string;
  body: string;
  authorId: string;
  authorRoleSlug: string;
};

export type UpdateAttendanceCommentCommand = {
  commentId: string;
  employeeId: string;
  date: string;
  body: string;
};

export type RemoveAttendanceCommentCommand = {
  commentId: string;
  employeeId: string;
  date: string;
  actorId: string;
};

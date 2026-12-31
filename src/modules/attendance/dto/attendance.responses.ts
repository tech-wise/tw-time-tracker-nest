// Purpose: Show attendance success bodies in OpenAPI.
// Boundary: Documentation only. The live JSON wraps these objects under data.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { EmployeeDepartmentResponse } from "../../employees/dto/employees.responses";
import {
  ATTENDANCE_SOURCES,
  DEVICE_PUNCH_KINDS,
  DevicePunchKind,
  ATTENDANCE_STATUSES,
  AttendanceCommentAuthor,
  AttendanceCommentView,
  AttendanceEntry,
  AttendanceSessionView,
  AttendanceSource,
  AttendanceStatus,
  AttendanceStatusOption,
  AttendanceSummary,
  BulkMarkAttendanceResult,
  BulkMarkSkipped,
  DailyAttendanceEmployee,
  DailyAttendancePage,
  DailyAttendanceRow,
  EmployeeAttendance,
  MarkedBy,
  ZKTECO_PUNCH_OUTCOMES,
  ZktecoPunchOutcome,
  ZktecoPunchResult,
} from "../types";

export class AttendanceStatusOptionResponse implements AttendanceStatusOption {
  @ApiProperty({ enum: ATTENDANCE_STATUSES, example: "HALF_WFH" })
  status!: AttendanceStatus;

  @ApiProperty({ example: "Half WFH" })
  label!: string;
}

export class MarkedByResponse implements MarkedBy {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "Hamza Raza" })
  name!: string;
}

export class AttendanceEntryResponse implements AttendanceEntry {
  @ApiProperty({ format: "uuid", description: "The employee's internal id." })
  employeeId!: string;

  @ApiProperty({ example: "2026-12-15" })
  date!: string;

  @ApiProperty({ enum: ATTENDANCE_STATUSES, example: "FULL_ONSITE" })
  status!: AttendanceStatus;

  @ApiProperty({ example: "Full on-site", description: "The label people read for the status." })
  label!: string;

  @ApiProperty({ nullable: true, type: String, example: "Sick leave" })
  note!: string | null;

  @ApiProperty({ enum: ATTENDANCE_SOURCES, example: "MANUAL", description: "MANUAL is a person; DEVICE is a biometric punch." })
  source!: AttendanceSource;

  @ApiProperty({ format: "date-time", nullable: true, type: String, description: "Check-in instant (device punch or manual). null for LEAVE when times were omitted, until the first device punch, or when an ATTENDANCE_WITHOUT_TIMES exception covered the day." })
  checkInAt!: string | null;

  @ApiProperty({ format: "date-time", nullable: true, type: String, description: "Check-out instant (device punch or manual). For device days this is the latest closed session's check-out. null until the first session closes, for LEAVE when times were omitted, or when an ATTENDANCE_WITHOUT_TIMES exception covered the day." })
  checkOutAt!: string | null;

  @ApiProperty({ type: MarkedByResponse, nullable: true, description: "Who set this mark. null for a device punch or a mark without a person." })
  markedBy!: MarkedByResponse | null;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class DevicePunchResponse {
  @ApiProperty({ enum: DEVICE_PUNCH_KINDS, example: "IN", description: "IGNORED is a repeat scan soon after the latest punch, or a later scan on a day stored without times. The attendance is unchanged." })
  punch!: DevicePunchKind;

  @ApiProperty({ type: AttendanceEntryResponse })
  attendance!: AttendanceEntryResponse;
}

export class ZktecoPunchResponse implements ZktecoPunchResult {
  @ApiProperty({ enum: ZKTECO_PUNCH_OUTCOMES, example: "RECORDED", description: "Every outcome is final. Retrying the same punch changes nothing." })
  outcome!: ZktecoPunchOutcome;

  @ApiProperty({ nullable: true, type: String, description: "Why an attendance rule refused the punch. null for other outcomes." })
  reason!: string | null;
}

export class AttendanceSessionResponse implements AttendanceSessionView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  attendanceRecordId!: string;

  @ApiProperty({ format: "date-time" })
  checkInAt!: string;

  @ApiProperty({ format: "date-time", nullable: true, type: String, description: "null while the session is open." })
  checkOutAt!: string | null;
}

export class AttendanceSessionListResponse {
  @ApiProperty({ type: [AttendanceSessionResponse], description: "Oldest first." })
  items!: AttendanceSessionResponse[];
}

export class BulkMarkSkippedResponse implements BulkMarkSkipped {
  @ApiProperty({ format: "uuid" })
  employeeId!: string;

  @ApiProperty({
    example: "The employee has left, so their attendance is closed. Change the employee status first to reopen it",
    description: "Why this employee was not marked (unknown, CEO, leaver, or locked date is refused for the whole request).",
  })
  reason!: string;
}

export class BulkMarkAttendanceResponse implements BulkMarkAttendanceResult {
  @ApiProperty({ example: "2026-12-15" })
  date!: string;

  @ApiProperty({ type: [AttendanceEntryResponse], description: "Marks written for this request, in employeeIds order (duplicates collapsed)." })
  items!: AttendanceEntryResponse[];

  @ApiProperty({
    type: [BulkMarkSkippedResponse],
    description: "Employees that could not be marked. Other employees still succeed.",
  })
  skipped!: BulkMarkSkippedResponse[];
}

export class AttendanceSummaryResponse implements AttendanceSummary {
  @ApiProperty({ example: 14 }) FULL_ONSITE!: number;
  @ApiProperty({ example: 2 }) HALF_ONSITE!: number;
  @ApiProperty({ example: 1 }) HALF_WFH!: number;
  @ApiProperty({ example: 3 }) FULL_WFH!: number;
  @ApiProperty({ example: 1 }) LEAVE!: number;
  @ApiProperty({ example: 0 }) HALF_ONSITE_HALF_WFH!: number;
}

export class EmployeeAttendanceResponse implements EmployeeAttendance {
  @ApiProperty({ format: "uuid" })
  employeeId!: string;

  @ApiProperty({ example: "2026-11-15" })
  from!: string;

  @ApiProperty({ example: "2026-12-15" })
  to!: string;

  @ApiProperty({ type: [AttendanceEntryResponse], description: "Marked days only, oldest first. A day with no mark is absent from the list." })
  items!: AttendanceEntryResponse[];

  @ApiProperty({ type: AttendanceSummaryResponse, description: "Count of marked days per status in the range." })
  summary!: AttendanceSummaryResponse;
}

export class DailyAttendanceEmployeeResponse implements DailyAttendanceEmployee {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "TE2501010" })
  employeeId!: string;

  @ApiProperty({ example: "Sara" })
  firstName!: string;

  @ApiProperty({ example: "Khan" })
  lastName!: string;

  @ApiProperty({ example: "Software Engineer" })
  designation!: string;

  @ApiProperty({ type: EmployeeDepartmentResponse })
  department!: EmployeeDepartmentResponse;
}

export class DailyAttendanceRowResponse implements DailyAttendanceRow {
  @ApiProperty({ type: DailyAttendanceEmployeeResponse })
  employee!: DailyAttendanceEmployeeResponse;

  @ApiProperty({ type: AttendanceEntryResponse, nullable: true, description: "null when nothing is marked for the date." })
  attendance!: AttendanceEntryResponse | null;
}

export class DailyAttendancePageResponse implements DailyAttendancePage {
  @ApiProperty({ example: "2026-12-15" })
  date!: string;

  @ApiProperty({ type: [DailyAttendanceRowResponse] })
  items!: DailyAttendanceRowResponse[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({ example: 7, description: "Employees that match the filters, across all pages." })
  total!: number;
}

export class AttendanceLogRowResponse {
  @ApiProperty({ type: DailyAttendanceEmployeeResponse })
  employee!: DailyAttendanceEmployeeResponse;

  @ApiProperty({ type: AttendanceEntryResponse })
  attendance!: AttendanceEntryResponse;
}

export class AttendanceLogPageResponse {
  @ApiProperty({ example: "2026-12-01" })
  from!: string;

  @ApiProperty({ example: "2026-12-15" })
  to!: string;

  @ApiProperty({ type: [AttendanceLogRowResponse] })
  items!: AttendanceLogRowResponse[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({ example: 48, description: "Marked attendance rows matching the filters across all pages." })
  total!: number;
}

export class UnmarkedAttendanceRowResponse {
  @ApiProperty({ type: DailyAttendanceEmployeeResponse })
  employee!: DailyAttendanceEmployeeResponse;

  @ApiProperty({ type: [String], example: ["2026-12-01", "2026-12-02"], description: "Expected working days in range with no attendance row." })
  unmarkedDates!: string[];
}

export class UnmarkedAttendancePageResponse {
  @ApiProperty({ example: "2026-12-01" })
  from!: string;

  @ApiProperty({ example: "2026-12-15" })
  to!: string;

  @ApiProperty({ type: [UnmarkedAttendanceRowResponse] })
  items!: UnmarkedAttendanceRowResponse[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({ example: 3, description: "Unmarked employee-date rows matching the filters across all pages." })
  total!: number;
}

export class AttendanceCommentAuthorResponse implements AttendanceCommentAuthor {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "Hamza Raza" })
  name!: string;
}

export class AttendanceCommentResponse implements AttendanceCommentView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  attendanceRecordId!: string;

  @ApiProperty({ format: "uuid" })
  employeeId!: string;

  @ApiProperty({ example: "2026-12-15" })
  date!: string;

  @ApiProperty({ example: "Arrived late due to traffic; approved half day." })
  body!: string;

  @ApiProperty({ type: AttendanceCommentAuthorResponse })
  author!: AttendanceCommentAuthorResponse;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class AttendanceCommentListResponse {
  @ApiProperty({ type: [AttendanceCommentResponse], description: "Oldest first." })
  items!: AttendanceCommentResponse[];
}

export class DashboardSummaryCardResponse {
  @ApiProperty({
    enum: ["total", "marked", "present", "on_leave", "wfh", "unknown", "extra_days", "overtime", "late", "late_sitting"],
    example: "present",
  })
  key!: string;

  @ApiProperty({ example: "Present" })
  label!: string;

  @ApiProperty({ example: 42, description: "Mark count in the period (employee count for total)." })
  count!: number;

  @ApiProperty({ example: 18, description: "Unique employees contributing to count." })
  people!: number;

  @ApiProperty({ example: 12, description: "Absolute change vs the previous equal-length period (current - prior)." })
  delta!: number;

  @ApiPropertyOptional({
    example: 135,
    description: "Total overtime minutes in the period. Present on the overtime card only.",
  })
  minutes?: number;

  @ApiPropertyOptional({
    example: "After 2h at site",
    description: "Rule subtitle for cards driven by machine attendance rules.",
  })
  hint?: string;
}

export class DashboardRuleThresholdsResponse {
  @ApiProperty({ example: "09:30", description: "First check-in after this counts as late arrival on the dashboard." })
  lateAfter!: string;

  @ApiProperty({
    example: "11:00",
    description: "Open-session half-day cutoff for live marks. Not used in dashboard late-arrival counts.",
  })
  lateArrivalAfter!: string;

  @ApiProperty({ example: "18:00", description: "Check-out after this counts as late departure on the dashboard." })
  lateDepartureAfter!: string;

  @ApiProperty({ example: 9, description: "Hours at site before extra minutes count as overtime." })
  overtimeAfterHours!: number;
}

export class DashboardMixSliceResponse {
  @ApiProperty({ enum: ["present", "wfh", "on_leave", "unknown"], example: "present" })
  key!: string;

  @ApiProperty({ example: "Present" })
  label!: string;

  @ApiProperty({ example: 42 })
  count!: number;

  @ApiProperty({ nullable: true, type: Number, example: 62.5 })
  percent!: number | null;
}

export class DashboardEmployeeRowResponse {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "TE001" })
  employeeId!: string;

  @ApiProperty({ example: "Sara" })
  firstName!: string;

  @ApiProperty({ example: "Khan" })
  lastName!: string;

  @ApiProperty({ example: "Software Engineer" })
  designation!: string;

  @ApiProperty({ nullable: true, type: String, example: "Engineering" })
  departmentName!: string | null;

  @ApiProperty({ nullable: true, type: String, example: "2026-12-16", description: "Date of the mark or unmarked day." })
  date?: string | null;

  @ApiProperty({ nullable: true, type: String, example: "Full on-site" })
  detail?: string | null;
}

export class DashboardExtraDayEmployeeResponse {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "TE001" })
  employeeId!: string;

  @ApiProperty({ example: "Sara" })
  firstName!: string;

  @ApiProperty({ example: "Khan" })
  lastName!: string;

  @ApiProperty({ example: "Software Engineer" })
  designation!: string;

  @ApiProperty({ nullable: true, type: String, example: "Engineering" })
  departmentName!: string | null;

  @ApiProperty({ nullable: true, type: String, example: "Full on-site" })
  detail?: string | null;
}

export class DashboardExtraDayPointResponse {
  @ApiProperty({ example: "2026-12-13" })
  date!: string;

  @ApiProperty({ example: 3, description: "Extra Day marks on this date." })
  count!: number;

  @ApiProperty({ example: 3, description: "Unique employees with an Extra Day mark on this date." })
  people!: number;

  @ApiProperty({ type: [DashboardExtraDayEmployeeResponse], description: "Employees who worked this weekend or holiday." })
  employees!: DashboardExtraDayEmployeeResponse[];
}

export class DashboardExtraDaysResponse {
  @ApiProperty({ example: "2026-12-01" })
  from!: string;

  @ApiProperty({ example: "2026-12-17" })
  to!: string;

  @ApiProperty({ type: [DashboardEmployeeRowResponse], description: "Work marks on weekends or company holidays." })
  items!: DashboardEmployeeRowResponse[];

  @ApiProperty({
    type: [DashboardExtraDayPointResponse],
    description: "Extra Day counts by date, oldest first, with the employees who worked that day.",
  })
  series!: DashboardExtraDayPointResponse[];
}

export class DashboardSummaryResponse {
  @ApiProperty({ enum: ["today", "this_week", "this_month"], example: "today" })
  period!: string;

  @ApiProperty({ example: "2026-12-16" })
  from!: string;

  @ApiProperty({ example: "2026-12-16" })
  to!: string;

  @ApiProperty({ example: "2026-12-16" })
  asOf!: string;

  @ApiProperty({ type: [DashboardSummaryCardResponse] })
  cards!: DashboardSummaryCardResponse[];

  @ApiProperty({
    type: DashboardRuleThresholdsResponse,
    description: "Machine attendance rules used for overtime, late arrivals, late departures, and punctuality on this summary.",
  })
  thresholds!: DashboardRuleThresholdsResponse;

  @ApiProperty({ nullable: true, type: Number, example: 88.5, description: "Marked expected-working-day slots / expected slots." })
  coveragePercent!: number | null;

  @ApiProperty({ nullable: true, type: Number, example: 74.2, description: "On-time check-ins / timed check-ins." })
  punctualityPercent!: number | null;

  @ApiProperty({ nullable: true, type: Number, example: 81.0, description: "(Present + WFH) / expected working-day slots." })
  healthPercent!: number | null;

  @ApiProperty({ type: [DashboardMixSliceResponse] })
  mix!: DashboardMixSliceResponse[];

  @ApiProperty({
    type: DashboardExtraDaysResponse,
    nullable: true,
    description: "Extra Day marks (weekend/holiday work). Null when the range is a single expected working day (e.g. Today on a weekday).",
  })
  extraDays!: DashboardExtraDaysResponse | null;
}

export class DashboardCardEmployeesResponse {
  @ApiProperty({ enum: ["today", "this_week", "this_month"] })
  period!: string;

  @ApiProperty({
    enum: ["total", "marked", "present", "on_leave", "wfh", "unknown", "extra_days", "overtime", "late", "late_sitting"],
  })
  card!: string;

  @ApiProperty({ example: "2026-12-16" })
  from!: string;

  @ApiProperty({ example: "2026-12-16" })
  to!: string;

  @ApiProperty({ example: "2026-12-16" })
  asOf!: string;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({ example: 42, description: "Matching rows for the card and period, across every page." })
  total!: number;

  @ApiProperty({ type: [DashboardEmployeeRowResponse] })
  items!: DashboardEmployeeRowResponse[];
}

export class DashboardInsightPointResponse {
  @ApiProperty({ example: "2026-12-15" })
  date!: string;

  @ApiProperty({ nullable: true, type: Number, example: 555, description: "Median minutes from midnight in company TZ." })
  averageArrivalMinutes!: number | null;

  @ApiProperty({ nullable: true, type: Number, example: 1080, description: "Median departure minutes from midnight." })
  averageDepartureMinutes!: number | null;

  @ApiProperty({ nullable: true, type: Number, example: 525, description: "Median office duration in minutes." })
  averageDurationMinutes!: number | null;

  @ApiProperty({ example: 12 })
  sampleSize!: number;
}

export class DashboardInsightsResponse {
  @ApiProperty({ enum: ["this_week", "this_month"] })
  period!: string;

  @ApiProperty({ example: "2026-12-14" })
  from!: string;

  @ApiProperty({ example: "2026-12-16" })
  to!: string;

  @ApiProperty({ nullable: true, type: Number, description: "Median arrival minutes from midnight (company TZ)." })
  averageArrivalMinutes!: number | null;

  @ApiProperty({ nullable: true, type: Number, description: "Median departure minutes from midnight." })
  averageDepartureMinutes!: number | null;

  @ApiProperty({ nullable: true, type: Number, description: "Median office duration in minutes." })
  averageDurationMinutes!: number | null;

  @ApiProperty({ type: [DashboardInsightPointResponse] })
  series!: DashboardInsightPointResponse[];
}

export class DashboardInsightEmployeeRowResponse extends DashboardEmployeeRowResponse {
  @ApiProperty({ nullable: true, type: Number, example: 555 })
  valueMinutes!: number | null;

  @ApiProperty({ example: "09:15" })
  valueLabel!: string;
}

export class DashboardInsightEmployeesResponse {
  @ApiProperty({ enum: ["this_week", "this_month"] })
  period!: string;

  @ApiProperty({ enum: ["arrival", "departure", "duration"] })
  metric!: string;

  @ApiProperty({ example: "2026-12-14" })
  from!: string;

  @ApiProperty({ example: "2026-12-16" })
  to!: string;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({ example: 30, description: "Employees with a value for the metric, across every page." })
  total!: number;

  @ApiProperty({ type: [DashboardInsightEmployeeRowResponse] })
  items!: DashboardInsightEmployeeRowResponse[];
}

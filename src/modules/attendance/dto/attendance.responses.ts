// Purpose: Show attendance success bodies in OpenAPI.
// Boundary: Documentation only. The live JSON wraps these objects under data.
import { ApiProperty } from "@nestjs/swagger";
import { EmployeeDepartmentResponse } from "../../employees/dto/employees.responses";
import {
  ATTENDANCE_SOURCES,
  ATTENDANCE_STATUSES,
  AttendanceCommentAuthor,
  AttendanceCommentView,
  AttendanceEntry,
  AttendanceSource,
  AttendanceStatus,
  AttendanceStatusOption,
  AttendanceSummary,
  DailyAttendanceEmployee,
  DailyAttendancePage,
  DailyAttendanceRow,
  EmployeeAttendance,
  MarkedBy,
} from "../types";

export class AttendanceStatusOptionResponse implements AttendanceStatusOption {
  @ApiProperty({ enum: ATTENDANCE_STATUSES, example: "HALF_DAY_WORK_FROM_HOME" })
  status!: AttendanceStatus;

  @ApiProperty({ example: "Half day, work from home" })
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

  @ApiProperty({ enum: ATTENDANCE_STATUSES, example: "PRESENT" })
  status!: AttendanceStatus;

  @ApiProperty({ example: "Present, on site", description: "The label people read for the status." })
  label!: string;

  @ApiProperty({ nullable: true, type: String, example: "Sick leave" })
  note!: string | null;

  @ApiProperty({ enum: ATTENDANCE_SOURCES, example: "MANUAL", description: "MANUAL is a person; DEVICE is a biometric punch." })
  source!: AttendanceSource;

  @ApiProperty({ format: "date-time", nullable: true, type: String, description: "Check-in instant (device punch or manual). null for LEAVE when times were omitted, or until the first device punch." })
  checkInAt!: string | null;

  @ApiProperty({ format: "date-time", nullable: true, type: String, description: "Check-out instant (device punch or manual). null until the second device punch, or for LEAVE when times were omitted." })
  checkOutAt!: string | null;

  @ApiProperty({ type: MarkedByResponse, nullable: true, description: "Who set this mark. null for a device punch or a mark without a person." })
  markedBy!: MarkedByResponse | null;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class DevicePunchResponse {
  @ApiProperty({ enum: ["IN", "OUT"], example: "IN" })
  punch!: "IN" | "OUT";

  @ApiProperty({ type: AttendanceEntryResponse })
  attendance!: AttendanceEntryResponse;
}

export class AttendanceSummaryResponse implements AttendanceSummary {
  @ApiProperty({ example: 14 }) PRESENT!: number;
  @ApiProperty({ example: 3 }) WORK_FROM_HOME!: number;
  @ApiProperty({ example: 1 }) LEAVE!: number;
  @ApiProperty({ example: 0 }) HALF_DAY!: number;
  @ApiProperty({ example: 1 }) HALF_DAY_WORK_FROM_HOME!: number;
  @ApiProperty({ example: 0 }) HALF_DAY_ON_SITE!: number;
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

  @ApiProperty({ nullable: true, type: String, example: "Software Engineer" })
  designation!: string | null;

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

// Purpose: List the database operations attendance services may call.
// Boundary: No SQL. PrismaAttendanceRepository is the only implementation. It reads no employee tables: services pass employee ids in.
import {
  AddAttendanceCommentCommand,
  AttendanceCommentView,
  AttendanceLogQuery,
  AttendanceRecordView,
  AttendanceStatus,
  DailyAttendanceEmployee,
  MarkAttendanceWrite,
  UpdateAttendanceCommentCommand,
} from "../types";

export type AttendanceLogListResult = {
  items: Array<{ employee: DailyAttendanceEmployee; record: AttendanceRecordView }>;
  total: number;
};

export type DevicePunchWrite = {
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  checkInAt: Date;
  checkOutAt: Date | null;
};

export abstract class AttendanceRepository {
  abstract upsert(command: MarkAttendanceWrite): Promise<AttendanceRecordView>;
  abstract remove(employeeId: string, date: string): Promise<boolean>;
  abstract listForEmployee(employeeId: string, from: string, to: string): Promise<AttendanceRecordView[]>;
  // Marks for many employees in one range query (empty ids → empty result).
  abstract listForEmployees(employeeIds: string[], from: string, to: string): Promise<AttendanceRecordView[]>;
  abstract listOnDate(employeeIds: string[], date: string): Promise<AttendanceRecordView[]>;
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
  // Null when the employee has no mark for that date.
  abstract findOnDate(employeeId: string, date: string): Promise<AttendanceRecordView | null>;
  // Creates or replaces the device mark for the day (in only, or in and out).
  abstract writeDevicePunch(command: DevicePunchWrite): Promise<AttendanceRecordView>;
  // Null when there is no attendance row for that employee and date.
  abstract findRecordId(employeeId: string, date: string): Promise<string | null>;
  abstract addComment(command: AddAttendanceCommentCommand & { attendanceRecordId: string }): Promise<AttendanceCommentView>;
  abstract listComments(attendanceRecordId: string): Promise<AttendanceCommentView[]>;
  abstract findCommentById(commentId: string): Promise<AttendanceCommentView | null>;
  abstract updateComment(command: UpdateAttendanceCommentCommand): Promise<AttendanceCommentView>;
  abstract removeComment(commentId: string): Promise<boolean>;
}

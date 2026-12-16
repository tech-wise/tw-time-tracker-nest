// Purpose: List the database operations attendance services may call.
// Boundary: No SQL. PrismaAttendanceRepository is the only implementation. It reads no employee tables: services pass employee ids in.
import { AttendanceRecordView, AttendanceStatus, MarkAttendanceCommand } from "../types";

export type DevicePunchWrite = {
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  checkInAt: Date;
  checkOutAt: Date | null;
};

export abstract class AttendanceRepository {
  abstract upsert(command: MarkAttendanceCommand): Promise<AttendanceRecordView>;
  abstract remove(employeeId: string, date: string): Promise<boolean>;
  abstract listForEmployee(employeeId: string, from: string, to: string): Promise<AttendanceRecordView[]>;
  abstract listOnDate(employeeIds: string[], date: string): Promise<AttendanceRecordView[]>;
  // Null when the employee has no mark for that date.
  abstract findOnDate(employeeId: string, date: string): Promise<AttendanceRecordView | null>;
  // Creates or replaces the device mark for the day (in only, or in and out).
  abstract writeDevicePunch(command: DevicePunchWrite): Promise<AttendanceRecordView>;
}

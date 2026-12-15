// Purpose: List the database operations attendance services may call.
// Boundary: No SQL. PrismaAttendanceRepository is the only implementation. It reads no employee tables: services pass employee ids in.
import { AttendanceRecordView, MarkAttendanceCommand } from "../types";

export abstract class AttendanceRepository {
  abstract upsert(command: MarkAttendanceCommand): Promise<AttendanceRecordView>;
  abstract remove(employeeId: string, date: string): Promise<boolean>;
  abstract listForEmployee(employeeId: string, from: string, to: string): Promise<AttendanceRecordView[]>;
  abstract listOnDate(employeeIds: string[], date: string): Promise<AttendanceRecordView[]>;
}

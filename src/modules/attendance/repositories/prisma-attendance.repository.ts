// Purpose: Persist attendance records in PostgreSQL, one row per employee and date.
// Boundary: Maps rows to AttendanceRecordView. Does not decide who may mark attendance and does not look up employees.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { PrismaService } from "../../../database/prisma.service";
import { AttendanceRecordView, AttendanceSource, AttendanceStatus, MarkAttendanceCommand } from "../types";
import { AttendanceRepository, DevicePunchWrite } from "./attendance.repository";

const withMarker = { markedBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } } } satisfies Prisma.AttendanceRecordInclude;

type AttendanceRow = Prisma.AttendanceRecordGetPayload<{ include: typeof withMarker }>;

// The marker's employee name, or the login email when the user has no employee row.
function recordView(row: AttendanceRow): AttendanceRecordView {
  const marker = row.markedBy;
  const name = marker?.employee ? `${marker.employee.firstName} ${marker.employee.lastName}` : marker?.email;
  return {
    employeeId: row.employeeId,
    date: fromDbDate(row.date),
    status: row.status as AttendanceStatus,
    note: row.note,
    source: row.source as AttendanceSource,
    checkInAt: row.checkInAt ? row.checkInAt.toISOString() : null,
    checkOutAt: row.checkOutAt ? row.checkOutAt.toISOString() : null,
    markedBy: marker && name ? { id: marker.id, name } : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrismaAttendanceRepository extends AttendanceRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  // Creates the row or replaces status, note, and marker on the existing one. Manual marks clear device punch times. The note clears when omitted.
  async upsert(command: MarkAttendanceCommand): Promise<AttendanceRecordView> {
    const date = toDbDate(command.date);
    const values = {
      status: command.status,
      note: command.note ?? null,
      source: "MANUAL",
      markedById: command.markedById,
      checkInAt: null,
      checkOutAt: null,
    };
    const row = await this.prisma.attendanceRecord.upsert({
      where: { employeeId_date: { employeeId: command.employeeId, date } },
      create: { employeeId: command.employeeId, date, ...values },
      update: values,
      include: withMarker,
    });
    return recordView(row);
  }

  // False when no row existed.
  async remove(employeeId: string, date: string): Promise<boolean> {
    const result = await this.prisma.attendanceRecord.deleteMany({ where: { employeeId, date: toDbDate(date) } });
    return result.count > 0;
  }

  // Oldest day first.
  async listForEmployee(employeeId: string, from: string, to: string): Promise<AttendanceRecordView[]> {
    const rows = await this.prisma.attendanceRecord.findMany({
      where: { employeeId, date: { gte: toDbDate(from), lte: toDbDate(to) } },
      include: withMarker,
      orderBy: { date: "asc" },
    });
    return rows.map(recordView);
  }

  async listOnDate(employeeIds: string[], date: string): Promise<AttendanceRecordView[]> {
    const rows = await this.prisma.attendanceRecord.findMany({
      where: { employeeId: { in: employeeIds }, date: toDbDate(date) },
      include: withMarker,
    });
    return rows.map(recordView);
  }

  async findOnDate(employeeId: string, date: string): Promise<AttendanceRecordView | null> {
    const row = await this.prisma.attendanceRecord.findUnique({
      where: { employeeId_date: { employeeId, date: toDbDate(date) } },
      include: withMarker,
    });
    return row ? recordView(row) : null;
  }

  async writeDevicePunch(command: DevicePunchWrite): Promise<AttendanceRecordView> {
    const date = toDbDate(command.date);
    const values = {
      status: command.status,
      source: "DEVICE",
      note: null,
      markedById: null,
      checkInAt: command.checkInAt,
      checkOutAt: command.checkOutAt,
    };
    const row = await this.prisma.attendanceRecord.upsert({
      where: { employeeId_date: { employeeId: command.employeeId, date } },
      create: { employeeId: command.employeeId, date, ...values },
      update: values,
      include: withMarker,
    });
    return recordView(row);
  }
}

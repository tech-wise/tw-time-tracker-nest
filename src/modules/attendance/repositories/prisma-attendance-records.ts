// Purpose: Persist attendance records and admin/CEO comments in PostgreSQL.
// Boundary: Maps rows to views. Does not decide who may mark or comment and does not look up employees for authorization.
import { AttendanceSession, Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { PrismaService } from "../../../database/prisma.service";
import {
  AddAttendanceCommentCommand,
  AttendanceCommentView,
  AttendanceLogQuery,
  AttendanceRecordView,
  AttendanceSessionView,
  AttendanceSource,
  AttendanceStatus,
  MarkAttendanceWrite,
  UpdateAttendanceCommentCommand,
} from "../types";
import {
  AttendanceLogListResult,
  DevicePunchWrite,
  LeanAttendanceMark,
} from "./attendance.repository";
import {
  commentView,
  logEmployeeView,
  logOrderBy,
  notCeoEmployee,
  rangeEmployeeWhere,
  recordView,
  withCommentAuthor,
  withLogEmployee,
  withMarker,
} from "./prisma-attendance.mapping";

function sessionView(row: AttendanceSession): AttendanceSessionView {
  return {
    id: row.id,
    attendanceRecordId: row.attendanceRecordId,
    checkInAt: row.checkInAt.toISOString(),
    checkOutAt: row.checkOutAt ? row.checkOutAt.toISOString() : null,
  };
}

function sameSessions(left: AttendanceSessionView[], right: AttendanceSessionView[]): boolean {
  return (
    left.length === right.length &&
    left.every((session, index) => session.id === right[index]!.id && session.checkOutAt === right[index]!.checkOutAt)
  );
}

const DAY_CHANGED = "The attendance day changed while the device punch was being stored";

export class PrismaAttendanceRecords {
  constructor(private readonly prisma: PrismaService) {}

  // Creates the row or replaces status, note, marker, and clock times. The note and times clear when omitted. Device status rules are not applied here.
  async upsert(command: MarkAttendanceWrite): Promise<AttendanceRecordView> {
    const date = toDbDate(command.date);
    const values = {
      status: command.status,
      note: command.note ?? null,
      source: "MANUAL",
      markedById: command.markedById,
      checkInAt: command.checkInAt ?? null,
      checkOutAt: command.checkOutAt ?? null,
    };
    const row = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.attendanceRecord.upsert({
        where: { employeeId_date: { employeeId: command.employeeId, date } },
        create: { employeeId: command.employeeId, date, ...values },
        update: values,
        include: withMarker,
      });
      if (command.checkInAt === null && command.checkOutAt === null) {
        await tx.attendanceSession.deleteMany({ where: { attendanceRecordId: saved.id } });
      }
      return saved;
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

  async listForEmployees(employeeIds: string[], from: string, to: string): Promise<AttendanceRecordView[]> {
    if (employeeIds.length === 0) {
      return [];
    }
    const rows = await this.prisma.attendanceRecord.findMany({
      where: { employeeId: { in: employeeIds }, date: { gte: toDbDate(from), lte: toDbDate(to) } },
      include: withMarker,
      orderBy: [{ employeeId: "asc" }, { date: "asc" }],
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

  async listLog(
    query: AttendanceLogQuery & {
      excludeEmploymentStatuses?: readonly string[];
      excludeEmployeeIds?: readonly string[];
    },
  ): Promise<AttendanceLogListResult> {
    const words = (query.search ?? "").split(/\s+/).filter((word) => word.length > 0);
    const includeIds = query.employeeIds && query.employeeIds.length > 0 ? query.employeeIds : null;
    const excludeIds = query.excludeEmployeeIds && query.excludeEmployeeIds.length > 0 ? query.excludeEmployeeIds : null;
    const where: Prisma.AttendanceRecordWhereInput = {
      date: { gte: toDbDate(query.from), lte: toDbDate(query.to) },
      ...(query.statuses && query.statuses.length > 0 ? { status: { in: [...query.statuses] } } : {}),
      employee: {
        ...notCeoEmployee,
        ...(query.departmentIds && query.departmentIds.length > 0 ? { departmentId: { in: query.departmentIds } } : {}),
        ...(includeIds || excludeIds
          ? {
              id: {
                ...(includeIds ? { in: includeIds } : {}),
                ...(excludeIds ? { notIn: [...excludeIds] } : {}),
              },
            }
          : {}),
        ...(query.excludeEmploymentStatuses
          ? { employmentStatus: { notIn: [...query.excludeEmploymentStatuses] } }
          : {}),
        AND: words.map((word) => ({
          OR: [
            { employeeId: { contains: word, mode: "insensitive" as const } },
            { firstName: { contains: word, mode: "insensitive" as const } },
            { lastName: { contains: word, mode: "insensitive" as const } },
          ],
        })),
      },
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.attendanceRecord.findMany({
        where,
        include: withLogEmployee,
        orderBy: logOrderBy(query.sortBy, query.sortDir),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.attendanceRecord.count({ where }),
    ]);
    return {
      total,
      items: rows.map((row) => ({
        record: recordView(row),
        employee: logEmployeeView(row),
      })),
    };
  }

  async listInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceLogListResult["items"]> {
    const where = rangeEmployeeWhere(from, to, options);
    const rows = await this.prisma.attendanceRecord.findMany({
      where,
      include: withLogEmployee,
      orderBy: [{ date: "asc" }, { employee: { employeeId: "asc" } }],
    });
    return rows.map((row) => ({
      record: recordView(row),
      employee: logEmployeeView(row),
    }));
  }

  async listMarksInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceRecordView[]> {
    const where = rangeEmployeeWhere(from, to, options);
    const rows = await this.prisma.attendanceRecord.findMany({
      where,
      select: {
        employeeId: true,
        date: true,
        status: true,
        note: true,
        source: true,
        checkInAt: true,
        checkOutAt: true,
        updatedAt: true,
      },
      orderBy: [{ employeeId: "asc" }, { date: "asc" }],
    });
    return rows.map((row) => ({
      employeeId: row.employeeId,
      date: fromDbDate(row.date),
      status: row.status as AttendanceStatus,
      note: row.note,
      source: row.source as AttendanceSource,
      checkInAt: row.checkInAt ? row.checkInAt.toISOString() : null,
      checkOutAt: row.checkOutAt ? row.checkOutAt.toISOString() : null,
      markedBy: null,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async listLeanStatusMarks(employeeIds: string[], from: string, to: string): Promise<LeanAttendanceMark[]> {
    if (employeeIds.length === 0) return [];
    const rows = await this.prisma.attendanceRecord.findMany({
      where: { employeeId: { in: employeeIds }, date: { gte: toDbDate(from), lte: toDbDate(to) } },
      select: { employeeId: true, date: true, status: true },
      orderBy: [{ employeeId: "asc" }, { date: "asc" }],
    });
    return rows.map((row) => ({
      employeeId: row.employeeId,
      date: fromDbDate(row.date),
      status: row.status as AttendanceStatus,
    }));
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
    const key = { employeeId: command.employeeId, date };
    return this.prisma.$transaction(async (tx) => {
      let row;
      if (command.previous) {
        // Only the device row the caller read is updated, so a MANUAL mark is never overwritten. The update locks the row.
        const updated = await tx.attendanceRecord.updateMany({
          where: { ...key, source: "DEVICE", checkInAt: command.previous.checkInAt, checkOutAt: command.previous.checkOutAt },
          data: values,
        });
        if (updated.count === 0) {
          throw new Error(DAY_CHANGED);
        }
        row = await tx.attendanceRecord.findUniqueOrThrow({ where: { employeeId_date: key }, include: withMarker });
      } else {
        // Fails on the unique key when another row appeared in the meantime.
        row = await tx.attendanceRecord.create({ data: { ...key, ...values }, include: withMarker });
      }

      // Opening a later session leaves the row's times as they were, so the sessions are compared too.
      const attendanceRecordId = row.id;
      const sessions = await tx.attendanceSession.findMany({ where: { attendanceRecordId }, orderBy: { checkInAt: "asc" } });
      if (!sameSessions(sessions.map(sessionView), command.previousSessions)) {
        throw new Error(DAY_CHANGED);
      }
      if (command.legacySession) {
        await tx.attendanceSession.create({ data: { attendanceRecordId, ...command.legacySession } });
      }
      if (command.session?.kind === "OPEN") {
        await tx.attendanceSession.create({ data: { attendanceRecordId, checkInAt: command.session.checkInAt } });
      } else if (command.session?.kind === "CLOSE") {
        const closed = await tx.attendanceSession.updateMany({
          where: { attendanceRecordId, checkOutAt: null },
          data: { checkOutAt: command.session.checkOutAt },
        });
        if (closed.count !== 1) {
          throw new Error(DAY_CHANGED);
        }
      }
      return recordView(row);
    });
  }

  async listSessions(employeeId: string, date: string): Promise<AttendanceSessionView[]> {
    const rows = await this.prisma.attendanceSession.findMany({
      where: { attendanceRecord: { employeeId, date: toDbDate(date) } },
      orderBy: { checkInAt: "asc" },
    });
    return rows.map(sessionView);
  }

  async findRecordId(employeeId: string, date: string): Promise<string | null> {
    const row = await this.prisma.attendanceRecord.findUnique({
      where: { employeeId_date: { employeeId, date: toDbDate(date) } },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  async addComment(command: AddAttendanceCommentCommand & { attendanceRecordId: string }): Promise<AttendanceCommentView> {
    const row = await this.prisma.attendanceComment.create({
      data: {
        attendanceRecordId: command.attendanceRecordId,
        authorId: command.authorId,
        body: command.body,
      },
      include: withCommentAuthor,
    });
    return commentView(row);
  }

  async listComments(attendanceRecordId: string): Promise<AttendanceCommentView[]> {
    const rows = await this.prisma.attendanceComment.findMany({
      where: { attendanceRecordId },
      include: withCommentAuthor,
      orderBy: { createdAt: "asc" },
    });
    return rows.map(commentView);
  }

  async findCommentById(commentId: string): Promise<AttendanceCommentView | null> {
    const row = await this.prisma.attendanceComment.findUnique({
      where: { id: commentId },
      include: withCommentAuthor,
    });
    return row ? commentView(row) : null;
  }

  async updateComment(command: UpdateAttendanceCommentCommand): Promise<AttendanceCommentView> {
    const row = await this.prisma.attendanceComment.update({
      where: { id: command.commentId },
      data: { body: command.body },
      include: withCommentAuthor,
    });
    return commentView(row);
  }

  async removeComment(commentId: string): Promise<boolean> {
    const result = await this.prisma.attendanceComment.deleteMany({ where: { id: commentId } });
    return result.count > 0;
  }
}

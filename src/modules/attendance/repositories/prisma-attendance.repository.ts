// Purpose: Persist attendance records and admin/CEO comments in PostgreSQL.
// Boundary: Maps rows to views. Does not decide who may mark or comment and does not look up employees for authorization.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { ROLES_RULES } from "../../../config/roles.rules";
import { PrismaService } from "../../../database/prisma.service";
import {
  AddAttendanceCommentCommand,
  AttendanceCommentView,
  AttendanceLogQuery,
  AttendanceRecordView,
  AttendanceSource,
  AttendanceStatus,
  MarkAttendanceWrite,
  UpdateAttendanceCommentCommand,
} from "../types";
import { AttendanceLogListResult, AttendanceRepository, DevicePunchWrite } from "./attendance.repository";

// CEO calculates payroll and is omitted from workforce attendance lists and dashboard marks.
const notCeoEmployee: Prisma.EmployeeWhereInput = {
  NOT: { user: { is: { role: { slug: ROLES_RULES.ceoRoleSlug } } } },
};

const withMarker = { markedBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } } } satisfies Prisma.AttendanceRecordInclude;

const withLogEmployee = {
  ...withMarker,
  employee: {
    select: {
      id: true,
      employeeId: true,
      firstName: true,
      lastName: true,
      designation: true,
      department: { select: { id: true, code: true, name: true } },
    },
  },
} satisfies Prisma.AttendanceRecordInclude;

const withCommentAuthor = {
  author: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
  attendanceRecord: { select: { id: true, employeeId: true, date: true } },
} satisfies Prisma.AttendanceCommentInclude;

type AttendanceRow = Prisma.AttendanceRecordGetPayload<{ include: typeof withMarker }>;
type CommentRow = Prisma.AttendanceCommentGetPayload<{ include: typeof withCommentAuthor }>;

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

function commentView(row: CommentRow): AttendanceCommentView {
  const author = row.author;
  const name = author.employee ? `${author.employee.firstName} ${author.employee.lastName}` : author.email;
  return {
    id: row.id,
    attendanceRecordId: row.attendanceRecordId,
    employeeId: row.attendanceRecord.employeeId,
    date: fromDbDate(row.attendanceRecord.date),
    body: row.body,
    author: { id: author.id, name },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrismaAttendanceRepository extends AttendanceRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  // Creates the row or replaces status, note, marker, and clock times. The note and times clear when omitted. Device late/early rules are not applied here.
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
            { email: { contains: word, mode: "insensitive" as const } },
          ],
        })),
      },
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.attendanceRecord.findMany({
        where,
        include: withLogEmployee,
        orderBy: [{ date: "desc" }, { employee: { employeeId: "asc" } }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.attendanceRecord.count({ where }),
    ]);
    return {
      total,
      items: rows.map((row) => ({
        record: recordView(row),
        employee: {
          id: row.employee.id,
          employeeId: row.employee.employeeId,
          firstName: row.employee.firstName,
          lastName: row.employee.lastName,
          designation: row.employee.designation,
          department: row.employee.department,
        },
      })),
    };
  }

  async listInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceLogListResult["items"]> {
    const where = this.rangeEmployeeWhere(from, to, options);
    const rows = await this.prisma.attendanceRecord.findMany({
      where,
      include: withLogEmployee,
      orderBy: [{ date: "asc" }, { employee: { employeeId: "asc" } }],
    });
    return rows.map((row) => ({
      record: recordView(row),
      employee: {
        id: row.employee.id,
        employeeId: row.employee.employeeId,
        firstName: row.employee.firstName,
        lastName: row.employee.lastName,
        designation: row.employee.designation,
        department: row.employee.department,
      },
    }));
  }

  async listMarksInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceRecordView[]> {
    const where = this.rangeEmployeeWhere(from, to, options);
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

  private rangeEmployeeWhere(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Prisma.AttendanceRecordWhereInput {
    const excludeIds = options?.excludeEmployeeIds && options.excludeEmployeeIds.length > 0 ? options.excludeEmployeeIds : null;
    return {
      date: { gte: toDbDate(from), lte: toDbDate(to) },
      employee: {
        ...notCeoEmployee,
        ...(options?.excludeEmploymentStatuses
          ? { employmentStatus: { notIn: [...options.excludeEmploymentStatuses] } }
          : {}),
        ...(excludeIds ? { id: { notIn: [...excludeIds] } } : {}),
      },
    };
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

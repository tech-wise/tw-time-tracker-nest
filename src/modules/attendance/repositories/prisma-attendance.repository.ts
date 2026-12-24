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
  AttendanceLogSortField,
  AttendanceRecordView,
  AttendanceSortDirection,
  AttendanceSource,
  AttendanceStatus,
  MarkAttendanceWrite,
  UnmarkedSortField,
  UpdateAttendanceCommentCommand,
} from "../types";
import {
  AttendanceLogListResult,
  AttendanceRepository,
  DashboardInsightAggregate,
  DashboardInsightEmployeeRow,
  DashboardPeriodAggregate,
  DevicePunchWrite,
  LeanAttendanceMark,
  UnmarkedEmployeeListResult,
} from "./attendance.repository";
import { DailyAttendanceEmployee } from "../types";

// CEO calculates payroll and is omitted from workforce attendance lists and dashboard marks.
const notCeoEmployee: Prisma.EmployeeWhereInput = {
  NOT: { user: { is: { role: { slug: ROLES_RULES.ceoRoleSlug } } } },
};

const withMarker = { markedBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } } } satisfies Prisma.AttendanceRecordInclude;

function logOrderBy(
  sortBy?: AttendanceLogSortField,
  sortDir?: AttendanceSortDirection,
): Prisma.AttendanceRecordOrderByWithRelationInput[] {
  const dir = sortDir === "asc" ? "asc" : sortDir === "desc" ? "desc" : "desc";
  switch (sortBy) {
    case "date":
      return [{ date: dir }, { employee: { employeeId: "asc" } }];
    case "employeeId":
      return [{ employee: { employeeId: dir } }, { date: "desc" }];
    case "name":
      return [{ employee: { firstName: dir } }, { employee: { lastName: dir } }, { date: "desc" }];
    case "department":
      return [{ employee: { department: { name: dir } } }, { date: "desc" }];
    case "designation":
      return [{ employee: { designation: dir } }, { date: "desc" }];
    case "status":
      return [{ status: dir }, { date: "desc" }];
    case "checkIn":
      return [{ checkInAt: { sort: dir, nulls: "last" } }, { date: "desc" }];
    case "checkOut":
      return [{ checkOutAt: { sort: dir, nulls: "last" } }, { date: "desc" }];
    case "source":
      return [{ source: dir }, { date: "desc" }];
    default:
      return [{ date: "desc" }, { employee: { employeeId: "asc" } }];
  }
}

function dashboardSortDir(sortDir?: string): Prisma.Sql {
  return sortDir === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
}

function dashboardCardOrderBy(card: string, sortBy?: string, sortDir?: string): Prisma.Sql {
  const dir = dashboardSortDir(sortDir);
  const dateColumn = card === "unknown" ? Prisma.sql`day` : Prisma.sql`date`;
  switch (sortBy) {
    case "name":
      return Prisma.sql`first_name ${dir}, last_name ${dir}, employee_code ASC`;
    case "employeeId":
      return Prisma.sql`employee_code ${dir}`;
    case "date":
      return card === "total"
        ? Prisma.sql`employee_code ASC`
        : Prisma.sql`${dateColumn} ${dir}, employee_code ASC`;
    case "designation":
      return Prisma.sql`designation ${dir} NULLS LAST, employee_code ASC`;
    case "department":
      return card === "total"
        ? Prisma.sql`department_name ${dir} NULLS LAST, employee_code ASC`
        : Prisma.sql`department_name ${dir} NULLS LAST, ${dateColumn} DESC, employee_code ASC`;
    case "detail":
      if (card === "late") return Prisma.sql`arrival_minutes ${dir} NULLS LAST, employee_code ASC`;
      if (card === "overtime") return Prisma.sql`overtime_minutes ${dir} NULLS LAST, employee_code ASC`;
      if (card === "late_sitting") return Prisma.sql`departure_minutes ${dir} NULLS LAST, employee_code ASC`;
      if (card === "unknown" || card === "total") return Prisma.sql`employee_code ASC`;
      return Prisma.sql`status ${dir}, ${dateColumn} DESC, employee_code ASC`;
    default:
      if (card === "total") return Prisma.sql`employee_code ASC`;
      if (card === "unknown") return Prisma.sql`day DESC, employee_code ASC`;
      return Prisma.sql`date DESC, employee_code ASC`;
  }
}

function dashboardInsightOrderBy(sortBy?: string, sortDir?: string): Prisma.Sql {
  const dir = dashboardSortDir(sortDir);
  switch (sortBy) {
    case "name":
      return Prisma.sql`first_name ${dir}, last_name ${dir}, employee_code ASC`;
    case "designation":
      return Prisma.sql`designation ${dir} NULLS LAST, employee_code ASC`;
    case "department":
      return Prisma.sql`department_name ${dir} NULLS LAST, employee_code ASC`;
    case "value":
      return Prisma.sql`value_minutes ${dir}, employee_code ASC`;
    default:
      return Prisma.sql`value_minutes ASC, employee_code ASC`;
  }
}

function unmarkedDayOrderBy(sortBy?: UnmarkedSortField, sortDir?: AttendanceSortDirection): Prisma.Sql {
  const dir = sortDir === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  switch (sortBy) {
    case "date":
      return Prisma.sql`e.day ${dir}, r.employee_id ASC`;
    case "name":
      return Prisma.sql`r.first_name ${dir}, r.last_name ${dir}, r.employee_id ASC, e.day ASC`;
    case "department":
      return Prisma.sql`d.name ${dir} NULLS LAST, r.employee_id ASC, e.day ASC`;
    case "designation":
      return Prisma.sql`r.designation ${dir}, r.employee_id ASC, e.day ASC`;
    case "employeeId":
    default:
      return Prisma.sql`r.employee_id ${dir}, e.day ASC`;
  }
}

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

  async aggregateDashboardPeriod(query: {
    from: string;
    to: string;
    expectedDays: readonly string[];
    holidayDays: readonly string[];
    timeZone: string;
    lateAfterMinutes: number;
    officeEndMinutes: number;
    standardDayMinutes: number;
  }): Promise<DashboardPeriodAggregate> {
    const expectedDays = [...query.expectedDays];
    const holidayDays = [...query.holidayDays];
    const rows = await this.prisma.$queryRaw<
      Array<{
        roster_count: bigint;
        expected_slots: bigint;
        present_count: bigint;
        present_people: bigint;
        on_leave_count: bigint;
        on_leave_people: bigint;
        wfh_count: bigint;
        wfh_people: bigint;
        late_count: bigint;
        late_people: bigint;
        timed_count: bigint;
        on_time_count: bigint;
        marked_on_expected: bigint;
        unmarked_people: bigint;
        extra_days_count: bigint;
        extra_days_people: bigint;
        overtime_count: bigint;
        overtime_people: bigint;
        overtime_minutes: bigint;
        late_sitting_count: bigint;
        late_sitting_people: bigint;
      }>
    >`
      WITH roster AS (
        SELECT e.id, e.joining_date
        FROM employees e
        LEFT JOIN users u ON u.email = e.email
        LEFT JOIN roles r ON r.id = u.role_id
        WHERE e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
          AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
      ),
      expected AS (
        SELECT d::date AS day
        FROM unnest(CAST(${expectedDays} AS text[])) AS d
      ),
      holidays AS (
        SELECT d::date AS day
        FROM unnest(CAST(${holidayDays} AS text[])) AS d
      ),
      marks AS (
        SELECT
          a.employee_id,
          a.date,
          a.status,
          a.check_in_at,
          a.check_out_at,
          CASE
            WHEN a.check_in_at IS NULL THEN NULL
            ELSE (
              EXTRACT(HOUR FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int * 60
              + EXTRACT(MINUTE FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int
            )
          END AS arrival_minutes,
          CASE
            WHEN a.check_out_at IS NULL THEN NULL
            ELSE (
              EXTRACT(HOUR FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int * 60
              + EXTRACT(MINUTE FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int
            )
          END AS departure_minutes
        FROM attendance_records a
        INNER JOIN roster r ON r.id = a.employee_id
        WHERE a.date >= ${toDbDate(query.from)}::date
          AND a.date <= ${toDbDate(query.to)}::date
      ),
      timed AS (
        SELECT
          employee_id,
          arrival_minutes,
          departure_minutes,
          CASE
            WHEN arrival_minutes IS NULL OR departure_minutes IS NULL THEN 0
            ELSE GREATEST(0, (departure_minutes - arrival_minutes) - ${query.standardDayMinutes})
          END AS overtime_minutes
        FROM marks
      )
      SELECT
        (SELECT COUNT(*)::bigint FROM roster) AS roster_count,
        (
          SELECT COUNT(*)::bigint
          FROM roster r
          CROSS JOIN expected e
          WHERE e.day >= r.joining_date
        ) AS expected_slots,
        (SELECT COUNT(*)::bigint FROM marks WHERE status IN ('FULL_ONSITE', 'HALF_ONSITE', 'HALF_ONSITE_HALF_WFH')) AS present_count,
        (SELECT COUNT(DISTINCT employee_id)::bigint FROM marks WHERE status IN ('FULL_ONSITE', 'HALF_ONSITE', 'HALF_ONSITE_HALF_WFH')) AS present_people,
        (SELECT COUNT(*)::bigint FROM marks WHERE status = 'LEAVE') AS on_leave_count,
        (SELECT COUNT(DISTINCT employee_id)::bigint FROM marks WHERE status = 'LEAVE') AS on_leave_people,
        (SELECT COUNT(*)::bigint FROM marks WHERE status IN ('FULL_WFH', 'HALF_WFH')) AS wfh_count,
        (SELECT COUNT(DISTINCT employee_id)::bigint FROM marks WHERE status IN ('FULL_WFH', 'HALF_WFH')) AS wfh_people,
        (SELECT COUNT(*)::bigint FROM marks WHERE arrival_minutes IS NOT NULL AND arrival_minutes > ${query.lateAfterMinutes}) AS late_count,
        (SELECT COUNT(DISTINCT employee_id)::bigint FROM marks WHERE arrival_minutes IS NOT NULL AND arrival_minutes > ${query.lateAfterMinutes}) AS late_people,
        (SELECT COUNT(*)::bigint FROM marks WHERE check_in_at IS NOT NULL) AS timed_count,
        (SELECT COUNT(*)::bigint FROM marks WHERE arrival_minutes IS NOT NULL AND arrival_minutes <= ${query.lateAfterMinutes}) AS on_time_count,
        (
          SELECT COUNT(*)::bigint
          FROM marks m
          INNER JOIN roster r ON r.id = m.employee_id
          WHERE m.date IN (SELECT day FROM expected)
            AND m.date >= r.joining_date
        ) AS marked_on_expected,
        (
          SELECT COUNT(*)::bigint
          FROM roster r
          WHERE EXISTS (
            SELECT 1
            FROM expected e
            WHERE e.day >= r.joining_date
              AND NOT EXISTS (
                SELECT 1 FROM marks m WHERE m.employee_id = r.id AND m.date = e.day
              )
          )
        ) AS unmarked_people,
        (
          SELECT COUNT(*)::bigint
          FROM marks
          WHERE status IN ('FULL_ONSITE', 'HALF_ONSITE', 'FULL_WFH', 'HALF_WFH', 'HALF_ONSITE_HALF_WFH')
            AND (EXTRACT(DOW FROM date) IN (0, 6) OR date IN (SELECT day FROM holidays))
        ) AS extra_days_count,
        (
          SELECT COUNT(DISTINCT employee_id)::bigint
          FROM marks
          WHERE status IN ('FULL_ONSITE', 'HALF_ONSITE', 'FULL_WFH', 'HALF_WFH', 'HALF_ONSITE_HALF_WFH')
            AND (EXTRACT(DOW FROM date) IN (0, 6) OR date IN (SELECT day FROM holidays))
        ) AS extra_days_people,
        (SELECT COUNT(*)::bigint FROM timed WHERE overtime_minutes > 0) AS overtime_count,
        (SELECT COUNT(DISTINCT employee_id)::bigint FROM timed WHERE overtime_minutes > 0) AS overtime_people,
        (SELECT COALESCE(SUM(overtime_minutes), 0)::bigint FROM timed) AS overtime_minutes,
        (SELECT COUNT(*)::bigint FROM timed WHERE departure_minutes IS NOT NULL AND departure_minutes > ${query.officeEndMinutes}) AS late_sitting_count,
        (SELECT COUNT(DISTINCT employee_id)::bigint FROM timed WHERE departure_minutes IS NOT NULL AND departure_minutes > ${query.officeEndMinutes}) AS late_sitting_people
    `;
    const row = rows[0];
    const n = (value: bigint | null | undefined) => Number(value ?? 0);
    return {
      rosterCount: n(row?.roster_count),
      expectedSlots: n(row?.expected_slots),
      presentCount: n(row?.present_count),
      presentPeople: n(row?.present_people),
      onLeaveCount: n(row?.on_leave_count),
      onLeavePeople: n(row?.on_leave_people),
      wfhCount: n(row?.wfh_count),
      wfhPeople: n(row?.wfh_people),
      lateCount: n(row?.late_count),
      latePeople: n(row?.late_people),
      timedCount: n(row?.timed_count),
      onTimeCount: n(row?.on_time_count),
      markedOnExpectedDays: n(row?.marked_on_expected),
      unmarkedPeople: n(row?.unmarked_people),
      extraDaysCount: n(row?.extra_days_count),
      extraDaysPeople: n(row?.extra_days_people),
      overtimeCount: n(row?.overtime_count),
      overtimePeople: n(row?.overtime_people),
      overtimeMinutes: n(row?.overtime_minutes),
      lateSittingCount: n(row?.late_sitting_count),
      lateSittingPeople: n(row?.late_sitting_people),
    };
  }

  async listExtraDayMarks(query: {
    from: string;
    to: string;
    holidayDays: readonly string[];
    limit?: number;
  }): Promise<AttendanceLogListResult["items"]> {
    const holidayDays = [...query.holidayDays];
    const limitSql = query.limit != null ? Prisma.sql`LIMIT ${query.limit}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<
      Array<{
        employee_uuid: string;
        employee_code: string;
        first_name: string;
        last_name: string;
        designation: string;
        department_id: string | null;
        department_code: string | null;
        department_name: string | null;
        date: Date;
        status: string;
        note: string | null;
        source: string;
        check_in_at: Date | null;
        check_out_at: Date | null;
        updated_at: Date;
      }>
    >`
      WITH holidays AS (
        SELECT d::date AS day FROM unnest(CAST(${holidayDays} AS text[])) AS d
      )
      SELECT
        e.id AS employee_uuid,
        e.employee_id AS employee_code,
        e.first_name,
        e.last_name,
        e.designation,
        d.id AS department_id,
        d.code AS department_code,
        d.name AS department_name,
        a.date,
        a.status,
        a.note,
        a.source,
        a.check_in_at,
        a.check_out_at,
        a.updated_at
      FROM attendance_records a
      INNER JOIN employees e ON e.id = a.employee_id
      LEFT JOIN departments d ON d.id = e.department_id
      LEFT JOIN users u ON u.email = e.email
      LEFT JOIN roles r ON r.id = u.role_id
      WHERE a.date >= ${toDbDate(query.from)}::date
        AND a.date <= ${toDbDate(query.to)}::date
        AND e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
        AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
        AND a.status IN ('FULL_ONSITE', 'HALF_ONSITE', 'FULL_WFH', 'HALF_WFH', 'HALF_ONSITE_HALF_WFH')
        AND (
          EXTRACT(DOW FROM a.date) IN (0, 6)
          OR a.date IN (SELECT day FROM holidays)
        )
      ORDER BY a.date DESC, e.employee_id ASC
      ${limitSql}
    `;
    return rows.map((row) => ({
      record: {
        employeeId: row.employee_uuid,
        date: fromDbDate(row.date),
        status: row.status as AttendanceStatus,
        note: row.note,
        source: row.source as AttendanceSource,
        checkInAt: row.check_in_at ? row.check_in_at.toISOString() : null,
        checkOutAt: row.check_out_at ? row.check_out_at.toISOString() : null,
        markedBy: null,
        updatedAt: row.updated_at.toISOString(),
      },
      employee: {
        id: row.employee_uuid,
        employeeId: row.employee_code,
        firstName: row.first_name,
        lastName: row.last_name,
        designation: row.designation,
        department:
          row.department_id && row.department_code && row.department_name
            ? { id: row.department_id, code: row.department_code, name: row.department_name }
            : { id: "", code: "", name: "" },
      },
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

  async listDailyBoard(query: {
    date: string;
    page: number;
    pageSize: number;
    departmentId?: string;
    departmentIds?: string[];
    employeeIds?: string[];
    statuses?: readonly AttendanceStatus[];
    search?: string;
  }): Promise<{ items: Array<{ employee: DailyAttendanceEmployee; record: AttendanceRecordView | null }>; total: number }> {
    const departmentIds = [...new Set([...(query.departmentIds ?? []), ...(query.departmentId ? [query.departmentId] : [])])];
    const employeeIds = query.employeeIds ?? [];
    const statuses = [...(query.statuses ?? [])];
    const words = (query.search ?? "").split(/\s+/).filter((word) => word.length > 0);
    const requireStatus = statuses.length > 0;
    const rows = await this.prisma.$queryRaw<
      Array<{
        total_count: bigint;
        employee_uuid: string;
        employee_code: string;
        first_name: string;
        last_name: string;
        designation: string;
        department_id: string | null;
        department_code: string | null;
        department_name: string | null;
        status: string | null;
        note: string | null;
        source: string | null;
        check_in_at: Date | null;
        check_out_at: Date | null;
        updated_at: Date | null;
      }>
    >`
      WITH roster AS (
        SELECT e.id, e.employee_id, e.first_name, e.last_name, e.designation, e.department_id
        FROM employees e
        LEFT JOIN users u ON u.email = e.email
        LEFT JOIN roles r ON r.id = u.role_id
        WHERE e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
          AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
          AND (
            cardinality(CAST(${departmentIds} AS text[])) = 0
            OR e.department_id::text = ANY(CAST(${departmentIds} AS text[]))
          )
          AND (
            cardinality(CAST(${employeeIds} AS text[])) = 0
            OR e.id::text = ANY(CAST(${employeeIds} AS text[]))
          )
          AND (
            cardinality(CAST(${words} AS text[])) = 0
            OR (
              SELECT bool_and(
                e.employee_id ILIKE '%' || w.word || '%'
                OR e.first_name ILIKE '%' || w.word || '%'
                OR e.last_name ILIKE '%' || w.word || '%'
              )
              FROM unnest(CAST(${words} AS text[])) AS w(word)
            )
          )
      ),
      board AS (
        SELECT
          r.*,
          a.status,
          a.note,
          a.source,
          a.check_in_at,
          a.check_out_at,
          a.updated_at,
          COUNT(*) OVER() AS total_count
        FROM roster r
        LEFT JOIN attendance_records a
          ON a.employee_id = r.id AND a.date = ${toDbDate(query.date)}::date
        WHERE (
          ${requireStatus} = false
          OR (a.status IS NOT NULL AND a.status = ANY(CAST(${statuses} AS text[])))
        )
      )
      SELECT
        b.total_count,
        b.id AS employee_uuid,
        b.employee_id AS employee_code,
        b.first_name,
        b.last_name,
        b.designation,
        d.id AS department_id,
        d.code AS department_code,
        d.name AS department_name,
        b.status,
        b.note,
        b.source,
        b.check_in_at,
        b.check_out_at,
        b.updated_at
      FROM board b
      LEFT JOIN departments d ON d.id = b.department_id
      ORDER BY b.employee_id ASC
      OFFSET ${(query.page - 1) * query.pageSize}
      LIMIT ${query.pageSize}
    `;
    return {
      total: Number(rows[0]?.total_count ?? 0),
      items: rows.map((row) => ({
        employee: this.mapEmployeeRow(row),
        record: row.status
          ? {
              employeeId: row.employee_uuid,
              date: query.date,
              status: row.status as AttendanceStatus,
              note: row.note,
              source: (row.source ?? "MANUAL") as AttendanceSource,
              checkInAt: row.check_in_at ? row.check_in_at.toISOString() : null,
              checkOutAt: row.check_out_at ? row.check_out_at.toISOString() : null,
              markedBy: null,
              updatedAt: (row.updated_at ?? new Date()).toISOString(),
            }
          : null,
      })),
    };
  }

  async listUnmarkedEmployees(query: {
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
  }): Promise<UnmarkedEmployeeListResult> {
    const expectedDays = [...query.expectedDays];
    const departmentIds = query.departmentIds ?? [];
    const employeeIds = query.employeeIds ?? [];
    const words = (query.search ?? "").split(/\s+/).filter((word) => word.length > 0);
    const sortBy = query.sortBy as UnmarkedSortField | undefined;
    const sortDir = query.sortDir as AttendanceSortDirection | undefined;
    return this.listUnmarkedDays({
      expectedDays,
      departmentIds,
      employeeIds,
      words,
      page: query.page,
      pageSize: query.pageSize,
      sortBy,
      sortDir,
    });
  }

  private async listUnmarkedDays(query: {
    expectedDays: string[];
    departmentIds: string[];
    employeeIds: string[];
    words: string[];
    page: number;
    pageSize: number;
    sortBy?: UnmarkedSortField;
    sortDir?: AttendanceSortDirection;
  }): Promise<UnmarkedEmployeeListResult> {
    const orderBy = unmarkedDayOrderBy(query.sortBy, query.sortDir);
    const rows = await this.prisma.$queryRaw<
      Array<{
        total_count: bigint;
        employee_uuid: string;
        employee_code: string;
        first_name: string;
        last_name: string;
        designation: string;
        department_id: string | null;
        department_code: string | null;
        department_name: string | null;
        unmarked_day: Date;
      }>
    >`
      WITH expected AS (
        SELECT d::date AS day FROM unnest(CAST(${query.expectedDays} AS text[])) AS d
      ),
      roster AS (
        SELECT e.id, e.employee_id, e.first_name, e.last_name, e.designation, e.department_id, e.joining_date
        FROM employees e
        LEFT JOIN users u ON u.email = e.email
        LEFT JOIN roles r ON r.id = u.role_id
        WHERE e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
          AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
          AND (
            cardinality(CAST(${query.departmentIds} AS text[])) = 0
            OR e.department_id::text = ANY(CAST(${query.departmentIds} AS text[]))
          )
          AND (
            cardinality(CAST(${query.employeeIds} AS text[])) = 0
            OR e.id::text = ANY(CAST(${query.employeeIds} AS text[]))
          )
          AND (
            cardinality(CAST(${query.words} AS text[])) = 0
            OR (
              SELECT bool_and(
                e.employee_id ILIKE '%' || w.word || '%'
                OR e.first_name ILIKE '%' || w.word || '%'
                OR e.last_name ILIKE '%' || w.word || '%'
              )
              FROM unnest(CAST(${query.words} AS text[])) AS w(word)
            )
          )
      )
      SELECT
        COUNT(*) OVER() AS total_count,
        r.id AS employee_uuid,
        r.employee_id AS employee_code,
        r.first_name,
        r.last_name,
        r.designation,
        d.id AS department_id,
        d.code AS department_code,
        d.name AS department_name,
        e.day AS unmarked_day
      FROM roster r
      INNER JOIN expected e ON e.day >= r.joining_date
      LEFT JOIN departments d ON d.id = r.department_id
      WHERE NOT EXISTS (
        SELECT 1
        FROM attendance_records a
        WHERE a.employee_id = r.id AND a.date = e.day
      )
      ORDER BY ${orderBy}
      OFFSET ${(query.page - 1) * query.pageSize}
      LIMIT ${query.pageSize}
    `;
    return {
      total: Number(rows[0]?.total_count ?? 0),
      items: rows.map((row) => ({
        employee: this.mapEmployeeRow(row),
        unmarkedDates: [fromDbDate(row.unmarked_day)],
      })),
    };
  }

  async listDashboardCardRows(query: {
    card: string;
    from: string;
    to: string;
    expectedDays: readonly string[];
    holidayDays: readonly string[];
    timeZone: string;
    lateAfterMinutes: number;
    officeEndMinutes: number;
    standardDayMinutes: number;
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
  }> {
    const expectedDays = [...query.expectedDays];
    const holidayDays = [...query.holidayDays];
    const offset = (query.page - 1) * query.pageSize;
    if (query.card === "total") {
      const filtered = Prisma.sql`
        SELECT
          e.id AS employee_uuid,
          e.employee_id AS employee_code,
          e.first_name,
          e.last_name,
          e.designation,
          d.id AS department_id,
          d.code AS department_code,
          d.name AS department_name
        FROM employees e
        LEFT JOIN departments d ON d.id = e.department_id
        LEFT JOIN users u ON u.email = e.email
        LEFT JOIN roles r ON r.id = u.role_id
        WHERE e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
          AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
      `;
      const total = await this.countRows(filtered);
      const rows = await this.prisma.$queryRaw<
        Array<{
          employee_uuid: string;
          employee_code: string;
          first_name: string;
          last_name: string;
          designation: string;
          department_id: string | null;
          department_code: string | null;
          department_name: string | null;
        }>
      >`
        SELECT * FROM (${filtered}) AS page_rows
        ORDER BY ${dashboardCardOrderBy("total", query.sortBy, query.sortDir)}
        LIMIT ${query.pageSize}
        OFFSET ${offset}
      `;
      return { total, items: rows.map((row) => ({ employee: this.mapEmployeeRow(row), date: null, detail: null })) };
    }

    if (query.card === "unknown") {
      const filtered = Prisma.sql`
        WITH expected AS (
          SELECT d::date AS day FROM unnest(CAST(${expectedDays} AS text[])) AS d
        ),
        roster AS (
          SELECT e.id, e.employee_id, e.first_name, e.last_name, e.designation, e.department_id, e.joining_date
          FROM employees e
          LEFT JOIN users u ON u.email = e.email
          LEFT JOIN roles r ON r.id = u.role_id
          WHERE e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
            AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
        )
        SELECT
          r.id AS employee_uuid,
          r.employee_id AS employee_code,
          r.first_name,
          r.last_name,
          r.designation,
          d.id AS department_id,
          d.code AS department_code,
          d.name AS department_name,
          e.day
        FROM roster r
        CROSS JOIN expected e
        LEFT JOIN departments d ON d.id = r.department_id
        WHERE e.day >= r.joining_date
          AND NOT EXISTS (
            SELECT 1 FROM attendance_records a WHERE a.employee_id = r.id AND a.date = e.day
          )
      `;
      const total = await this.countRows(filtered);
      const rows = await this.prisma.$queryRaw<
        Array<{
          employee_uuid: string;
          employee_code: string;
          first_name: string;
          last_name: string;
          designation: string;
          department_id: string | null;
          department_code: string | null;
          department_name: string | null;
          day: Date;
        }>
      >`
        SELECT * FROM (${filtered}) AS page_rows
        ORDER BY ${dashboardCardOrderBy("unknown", query.sortBy, query.sortDir)}
        LIMIT ${query.pageSize}
        OFFSET ${offset}
      `;
      return {
        total,
        items: rows.map((row) => ({
          employee: this.mapEmployeeRow(row),
          date: fromDbDate(row.day),
          detail: "Not marked",
        })),
      };
    }

    const filtered = Prisma.sql`
      WITH holidays AS (
        SELECT d::date AS day FROM unnest(CAST(${holidayDays} AS text[])) AS d
      ),
      marks AS (
        SELECT
          a.employee_id,
          a.date,
          a.status,
          CASE
            WHEN a.check_in_at IS NULL THEN NULL
            ELSE (
              EXTRACT(HOUR FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int * 60
              + EXTRACT(MINUTE FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int
            )
          END AS arrival_minutes,
          CASE
            WHEN a.check_out_at IS NULL THEN NULL
            ELSE (
              EXTRACT(HOUR FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int * 60
              + EXTRACT(MINUTE FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int
            )
          END AS departure_minutes
        FROM attendance_records a
        INNER JOIN employees e ON e.id = a.employee_id
        LEFT JOIN users u ON u.email = e.email
        LEFT JOIN roles r ON r.id = u.role_id
        WHERE a.date >= ${toDbDate(query.from)}::date
          AND a.date <= ${toDbDate(query.to)}::date
          AND e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
          AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
      ),
      timed AS (
        SELECT
          employee_id,
          date,
          status,
          arrival_minutes,
          departure_minutes,
          CASE
            WHEN arrival_minutes IS NULL OR departure_minutes IS NULL THEN 0
            ELSE GREATEST(0, (departure_minutes - arrival_minutes) - ${query.standardDayMinutes})
          END AS overtime_minutes
        FROM marks
      )
      SELECT
        e.id AS employee_uuid,
        e.employee_id AS employee_code,
        e.first_name,
        e.last_name,
        e.designation,
        d.id AS department_id,
        d.code AS department_code,
        d.name AS department_name,
        m.date,
        m.status,
        m.arrival_minutes,
        m.departure_minutes,
        m.overtime_minutes
      FROM timed m
      INNER JOIN employees e ON e.id = m.employee_id
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE (
        (${query.card} = 'present' AND m.status IN ('FULL_ONSITE', 'HALF_ONSITE', 'HALF_ONSITE_HALF_WFH'))
        OR (${query.card} = 'on_leave' AND m.status = 'LEAVE')
        OR (${query.card} = 'wfh' AND m.status IN ('FULL_WFH', 'HALF_WFH'))
        OR (${query.card} = 'marked')
        OR (
          ${query.card} = 'late'
          AND m.arrival_minutes IS NOT NULL
          AND m.arrival_minutes > ${query.lateAfterMinutes}
        )
        OR (
          ${query.card} = 'extra_days'
          AND m.status IN ('FULL_ONSITE', 'HALF_ONSITE', 'FULL_WFH', 'HALF_WFH', 'HALF_ONSITE_HALF_WFH')
          AND (EXTRACT(DOW FROM m.date) IN (0, 6) OR m.date IN (SELECT day FROM holidays))
        )
        OR (${query.card} = 'overtime' AND m.overtime_minutes > 0)
        OR (
          ${query.card} = 'late_sitting'
          AND m.departure_minutes IS NOT NULL
          AND m.departure_minutes > ${query.officeEndMinutes}
        )
      )
    `;
    const total = await this.countRows(filtered);
    const rows = await this.prisma.$queryRaw<
      Array<{
        employee_uuid: string;
        employee_code: string;
        first_name: string;
        last_name: string;
        designation: string;
        department_id: string | null;
        department_code: string | null;
        department_name: string | null;
        date: Date;
        status: string;
        arrival_minutes: number | null;
        departure_minutes: number | null;
        overtime_minutes: number | null;
      }>
    >`
      SELECT * FROM (${filtered}) AS page_rows
      ORDER BY ${dashboardCardOrderBy(query.card, query.sortBy, query.sortDir)}
      LIMIT ${query.pageSize}
      OFFSET ${offset}
    `;
    return {
      total,
      items: rows.map((row) => ({
        employee: this.mapEmployeeRow(row),
        date: fromDbDate(row.date),
        detail: null,
        status: row.status as AttendanceStatus,
        arrivalMinutes: row.arrival_minutes,
        departureMinutes: row.departure_minutes,
        overtimeMinutes: row.overtime_minutes,
      })),
    };
  }

  async aggregateInsightSeries(query: {
    from: string;
    to: string;
    workingDays: readonly string[];
    timeZone: string;
  }): Promise<DashboardInsightAggregate> {
    const workingDays = [...query.workingDays];
    const daily = await this.prisma.$queryRaw<
      Array<{
        day: Date;
        avg_arrival: number | null;
        avg_departure: number | null;
        avg_duration: number | null;
        sample_size: bigint;
      }>
    >`
      WITH working AS (
        SELECT d::date AS day FROM unnest(CAST(${workingDays} AS text[])) AS d
      ),
      punches AS (
        SELECT
          a.date,
          (
            EXTRACT(HOUR FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int * 60
            + EXTRACT(MINUTE FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int
          ) AS arrival_minutes,
          CASE
            WHEN a.check_out_at IS NULL THEN NULL
            ELSE (
              EXTRACT(HOUR FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int * 60
              + EXTRACT(MINUTE FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int
            )
          END AS departure_minutes
        FROM attendance_records a
        INNER JOIN employees e ON e.id = a.employee_id
        LEFT JOIN users u ON u.email = e.email
        LEFT JOIN roles r ON r.id = u.role_id
        INNER JOIN working w ON w.day = a.date
        WHERE a.date >= ${toDbDate(query.from)}::date
          AND a.date <= ${toDbDate(query.to)}::date
          AND a.check_in_at IS NOT NULL
          AND e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
          AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
      )
      SELECT
        w.day,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY p.arrival_minutes)::float8 AS avg_arrival,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY p.departure_minutes) FILTER (WHERE p.departure_minutes IS NOT NULL)::float8 AS avg_departure,
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY GREATEST(0, p.departure_minutes - p.arrival_minutes)
        ) FILTER (WHERE p.departure_minutes IS NOT NULL)::float8 AS avg_duration,
        COUNT(p.arrival_minutes)::bigint AS sample_size
      FROM working w
      LEFT JOIN punches p ON p.date = w.day
      GROUP BY w.day
      ORDER BY w.day ASC
    `;
    const overall = await this.prisma.$queryRaw<
      Array<{
        avg_arrival: number | null;
        avg_departure: number | null;
        avg_duration: number | null;
      }>
    >`
      WITH working AS (
        SELECT d::date AS day FROM unnest(CAST(${workingDays} AS text[])) AS d
      ),
      punches AS (
        SELECT
          (
            EXTRACT(HOUR FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int * 60
            + EXTRACT(MINUTE FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int
          ) AS arrival_minutes,
          CASE
            WHEN a.check_out_at IS NULL THEN NULL
            ELSE (
              EXTRACT(HOUR FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int * 60
              + EXTRACT(MINUTE FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int
            )
          END AS departure_minutes
        FROM attendance_records a
        INNER JOIN employees e ON e.id = a.employee_id
        LEFT JOIN users u ON u.email = e.email
        LEFT JOIN roles r ON r.id = u.role_id
        INNER JOIN working w ON w.day = a.date
        WHERE a.date >= ${toDbDate(query.from)}::date
          AND a.date <= ${toDbDate(query.to)}::date
          AND a.check_in_at IS NOT NULL
          AND e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
          AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
      )
      SELECT
        percentile_cont(0.5) WITHIN GROUP (ORDER BY arrival_minutes)::float8 AS avg_arrival,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY departure_minutes) FILTER (WHERE departure_minutes IS NOT NULL)::float8 AS avg_departure,
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY GREATEST(0, departure_minutes - arrival_minutes)
        ) FILTER (WHERE departure_minutes IS NOT NULL)::float8 AS avg_duration
      FROM punches
    `;
    const top = overall[0];
    return {
      averageArrivalMinutes: top?.avg_arrival ?? null,
      averageDepartureMinutes: top?.avg_departure ?? null,
      averageDurationMinutes: top?.avg_duration ?? null,
      daily: daily.map((row) => ({
        date: fromDbDate(row.day),
        averageArrivalMinutes: row.avg_arrival,
        averageDepartureMinutes: row.avg_departure,
        averageDurationMinutes: row.avg_duration,
        sampleSize: Number(row.sample_size),
      })),
    };
  }

  async listInsightEmployeeAverages(query: {
    from: string;
    to: string;
    metric: "arrival" | "departure" | "duration";
    timeZone: string;
    page: number;
    pageSize: number;
    sortBy?: string;
    sortDir?: string;
  }): Promise<{ total: number; items: DashboardInsightEmployeeRow[] }> {
    const filtered = Prisma.sql`
      WITH punches AS (
        SELECT
          a.employee_id,
          (
            EXTRACT(HOUR FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int * 60
            + EXTRACT(MINUTE FROM (a.check_in_at AT TIME ZONE ${query.timeZone}))::int
          ) AS arrival_minutes,
          CASE
            WHEN a.check_out_at IS NULL THEN NULL
            ELSE (
              EXTRACT(HOUR FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int * 60
              + EXTRACT(MINUTE FROM (a.check_out_at AT TIME ZONE ${query.timeZone}))::int
            )
          END AS departure_minutes
        FROM attendance_records a
        INNER JOIN employees e ON e.id = a.employee_id
        LEFT JOIN users u ON u.email = e.email
        LEFT JOIN roles r ON r.id = u.role_id
        WHERE a.date >= ${toDbDate(query.from)}::date
          AND a.date <= ${toDbDate(query.to)}::date
          AND a.check_in_at IS NOT NULL
          AND e.employment_status NOT IN ('TERMINATED', 'RESIGNED')
          AND (r.slug IS NULL OR r.slug <> ${ROLES_RULES.ceoRoleSlug})
      ),
      scored AS (
        SELECT
          employee_id,
          CASE
            WHEN ${query.metric} = 'arrival' THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY arrival_minutes)
            WHEN ${query.metric} = 'departure' THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY departure_minutes) FILTER (WHERE departure_minutes IS NOT NULL)
            ELSE percentile_cont(0.5) WITHIN GROUP (ORDER BY GREATEST(0, departure_minutes - arrival_minutes)) FILTER (WHERE departure_minutes IS NOT NULL)
          END AS value_minutes
        FROM punches
        GROUP BY employee_id
      )
      SELECT
        e.id AS employee_uuid,
        e.employee_id AS employee_code,
        e.first_name,
        e.last_name,
        e.designation,
        d.id AS department_id,
        d.code AS department_code,
        d.name AS department_name,
        s.value_minutes::float8 AS value_minutes
      FROM scored s
      INNER JOIN employees e ON e.id = s.employee_id
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE s.value_minutes IS NOT NULL
    `;
    const total = await this.countRows(filtered);
    const rows = await this.prisma.$queryRaw<
      Array<{
        employee_uuid: string;
        employee_code: string;
        first_name: string;
        last_name: string;
        designation: string;
        department_id: string | null;
        department_code: string | null;
        department_name: string | null;
        value_minutes: number;
      }>
    >`
      SELECT * FROM (${filtered}) AS page_rows
      ORDER BY ${dashboardInsightOrderBy(query.sortBy, query.sortDir)}
      LIMIT ${query.pageSize}
      OFFSET ${(query.page - 1) * query.pageSize}
    `;
    return {
      total,
      items: rows.map((row) => ({
        employee: this.mapEmployeeRow(row),
        valueMinutes: row.value_minutes,
      })),
    };
  }

  // Counts a filtered drill-down query without loading its rows.
  private async countRows(filtered: Prisma.Sql): Promise<number> {
    const rows = await this.prisma.$queryRaw<Array<{ total: number }>>`
      SELECT COUNT(*)::int AS total FROM (${filtered}) AS counted
    `;
    return Number(rows[0]?.total ?? 0);
  }

  private mapEmployeeRow(row: {
    employee_uuid: string;
    employee_code: string;
    first_name: string;
    last_name: string;
    designation: string;
    department_id: string | null;
    department_code: string | null;
    department_name: string | null;
  }): DailyAttendanceEmployee {
    return {
      id: row.employee_uuid,
      employeeId: row.employee_code,
      firstName: row.first_name,
      lastName: row.last_name,
      designation: row.designation,
      department:
        row.department_id && row.department_code && row.department_name
          ? { id: row.department_id, code: row.department_code, name: row.department_name }
          : { id: "", code: "", name: "" },
    };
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

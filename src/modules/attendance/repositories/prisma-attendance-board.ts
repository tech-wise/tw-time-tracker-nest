// Purpose: Load the day board and unmarked employee-date rows from PostgreSQL.
// Boundary: Joins employees in SQL so filters and pagination stay in the database. Does not decide who may mark.
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { ROLES_RULES } from "../../../config/roles.rules";
import { PrismaService } from "../../../database/prisma.service";
import { AttendanceRecordView, AttendanceSortDirection, AttendanceSource, AttendanceStatus, DailyAttendanceEmployee, UnmarkedSortField } from "../types";
import { UnmarkedEmployeeListResult } from "./attendance.repository";
import { mapEmployeeRow, markOptionalOn } from "./prisma-attendance.mapping";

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

export class PrismaAttendanceBoard {
  constructor(private readonly prisma: PrismaService) {}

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
        employee: mapEmployeeRow(row),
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
        AND NOT ${markOptionalOn(Prisma.sql`r.id`, Prisma.sql`e.day`)}
      ORDER BY ${orderBy}
      OFFSET ${(query.page - 1) * query.pageSize}
      LIMIT ${query.pageSize}
    `;
    return {
      total: Number(rows[0]?.total_count ?? 0),
      items: rows.map((row) => ({
        employee: mapEmployeeRow(row),
        unmarkedDates: [fromDbDate(row.unmarked_day)],
      })),
    };
  }
}

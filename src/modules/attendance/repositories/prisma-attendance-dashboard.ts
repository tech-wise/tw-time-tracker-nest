// Purpose: Aggregate dashboard cards, extra-day marks, and card drill-down rows in PostgreSQL.
// Boundary: SQL owns filters and counts. Does not map dashboard DTOs or decide the selected period.
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { ROLES_RULES } from "../../../config/roles.rules";
import { PrismaService } from "../../../database/prisma.service";
import { AttendanceSource, AttendanceStatus, DailyAttendanceEmployee } from "../types";
import { AttendanceLogListResult, DashboardPeriodAggregate } from "./attendance.repository";
import { mapEmployeeRow, markOptionalOn } from "./prisma-attendance.mapping";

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

export class PrismaAttendanceDashboard {
  constructor(private readonly prisma: PrismaService) {}

  async aggregateDashboardPeriod(query: {
    from: string;
    to: string;
    expectedDays: readonly string[];
    holidayDays: readonly string[];
    timeZone: string;
    lateAfterMinutes: number;
    lateDepartureAfterMinutes: number;
    overtimeThresholdMinutes: number;
  }): Promise<DashboardPeriodAggregate> {
    const expectedDays = [...query.expectedDays];
    const holidayDays = [...query.holidayDays];
    const markOptional = markOptionalOn(Prisma.sql`r.id`, Prisma.sql`e.day`);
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
            ELSE GREATEST(0, (departure_minutes - arrival_minutes) - ${query.overtimeThresholdMinutes})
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
            -- A marked day stays expected, so shares of expected days never exceed 100%.
            AND (
              NOT ${markOptional}
              OR EXISTS (SELECT 1 FROM marks m WHERE m.employee_id = r.id AND m.date = e.day)
            )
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
              AND NOT ${markOptional}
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
        (SELECT COUNT(*)::bigint FROM timed WHERE departure_minutes IS NOT NULL AND departure_minutes > ${query.lateDepartureAfterMinutes}) AS late_sitting_count,
        (SELECT COUNT(DISTINCT employee_id)::bigint FROM timed WHERE departure_minutes IS NOT NULL AND departure_minutes > ${query.lateDepartureAfterMinutes}) AS late_sitting_people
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
      employee: mapEmployeeRow(row),
    }));
  }

  async listDashboardCardRows(query: {
    card: string;
    from: string;
    to: string;
    expectedDays: readonly string[];
    holidayDays: readonly string[];
    timeZone: string;
    lateAfterMinutes: number;
    lateDepartureAfterMinutes: number;
    overtimeThresholdMinutes: number;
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
      return { total, items: rows.map((row) => ({ employee: mapEmployeeRow(row), date: null, detail: null })) };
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
          AND NOT ${markOptionalOn(Prisma.sql`r.id`, Prisma.sql`e.day`)}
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
          employee: mapEmployeeRow(row),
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
            ELSE GREATEST(0, (departure_minutes - arrival_minutes) - ${query.overtimeThresholdMinutes})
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
          AND m.departure_minutes > ${query.lateDepartureAfterMinutes}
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
        employee: mapEmployeeRow(row),
        date: fromDbDate(row.date),
        detail: null,
        status: row.status as AttendanceStatus,
        arrivalMinutes: row.arrival_minutes,
        departureMinutes: row.departure_minutes,
        overtimeMinutes: row.overtime_minutes,
      })),
    };
  }

  // Counts a filtered drill-down query without loading its rows.
  async countRows(filtered: Prisma.Sql): Promise<number> {
    const rows = await this.prisma.$queryRaw<Array<{ total: number }>>`
      SELECT COUNT(*)::int AS total FROM (${filtered}) AS counted
    `;
    return Number(rows[0]?.total ?? 0);
  }
}

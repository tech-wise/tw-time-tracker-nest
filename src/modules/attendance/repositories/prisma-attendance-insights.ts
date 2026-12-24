// Purpose: Aggregate dashboard punch-time insights in PostgreSQL.
// Boundary: SQL owns medians, filters, and pagination. Does not map insight DTOs or decide the selected period.
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { ROLES_RULES } from "../../../config/roles.rules";
import { PrismaService } from "../../../database/prisma.service";
import { DashboardInsightAggregate, DashboardInsightEmployeeRow } from "./attendance.repository";
import { PrismaAttendanceDashboard } from "./prisma-attendance-dashboard";
import { mapEmployeeRow } from "./prisma-attendance.mapping";

function dashboardSortDir(sortDir?: string): Prisma.Sql {
  return sortDir === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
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

export class PrismaAttendanceInsights {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dashboard: PrismaAttendanceDashboard,
  ) {}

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
    const total = await this.dashboard.countRows(filtered);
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
        employee: mapEmployeeRow(row),
        valueMinutes: row.value_minutes,
      })),
    };
  }
}

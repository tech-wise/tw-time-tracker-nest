// Purpose: Dashboard attendance cards and time insights for a selected period (presets or custom from/to).
// Boundary: Uses EmployeesService + AttendanceRepository. Skips leavers and SKIP_PAYROLL staff. Does not know HTTP.
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import {
  addDays,
  addMonths,
  daysBetween,
  eachDay,
  isWeekend,
  minutesInZone,
  monthRange,
  weekRangeContaining,
} from "../../../common/calendar";
import { CompanyCalendar } from "../../../common/company-calendar";
import { InvalidInputError } from "../../../common/domain-errors";
import { attendanceConfig } from "../../../config/attendance.config";
import { ATTENDANCE_RULES } from "../../../config/attendance.rules";
import { EmployeesService } from "../../employees/services/employees.service";
import { EmployeeView, LEFT_STATUSES } from "../../employees/types";
import { AttendanceRepository } from "../repositories/attendance.repository";
import {
  AttendanceRecordView,
  AttendanceStatus,
  DashboardCardEmployees,
  DashboardCardKey,
  DashboardEmployeeRow,
  DashboardInsightEmployees,
  DashboardInsightMetric,
  DashboardInsightPeriod,
  DashboardInsights,
  DashboardPeriod,
  DashboardSummary,
} from "../types";
import { labelFor } from "./attendance-labels";

const MAX_DASHBOARD_RANGE_DAYS = ATTENDANCE_RULES.maxRangeDays;

const PRESENT: ReadonlySet<AttendanceStatus> = new Set(["FULL_ONSITE", "HALF_ONSITE", "HALF_ONSITE_HALF_WFH"]);
const WFH: ReadonlySet<AttendanceStatus> = new Set(["FULL_WFH", "HALF_WFH"]);

function lateAfterMinutes(): number {
  const [h, m] = ATTENDANCE_RULES.lateAfter.split(":").map(Number);
  return h! * 60 + m!;
}

function minDate(a: string, b: string): string {
  return a <= b ? a : b;
}

function formatMinutes(total: number | null): string {
  if (total === null || Number.isNaN(total)) return "—";
  const rounded = Math.round(total);
  const hour = Math.floor((((rounded % 1440) + 1440) % 1440) / 60);
  const minute = ((rounded % 60) + 60) % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function formatDuration(total: number | null): string {
  if (total === null || Number.isNaN(total)) return "—";
  const rounded = Math.max(0, Math.round(total));
  const hour = Math.floor(rounded / 60);
  const minute = rounded % 60;
  return `${hour}h ${String(minute).padStart(2, "0")}m`;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly attendance: AttendanceRepository,
    private readonly employees: EmployeesService,
    private readonly calendar: CompanyCalendar,
    @Inject(attendanceConfig.KEY) private readonly config: ConfigType<typeof attendanceConfig>,
  ) {}

  async summary(period: DashboardPeriod, from?: string, to?: string): Promise<DashboardSummary> {
    const range = this.resolveCardPeriod(period, from, to);
    const { roster, byEmployee } = await this.load(range.from, range.to);
    const cards = this.buildCards(roster, byEmployee, range.asOf, range.anyDay);
    return { period, from: range.from, to: range.to, asOf: range.asOf, cards };
  }

  async cardEmployees(
    period: DashboardPeriod,
    card: DashboardCardKey,
    from?: string,
    to?: string,
  ): Promise<DashboardCardEmployees> {
    const range = this.resolveCardPeriod(period, from, to);
    const { roster, byEmployee } = await this.load(range.from, range.to);
    const items = roster
      .filter((employee) => this.matchesCard(card, byEmployee.get(employee.id) ?? [], range.asOf, range.anyDay))
      .map((employee) =>
        this.toRow(employee, this.detailForCard(card, byEmployee.get(employee.id) ?? [], range.asOf, range.anyDay)),
      );
    return { period, card, from: range.from, to: range.to, asOf: range.asOf, items };
  }

  async insights(period: DashboardInsightPeriod, from?: string, to?: string): Promise<DashboardInsights> {
    const range = this.resolveInsightPeriod(period, from, to);
    const { byEmployee } = await this.load(range.from, range.to);
    const daily = [];
    const allArrivals: number[] = [];
    const allDepartures: number[] = [];
    const allDurations: number[] = [];
    for (const day of eachDay(range.from, range.to)) {
      if (isWeekend(day)) continue;
      const arrivals: number[] = [];
      const departures: number[] = [];
      const durations: number[] = [];
      for (const records of byEmployee.values()) {
        const record = records.find((row) => row.date === day);
        if (!record?.checkInAt) continue;
        const arrival = minutesInZone(new Date(record.checkInAt), this.config.timeZone);
        arrivals.push(arrival);
        allArrivals.push(arrival);
        if (record.checkOutAt) {
          const departure = minutesInZone(new Date(record.checkOutAt), this.config.timeZone);
          departures.push(departure);
          allDepartures.push(departure);
          const duration = Math.max(0, departure - arrival);
          durations.push(duration);
          allDurations.push(duration);
        }
      }
      daily.push({
        date: day,
        averageArrivalMinutes: average(arrivals),
        averageDepartureMinutes: average(departures),
        averageDurationMinutes: average(durations),
        sampleSize: arrivals.length,
      });
    }
    return {
      period,
      from: range.from,
      to: range.to,
      averageArrivalMinutes: average(allArrivals),
      averageDepartureMinutes: average(allDepartures),
      averageDurationMinutes: average(allDurations),
      series: this.bucketInsightSeries(daily, range.from, range.to),
    };
  }

  async insightEmployees(
    period: DashboardInsightPeriod,
    metric: DashboardInsightMetric,
    from?: string,
    to?: string,
  ): Promise<DashboardInsightEmployees> {
    const range = this.resolveInsightPeriod(period, from, to);
    const { roster, byEmployee } = await this.load(range.from, range.to);
    const items: DashboardInsightEmployees["items"] = [];
    for (const employee of roster) {
      const arrivals: number[] = [];
      const departures: number[] = [];
      const durations: number[] = [];
      for (const record of byEmployee.get(employee.id) ?? []) {
        if (!record.checkInAt) continue;
        const arrival = minutesInZone(new Date(record.checkInAt), this.config.timeZone);
        arrivals.push(arrival);
        if (record.checkOutAt) {
          const departure = minutesInZone(new Date(record.checkOutAt), this.config.timeZone);
          departures.push(departure);
          durations.push(Math.max(0, departure - arrival));
        }
      }
      let valueMinutes: number | null = null;
      if (metric === "arrival") valueMinutes = average(arrivals);
      if (metric === "departure") valueMinutes = average(departures);
      if (metric === "duration") valueMinutes = average(durations);
      if (valueMinutes === null) continue;
      items.push({
        ...this.toRow(employee, null),
        valueMinutes,
        valueLabel: metric === "duration" ? formatDuration(valueMinutes) : formatMinutes(valueMinutes),
      });
    }
    items.sort((left, right) => (left.valueMinutes ?? 0) - (right.valueMinutes ?? 0));
    return { period, metric, from: range.from, to: range.to, items };
  }

  private resolveCardPeriod(
    period: DashboardPeriod,
    from?: string,
    to?: string,
  ): { from: string; to: string; asOf: string; anyDay: boolean } {
    const range = this.resolveNamedRange(period, from, to, {
      allowed: ["today", "this_week", "last_week", "this_month", "last_month", "this_year", "custom"],
    });
    return { ...range, asOf: range.to, anyDay: range.from !== range.to };
  }

  private resolveInsightPeriod(period: DashboardInsightPeriod, from?: string, to?: string): { from: string; to: string } {
    return this.resolveNamedRange(period, from, to, {
      allowed: ["this_week", "last_week", "this_month", "last_month", "this_year", "custom"],
    });
  }

  private resolveNamedRange(
    period: string,
    from: string | undefined,
    to: string | undefined,
    options: { allowed: readonly string[] },
  ): { from: string; to: string } {
    if (!options.allowed.includes(period)) {
      throw new InvalidInputError([{ field: "period", message: `period must be one of ${options.allowed.join(", ")}` }]);
    }
    const today = this.calendar.today();
    if (period === "today") {
      return { from: today, to: today };
    }
    if (period === "this_week") {
      const week = weekRangeContaining(today);
      return { from: week.from, to: minDate(week.to, today) };
    }
    if (period === "last_week") {
      const thisWeek = weekRangeContaining(today);
      const previous = weekRangeContaining(addDays(thisWeek.from, -1));
      return { from: previous.from, to: previous.to };
    }
    if (period === "this_month") {
      const year = Number(today.slice(0, 4));
      const month = Number(today.slice(5, 7));
      const range = monthRange(year, month);
      return { from: range.first, to: minDate(range.last, today) };
    }
    if (period === "last_month") {
      const firstOfThisMonth = `${today.slice(0, 7)}-01`;
      const previous = addMonths(firstOfThisMonth, -1);
      const year = Number(previous.slice(0, 4));
      const month = Number(previous.slice(5, 7));
      const range = monthRange(year, month);
      return { from: range.first, to: range.last };
    }
    if (period === "this_year") {
      const year = today.slice(0, 4);
      return { from: `${year}-01-01`, to: today };
    }
    if (period === "custom") {
      return this.requireCustomRange(from, to, today);
    }
    throw new InvalidInputError([{ field: "period", message: "Unsupported period" }]);
  }

  private requireCustomRange(from: string | undefined, to: string | undefined, today: string): { from: string; to: string } {
    const errors: Array<{ field: string; message: string }> = [];
    if (!from) errors.push({ field: "from", message: "from is required when period is custom" });
    if (!to) errors.push({ field: "to", message: "to is required when period is custom" });
    if (errors.length > 0) throw new InvalidInputError(errors);
    if (from! > to!) {
      throw new InvalidInputError([{ field: "to", message: "to must be on or after from" }]);
    }
    const end = minDate(to!, today);
    if (from! > end) {
      throw new InvalidInputError([{ field: "from", message: "from cannot be after today" }]);
    }
    if (daysBetween(from!, end) > MAX_DASHBOARD_RANGE_DAYS) {
      throw new InvalidInputError([
        { field: "to", message: `custom range cannot exceed ${MAX_DASHBOARD_RANGE_DAYS} days` },
      ]);
    }
    return { from: from!, to: end };
  }

  // Long ranges: weekly buckets after ~45 days, monthly after ~120 days.
  private bucketInsightSeries(
    daily: DashboardInsights["series"],
    from: string,
    to: string,
  ): DashboardInsights["series"] {
    const span = daysBetween(from, to);
    if (span <= 45) return daily;
    const buckets = new Map<
      string,
      { arrivals: number[]; departures: number[]; durations: number[]; sampleSize: number }
    >();
    const keyFor = (date: string) => {
      if (span > 120) return `${date.slice(0, 7)}-01`;
      return weekRangeContaining(date).from;
    };
    for (const point of daily) {
      const key = keyFor(point.date);
      const bucket = buckets.get(key) ?? { arrivals: [], departures: [], durations: [], sampleSize: 0 };
      if (point.averageArrivalMinutes !== null) bucket.arrivals.push(point.averageArrivalMinutes);
      if (point.averageDepartureMinutes !== null) bucket.departures.push(point.averageDepartureMinutes);
      if (point.averageDurationMinutes !== null) bucket.durations.push(point.averageDurationMinutes);
      bucket.sampleSize += point.sampleSize;
      buckets.set(key, bucket);
    }
    return [...buckets.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, bucket]) => ({
        date,
        averageArrivalMinutes: average(bucket.arrivals),
        averageDepartureMinutes: average(bucket.departures),
        averageDurationMinutes: average(bucket.durations),
        sampleSize: bucket.sampleSize,
      }));
  }

  private async load(from: string, to: string): Promise<{
    roster: EmployeeView[];
    byEmployee: Map<string, AttendanceRecordView[]>;
  }> {
    const excluded = await this.employees.employeeIdsWithExceptionOverlapping("SKIP_PAYROLL", from, to);
    const roster = (await this.allEmployees()).filter(
      (employee) => !(LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus) && !excluded.has(employee.id),
    );
    const rows = await this.attendance.listInRange(from, to, {
      excludeEmployeeIds: [...excluded],
      excludeEmploymentStatuses: LEFT_STATUSES,
    });
    const byEmployee = new Map<string, AttendanceRecordView[]>();
    for (const row of rows) {
      const list = byEmployee.get(row.employee.id) ?? [];
      list.push(row.record);
      byEmployee.set(row.employee.id, list);
    }
    return { roster, byEmployee };
  }

  private buildCards(
    roster: EmployeeView[],
    byEmployee: Map<string, AttendanceRecordView[]>,
    asOf: string,
    anyDay: boolean,
  ): DashboardSummary["cards"] {
    const counts: Record<DashboardCardKey, number> = {
      total: roster.length,
      present: 0,
      on_leave: 0,
      late: 0,
      wfh: 0,
      unknown: 0,
    };
    for (const employee of roster) {
      const records = byEmployee.get(employee.id) ?? [];
      if (this.matchesCard("present", records, asOf, anyDay)) counts.present += 1;
      if (this.matchesCard("on_leave", records, asOf, anyDay)) counts.on_leave += 1;
      if (this.matchesCard("late", records, asOf, anyDay)) counts.late += 1;
      if (this.matchesCard("wfh", records, asOf, anyDay)) counts.wfh += 1;
      if (this.matchesCard("unknown", records, asOf, anyDay)) counts.unknown += 1;
    }
    return [
      { key: "total", label: "Total employees", count: counts.total },
      { key: "present", label: "Present", count: counts.present },
      { key: "on_leave", label: "On leave", count: counts.on_leave },
      { key: "late", label: "Late", count: counts.late },
      { key: "wfh", label: "WFH", count: counts.wfh },
      { key: "unknown", label: "Unknown status", count: counts.unknown },
    ];
  }

  // today: match asOf. week/month: match if any weekday in range qualifies (unknown always uses asOf).
  private matchesCard(card: DashboardCardKey, records: AttendanceRecordView[], asOf: string, anyDay: boolean): boolean {
    if (card === "total") return true;
    if (card === "unknown") return !records.some((row) => row.date === asOf);
    const candidates = anyDay
      ? records.filter((row) => !isWeekend(row.date))
      : records.filter((row) => row.date === asOf);
    if (card === "present") return candidates.some((row) => PRESENT.has(row.status));
    if (card === "on_leave") return candidates.some((row) => row.status === "LEAVE");
    if (card === "wfh") return candidates.some((row) => WFH.has(row.status));
    if (card === "late") {
      const threshold = lateAfterMinutes();
      return candidates.some((row) => {
        if (!row.checkInAt) return false;
        return minutesInZone(new Date(row.checkInAt), this.config.timeZone) > threshold;
      });
    }
    return false;
  }

  private detailForCard(
    card: DashboardCardKey,
    records: AttendanceRecordView[],
    asOf: string,
    anyDay: boolean,
  ): string | null {
    if (card === "total") return null;
    if (card === "unknown") return "Not marked";
    const candidates = anyDay
      ? records.filter((row) => !isWeekend(row.date))
      : records.filter((row) => row.date === asOf);
    if (card === "present") {
      const match = candidates.find((row) => PRESENT.has(row.status));
      return match ? labelFor(match.status) : null;
    }
    if (card === "on_leave") {
      const days = candidates.filter((row) => row.status === "LEAVE").length;
      return anyDay && days > 1 ? `${days} days` : "Leave";
    }
    if (card === "wfh") {
      const match = candidates.find((row) => WFH.has(row.status));
      return match ? labelFor(match.status) : null;
    }
    if (card === "late") {
      const threshold = lateAfterMinutes();
      const match = candidates.find((row) => {
        if (!row.checkInAt) return false;
        return minutesInZone(new Date(row.checkInAt), this.config.timeZone) > threshold;
      });
      if (!match?.checkInAt) return null;
      return `In ${formatMinutes(minutesInZone(new Date(match.checkInAt), this.config.timeZone))}`;
    }
    return null;
  }

  private toRow(employee: EmployeeView, detail: string | null): DashboardEmployeeRow {
    return {
      id: employee.id,
      employeeId: employee.employeeId,
      firstName: employee.firstName,
      lastName: employee.lastName,
      designation: employee.designation ?? null,
      departmentName: employee.department?.name ?? null,
      detail,
    };
  }

  private async allEmployees(): Promise<EmployeeView[]> {
    const all: EmployeeView[] = [];
    for (let page = 1; ; page += 1) {
      const result = await this.employees.list({ page, pageSize: 100, excludeEmploymentStatuses: LEFT_STATUSES });
      all.push(...result.items);
      if (all.length >= result.total || result.items.length === 0) return all;
    }
  }
}

// Purpose: Dashboard attendance cards and time insights for a selected period (presets or custom from/to).
// Boundary: Uses AttendanceRepository + HolidaysService. SQL aggregates/filters in the repository; service maps DTOs. Does not know HTTP.
// Insights use median punch times (not mean) so one late outlier does not skew the CEO view.
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import {
  addDays,
  addMonths,
  daysBetween,
  eachExpectedWorkingDay,
  isNonWorkingDay,
  monthRange,
  weekRangeContaining,
} from "../../../common/calendar";
import { CompanyCalendar } from "../../../common/company-calendar";
import { InvalidInputError } from "../../../common/domain-errors";
import { attendanceConfig } from "../../../config/attendance.config";
import { ATTENDANCE_RULES } from "../../../config/attendance.rules";
import { PAGINATION_RULES } from "../../../config/pagination.rules";
import { HolidaysService } from "../../holidays/services/holidays.service";
import { EmployeeView } from "../../employees/types";
import { AttendanceRepository } from "../repositories/attendance.repository";
import {
  DashboardCardEmployees,
  DashboardCardKey,
  DashboardEmployeeRow,
  DashboardExtraDayPoint,
  DashboardInsightEmployees,
  DashboardInsightMetric,
  DashboardInsightPeriod,
  DashboardInsights,
  DashboardMixSlice,
  DashboardPeriod,
  DashboardRuleThresholds,
  DashboardSummary,
  DashboardSummaryCard,
} from "../types";
import { labelFor } from "./attendance-labels";
import { MachineAttendanceRulesService } from "./machine-attendance-rules.service";

const MAX_DASHBOARD_RANGE_DAYS = ATTENDANCE_RULES.maxRangeDays;

type PeriodTotals = {
  cards: Array<Omit<DashboardSummaryCard, "delta">>;
  coveragePercent: number | null;
  punctualityPercent: number | null;
  healthPercent: number | null;
  mix: DashboardMixSlice[];
};

function minDate(a: string, b: string): string {
  return a <= b ? a : b;
}

function percent(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

/** Previous window of the same length ending the day before `from`. */
function previousEqualRange(from: string, to: string): { from: string; to: string } {
  const span = daysBetween(from, to);
  const prevTo = addDays(from, -1);
  return { from: addDays(prevTo, -span), to: prevTo };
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

/** Midpoint of sorted samples — resists one late/outlier punch pulling the CEO metric. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function extraDaySeries(items: DashboardEmployeeRow[]): DashboardExtraDayPoint[] {
  const byDate = new Map<string, DashboardExtraDayPoint>();
  const ordered = [...items].sort((left, right) => {
    const byDateValue = (left.date ?? "").localeCompare(right.date ?? "");
    return byDateValue !== 0 ? byDateValue : left.employeeId.localeCompare(right.employeeId);
  });
  for (const item of ordered) {
    const date = item.date;
    if (!date) continue;
    let point = byDate.get(date);
    if (!point) {
      point = { date, count: 0, people: 0, employees: [] };
      byDate.set(date, point);
    }
    point.employees.push({
      id: item.id,
      employeeId: item.employeeId,
      firstName: item.firstName,
      lastName: item.lastName,
      designation: item.designation,
      departmentName: item.departmentName,
      detail: item.detail,
    });
    point.count += 1;
    point.people = new Set(point.employees.map((employee) => employee.id)).size;
  }
  return [...byDate.values()];
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly attendance: AttendanceRepository,
    private readonly calendar: CompanyCalendar,
    private readonly holidays: HolidaysService,
    @Inject(attendanceConfig.KEY) private readonly config: ConfigType<typeof attendanceConfig>,
    private readonly machineRules: MachineAttendanceRulesService,
  ) {}

  async summary(period: DashboardPeriod, from?: string, to?: string): Promise<DashboardSummary> {
    const range = this.resolveCardPeriod(period, from, to);
    const previous = previousEqualRange(range.from, range.to);
    const loadFrom = minDate(previous.from, range.from);
    const holidays = await this.holidays.holidaySetInRange(loadFrom, range.to);
    const holidayDays = [...holidays];
    const [current, prior, extraItems] = await Promise.all([
      this.periodTotalsFromQuery(range.from, range.to, holidays, holidayDays),
      this.periodTotalsFromQuery(previous.from, previous.to, holidays, holidayDays),
      // Extra days = weekend/holiday work. Hide for a single normal working day (e.g. Today on a weekday).
      range.from !== range.to || isNonWorkingDay(range.from, holidays)
        ? this.attendance.listExtraDayMarks({
            from: range.from,
            to: range.to,
            holidayDays,
          })
        : Promise.resolve([]),
    ]);
    const showExtraDays = range.from !== range.to || isNonWorkingDay(range.from, holidays);
    const priorByKey = new Map(prior.cards.map((card) => [card.key, card.count]));
    const cards = current.cards
      .filter((card) => showExtraDays || card.key !== "extra_days")
      .map((card) => ({
        ...card,
        delta: card.count - (priorByKey.get(card.key) ?? 0),
      }));
    const extraDayItems = extraItems.map((item) =>
      this.toRow(item.employee, labelFor(item.record.status), item.record.date),
    );
    return {
      period,
      from: range.from,
      to: range.to,
      asOf: range.asOf,
      thresholds: this.dashboardThresholds(),
      cards,
      coveragePercent: current.coveragePercent,
      punctualityPercent: current.punctualityPercent,
      healthPercent: current.healthPercent,
      mix: current.mix,
      extraDays: showExtraDays
        ? {
            from: range.from,
            to: range.to,
            items: extraDayItems,
            series: extraDaySeries(extraDayItems),
          }
        : null,
    };
  }

  async cardEmployees(
    period: DashboardPeriod,
    card: DashboardCardKey,
    from?: string,
    to?: string,
    page = 1,
    pageSize = PAGINATION_RULES.defaultPageSize,
    sortBy?: string,
    sortDir?: string,
  ): Promise<DashboardCardEmployees> {
    const range = this.resolveCardPeriod(period, from, to);
    const holidays = await this.holidays.holidaySetInRange(range.from, range.to);
    const expectedDays = eachExpectedWorkingDay(range.from, range.to, holidays);
    const result = await this.attendance.listDashboardCardRows({
      card,
      from: range.from,
      to: range.to,
      expectedDays,
      holidayDays: [...holidays],
      timeZone: this.config.timeZone,
      lateAfterMinutes: this.machineRules.lateAfterMinutes(),
      lateDepartureAfterMinutes: this.machineRules.lateDepartureAfterMinutes(),
      overtimeThresholdMinutes: this.machineRules.overtimeThresholdMinutes(),
      page,
      pageSize,
      sortBy,
      sortDir,
    });
    const items = result.items.map((row) => {
      if (card === "total" || card === "unknown") {
        return this.toRow(row.employee, row.detail, row.date);
      }
      if (card === "late") {
        const arrival = row.arrivalMinutes ?? null;
        return this.toRow(row.employee, arrival === null ? null : `In ${formatMinutes(arrival)}`, row.date);
      }
      if (card === "overtime") {
        const minutes = row.overtimeMinutes ?? null;
        return this.toRow(row.employee, minutes === null ? null : formatDuration(minutes), row.date);
      }
      if (card === "late_sitting") {
        const departure = row.departureMinutes ?? null;
        return this.toRow(row.employee, departure === null ? null : `Out ${formatMinutes(departure)}`, row.date);
      }
      const detail = row.status ? labelFor(row.status) : row.detail;
      return this.toRow(row.employee, detail, row.date);
    });
    return { period, card, from: range.from, to: range.to, asOf: range.asOf, page, pageSize, total: result.total, items };
  }

  async insights(period: DashboardInsightPeriod, from?: string, to?: string): Promise<DashboardInsights> {
    const range = this.resolveInsightPeriod(period, from, to);
    const holidays = await this.holidays.holidaySetInRange(range.from, range.to);
    const workingDays = eachExpectedWorkingDay(range.from, range.to, holidays);
    const aggregate = await this.attendance.aggregateInsightSeries({
      from: range.from,
      to: range.to,
      workingDays,
      timeZone: this.config.timeZone,
    });
    return {
      period,
      from: range.from,
      to: range.to,
      averageArrivalMinutes: aggregate.averageArrivalMinutes,
      averageDepartureMinutes: aggregate.averageDepartureMinutes,
      averageDurationMinutes: aggregate.averageDurationMinutes,
      series: this.bucketInsightSeries(aggregate.daily, range.from, range.to),
    };
  }

  async insightEmployees(
    period: DashboardInsightPeriod,
    metric: DashboardInsightMetric,
    from?: string,
    to?: string,
    page = 1,
    pageSize = PAGINATION_RULES.defaultPageSize,
    sortBy?: string,
    sortDir?: string,
  ): Promise<DashboardInsightEmployees> {
    const range = this.resolveInsightPeriod(period, from, to);
    const result = await this.attendance.listInsightEmployeeAverages({
      from: range.from,
      to: range.to,
      metric,
      timeZone: this.config.timeZone,
      page,
      pageSize,
      sortBy,
      sortDir,
    });
    const items = result.items.map((row) => ({
      ...this.toRow(row.employee, null),
      valueMinutes: row.valueMinutes,
      valueLabel: metric === "duration" ? formatDuration(row.valueMinutes) : formatMinutes(row.valueMinutes),
    }));
    return { period, metric, from: range.from, to: range.to, page, pageSize, total: result.total, items };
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
        averageArrivalMinutes: median(bucket.arrivals),
        averageDepartureMinutes: median(bucket.departures),
        averageDurationMinutes: median(bucket.durations),
        sampleSize: bucket.sampleSize,
      }));
  }

  private dashboardThresholds(): DashboardRuleThresholds {
    const rules = this.machineRules.get();
    return {
      lateAfter: rules.lateAfter,
      lateArrivalAfter: rules.lateArrivalAfter,
      lateDepartureAfter: rules.lateDepartureAfter,
      overtimeAfterHours: rules.overtimeAfterHours,
    };
  }

  // Mark counts via SQL aggregate — Node only maps the result into card DTOs.
  private async periodTotalsFromQuery(
    from: string,
    to: string,
    holidays: ReadonlySet<string>,
    holidayDays: readonly string[],
  ): Promise<PeriodTotals> {
    const expectedDays = eachExpectedWorkingDay(from, to, holidays);
    const aggregate = await this.attendance.aggregateDashboardPeriod({
      from,
      to,
      expectedDays,
      holidayDays,
      timeZone: this.config.timeZone,
      lateAfterMinutes: this.machineRules.lateAfterMinutes(),
      lateDepartureAfterMinutes: this.machineRules.lateDepartureAfterMinutes(),
      overtimeThresholdMinutes: this.machineRules.overtimeThresholdMinutes(),
    });
    const expected = aggregate.expectedSlots;
    const unmarked = Math.max(0, expected - aggregate.markedOnExpectedDays);
    const marked = Math.max(0, expected - unmarked);
    const singleDay = from === to;
    const unknownLabel = singleDay ? "Unknown status" : "Unmarked";
    const thresholds = this.dashboardThresholds();
    const mix: DashboardMixSlice[] = [
      { key: "present", label: "Present", count: aggregate.presentCount, percent: percent(aggregate.presentCount, expected) },
      { key: "wfh", label: "WFH", count: aggregate.wfhCount, percent: percent(aggregate.wfhCount, expected) },
      { key: "on_leave", label: "Leave", count: aggregate.onLeaveCount, percent: percent(aggregate.onLeaveCount, expected) },
      { key: "unknown", label: unknownLabel, count: unmarked, percent: percent(unmarked, expected) },
    ];
    return {
      cards: [
        { key: "total", label: "Employees", count: aggregate.rosterCount, people: aggregate.rosterCount },
        { key: "present", label: "Present", count: aggregate.presentCount, people: aggregate.presentPeople },
        { key: "on_leave", label: "Leave", count: aggregate.onLeaveCount, people: aggregate.onLeavePeople },
        { key: "wfh", label: "WFH", count: aggregate.wfhCount, people: aggregate.wfhPeople },
        { key: "unknown", label: unknownLabel, count: unmarked, people: aggregate.unmarkedPeople },
        { key: "extra_days", label: "Extra days", count: aggregate.extraDaysCount, people: aggregate.extraDaysPeople },
        {
          key: "overtime",
          label: "Overtime",
          count: aggregate.overtimeCount,
          people: aggregate.overtimePeople,
          minutes: aggregate.overtimeMinutes,
          hint: `After ${thresholds.overtimeAfterHours}h at site`,
        },
        {
          key: "late",
          label: "Late arrivals",
          count: aggregate.lateCount,
          people: aggregate.latePeople,
          hint: `In after ${thresholds.lateAfter}`,
        },
        {
          key: "late_sitting",
          label: "Late departures",
          count: aggregate.lateSittingCount,
          people: aggregate.lateSittingPeople,
          hint: `Out after ${thresholds.lateDepartureAfter}`,
        },
      ],
      coveragePercent: percent(marked, expected),
      punctualityPercent: percent(aggregate.onTimeCount, aggregate.timedCount),
      healthPercent: percent(aggregate.presentCount + aggregate.wfhCount, expected),
      mix,
    };
  }

  private toRow(
    employee: Pick<EmployeeView, "id" | "employeeId" | "firstName" | "lastName" | "designation" | "department">,
    detail: string | null,
    date?: string | null,
  ): DashboardEmployeeRow {
    return {
      id: employee.id,
      employeeId: employee.employeeId,
      firstName: employee.firstName,
      lastName: employee.lastName,
      designation: employee.designation,
      departmentName: employee.department?.name ?? null,
      date: date ?? null,
      detail,
    };
  }
}

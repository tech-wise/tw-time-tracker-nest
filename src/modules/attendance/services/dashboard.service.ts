// Purpose: Dashboard attendance cards and time insights for a selected period (presets or custom from/to).
// Boundary: Uses EmployeesService + AttendanceRepository + HolidaysService. Skips leavers. Does not know HTTP.
// Insights use median punch times (not mean) so one late outlier does not skew the CEO view.
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import {
  addDays,
  addMonths,
  daysBetween,
  eachDay,
  eachExpectedWorkingDay,
  isNonWorkingDay,
  minutesInZone,
  monthRange,
  weekRangeContaining,
} from "../../../common/calendar";
import { CompanyCalendar } from "../../../common/company-calendar";
import { InvalidInputError } from "../../../common/domain-errors";
import { attendanceConfig } from "../../../config/attendance.config";
import { ATTENDANCE_RULES } from "../../../config/attendance.rules";
import { HolidaysService } from "../../holidays/services/holidays.service";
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
  DashboardMixSlice,
  DashboardPeriod,
  DashboardSummary,
  DashboardSummaryCard,
} from "../types";
import { labelFor } from "./attendance-labels";
import { isExtraDay } from "./extra-day";

const MAX_DASHBOARD_RANGE_DAYS = ATTENDANCE_RULES.maxRangeDays;

const PRESENT: ReadonlySet<AttendanceStatus> = new Set(["FULL_ONSITE", "HALF_ONSITE", "HALF_ONSITE_HALF_WFH"]);
const WFH: ReadonlySet<AttendanceStatus> = new Set(["FULL_WFH", "HALF_WFH"]);

type PeriodTotals = {
  cards: Array<Omit<DashboardSummaryCard, "delta">>;
  coveragePercent: number | null;
  punctualityPercent: number | null;
  healthPercent: number | null;
  mix: DashboardMixSlice[];
};

function lateAfterMinutes(): number {
  const [h, m] = ATTENDANCE_RULES.lateAfter.split(":").map(Number);
  return h! * 60 + m!;
}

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

@Injectable()
export class DashboardService {
  constructor(
    private readonly attendance: AttendanceRepository,
    private readonly employees: EmployeesService,
    private readonly calendar: CompanyCalendar,
    private readonly holidays: HolidaysService,
    @Inject(attendanceConfig.KEY) private readonly config: ConfigType<typeof attendanceConfig>,
  ) {}

  async summary(period: DashboardPeriod, from?: string, to?: string): Promise<DashboardSummary> {
    const range = this.resolveCardPeriod(period, from, to);
    const previous = previousEqualRange(range.from, range.to);
    const loadFrom = minDate(previous.from, range.from);
    const holidays = await this.holidays.holidaySetInRange(loadFrom, range.to);
    const { roster, byEmployee } = await this.load(loadFrom, range.to);
    const current = this.computePeriodTotals(roster, byEmployee, range.from, range.to, holidays);
    const prior = this.computePeriodTotals(roster, byEmployee, previous.from, previous.to, holidays);
    const priorByKey = new Map(prior.cards.map((card) => [card.key, card.count]));
    // Extra days = weekend/holiday work. Hide for a single normal working day (e.g. Today on a weekday).
    const showExtraDays = range.from !== range.to || isNonWorkingDay(range.from, holidays);
    const cards = current.cards
      .filter((card) => showExtraDays || card.key !== "extra_days")
      .map((card) => ({
        ...card,
        delta: card.count - (priorByKey.get(card.key) ?? 0),
      }));
    return {
      period,
      from: range.from,
      to: range.to,
      asOf: range.asOf,
      cards,
      coveragePercent: current.coveragePercent,
      punctualityPercent: current.punctualityPercent,
      healthPercent: current.healthPercent,
      mix: current.mix,
      extraDays: showExtraDays
        ? {
            from: range.from,
            to: range.to,
            items: this.listExtraDays(roster, byEmployee, range.from, range.to, holidays, 12),
          }
        : null,
    };
  }

  async cardEmployees(
    period: DashboardPeriod,
    card: DashboardCardKey,
    from?: string,
    to?: string,
  ): Promise<DashboardCardEmployees> {
    const range = this.resolveCardPeriod(period, from, to);
    const holidays = await this.holidays.holidaySetInRange(range.from, range.to);
    const { roster, byEmployee } = await this.load(range.from, range.to);
    const items = this.listCardRows(card, roster, byEmployee, range.from, range.to, holidays);
    return { period, card, from: range.from, to: range.to, asOf: range.asOf, items };
  }

  async insights(period: DashboardInsightPeriod, from?: string, to?: string): Promise<DashboardInsights> {
    const range = this.resolveInsightPeriod(period, from, to);
    const holidays = await this.holidays.holidaySetInRange(range.from, range.to);
    const { byEmployee } = await this.load(range.from, range.to);
    const byDate = new Map<string, AttendanceRecordView[]>();
    for (const records of byEmployee.values()) {
      for (const record of records) {
        if (isNonWorkingDay(record.date, holidays)) continue;
        const list = byDate.get(record.date) ?? [];
        list.push(record);
        byDate.set(record.date, list);
      }
    }
    const daily = [];
    const allArrivals: number[] = [];
    const allDepartures: number[] = [];
    const allDurations: number[] = [];
    for (const day of eachDay(range.from, range.to)) {
      if (isNonWorkingDay(day, holidays)) continue;
      const arrivals: number[] = [];
      const departures: number[] = [];
      const durations: number[] = [];
      for (const record of byDate.get(day) ?? []) {
        if (!record.checkInAt) continue;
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
        averageArrivalMinutes: median(arrivals),
        averageDepartureMinutes: median(departures),
        averageDurationMinutes: median(durations),
        sampleSize: arrivals.length,
      });
    }
    return {
      period,
      from: range.from,
      to: range.to,
      averageArrivalMinutes: median(allArrivals),
      averageDepartureMinutes: median(allDepartures),
      averageDurationMinutes: median(allDurations),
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
      if (metric === "arrival") valueMinutes = median(arrivals);
      if (metric === "departure") valueMinutes = median(departures);
      if (metric === "duration") valueMinutes = median(durations);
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
        averageArrivalMinutes: median(bucket.arrivals),
        averageDepartureMinutes: median(bucket.departures),
        averageDurationMinutes: median(bucket.durations),
        sampleSize: bucket.sampleSize,
      }));
  }

  private async load(from: string, to: string): Promise<{
    roster: EmployeeView[];
    byEmployee: Map<string, AttendanceRecordView[]>;
  }> {
    const roster = (await this.allEmployees()).filter(
      (employee) => !(LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus),
    );
    const rows = await this.attendance.listMarksInRange(from, to, {
      excludeEmploymentStatuses: LEFT_STATUSES,
    });
    const byEmployee = new Map<string, AttendanceRecordView[]>();
    for (const row of rows) {
      const list = byEmployee.get(row.employeeId) ?? [];
      list.push(row);
      byEmployee.set(row.employeeId, list);
    }
    return { roster, byEmployee };
  }

  // Mark counts + coverage / punctuality / health for from..to (not unique people).
  private computePeriodTotals(
    roster: EmployeeView[],
    byEmployee: Map<string, AttendanceRecordView[]>,
    from: string,
    to: string,
    holidays: ReadonlySet<string>,
  ): PeriodTotals {
    const expectedDays = eachExpectedWorkingDay(from, to, holidays);
    const lateThreshold = lateAfterMinutes();
    const singleDay = from === to;
    const expected = roster.length * expectedDays.length;
    let present = 0;
    let onLeave = 0;
    let late = 0;
    let wfh = 0;
    let unmarked = 0;
    let timed = 0;
    let onTime = 0;
    let extraDayMarks = 0;
    const peoplePresent = new Set<string>();
    const peopleLeave = new Set<string>();
    const peopleLate = new Set<string>();
    const peopleWfh = new Set<string>();
    const peopleUnmarked = new Set<string>();
    const peopleExtra = new Set<string>();

    for (const employee of roster) {
      const records = (byEmployee.get(employee.id) ?? []).filter((row) => row.date >= from && row.date <= to);
      const byDate = new Map(records.map((row) => [row.date, row]));
      for (const record of records) {
        if (PRESENT.has(record.status)) {
          present += 1;
          peoplePresent.add(employee.id);
        }
        if (record.status === "LEAVE") {
          onLeave += 1;
          peopleLeave.add(employee.id);
        }
        if (WFH.has(record.status)) {
          wfh += 1;
          peopleWfh.add(employee.id);
        }
        if (isExtraDay(record.date, record.status, holidays)) {
          extraDayMarks += 1;
          peopleExtra.add(employee.id);
        }
        if (record.checkInAt) {
          timed += 1;
          const arrival = minutesInZone(new Date(record.checkInAt), this.config.timeZone);
          if (arrival > lateThreshold) {
            late += 1;
            peopleLate.add(employee.id);
          } else {
            onTime += 1;
          }
        }
      }
      for (const day of expectedDays) {
        if (!byDate.has(day)) {
          unmarked += 1;
          peopleUnmarked.add(employee.id);
        }
      }
    }

    const marked = Math.max(0, expected - unmarked);
    const unknownLabel = singleDay ? "Unknown status" : "Unmarked";
    const mix: DashboardMixSlice[] = [
      { key: "present", label: "Present", count: present, percent: percent(present, expected) },
      { key: "wfh", label: "WFH", count: wfh, percent: percent(wfh, expected) },
      { key: "on_leave", label: "Leave", count: onLeave, percent: percent(onLeave, expected) },
      { key: "unknown", label: unknownLabel, count: unmarked, percent: percent(unmarked, expected) },
    ];

    return {
      cards: [
        { key: "total", label: "Employees", count: roster.length, people: roster.length },
        { key: "present", label: "Present", count: present, people: peoplePresent.size },
        { key: "on_leave", label: "Leave", count: onLeave, people: peopleLeave.size },
        { key: "late", label: "Late", count: late, people: peopleLate.size },
        { key: "wfh", label: "WFH", count: wfh, people: peopleWfh.size },
        { key: "unknown", label: unknownLabel, count: unmarked, people: peopleUnmarked.size },
        { key: "extra_days", label: "Extra days", count: extraDayMarks, people: peopleExtra.size },
      ],
      coveragePercent: percent(marked, expected),
      punctualityPercent: percent(onTime, timed),
      healthPercent: percent(present + wfh, expected),
      mix,
    };
  }

  private listCardRows(
    card: DashboardCardKey,
    roster: EmployeeView[],
    byEmployee: Map<string, AttendanceRecordView[]>,
    from: string,
    to: string,
    holidays: ReadonlySet<string>,
  ): DashboardEmployeeRow[] {
    if (card === "total") {
      return roster.map((employee) => this.toRow(employee, null));
    }

    const expectedDays = eachExpectedWorkingDay(from, to, holidays);
    const lateThreshold = lateAfterMinutes();
    const items: DashboardEmployeeRow[] = [];

    for (const employee of roster) {
      const records = (byEmployee.get(employee.id) ?? []).filter((row) => row.date >= from && row.date <= to);
      const byDate = new Map(records.map((row) => [row.date, row]));

      if (card === "unknown") {
        for (const day of expectedDays) {
          if (!byDate.has(day)) {
            items.push(this.toRow(employee, "Not marked", day));
          }
        }
        continue;
      }

      for (const record of records) {
        if (card === "marked") {
          items.push(this.toRow(employee, labelFor(record.status), record.date));
          continue;
        }
        if (card === "present" && PRESENT.has(record.status)) {
          items.push(this.toRow(employee, labelFor(record.status), record.date));
          continue;
        }
        if (card === "on_leave" && record.status === "LEAVE") {
          items.push(this.toRow(employee, "Leave", record.date));
          continue;
        }
        if (card === "wfh" && WFH.has(record.status)) {
          items.push(this.toRow(employee, labelFor(record.status), record.date));
          continue;
        }
        if (card === "extra_days" && isExtraDay(record.date, record.status, holidays)) {
          items.push(this.toRow(employee, labelFor(record.status), record.date));
          continue;
        }
        if (card === "late") {
          if (!record.checkInAt) continue;
          const arrival = minutesInZone(new Date(record.checkInAt), this.config.timeZone);
          if (arrival > lateThreshold) {
            items.push(this.toRow(employee, `In ${formatMinutes(arrival)}`, record.date));
          }
        }
      }
    }

    items.sort((left, right) => {
      const byDate = (right.date ?? "").localeCompare(left.date ?? "");
      if (byDate !== 0) return byDate;
      return left.employeeId.localeCompare(right.employeeId);
    });
    return items;
  }

  private listExtraDays(
    roster: EmployeeView[],
    byEmployee: Map<string, AttendanceRecordView[]>,
    from: string,
    to: string,
    holidays: ReadonlySet<string>,
    limit: number,
  ): DashboardEmployeeRow[] {
    return this.listCardRows("extra_days", roster, byEmployee, from, to, holidays).slice(0, limit);
  }

  private toRow(employee: EmployeeView, detail: string | null, date?: string | null): DashboardEmployeeRow {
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

  private async allEmployees(): Promise<EmployeeView[]> {
    const all: EmployeeView[] = [];
    for (let page = 1; ; page += 1) {
      const result = await this.employees.list({ page, pageSize: 100, excludeEmploymentStatuses: LEFT_STATUSES });
      all.push(...result.items);
      if (all.length >= result.total || result.items.length === 0) return all;
    }
  }
}

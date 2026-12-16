// Purpose: Dashboard attendance cards and time insights for a period (today / this week / this month).
// Boundary: Uses EmployeesService + AttendanceRepository. Skips leavers and SKIP_PAYROLL staff. Does not know HTTP.
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { eachDay, isWeekend, minutesInZone, monthRange, weekRangeContaining } from "../../../common/calendar";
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

  async summary(period: DashboardPeriod): Promise<DashboardSummary> {
    const { from, to, asOf, anyDay } = this.resolveCardPeriod(period);
    const { roster, byEmployee } = await this.load(from, to);
    const cards = this.buildCards(roster, byEmployee, asOf, anyDay);
    return { period, from, to, asOf, cards };
  }

  async cardEmployees(period: DashboardPeriod, card: DashboardCardKey): Promise<DashboardCardEmployees> {
    const { from, to, asOf, anyDay } = this.resolveCardPeriod(period);
    const { roster, byEmployee } = await this.load(from, to);
    const items = roster
      .filter((employee) => this.matchesCard(card, byEmployee.get(employee.id) ?? [], asOf, anyDay))
      .map((employee) => this.toRow(employee, this.detailForCard(card, byEmployee.get(employee.id) ?? [], asOf, anyDay)));
    return { period, card, from, to, asOf, items };
  }

  async insights(period: DashboardInsightPeriod): Promise<DashboardInsights> {
    const { from, to } = this.resolveInsightPeriod(period);
    const { byEmployee } = await this.load(from, to);
    const series = [];
    const allArrivals: number[] = [];
    const allDepartures: number[] = [];
    const allDurations: number[] = [];
    for (const day of eachDay(from, to)) {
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
      series.push({
        date: day,
        averageArrivalMinutes: average(arrivals),
        averageDepartureMinutes: average(departures),
        averageDurationMinutes: average(durations),
        sampleSize: arrivals.length,
      });
    }
    return {
      period,
      from,
      to,
      averageArrivalMinutes: average(allArrivals),
      averageDepartureMinutes: average(allDepartures),
      averageDurationMinutes: average(allDurations),
      series,
    };
  }

  async insightEmployees(period: DashboardInsightPeriod, metric: DashboardInsightMetric): Promise<DashboardInsightEmployees> {
    const { from, to } = this.resolveInsightPeriod(period);
    const { roster, byEmployee } = await this.load(from, to);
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
    return { period, metric, from, to, items };
  }

  private resolveCardPeriod(period: DashboardPeriod): { from: string; to: string; asOf: string; anyDay: boolean } {
    const today = this.calendar.today();
    if (period === "today") {
      return { from: today, to: today, asOf: today, anyDay: false };
    }
    if (period === "this_week") {
      const week = weekRangeContaining(today);
      const to = minDate(week.to, today);
      return { from: week.from, to, asOf: to, anyDay: true };
    }
    if (period === "this_month") {
      const year = Number(today.slice(0, 4));
      const month = Number(today.slice(5, 7));
      const range = monthRange(year, month);
      const to = minDate(range.last, today);
      return { from: range.first, to, asOf: to, anyDay: true };
    }
    throw new InvalidInputError([{ field: "period", message: "period must be today, this_week, or this_month" }]);
  }

  private resolveInsightPeriod(period: DashboardInsightPeriod): { from: string; to: string } {
    const today = this.calendar.today();
    if (period === "this_week") {
      const week = weekRangeContaining(today);
      return { from: week.from, to: minDate(week.to, today) };
    }
    if (period === "this_month") {
      const year = Number(today.slice(0, 4));
      const month = Number(today.slice(5, 7));
      const range = monthRange(year, month);
      return { from: range.first, to: minDate(range.last, today) };
    }
    throw new InvalidInputError([{ field: "period", message: "period must be this_week or this_month" }]);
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

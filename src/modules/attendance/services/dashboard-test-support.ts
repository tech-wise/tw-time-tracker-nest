// Purpose: Shared in-memory dashboard fakes for DashboardService specs.
// Boundary: Stands in for PostgreSQL, holidays, and the clock. No HTTP.
import { CompanyCalendar } from "../../../common/company-calendar";
import {
  AttendanceRepository,
  DashboardPeriodAggregate,
} from "../repositories/attendance.repository";
import { DailyAttendanceEmployee } from "../types";
import { DashboardService } from "./dashboard.service";
import { machineRulesService } from "./machine-attendance-rules-test-support";

export const employee: DailyAttendanceEmployee = {
  id: "e1",
  employeeId: "TE001",
  firstName: "Sara",
  lastName: "Khan",
  designation: "Software Engineer",
  department: { id: "d1", code: "TE", name: "Engineering" },
};

export function aggregate(overrides: Partial<DashboardPeriodAggregate> = {}): DashboardPeriodAggregate {
  return {
    rosterCount: 1,
    expectedSlots: 1,
    presentCount: 1,
    presentPeople: 1,
    onLeaveCount: 0,
    onLeavePeople: 0,
    wfhCount: 0,
    wfhPeople: 0,
    lateCount: 0,
    latePeople: 0,
    timedCount: 1,
    onTimeCount: 1,
    markedOnExpectedDays: 1,
    unmarkedPeople: 0,
    extraDaysCount: 0,
    extraDaysPeople: 0,
    overtimeCount: 2,
    overtimePeople: 1,
    overtimeMinutes: 135,
    lateSittingCount: 1,
    lateSittingPeople: 1,
    ...overrides,
  };
}

export class FakeAttendanceRepository extends AttendanceRepository {
  lastCard: string | null = null;
  periodAggregate: DashboardPeriodAggregate = aggregate();

  async upsert(): Promise<never> {
    throw new Error("unused");
  }
  async remove(): Promise<boolean> {
    return false;
  }
  async listForEmployee(): Promise<never[]> {
    return [];
  }
  async listForEmployees(): Promise<never[]> {
    return [];
  }
  async listLeanStatusMarks(): Promise<never[]> {
    return [];
  }
  async listOnDate(): Promise<never[]> {
    return [];
  }
  async listDailyBoard(): Promise<{ items: never[]; total: number }> {
    return { items: [], total: 0 };
  }
  async listUnmarkedEmployees(): Promise<{ items: never[]; total: number }> {
    return { items: [], total: 0 };
  }
  cardRows: Array<{
    employee: DailyAttendanceEmployee;
    date: string | null;
    detail: string | null;
    status?: "FULL_ONSITE";
    overtimeMinutes?: number;
    departureMinutes?: number;
  }> = [];

  async listDashboardCardRows(query: { card: string; page: number; pageSize: number; sortBy?: string; sortDir?: string }) {
    this.lastCard = query.card;
    const rows =
      this.cardRows.length > 0
        ? this.cardRows
        : query.card === "overtime"
          ? [{ employee, date: "2026-12-21", detail: null, status: "FULL_ONSITE" as const, overtimeMinutes: 90 }]
          : query.card === "late_sitting"
            ? [{ employee, date: "2026-12-21", detail: null, status: "FULL_ONSITE" as const, departureMinutes: 19 * 60 + 15 }]
            : [];
    const ordered =
      query.sortBy === "department"
        ? [...rows].sort((left, right) => {
            const compared = left.employee.department.name.localeCompare(right.employee.department.name);
            return query.sortDir === "desc" ? -compared : compared;
          })
        : rows;
    const start = (query.page - 1) * query.pageSize;
    return { total: ordered.length, items: ordered.slice(start, start + query.pageSize) };
  }
  async aggregateInsightSeries() {
    return { averageArrivalMinutes: null, averageDepartureMinutes: null, averageDurationMinutes: null, daily: [] };
  }
  insightRows: Array<{ employee: DailyAttendanceEmployee; valueMinutes: number }> = [];

  async listInsightEmployeeAverages(query: { page: number; pageSize: number }) {
    const start = (query.page - 1) * query.pageSize;
    return { total: this.insightRows.length, items: this.insightRows.slice(start, start + query.pageSize) };
  }
  async listLog() {
    return { items: [], total: 0 };
  }
  async listInRange() {
    return [];
  }
  async listMarksInRange() {
    return [];
  }
  async aggregateDashboardPeriod(): Promise<DashboardPeriodAggregate> {
    return this.periodAggregate;
  }
  extraDayMarks: Array<{
    employee: DailyAttendanceEmployee;
    record: { date: string; status: "FULL_ONSITE" | "HALF_WFH" };
  }> = [];

  async listExtraDayMarks() {
    return this.extraDayMarks.map((item) => ({
      employee: item.employee,
      record: {
        employeeId: item.employee.id,
        date: item.record.date,
        status: item.record.status,
        note: null,
        source: "MANUAL" as const,
        checkInAt: null,
        checkOutAt: null,
        markedBy: null,
        updatedAt: "2026-12-22T00:00:00.000Z",
      },
    }));
  }
  async findOnDate() {
    return null;
  }
  async writeDevicePunch(): Promise<never> {
    throw new Error("unused");
  }
  async listSessions() {
    return [];
  }
  async findRecordId() {
    return null;
  }
  async addComment(): Promise<never> {
    throw new Error("unused");
  }
  async listComments() {
    return [];
  }
  async findCommentById() {
    return null;
  }
  async updateComment(): Promise<never> {
    throw new Error("unused");
  }
  async removeComment() {
    return false;
  }
}

export function service() {
  const repository = new FakeAttendanceRepository();
  const calendar = { today: () => "2026-12-22" } as CompanyCalendar;
  const holidays = { holidaySetInRange: async () => new Set<string>() };
  const config = { timeZone: "Asia/Karachi" };
  return {
    repository,
    dashboard: new DashboardService(repository, calendar, holidays as never, config as never, machineRulesService()),
  };
}

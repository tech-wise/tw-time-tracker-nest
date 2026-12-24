// Purpose: Cover dashboard overtime and late-departure cards, including drill-down labels.
// Boundary: In-memory repository, empty holidays, and a fixed calendar. No HTTP and no SQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CompanyCalendar } from "../../../common/company-calendar";
import {
  AttendanceRepository,
  DashboardPeriodAggregate,
} from "../repositories/attendance.repository";
import { DailyAttendanceEmployee } from "../types";
import { PAGINATION_RULES } from "../../../config/pagination.rules";
import { DashboardService } from "./dashboard.service";

const employee: DailyAttendanceEmployee = {
  id: "e1",
  employeeId: "TE001",
  firstName: "Sara",
  lastName: "Khan",
  designation: "Software Engineer",
  department: { id: "d1", code: "TE", name: "Engineering" },
};

function aggregate(overrides: Partial<DashboardPeriodAggregate> = {}): DashboardPeriodAggregate {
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

class FakeAttendanceRepository extends AttendanceRepository {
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

function service() {
  const repository = new FakeAttendanceRepository();
  const calendar = { today: () => "2026-12-22" } as CompanyCalendar;
  const holidays = { holidaySetInRange: async () => new Set<string>() };
  const config = { timeZone: "Asia/Karachi" };
  return {
    repository,
    dashboard: new DashboardService(repository, calendar, holidays as never, config as never),
  };
}

describe("DashboardService overtime and late departures", () => {
  it("returns overtime minutes and late-departure counts on the summary cards", async () => {
    const { dashboard } = service();
    const summary = await dashboard.summary("today");
    const overtime = summary.cards.find((card) => card.key === "overtime");
    const late = summary.cards.find((card) => card.key === "late");
    const lateDepartures = summary.cards.find((card) => card.key === "late_sitting");
    assert.equal(late?.label, "Late arrivals");
    assert.equal(overtime?.label, "Overtime");
    assert.equal(overtime?.count, 2);
    assert.equal(overtime?.people, 1);
    assert.equal(overtime?.minutes, 135);
    assert.equal(lateDepartures?.label, "Late departures");
    assert.equal(lateDepartures?.count, 1);
    assert.equal(lateDepartures?.people, 1);
    assert.deepEqual(
      summary.cards.slice(-2).map((card) => card.key),
      ["late", "late_sitting"],
    );
  });

  it("labels overtime drill-down rows with the extra duration", async () => {
    const { dashboard } = service();
    const rows = await dashboard.cardEmployees("today", "overtime");
    assert.equal(rows.items[0]?.detail, "1h 30m");
    assert.equal(rows.page, 1);
    assert.equal(rows.pageSize, PAGINATION_RULES.defaultPageSize);
    assert.equal(rows.total, 1);
  });

  it("labels late-departure drill-down rows with the check-out time", async () => {
    const { dashboard } = service();
    const rows = await dashboard.cardEmployees("today", "late_sitting");
    assert.equal(rows.items[0]?.detail, "Out 19:15");
  });

  it("counts unmarked days from expected slots so days before joining are excluded", async () => {
    const { dashboard, repository } = service();
    // Two people, two expected weekdays. One joined on the second day, so only three employee-days are expected.
    repository.periodAggregate = aggregate({
      rosterCount: 2,
      expectedSlots: 3,
      markedOnExpectedDays: 1,
      unmarkedPeople: 1,
      presentCount: 1,
      presentPeople: 1,
      timedCount: 1,
      onTimeCount: 1,
    });
    const summary = await dashboard.summary("custom", "2026-12-21", "2026-12-22");
    const unknown = summary.cards.find((card) => card.key === "unknown");
    assert.equal(unknown?.count, 2);
    assert.equal(unknown?.people, 1);
    assert.equal(summary.mix.find((slice) => slice.key === "unknown")?.count, 2);
    assert.equal(summary.coveragePercent, 33.3);
  });

  it("returns one page of card rows and keeps the full total", async () => {
    const { dashboard, repository } = service();
    repository.cardRows = Array.from({ length: 25 }, (_, index) => ({
      employee: { ...employee, id: `e${index}`, employeeId: `TE${String(index).padStart(3, "0")}` },
      date: "2026-12-21",
      detail: null,
      status: "FULL_ONSITE" as const,
    }));
    const first = await dashboard.cardEmployees("today", "present", undefined, undefined, 1, 20);
    const second = await dashboard.cardEmployees("today", "present", undefined, undefined, 2, 20);
    const pastEnd = await dashboard.cardEmployees("today", "present", undefined, undefined, 3, 20);
    assert.equal(first.page, 1);
    assert.equal(first.pageSize, PAGINATION_RULES.defaultPageSize);
    assert.equal(first.total, 25);
    assert.equal(first.items.length, 20);
    assert.equal(second.items.length, 5);
    assert.equal(second.items[0]?.employeeId, "TE020");
    assert.equal(pastEnd.total, 25);
    assert.deepEqual(pastEnd.items, []);
  });

  it("returns one page of insight employees and keeps the full total", async () => {
    const { dashboard, repository } = service();
    repository.insightRows = Array.from({ length: 22 }, (_, index) => ({
      employee: { ...employee, id: `e${index}`, employeeId: `TE${String(index).padStart(3, "0")}` },
      valueMinutes: 540 + index,
    }));
    const first = await dashboard.insightEmployees("this_week", "arrival", undefined, undefined, 1, 20);
    const second = await dashboard.insightEmployees("this_week", "arrival", undefined, undefined, 2, 20);
    assert.equal(first.total, 22);
    assert.equal(first.items.length, 20);
    assert.equal(second.page, 2);
    assert.equal(second.items.length, 2);
  });

  it("groups Extra Day marks by date for the summary chart", async () => {
    const { dashboard, repository } = service();
    repository.extraDayMarks = [
      { employee: { ...employee, id: "e2", employeeId: "TE002", firstName: "Ali", lastName: "Raza" }, record: { date: "2026-12-20", status: "FULL_ONSITE" } },
      { employee, record: { date: "2026-12-19", status: "HALF_WFH" } },
      { employee: { ...employee, id: "e3", employeeId: "TE003", firstName: "Noor", lastName: "Fatima" }, record: { date: "2026-12-20", status: "FULL_ONSITE" } },
    ];
    const summary = await dashboard.summary("custom", "2026-12-19", "2026-12-20");
    assert.equal(summary.extraDays?.series.length, 2);
    assert.deepEqual(
      summary.extraDays?.series.map((point) => ({ date: point.date, count: point.count, people: point.people })),
      [
        { date: "2026-12-19", count: 1, people: 1 },
        { date: "2026-12-20", count: 2, people: 2 },
      ],
    );
    assert.deepEqual(
      summary.extraDays?.series[1]?.employees.map((row) => row.employeeId),
      ["TE002", "TE003"],
    );
  });

  it("sorts card rows by department across pages", async () => {
    const { dashboard, repository } = service();
    repository.cardRows = [
      { employee: { ...employee, id: "e1", employeeId: "TE001", department: { id: "d2", code: "EN", name: "Engineering" } }, date: "2026-12-23", detail: "Not marked" },
      { employee: { ...employee, id: "e2", employeeId: "TA001", department: { id: "d1", code: "AD", name: "Administration" } }, date: "2026-12-23", detail: "Not marked" },
      { employee: { ...employee, id: "e3", employeeId: "TQ001", department: { id: "d3", code: "QA", name: "Quality Assurance" } }, date: "2026-12-23", detail: "Not marked" },
    ];
    const first = await dashboard.cardEmployees("today", "unknown", undefined, undefined, 1, 2, "department", "asc");
    const second = await dashboard.cardEmployees("today", "unknown", undefined, undefined, 2, 2, "department", "asc");
    assert.equal(first.items[0]?.departmentName, "Administration");
    assert.equal(first.items[1]?.departmentName, "Engineering");
    assert.equal(second.items[0]?.departmentName, "Quality Assurance");
    assert.equal(second.total, 3);
  });
});

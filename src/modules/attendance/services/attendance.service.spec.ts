// Purpose: Cover the attendance rules: labels, default dates, range limits, per-status counts, the unmarked day, and device punches.
// Boundary: An in-memory repository, a stub employees service, a fixed calendar, and fixed device cutoffs stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { EmployeesService } from "../../employees/services/employees.service";
import { EmployeePage, EmployeeQuery, EmployeeView } from "../../employees/types";
import { CompanyCalendar } from "../../../common/company-calendar";
import {
  AttendanceRepository,
  DashboardInsightAggregate,
  DashboardInsightEmployeeRow,
  DashboardPeriodAggregate,
  DevicePunchWrite,
  LeanAttendanceMark,
  UnmarkedEmployeeListResult,
} from "../repositories/attendance.repository";
import {
  AddAttendanceCommentCommand,
  ATTENDANCE_STATUSES,
  AttendanceCommentView,
  AttendanceRecordView,
  AttendanceStatus,
  DailyAttendanceEmployee,
  MarkAttendanceWrite,
  UpdateAttendanceCommentCommand,
} from "../types";
import { labelFor, statusOptions } from "./attendance-labels";
import { AttendanceService } from "./attendance.service";

const known = ["e1", "e2", "e3", "ceo1"];

function employee(id: string): EmployeeView {
  return {
    id,
    employeeId: `TE${id}`,
    firstName: "Sara",
    lastName: "Khan",
    email: `${id}@tw.local`,
    phoneNumber: null,
    designation: "Software Engineer",
    joiningDate: "2026-01-05",
    employmentStatus: id === "e3" ? "RESIGNED" : "PERMANENT",
    department: { id: "d1", code: "TE", name: "Engineering" },
    userId: id === "ceo1" ? "u-ceo" : null,
    emergencyContact: null,
    avatarUrl: null,
    createdAt: "2026-12-15T00:00:00.000Z",
    updatedAt: "2026-12-15T00:00:00.000Z",
  };
}

const employees = {
  get: async (id: string) => {
    if (!known.includes(id)) {
      throw new NotFoundError("Employee");
    }
    return employee(id);
  },
  getByEmployeeCode: async (code: string) => {
    const row = known.map(employee).find((item) => item.employeeId.toLowerCase() === code.toLowerCase());
    if (!row) {
      throw new NotFoundError("Employee");
    }
    return row;
  },
  getByEmail: async (email: string) => {
    const row = known.map(employee).find((item) => item.email.toLowerCase() === email.toLowerCase());
    if (!row) {
      throw new NotFoundError("Employee");
    }
    return row;
  },
  list: async (query: EmployeeQuery): Promise<EmployeePage> => {
    const words = (query.search ?? "").split(/\s+/).filter((word) => word.length > 0);
    const items = known
      .map(employee)
      .filter((row) => !(query.excludeEmploymentStatuses ?? []).includes(row.employmentStatus))
      // Match EmployeesService: CEO rows stay out of roster lists for every viewer.
      .filter((row) => row.id !== "ceo1")
      .filter((row) =>
        words.every((word) => {
          const needle = word.toLowerCase();
          return (
            row.employeeId.toLowerCase().includes(needle) ||
            row.firstName.toLowerCase().includes(needle) ||
            row.lastName.toLowerCase().includes(needle)
          );
        }),
      );
    return { items, page: query.page, pageSize: query.pageSize, total: items.length };
  },
  isCeo: async (id: string) => id === "ceo1",
  requireNotCeoOperational: async (id: string, message: string) => {
    if (id === "ceo1") {
      throw new ConflictError(message);
    }
  },
  hasActiveException: async () => false,
  employeeIdsWithExceptionOverlapping: async () => new Set<string>(),
} as unknown as EmployeesService;

class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }
}

const deviceConfig = {
  timeZone: "UTC",
  officeStartMinutes: 9 * 60,
  officeEndMinutes: 18 * 60,
  lateAfterMinutes: 9 * 60 + 15,
  earlyLeaveBeforeMinutes: 18 * 60,
  minDurationMinutes: 120,
  defaultRangeDays: 30,
  maxRangeDays: 366,
  deviceWebhookSecret: "x".repeat(32),
};

function record(employeeId: string, date: string, status: AttendanceRecordView["status"], punches?: Partial<Pick<AttendanceRecordView, "checkInAt" | "checkOutAt" | "source">>): AttendanceRecordView {
  return {
    employeeId,
    date,
    status,
    note: null,
    source: punches?.source ?? "MANUAL",
    checkInAt: punches?.checkInAt ?? null,
    checkOutAt: punches?.checkOutAt ?? null,
    markedBy: punches?.source === "DEVICE" ? null : { id: "u1", name: "Hamza Raza" },
    updatedAt: "2026-12-15T00:00:00.000Z",
  };
}

class FakeAttendanceRepository extends AttendanceRepository {
  ranges: { from: string; to: string }[] = [];
  rows: AttendanceRecordView[];
  comments: AttendanceCommentView[] = [];
  recordIds = new Map<string, string>();

  constructor(rows: AttendanceRecordView[] = []) {
    super();
    this.rows = [...rows];
    for (const row of rows) {
      this.recordIds.set(`${row.employeeId}:${row.date}`, `rec-${row.employeeId}-${row.date}`);
    }
  }

  lastUpsert: MarkAttendanceWrite | null = null;

  async upsert(command: MarkAttendanceWrite): Promise<AttendanceRecordView> {
    this.lastUpsert = command;
    const key = `${command.employeeId}:${command.date}`;
    if (!this.recordIds.has(key)) {
      this.recordIds.set(key, `rec-${command.employeeId}-${command.date}`);
    }
    return record(command.employeeId, command.date, command.status, {
      checkInAt: command.checkInAt ? command.checkInAt.toISOString() : null,
      checkOutAt: command.checkOutAt ? command.checkOutAt.toISOString() : null,
    });
  }
  async remove(employeeId: string, date: string): Promise<boolean> {
    const key = `${employeeId}:${date}`;
    const recordId = this.recordIds.get(key);
    if (recordId) {
      this.comments = this.comments.filter((comment) => comment.attendanceRecordId !== recordId);
      this.recordIds.delete(key);
    }
    return this.rows.some((row) => row.employeeId === employeeId && row.date === date);
  }
  async listForEmployee(employeeId: string, from: string, to: string): Promise<AttendanceRecordView[]> {
    this.ranges.push({ from, to });
    return this.rows.filter((row) => row.employeeId === employeeId && row.date >= from && row.date <= to).sort((left, right) => left.date.localeCompare(right.date));
  }
  async listForEmployees(employeeIds: string[], from: string, to: string): Promise<AttendanceRecordView[]> {
    this.ranges.push({ from, to });
    const allowed = new Set(employeeIds);
    return this.rows
      .filter((row) => allowed.has(row.employeeId) && row.date >= from && row.date <= to)
      .sort((left, right) => left.employeeId.localeCompare(right.employeeId) || left.date.localeCompare(right.date));
  }
  async listOnDate(employeeIds: string[], date: string): Promise<AttendanceRecordView[]> {
    return this.rows.filter((row) => employeeIds.includes(row.employeeId) && row.date === date);
  }
  async listLeanStatusMarks(employeeIds: string[], from: string, to: string): Promise<LeanAttendanceMark[]> {
    return (await this.listForEmployees(employeeIds, from, to)).map((row) => ({
      employeeId: row.employeeId,
      date: row.date,
      status: row.status,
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
    const words = (query.search ?? "").split(/\s+/).filter((word) => word.length > 0);
    const departmentIds = [...new Set([...(query.departmentIds ?? []), ...(query.departmentId ? [query.departmentId] : [])])];
    const employeeIds = query.employeeIds ?? [];
    const statusFilter = query.statuses && query.statuses.length > 0 ? new Set(query.statuses) : null;
    const roster = known
      .map(employee)
      .filter((row) => row.employmentStatus !== "RESIGNED" && row.employmentStatus !== "TERMINATED")
      .filter((row) => row.id !== "ceo1")
      .filter((row) => departmentIds.length === 0 || departmentIds.includes(row.department.id))
      .filter((row) => employeeIds.length === 0 || employeeIds.includes(row.id))
      .filter((row) =>
        words.every((word) => {
          const needle = word.toLowerCase();
          return (
            row.employeeId.toLowerCase().includes(needle) ||
            row.firstName.toLowerCase().includes(needle) ||
            row.lastName.toLowerCase().includes(needle)
          );
        }),
      )
      .sort((left, right) => left.employeeId.localeCompare(right.employeeId));
    const board = roster
      .map((row) => {
        const record = this.rows.find((mark) => mark.employeeId === row.id && mark.date === query.date) ?? null;
        return {
          employee: {
            id: row.id,
            employeeId: row.employeeId,
            firstName: row.firstName,
            lastName: row.lastName,
            designation: row.designation,
            department: row.department,
          },
          record,
        };
      })
      .filter((row) => !statusFilter || (row.record !== null && statusFilter.has(row.record.status)));
    const start = (query.page - 1) * query.pageSize;
    return { total: board.length, items: board.slice(start, start + query.pageSize) };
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
    const words = (query.search ?? "").split(/\s+/).filter((word) => word.length > 0);
    const departmentIds = query.departmentIds ?? [];
    const employeeIds = query.employeeIds ?? [];
    const expected = [...query.expectedDays];
    const items = known
      .map(employee)
      .filter((row) => row.employmentStatus !== "RESIGNED" && row.employmentStatus !== "TERMINATED")
      .filter((row) => row.id !== "ceo1")
      .filter((row) => departmentIds.length === 0 || departmentIds.includes(row.department.id))
      .filter((row) => employeeIds.length === 0 || employeeIds.includes(row.id))
      .filter((row) =>
        words.every((word) => {
          const needle = word.toLowerCase();
          return (
            row.employeeId.toLowerCase().includes(needle) ||
            row.firstName.toLowerCase().includes(needle) ||
            row.lastName.toLowerCase().includes(needle)
          );
        }),
      )
      .map((row) => {
        const marked = new Set(this.rows.filter((mark) => mark.employeeId === row.id).map((mark) => mark.date));
        const unmarkedDates = expected.filter((day) => day >= row.joiningDate && !marked.has(day));
        return {
          employee: {
            id: row.id,
            employeeId: row.employeeId,
            firstName: row.firstName,
            lastName: row.lastName,
            designation: row.designation,
            department: row.department,
          },
          unmarkedDates,
        };
      })
      .filter((row) => row.unmarkedDates.length > 0)
      .flatMap((row) => row.unmarkedDates.map((date) => ({ employee: row.employee, unmarkedDates: [date] })))
      .sort((left, right) => left.employee.employeeId.localeCompare(right.employee.employeeId) || left.unmarkedDates[0].localeCompare(right.unmarkedDates[0]));
    const start = (query.page - 1) * query.pageSize;
    return { total: items.length, items: items.slice(start, start + query.pageSize) };
  }
  async listDashboardCardRows(): Promise<{
    total: number;
    items: Array<{ employee: DailyAttendanceEmployee; date: string | null; detail: string | null }>;
  }> {
    return { total: 0, items: [] };
  }
  async aggregateInsightSeries(): Promise<DashboardInsightAggregate> {
    return {
      averageArrivalMinutes: null,
      averageDepartureMinutes: null,
      averageDurationMinutes: null,
      daily: [],
    };
  }
  async listInsightEmployeeAverages(): Promise<{ total: number; items: DashboardInsightEmployeeRow[] }> {
    return { total: 0, items: [] };
  }
  async listLog(query: {
    from: string;
    to: string;
    page: number;
    pageSize: number;
    departmentIds?: string[];
    employeeIds?: string[];
    search?: string;
    excludeEmploymentStatuses?: readonly string[];
    excludeEmployeeIds?: readonly string[];
  }) {
    const filtered = this.rows
      .filter((row) => row.date >= query.from && row.date <= query.to)
      .filter((row) => !(query.employeeIds && query.employeeIds.length > 0) || query.employeeIds.includes(row.employeeId))
      .filter((row) => !(query.excludeEmployeeIds && query.excludeEmployeeIds.length > 0) || !query.excludeEmployeeIds.includes(row.employeeId))
      .sort((left, right) => right.date.localeCompare(left.date) || left.employeeId.localeCompare(right.employeeId));
    const start = (query.page - 1) * query.pageSize;
    const slice = filtered.slice(start, start + query.pageSize);
    return {
      total: filtered.length,
      items: slice.map((row) => ({
        record: row,
        employee: {
          id: row.employeeId,
          employeeId: `TE${row.employeeId}`,
          firstName: "Sara",
          lastName: "Khan",
          designation: "Software Engineer",
          department: { id: "d1", code: "TE", name: "Engineering" },
        },
      })),
    };
  }
  async listInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ) {
    const excluded = new Set(options?.excludeEmployeeIds ?? []);
    return this.rows
      .filter((row) => row.date >= from && row.date <= to)
      .filter((row) => !excluded.has(row.employeeId))
      .sort((left, right) => left.date.localeCompare(right.date) || left.employeeId.localeCompare(right.employeeId))
      .map((row) => ({
        record: row,
        employee: {
          id: row.employeeId,
          employeeId: `TE${row.employeeId}`,
          firstName: "Sara",
          lastName: "Khan",
          designation: "Software Engineer",
          department: { id: "d1", code: "TE", name: "Engineering" },
        },
      }));
  }
  async listMarksInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceRecordView[]> {
    const excluded = new Set(options?.excludeEmployeeIds ?? []);
    return this.rows
      .filter((row) => row.date >= from && row.date <= to)
      .filter((row) => !excluded.has(row.employeeId))
      .sort((left, right) => left.employeeId.localeCompare(right.employeeId) || left.date.localeCompare(right.date));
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
    const expected = new Set(query.expectedDays);
    const holidays = new Set(query.holidayDays);
    const marks = this.rows.filter((row) => row.date >= query.from && row.date <= query.to);
    const employeeIds = [...new Set(marks.map((row) => row.employeeId))];
    const present = marks.filter((row) => ["FULL_ONSITE", "HALF_ONSITE", "HALF_ONSITE_HALF_WFH"].includes(row.status));
    const leave = marks.filter((row) => row.status === "LEAVE");
    const wfh = marks.filter((row) => ["FULL_WFH", "HALF_WFH"].includes(row.status));
    const timed = marks.filter((row) => row.checkInAt);
    const late = timed.filter((row) => {
      const date = new Date(row.checkInAt!);
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: query.timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(date);
      const minutes =
        Number(parts.find((part) => part.type === "hour")?.value) * 60 +
        Number(parts.find((part) => part.type === "minute")?.value);
      return minutes > query.lateAfterMinutes;
    });
    const onTime = timed.length - late.length;
    const markedOnExpected = marks.filter((row) => expected.has(row.date)).length;
    const extra = marks.filter(
      (row) =>
        ["FULL_ONSITE", "HALF_ONSITE", "FULL_WFH", "HALF_WFH", "HALF_ONSITE_HALF_WFH"].includes(row.status) &&
        (holidays.has(row.date) ||
          [0, 6].includes(new Date(`${row.date}T00:00:00.000Z`).getUTCDay())),
    );
    return {
      rosterCount: employeeIds.length,
      expectedSlots: employeeIds.length * query.expectedDays.length,
      presentCount: present.length,
      presentPeople: new Set(present.map((row) => row.employeeId)).size,
      onLeaveCount: leave.length,
      onLeavePeople: new Set(leave.map((row) => row.employeeId)).size,
      wfhCount: wfh.length,
      wfhPeople: new Set(wfh.map((row) => row.employeeId)).size,
      lateCount: late.length,
      latePeople: new Set(late.map((row) => row.employeeId)).size,
      timedCount: timed.length,
      onTimeCount: onTime,
      markedOnExpectedDays: markedOnExpected,
      unmarkedPeople: 0,
      extraDaysCount: extra.length,
      extraDaysPeople: new Set(extra.map((row) => row.employeeId)).size,
      overtimeCount: 0,
      overtimePeople: 0,
      overtimeMinutes: 0,
      lateSittingCount: 0,
      lateSittingPeople: 0,
    };
  }
  async listExtraDayMarks() {
    return [];
  }
  async findOnDate(employeeId: string, date: string): Promise<AttendanceRecordView | null> {
    return this.rows.find((row) => row.employeeId === employeeId && row.date === date) ?? null;
  }
  async writeDevicePunch(command: DevicePunchWrite): Promise<AttendanceRecordView> {
    const next = record(command.employeeId, command.date, command.status, {
      source: "DEVICE",
      checkInAt: command.checkInAt.toISOString(),
      checkOutAt: command.checkOutAt ? command.checkOutAt.toISOString() : null,
    });
    this.rows = this.rows.filter((row) => !(row.employeeId === command.employeeId && row.date === command.date)).concat(next);
    this.recordIds.set(`${command.employeeId}:${command.date}`, `rec-${command.employeeId}-${command.date}`);
    return next;
  }
  async findRecordId(employeeId: string, date: string): Promise<string | null> {
    return this.recordIds.get(`${employeeId}:${date}`) ?? null;
  }
  async addComment(command: AddAttendanceCommentCommand & { attendanceRecordId: string }): Promise<AttendanceCommentView> {
    const row: AttendanceCommentView = {
      id: `c${this.comments.length + 1}`,
      attendanceRecordId: command.attendanceRecordId,
      employeeId: command.employeeId,
      date: command.date,
      body: command.body,
      author: { id: command.authorId, name: "Hamza Raza" },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.comments.push(row);
    return row;
  }
  async listComments(attendanceRecordId: string): Promise<AttendanceCommentView[]> {
    return this.comments.filter((comment) => comment.attendanceRecordId === attendanceRecordId);
  }
  async findCommentById(commentId: string): Promise<AttendanceCommentView | null> {
    return this.comments.find((comment) => comment.id === commentId) ?? null;
  }
  async updateComment(command: UpdateAttendanceCommentCommand): Promise<AttendanceCommentView> {
    const row = this.comments.find((comment) => comment.id === command.commentId)!;
    row.body = command.body;
    row.updatedAt = "2026-12-15T01:00:00.000Z";
    return row;
  }
  async removeComment(commentId: string): Promise<boolean> {
    const before = this.comments.length;
    this.comments = this.comments.filter((comment) => comment.id !== commentId);
    return this.comments.length < before;
  }
}

function service(rows: AttendanceRecordView[] = []): { service: AttendanceService; repository: FakeAttendanceRepository } {
  const repository = new FakeAttendanceRepository(rows);
  const holidays = {
    holidaySetInRange: async () => new Set<string>(),
    listInRange: async () => [],
    upsert: async () => {
      throw new Error("not used");
    },
    remove: async () => undefined,
  };
  return {
    service: new AttendanceService(repository, employees, new FixedCalendar(), holidays as never, deviceConfig),
    repository,
  };
}

describe("attendance labels", () => {
  it("gives every status a label and lists them in declared order", () => {
    assert.deepEqual(statusOptions().map((option) => option.status), [...ATTENDANCE_STATUSES]);
    for (const status of ATTENDANCE_STATUSES) {
      assert.notEqual(labelFor(status), "");
    }
    assert.equal(labelFor("HALF_WFH"), "Half WFH");
    assert.equal(labelFor("HALF_ONSITE"), "Half on-site");
    assert.equal(labelFor("HALF_ONSITE_HALF_WFH"), "Half on-site / half WFH");
  });
});

describe("AttendanceService.mark and unmark", () => {
  it("marks a day, adds the label, and defaults check-in/out to office 09:00–18:00", async () => {
    const setup = service();
    const marked = await setup.service.mark({ employeeId: "e1", date: "2026-12-14", status: "FULL_WFH", markedById: "u1" });
    assert.equal(marked.label, "Full WFH");
    assert.equal(marked.markedBy?.name, "Hamza Raza");
    assert.equal(marked.checkInAt, "2026-12-14T09:00:00.000Z");
    assert.equal(marked.checkOutAt, "2026-12-14T18:00:00.000Z");
    assert.equal(setup.repository.lastUpsert?.checkInAt?.toISOString(), "2026-12-14T09:00:00.000Z");
  });

  it("stores custom check-in/out times and clears times for leave when omitted", async () => {
    const setup = service();
    const custom = await setup.service.mark({
      employeeId: "e1",
      date: "2026-12-14",
      status: "HALF_ONSITE",
      checkInTime: "09:00",
      checkOutTime: "13:00",
      markedById: "u1",
    });
    assert.equal(custom.checkInAt, "2026-12-14T09:00:00.000Z");
    assert.equal(custom.checkOutAt, "2026-12-14T13:00:00.000Z");

    const leave = await setup.service.mark({ employeeId: "e1", date: "2026-12-15", status: "LEAVE", markedById: "u1" });
    assert.equal(leave.checkInAt, null);
    assert.equal(leave.checkOutAt, null);
  });

  it("refuses a single time or an out that is not after in", async () => {
    const { service: attendance } = service();
    await assert.rejects(
      attendance.mark({ employeeId: "e1", date: "2026-12-14", status: "FULL_ONSITE", checkInTime: "09:00", markedById: "u1" }),
      InvalidInputError,
    );
    await assert.rejects(
      attendance.mark({
        employeeId: "e1",
        date: "2026-12-14",
        status: "FULL_ONSITE",
        checkInTime: "18:00",
        checkOutTime: "09:00",
        markedById: "u1",
      }),
      InvalidInputError,
    );
  });

  it("refuses an unknown employee", async () => {
    await assert.rejects(service().service.mark({ employeeId: "nope", date: "2026-12-14", status: "LEAVE", markedById: "u1" }), NotFoundError);
    await assert.rejects(service().service.unmark("nope", "2026-12-14"), NotFoundError);
  });

  it("removes a mark and reports a day that had none", async () => {
    const { service: attendance } = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    await attendance.unmark("e1", "2026-12-14");
    await assert.rejects(attendance.unmark("e1", "2026-12-13"), NotFoundError);
  });
});

describe("AttendanceService.markMany", () => {
  it("marks several employees on one day and deduplicates ids", async () => {
    const { service: attendance } = service();
    const result = await attendance.markMany({
      date: "2026-12-14",
      employeeIds: ["e1", "e2", "e1"],
      status: "FULL_ONSITE",
      markedById: "u1",
    });
    assert.equal(result.date, "2026-12-14");
    assert.deepEqual(
      result.items.map((row) => row.employeeId),
      ["e1", "e2"],
    );
    assert.equal(result.skipped.length, 0);
    assert.equal(result.items[0]?.status, "FULL_ONSITE");
  });

  it("skips leavers, CEO, and unknown ids while marking the rest", async () => {
    const { service: attendance } = service();
    const result = await attendance.markMany({
      date: "2026-12-14",
      employeeIds: ["e1", "e3", "ceo1", "missing"],
      status: "LEAVE",
      markedById: "u1",
    });
    assert.deepEqual(
      result.items.map((row) => row.employeeId),
      ["e1"],
    );
    assert.equal(result.skipped.length, 3);
    assert.ok(result.skipped.some((row) => row.employeeId === "e3"));
    assert.ok(result.skipped.some((row) => row.employeeId === "ceo1"));
    assert.ok(result.skipped.some((row) => row.employeeId === "missing"));
  });

  it("refuses an empty employee list", async () => {
    await assert.rejects(
      service().service.markMany({ date: "2026-12-14", employeeIds: [], status: "FULL_ONSITE", markedById: "u1" }),
      InvalidInputError,
    );
  });
});

describe("AttendanceService.forEmployee", () => {
  it("defaults to the 31 days ending today and counts every status", async () => {
    const rows = [
      record("e1", "2026-12-14", "FULL_ONSITE"),
      record("e1", "2026-12-15", "FULL_ONSITE"),
      record("e1", "2026-12-10", "LEAVE"),
      record("e1", "2026-10-01", "FULL_ONSITE"),
    ];
    const { service: attendance, repository } = service(rows);
    const result = await attendance.forEmployee("e1", false);
    assert.deepEqual(repository.ranges, [{ from: "2026-11-15", to: "2026-12-15" }]);
    assert.deepEqual(result.items.map((item) => item.date), ["2026-12-10", "2026-12-14", "2026-12-15"]);
    assert.equal(result.summary.FULL_ONSITE, 2);
    assert.equal(result.summary.LEAVE, 1);
    assert.equal(result.summary.HALF_ONSITE, 0);
    assert.equal(result.items[0]?.label, "Leave");
  });

  it("refuses a reversed range and a range over a year", async () => {
    const { service: attendance } = service();
    await assert.rejects(attendance.forEmployee("e1", false, "2026-12-15", "2026-12-01"), InvalidInputError);
    await assert.rejects(attendance.forEmployee("e1", false, "2025-12-01", "2026-12-15"), InvalidInputError);
    await attendance.forEmployee("e1", false, "2025-12-15", "2026-12-15");
  });
});

describe("employees who have left", () => {
  it("closes marking and removing for everyone", async () => {
    const { service: attendance } = service([record("e3", "2026-12-01", "FULL_ONSITE")]);
    await assert.rejects(attendance.mark({ employeeId: "e3", date: "2026-12-14", status: "FULL_ONSITE", markedById: "u1" }), ConflictError);
    await assert.rejects(attendance.unmark("e3", "2026-12-01"), ConflictError);
  });

  it("shows their days only to a caller who may read former employees", async () => {
    const { service: attendance } = service([record("e3", "2026-12-01", "FULL_ONSITE")]);
    await assert.rejects(attendance.forEmployee("e3", false), PermissionDeniedError);
    const result = await attendance.forEmployee("e3", true);
    assert.equal(result.summary.FULL_ONSITE, 1);
  });
});

describe("AttendanceService.onDate", () => {
  it("leaves out employees who have left", async () => {
    const { service: attendance } = service([record("e3", "2026-12-15", "FULL_ONSITE")]);
    const page = await attendance.onDate({ page: 1, pageSize: 20 });
    assert.deepEqual(page.items.map((item) => item.employee.id), ["e1", "e2"]);
    assert.equal(page.total, 2);
  });

  it("lists every employee on the page with the mark for the date or null", async () => {
    const { service: attendance } = service([record("e1", "2026-12-15", "HALF_ONSITE")]);
    const page = await attendance.onDate({ page: 1, pageSize: 20 });
    assert.equal(page.date, "2026-12-15");
    assert.equal(page.total, 2);
    assert.equal(page.items[0]?.attendance?.label, "Half on-site");
    assert.equal(page.items[1]?.attendance, null);
    assert.equal((await attendance.onDate({ date: "2026-12-14", page: 1, pageSize: 20 })).items[0]?.attendance, null);
  });

  it("filters by statuses and returns only marked rows", async () => {
    const { service: attendance } = service([record("e1", "2026-12-15", "FULL_WFH")]);
    const page = await attendance.onDate({ page: 1, pageSize: 20, statuses: ["FULL_WFH"] });
    assert.equal(page.total, 1);
    assert.equal(page.items[0]?.employee.id, "e1");
    assert.equal(page.items[0]?.attendance?.status, "FULL_WFH");
  });
});

describe("AttendanceService.listUnmarked", () => {
  it("lists weekdays with no attendance row for active employees", async () => {
    const { service: attendance } = service([record("e1", "2026-12-15", "FULL_ONSITE")]);
    const page = await attendance.listUnmarked({ from: "2026-12-14", to: "2026-12-15", page: 1, pageSize: 20 });
    assert.equal(page.from, "2026-12-14");
    assert.equal(page.to, "2026-12-15");
    const e1 = page.items.find((row) => row.employee.id === "e1");
    assert.deepEqual(e1?.unmarkedDates, ["2026-12-14"]);
    assert.ok(page.items.every((row) => row.employee.id !== "e3"));
  });

  it("defaults to the current month, including the previous month during the grace window", async () => {
    const { service: attendance } = service();
    const page = await attendance.listUnmarked({ page: 1, pageSize: 20 });
    assert.equal(page.from, "2026-12-01");
    assert.equal(page.to, "2026-12-15");
  });

  it("filters employees by employee id and name, but not email", async () => {
    const { service: attendance } = service([record("e1", "2026-12-15", "FULL_ONSITE")]);
    const byCode = await attendance.listUnmarked({
      from: "2026-12-14",
      to: "2026-12-15",
      page: 1,
      pageSize: 20,
      search: "TEe1",
    });
    assert.deepEqual(
      byCode.items.map((row) => row.employee.id),
      ["e1"],
    );
    const byEmail = await attendance.listUnmarked({
      from: "2026-12-14",
      to: "2026-12-15",
      page: 1,
      pageSize: 20,
      search: "e1@tw.local",
    });
    assert.deepEqual(byEmail.items, []);
    const none = await attendance.listUnmarked({
      from: "2026-12-14",
      to: "2026-12-15",
      page: 1,
      pageSize: 20,
      search: "nobody-matches",
    });
    assert.deepEqual(none.items, []);
  });
});

describe("AttendanceService mark lock after unmarked grace", () => {
  it("refuses manual mark and unmark after the 2nd of the following month", async () => {
    const { service: attendance } = service([record("e1", "2026-11-10", "FULL_ONSITE")]);
    await assert.rejects(
      attendance.mark({ employeeId: "e1", date: "2026-11-10", status: "LEAVE", markedById: "u1" }),
      ConflictError,
    );
    await assert.rejects(attendance.unmark("e1", "2026-11-10"), ConflictError);
  });

  it("refuses a future date on mark, unmark, and bulk mark", async () => {
    const { service: attendance } = service([record("e1", "2026-12-16", "FULL_ONSITE")]);
    await assert.rejects(
      attendance.mark({ employeeId: "e1", date: "2026-12-16", status: "LEAVE", markedById: "u1" }),
      InvalidInputError,
    );
    await assert.rejects(attendance.unmark("e1", "2026-12-16"), InvalidInputError);
    await assert.rejects(
      attendance.markMany({ date: "2026-12-16", employeeIds: ["e1"], status: "FULL_ONSITE", markedById: "u1" }),
      InvalidInputError,
    );
  });
});

describe("AttendanceService.comments", () => {
  it("adds and lists comments on an existing mark", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Approved late arrival",
      authorId: "u1",
      authorRoleSlug: "ADMINISTRATOR",
    });
    assert.equal(created.body, "Approved late arrival");
    assert.equal(created.author.id, "u1");
    const listed = await setup.service.listComments("e1", "2026-12-14");
    assert.equal(listed.length, 1);
    assert.equal(setup.repository.comments[0]?.attendanceRecordId, "rec-e1-2026-12-14");
  });

  it("refuses a comment when the day has no mark", async () => {
    const setup = service();
    await assert.rejects(
      setup.service.addComment({ employeeId: "e1", date: "2026-12-14", body: "Note", authorId: "u1", authorRoleSlug: "CEO" }),
      NotFoundError,
    );
  });

  it("refuses a comment from a role other than administrator or CEO", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    await assert.rejects(
      setup.service.addComment({ employeeId: "e1", date: "2026-12-14", body: "Note", authorId: "u2", authorRoleSlug: "EMPLOYEE" }),
      PermissionDeniedError,
    );
  });

  it("updates and deletes a comment", async () => {
    const setup = service([record("e1", "2026-12-14", "HALF_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Draft",
      authorId: "u1",
      authorRoleSlug: "ADMINISTRATOR",
    });
    const updated = await setup.service.updateComment({
      commentId: created.id,
      employeeId: "e1",
      date: "2026-12-14",
      body: "Final note",
    });
    assert.equal(updated.body, "Final note");
    await setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-14", actorId: "u1" });
    assert.deepEqual(await setup.service.listComments("e1", "2026-12-14"), []);
  });

  it("refuses a comment update or delete when the URL employee or date does not match", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE"), record("e2", "2026-12-14", "FULL_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Draft",
      authorId: "u1",
      authorRoleSlug: "ADMINISTRATOR",
    });

    await assert.rejects(
      setup.service.updateComment({ commentId: created.id, employeeId: "e2", date: "2026-12-14", body: "Hijack" }),
      NotFoundError,
    );
    await assert.rejects(
      setup.service.updateComment({ commentId: created.id, employeeId: "e1", date: "2026-12-13", body: "Hijack" }),
      NotFoundError,
    );
    assert.equal(setup.repository.comments[0]?.body, "Draft");

    const updated = await setup.service.updateComment({
      commentId: created.id,
      employeeId: "e1",
      date: "2026-12-14",
      body: "Final note",
    });
    assert.equal(updated.body, "Final note");

    await assert.rejects(
      setup.service.removeComment({ commentId: created.id, employeeId: "e2", date: "2026-12-14", actorId: "u1" }),
      NotFoundError,
    );
    await assert.rejects(
      setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-13", actorId: "u1" }),
      NotFoundError,
    );
    assert.equal((await setup.service.listComments("e1", "2026-12-14")).length, 1);

    await setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-14", actorId: "u1" });
    assert.deepEqual(await setup.service.listComments("e1", "2026-12-14"), []);
  });

  it("refuses an author deleting their own comment after 24 hours", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Old note",
      authorId: "u1",
      authorRoleSlug: "CEO",
    });
    setup.repository.comments[0]!.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await assert.rejects(
      setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-14", actorId: "u1" }),
      PermissionDeniedError,
    );
    assert.equal((await setup.service.listComments("e1", "2026-12-14")).length, 1);
  });

  it("lets another manager delete a comment older than 24 hours", async () => {
    const setup = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    const created = await setup.service.addComment({
      employeeId: "e1",
      date: "2026-12-14",
      body: "Old note",
      authorId: "u1",
      authorRoleSlug: "CEO",
    });
    setup.repository.comments[0]!.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await setup.service.removeComment({ commentId: created.id, employeeId: "e1", date: "2026-12-14", actorId: "u2" });
    assert.deepEqual(await setup.service.listComments("e1", "2026-12-14"), []);
  });
});

describe("AttendanceService.punch", () => {
  it("records check-in by employee code and check-out by email", async () => {
    const { service: attendance } = service();
    const inn = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:00:00.000Z") });
    assert.equal(inn.punch, "IN");
    assert.equal(inn.attendance.status, "FULL_ONSITE");
    assert.equal(inn.attendance.source, "DEVICE");
    const out = await attendance.punch({ email: "e1@tw.local", punchedAt: new Date("2026-12-15T18:00:00.000Z") });
    assert.equal(out.punch, "OUT");
    assert.equal(out.attendance.status, "FULL_ONSITE");
    assert.ok(out.attendance.checkOutAt);
  });

  it("marks a short day as leave and refuses a third punch", async () => {
    const { service: attendance } = service();
    await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:00:00.000Z") });
    const out = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T10:30:00.000Z") });
    assert.equal(out.attendance.status, "LEAVE");
    await assert.rejects(attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T18:00:00.000Z") }), ConflictError);
  });

  it("refuses a leaver and a punch with no identity", async () => {
    const { service: attendance } = service();
    await assert.rejects(attendance.punch({ employeeCode: "TEe3", punchedAt: new Date("2026-12-15T09:00:00.000Z") }), ConflictError);
    await assert.rejects(attendance.punch({ punchedAt: new Date("2026-12-15T09:00:00.000Z") }), InvalidInputError);
  });
});

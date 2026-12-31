// Purpose: Shared in-memory attendance fakes for AttendanceService specs.
// Boundary: Stands in for PostgreSQL, EmployeesService, holidays, and the clock. No HTTP.
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { CompanyCalendar } from "../../../common/company-calendar";
import { EmployeesService } from "../../employees/services/employees.service";
import { EmployeePage, EmployeeQuery, EmployeeStatusChange, EmployeeView } from "../../employees/types";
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
  AttendanceCommentView,
  AttendanceRecordView,
  AttendanceSessionView,
  AttendanceStatus,
  DailyAttendanceEmployee,
  MarkAttendanceWrite,
  UpdateAttendanceCommentCommand,
} from "../types";
import { AttendanceService } from "./attendance.service";
import { machineRulesService } from "./machine-attendance-rules-test-support";

const known = ["e1", "e2", "e3", "ceo1"];

export function employee(id: string): EmployeeView {
  return {
    id,
    employeeId: `TE${id}`,
    employeeNumber: known.indexOf(id) + 1,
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

export const employees = {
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
  findByEmployeeNumber: async (employeeNumber: number) => known.map(employee).find((item) => item.employeeNumber === employeeNumber) ?? null,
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
  statusHistoryFor: async (ids: string[]): Promise<Map<string, EmployeeStatusChange[]>> => {
    const change = (employeeId: string, fromStatus: EmployeeStatusChange["fromStatus"], status: EmployeeStatusChange["status"], effectiveDate: string): EmployeeStatusChange => ({
      id: `h-${employeeId}-${effectiveDate}`,
      employeeId,
      fromStatus,
      status,
      effectiveDate,
      reason: null,
      changedById: null,
      createdAt: "",
    });
    return new Map(
      ids.map((id) => [
        id,
        id === "e3"
          ? [change(id, null, "PERMANENT", "2026-01-05"), change(id, "PERMANENT", "RESIGNED", "2026-12-10")]
          : [change(id, null, "PERMANENT", "2026-01-05")],
      ]),
    );
  },
  hasActiveException: async () => false,
  employeeIdsWithExceptionOverlapping: async () => new Set<string>(),
} as unknown as EmployeesService;

export class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }

  dateOf(instant: Date): string {
    return instant.toISOString().slice(0, 10);
  }
}

export const deviceConfig = {
  timeZone: "UTC",
  officeStartMinutes: 9 * 60,
  officeEndMinutes: 18 * 60,
  lateAfterMinutes: 9 * 60 + 30,
  defaultRangeDays: 30,
  maxRangeDays: 366,
  deviceWebhookSecret: "x".repeat(32),
  zktecoSerials: [] as string[],
};

export function record(
  employeeId: string,
  date: string,
  status: AttendanceRecordView["status"],
  punches?: Partial<Pick<AttendanceRecordView, "checkInAt" | "checkOutAt" | "source">>,
): AttendanceRecordView {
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

export class FakeAttendanceRepository extends AttendanceRepository {
  ranges: { from: string; to: string }[] = [];
  rows: AttendanceRecordView[];
  comments: AttendanceCommentView[] = [];
  sessions: AttendanceSessionView[] = [];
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
    const recordId = this.recordIds.get(key)!;
    if (command.checkInAt === null && command.checkOutAt === null) {
      this.sessions = this.sessions.filter((session) => session.attendanceRecordId !== recordId);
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
      this.sessions = this.sessions.filter((session) => session.attendanceRecordId !== recordId);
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
    lateDepartureAfterMinutes: number;
    overtimeThresholdMinutes: number;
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
      checkInAt: command.checkInAt ? command.checkInAt.toISOString() : null,
      checkOutAt: command.checkOutAt ? command.checkOutAt.toISOString() : null,
    });
    this.rows = this.rows.filter((row) => !(row.employeeId === command.employeeId && row.date === command.date)).concat(next);
    const attendanceRecordId = `rec-${command.employeeId}-${command.date}`;
    this.recordIds.set(`${command.employeeId}:${command.date}`, attendanceRecordId);
    const add = (checkInAt: Date, checkOutAt: Date | null) =>
      this.sessions.push({
        id: `s${this.sessions.length + 1}`,
        attendanceRecordId,
        checkInAt: checkInAt.toISOString(),
        checkOutAt: checkOutAt ? checkOutAt.toISOString() : null,
      });
    if (command.legacySession) {
      add(command.legacySession.checkInAt, command.legacySession.checkOutAt);
    }
    if (command.session?.kind === "OPEN") {
      add(command.session.checkInAt, null);
    } else if (command.session?.kind === "CLOSE") {
      const open = this.sessions.find((session) => session.attendanceRecordId === attendanceRecordId && session.checkOutAt === null)!;
      open.checkOutAt = command.session.checkOutAt.toISOString();
    }
    return next;
  }
  async listSessions(employeeId: string, date: string): Promise<AttendanceSessionView[]> {
    const recordId = this.recordIds.get(`${employeeId}:${date}`);
    return this.sessions.filter((session) => session.attendanceRecordId === recordId).map((session) => ({ ...session }));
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

// `type` defaults to ATTENDANCE_WITHOUT_TIMES.
export type TimesException = { type?: string; employeeId: string; startsOn: string; endsOn: string | null };

export function service(
  rows: AttendanceRecordView[] = [],
  exceptions: TimesException[] = [],
): { service: AttendanceService; repository: FakeAttendanceRepository } {
  const repository = new FakeAttendanceRepository(rows);
  const employeesWithExceptions = {
    ...employees,
    hasActiveException: async (employeeId: string, type: string, date: string) =>
      exceptions.some((item) => (item.type ?? "ATTENDANCE_WITHOUT_TIMES") === type && item.employeeId === employeeId && item.startsOn <= date && (item.endsOn === null || item.endsOn >= date)),
  } as unknown as EmployeesService;
  const holidays = {
    holidaySetInRange: async () => new Set<string>(),
    listInRange: async () => [],
    upsert: async () => {
      throw new Error("not used");
    },
    remove: async () => undefined,
  };
  return {
    service: new AttendanceService(
      repository,
      employeesWithExceptions,
      new FixedCalendar(),
      holidays as never,
      deviceConfig,
      machineRulesService(),
    ),
    repository,
  };
}

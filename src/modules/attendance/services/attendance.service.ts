// Purpose: Run the attendance use cases: mark, remove, read one employee's days, read one day for everyone, and apply a device punch. Employees who have left are left out of the day view, readable only with attendance.read_former, and manually correctable only on days they were employed and only with that permission.
// Boundary: Looks employees up through EmployeesService, never their tables. Decides the default dates and the range limit. Machine punch rules come from machine-attendance.rules. Does not know HTTP or SQL.
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { Messages } from "../../../common/messages";
import { addDays, daysBetween, eachExpectedWorkingDay, instantInZone, todayIn } from "../../../common/calendar";
import { attendanceConfig } from "../../../config/attendance.config";
import { ATTENDANCE_RULES } from "../../../config/attendance.rules";
import { MACHINE_ATTENDANCE_RULES } from "../../../config/machine-attendance.rules";
import { CEO_WORKFORCE_MESSAGES } from "../../../config/roles.rules";
import { EmployeesService } from "../../employees/services/employees.service";
import { HolidaysService } from "../../holidays/services/holidays.service";
import { employmentIntervals, isEmployedOn } from "../../employees/employment-intervals";
import { EmployeeView, LEFT_STATUSES } from "../../employees/types";
import { CompanyCalendar } from "../../../common/company-calendar";
import { AttendanceRepository } from "../repositories/attendance.repository";
import {
  AddAttendanceCommentCommand,
  ATTENDANCE_STATUSES,
  AttendanceCommentView,
  AttendanceEntry,
  AttendanceLogPage,
  AttendanceLogQuery,
  AttendanceRecordView,
  AttendanceSessionView,
  AttendanceStatus,
  AttendanceStatusOption,
  AttendanceSummary,
  BulkMarkAttendanceCommand,
  BulkMarkAttendanceResult,
  DailyAttendancePage,
  DailyAttendanceQuery,
  DevicePunchCommand,
  DevicePunchResult,
  EmployeeAttendance,
  MarkAttendanceCommand,
  RemoveAttendanceCommentCommand,
  UnmarkedAttendancePage,
  UnmarkedAttendanceQuery,
  UpdateAttendanceCommentCommand,
} from "../types";
import { labelFor, statusOptions } from "./attendance-labels";
import { deriveDeviceStatus, durationTierForManualStatus, durationTierFromDeviceStatus } from "./device-status";
import { MachineAttendanceRulesService } from "./machine-attendance-rules.service";
import { defaultUnmarkedRange, isPastUnmarkedEditDeadline, unmarkedEditDeadline } from "./unmarked-lock";

const OWN_COMMENT_DELETE_WINDOW_MS = ATTENDANCE_RULES.ownCommentDeleteWindowHours * 60 * 60 * 1000;

function ownCommentDeleteOpen(createdAt: string, now = Date.now()): boolean {
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return false;
  return now - created < OWN_COMMENT_DELETE_WINDOW_MS;
}

// True when the employee has resigned or been terminated.
function hasLeft(employee: EmployeeView): boolean {
  return (LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus);
}

function requireBothTimes(start: string, end: string): void {
  if (!start || !end) {
    throw new InvalidInputError([
      {
        field: start ? "checkOutTime" : "checkInTime",
        message: start ? "Enter check-out time." : "Enter check-in and check-out times.",
      },
    ]);
  }
  if (end <= start) {
    throw new InvalidInputError([{ field: "checkOutTime", message: "Check-out must be later than check-in." }]);
  }
}

function requireTimesNotInFuture(date: string, today: string, checkInAt: Date, checkOutAt: Date): void {
  if (date !== today) {
    return;
  }
  const now = Date.now();
  if (checkInAt.getTime() > now) {
    throw new InvalidInputError([{ field: "checkInTime", message: "Check-in cannot be in the future." }]);
  }
  if (checkOutAt.getTime() > now) {
    throw new InvalidInputError([{ field: "checkOutTime", message: "Check-out cannot be in the future." }]);
  }
}

function assertManualStatusMatchesDuration(
  status: AttendanceStatus,
  checkInAt: Date,
  checkOutAt: Date,
  timeZone: string,
  deviceRules: ReturnType<MachineAttendanceRulesService["deviceRules"]>,
): void {
  const derived = deriveDeviceStatus(checkInAt, checkOutAt, timeZone, deviceRules);
  const expected = durationTierForManualStatus(status);
  const actual = durationTierFromDeviceStatus(derived);
  if (expected !== actual) {
    throw new InvalidInputError([
      {
        field: "status",
        message: "The chosen status does not match the hours worked under the attendance duration rules.",
      },
    ]);
  }
}

// Parses manual HH:MM times. Exception days store status only (null times). Non-exception non-leave requires both times.
function manualMarkTimes(
  command: MarkAttendanceCommand,
  timeZone: string,
  today: string,
  withoutTimes: boolean,
  deviceRules: ReturnType<MachineAttendanceRulesService["deviceRules"]>,
): { checkInAt: Date | null; checkOutAt: Date | null } {
  if (withoutTimes) {
    return { checkInAt: null, checkOutAt: null };
  }
  const start = command.checkInTime?.trim() ?? "";
  const end = command.checkOutTime?.trim() ?? "";
  if (command.status === "LEAVE") {
    if (!start && !end) {
      return { checkInAt: null, checkOutAt: null };
    }
    requireBothTimes(start, end);
    const checkInAt = instantInZone(command.date, start, timeZone);
    const checkOutAt = instantInZone(command.date, end, timeZone);
    requireTimesNotInFuture(command.date, today, checkInAt, checkOutAt);
    return { checkInAt, checkOutAt };
  }
  requireBothTimes(start, end);
  const checkInAt = instantInZone(command.date, start, timeZone);
  const checkOutAt = instantInZone(command.date, end, timeZone);
  requireTimesNotInFuture(command.date, today, checkInAt, checkOutAt);
  assertManualStatusMatchesDuration(command.status, checkInAt, checkOutAt, timeZone, deviceRules);
  return { checkInAt, checkOutAt };
}

function entry(record: AttendanceRecordView): AttendanceEntry {
  return { ...record, label: labelFor(record.status) };
}

// Counts every status, with zero for the ones that did not occur.
function summarize(records: AttendanceRecordView[]): AttendanceSummary {
  const summary = Object.fromEntries(ATTENDANCE_STATUSES.map((status) => [status, 0])) as AttendanceSummary;
  for (const record of records) {
    summary[record.status] += 1;
  }
  return summary;
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly attendance: AttendanceRepository,
    private readonly employees: EmployeesService,
    private readonly calendar: CompanyCalendar,
    private readonly holidays: HolidaysService,
    @Inject(attendanceConfig.KEY) private readonly config: ConfigType<typeof attendanceConfig>,
    private readonly machineRules: MachineAttendanceRulesService,
  ) {}

  private editGraceDay(): number {
    return this.machineRules.get().editDeadlineDay;
  }

  // Every status with its label, for a picker.
  statuses(): AttendanceStatusOption[] {
    return statusOptions();
  }

  // Admin MANUAL mark: non-exception employees need both times; duration rules must match the status (same bands as device punches).
  // ATTENDANCE_WITHOUT_TIMES exception days store status only (null times); any times sent are ignored and sessions cleared.
  // Future dates cannot be marked. Dates past the unmarked grace window cannot be marked or changed.
  // A leaver's day may be corrected only when canEditFormer is true and the employee was employed on that date.
  async mark(command: MarkAttendanceCommand, canEditFormer = false): Promise<AttendanceEntry> {
    await this.requireAttendanceRecordable(command.employeeId, command.date, canEditFormer);
    const today = this.calendar.today();
    this.requireEditableDate(command.date);
    const withoutTimes = await this.employees.hasActiveException(command.employeeId, "ATTENDANCE_WITHOUT_TIMES", command.date);
    const times = manualMarkTimes(command, this.config.timeZone, today, withoutTimes, this.machineRules.deviceRules());
    return entry(await this.attendance.upsert({ ...command, checkInAt: times.checkInAt, checkOutAt: times.checkOutAt }));
  }

  // Day-grid bulk mark: one status (and optional times/note) for many employees on the same date.
  // Unknown, CEO, and leaver ids are skipped; a locked date or bad times refuse the whole request.
  async markMany(command: BulkMarkAttendanceCommand): Promise<BulkMarkAttendanceResult> {
    this.requireEditableDate(command.date);
    const employeeIds = [...new Set(command.employeeIds.map((id) => id.trim()).filter((id) => id.length > 0))];
    if (employeeIds.length === 0) {
      throw new InvalidInputError([{ field: "employeeIds", message: "Select at least one employee" }]);
    }
    if (employeeIds.length > ATTENDANCE_RULES.maxBulkMarkEmployees) {
      throw new InvalidInputError([
        {
          field: "employeeIds",
          message: `Mark at most ${ATTENDANCE_RULES.maxBulkMarkEmployees} employees at a time`,
        },
      ]);
    }

    const items: AttendanceEntry[] = [];
    const skipped: BulkMarkAttendanceResult["skipped"] = [];
    for (const employeeId of employeeIds) {
      try {
        items.push(
          await this.mark({
            employeeId,
            date: command.date,
            status: command.status,
            note: command.note,
            checkInTime: command.checkInTime,
            checkOutTime: command.checkOutTime,
            markedById: command.markedById,
          }),
        );
      } catch (error) {
        if (error instanceof NotFoundError || error instanceof ConflictError || error instanceof PermissionDeniedError) {
          skipped.push({ employeeId, reason: error.message });
          continue;
        }
        throw error;
      }
    }
    return { date: command.date, items, skipped };
  }

  // Removes the mark so the day reads as unmarked. Throws NotFoundError when the day had none. Comments and device sessions cascade with the row.
  async unmark(employeeId: string, date: string, canEditFormer = false): Promise<void> {
    await this.requireAttendanceRecordable(employeeId, date, canEditFormer);
    this.requireEditableDate(date);
    if (!(await this.attendance.remove(employeeId, date))) {
      throw new NotFoundError("Attendance record");
    }
  }

  // Admin/CEO comments on an existing attendance day. The mark must already exist.
  async addComment(command: AddAttendanceCommentCommand): Promise<AttendanceCommentView> {
    if (!(ATTENDANCE_RULES.commentAuthorRoleSlugs as readonly string[]).includes(command.authorRoleSlug)) {
      throw new PermissionDeniedError(Messages.attendance.commentAuthorOnly);
    }
    await this.employees.get(command.employeeId);
    const attendanceRecordId = await this.requireRecordId(command.employeeId, command.date);
    return this.attendance.addComment({ ...command, attendanceRecordId });
  }

  // Oldest first. Throws NotFoundError when the employee or the day's mark is missing.
  async listComments(employeeId: string, date: string): Promise<AttendanceCommentView[]> {
    await this.employees.get(employeeId);
    const attendanceRecordId = await this.requireRecordId(employeeId, date);
    return this.attendance.listComments(attendanceRecordId);
  }

  // Updates the comment body. Throws NotFoundError when the id is unknown or the comment is not on this employee and date.
  async updateComment(command: UpdateAttendanceCommentCommand): Promise<AttendanceCommentView> {
    await this.requireCommentOnDay(command.commentId, command.employeeId, command.date);
    return this.attendance.updateComment(command);
  }

  // Removes one comment. Authors may delete their own comment only within 24 hours. Throws NotFoundError when the id is unknown or the comment is not on this employee and date.
  async removeComment(command: RemoveAttendanceCommentCommand): Promise<void> {
    const existing = await this.requireCommentOnDay(command.commentId, command.employeeId, command.date);
    if (existing.author.id === command.actorId && !ownCommentDeleteOpen(existing.createdAt)) {
      throw new PermissionDeniedError(Messages.attendance.ownCommentDeleteExpired);
    }
    if (!(await this.attendance.removeComment(command.commentId))) {
      throw new NotFoundError("Attendance comment");
    }
  }

  // The URL names the employee, date, and comment. A comment on another day or employee is treated as missing.
  private async requireCommentOnDay(commentId: string, employeeId: string, date: string): Promise<AttendanceCommentView> {
    const existing = await this.attendance.findCommentById(commentId);
    if (!existing || existing.employeeId !== employeeId || existing.date !== date) {
      throw new NotFoundError("Attendance comment");
    }
    return existing;
  }

  private async requireRecordId(employeeId: string, date: string): Promise<string> {
    const id = await this.attendance.findRecordId(employeeId, date);
    if (!id) {
      throw new NotFoundError("Attendance record");
    }
    return id;
  }

  // The stored mark for the company day that contains `punchedAt`, or null when that day is unmarked.
  async markOn(employeeId: string, punchedAt: Date): Promise<AttendanceEntry | null> {
    const date = todayIn(this.config.timeZone, punchedAt);
    const record = await this.attendance.findOnDate(employeeId, date);
    return record ? entry(record) : null;
  }

  // Device sessions for one employee's day, oldest first. Empty when the day has none.
  async listSessions(employeeId: string, date: string, canReadFormer: boolean): Promise<AttendanceSessionView[]> {
    const employee = await this.employees.get(employeeId);
    if (hasLeft(employee) && !canReadFormer) {
      throw new PermissionDeniedError("The attendance of an employee who has left can be read only with attendance.read_former");
    }
    return this.attendance.listSessions(employeeId, date);
  }

  // Biometric DEVICE punch: opens a session when none is open and closes the open one otherwise.
  // The mark keeps the first session's check-in and the latest closed session's check-out and status, also while a later session is open.
  // Status is derived from those two times and the span between them with MACHINE_ATTENDANCE_RULES. Admin MANUAL marking does not use these rules.
  // A punch never replaces a MANUAL mark and follows the same date limits as manual marks. A repeat scan soon after the latest punch is ignored.
  // On a day covered by an ATTENDANCE_WITHOUT_TIMES exception, the first punch stores FULL_ONSITE with no times and no session, and later punches are ignored.
  async punch(command: DevicePunchCommand): Promise<DevicePunchResult> {
    const employee = await this.resolveDeviceEmployee(command);
    await this.employees.requireNotCeoOperational(employee.id, CEO_WORKFORCE_MESSAGES.noAttendance);
    if (hasLeft(employee)) {
      throw new ConflictError("The employee has left, so their attendance is closed. Change the employee status first to reopen it");
    }
    const date = todayIn(this.config.timeZone, command.punchedAt);
    this.requireEditableDate(date);
    const existing = await this.attendance.findOnDate(employee.id, date);
    if (existing?.source === "MANUAL") {
      throw new ConflictError("This day has a manual attendance mark, so a device punch cannot change it");
    }
    if (await this.employees.hasActiveException(employee.id, "ATTENDANCE_WITHOUT_TIMES", date)) {
      if (existing) {
        return { punch: "IGNORED", attendance: entry(existing) };
      }
      const present = await this.attendance.writeDevicePunch({
        employeeId: employee.id,
        date,
        status: "FULL_ONSITE",
        checkInAt: null,
        checkOutAt: null,
        previous: null,
        previousSessions: [],
        session: null,
      });
      return { punch: "IN", attendance: entry(present) };
    }
    const instant = (value: string | null): Date | null => (value ? new Date(value) : null);
    const previous = existing ? { checkInAt: instant(existing.checkInAt), checkOutAt: instant(existing.checkOutAt) } : null;
    const stored = existing ? await this.attendance.listSessions(employee.id, date) : [];
    const legacySession =
      stored.length === 0 && previous?.checkInAt ? { checkInAt: previous.checkInAt, checkOutAt: previous.checkOutAt } : undefined;
    const sessions = legacySession
      ? [legacySession]
      : stored.map((session) => ({ checkInAt: new Date(session.checkInAt), checkOutAt: instant(session.checkOutAt) }));

    const latest = sessions.at(-1);
    if (existing && latest) {
      const lastPunch = latest.checkOutAt ?? latest.checkInAt;
      // A punch before the latest stored punch is also ignored, so sessions stay in order and retries change nothing.
      if (command.punchedAt.getTime() - lastPunch.getTime() < MACHINE_ATTENDANCE_RULES.repeatScanMinutes * 60_000) {
        return { punch: "IGNORED", attendance: entry(existing) };
      }
    }

    const closing = latest !== undefined && latest.checkOutAt === null;
    const checkInAt = sessions[0]?.checkInAt ?? command.punchedAt;
    const checkOutAt = closing ? command.punchedAt : (latest?.checkOutAt ?? null);
    const status =
      existing && latest && !closing
        ? existing.status
        : deriveDeviceStatus(checkInAt, checkOutAt, this.config.timeZone, this.machineRules.deviceRules());
    const record = await this.attendance.writeDevicePunch({
      employeeId: employee.id,
      date,
      status,
      checkInAt,
      checkOutAt,
      previous,
      previousSessions: stored,
      legacySession,
      session: closing ? { kind: "CLOSE", checkOutAt: command.punchedAt } : { kind: "OPEN", checkInAt: command.punchedAt },
    });
    return { punch: closing ? "OUT" : "IN", attendance: entry(record) };
  }

  // The employee's marked days from `from` to `to`, both included. Defaults to the 31 days ending today.
  // A leaver's days are readable only when canReadFormer is true.
  async forEmployee(employeeId: string, canReadFormer: boolean, from?: string, to?: string): Promise<EmployeeAttendance> {
    const employee = await this.employees.get(employeeId);
    if (hasLeft(employee) && !canReadFormer) {
      throw new PermissionDeniedError("The attendance of an employee who has left can be read only with attendance.read_former");
    }
    const end = to ?? this.calendar.today();
    const start = from ?? addDays(end, -ATTENDANCE_RULES.defaultRangeDays);
    this.checkRange(start, end);
    const records = await this.attendance.listForEmployee(employeeId, start, end);
    return { employeeId, from: start, to: end, items: records.map(entry), summary: summarize(records) };
  }

  // One page of employees with their mark for the date, or null where nothing is marked. Defaults to today.
  // Filters: departmentIds / departmentId, employeeIds, statuses (AND). When statuses is set, only employees with a matching mark are returned.
  // Status filter + pagination run in SQL so totals stay correct on large rosters.
  async onDate(query: DailyAttendanceQuery): Promise<DailyAttendancePage> {
    const date = query.date ?? this.calendar.today();
    const result = await this.attendance.listDailyBoard({
      date,
      page: query.page,
      pageSize: query.pageSize,
      departmentId: query.departmentId,
      departmentIds: query.departmentIds,
      employeeIds: query.employeeIds,
      statuses: query.statuses,
      search: query.search,
    });
    return {
      date,
      items: result.items.map((item) => ({
        employee: item.employee,
        attendance: item.record ? entry(item.record) : null,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total: result.total,
    };
  }

  // Paginated marked attendance rows. Leavers are excluded.
  async listLog(query: AttendanceLogQuery): Promise<AttendanceLogPage> {
    this.checkRange(query.from, query.to);
    const result = await this.attendance.listLog({
      ...query,
      excludeEmploymentStatuses: LEFT_STATUSES,
    });
    const items = result.items.map((item) => ({
      employee: item.employee,
      attendance: entry(item.record),
    }));
    return {
      from: query.from,
      to: query.to,
      items,
      page: query.page,
      pageSize: query.pageSize,
      total: result.total,
    };
  }

  // Expected working days in range with no attendance row, for employed (non-leaver) staff.
  // Defaults: current month start..today; while still on/before the grace day of a new month, includes the previous month (e.g. Dec visible through 2 Jan).
  // Dates past the edit deadline are omitted (locked). Weekends, company holidays, and days covered by an ATTENDANCE_WITHOUT_TIMES exception are excluded.
  // Anti-join + pagination run in SQL so unmarked employee-date rows are counted and paged.
  async listUnmarked(query: UnmarkedAttendanceQuery): Promise<UnmarkedAttendancePage> {
    const today = this.calendar.today();
    const defaults = defaultUnmarkedRange(today, this.editGraceDay());
    const end = query.to ?? defaults.to;
    const start = query.from ?? defaults.from;
    this.checkRange(start, end);
    const holidaySet = await this.holidays.holidaySetInRange(start, end);
    const expectedDays = eachExpectedWorkingDay(start, end, holidaySet).filter(
      (day) => !isPastUnmarkedEditDeadline(day, today, this.editGraceDay()),
    );
    const result = await this.attendance.listUnmarkedEmployees({
      from: start,
      to: end,
      expectedDays,
      page: query.page,
      pageSize: query.pageSize,
      departmentIds: query.departmentIds,
      employeeIds: query.employeeIds,
      search: query.search,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
    });
    return {
      from: start,
      to: end,
      items: result.items,
      page: query.page,
      pageSize: query.pageSize,
      total: result.total,
    };
  }

  // Status marks keyed by employee then date. Used by payroll so one month run is not N range queries.
  async marksByEmployee(employeeIds: string[], from: string, to: string): Promise<Map<string, Map<string, AttendanceStatus>>> {
    this.checkRange(from, to);
    const byEmployee = new Map<string, Map<string, AttendanceStatus>>();
    if (employeeIds.length === 0) {
      return byEmployee;
    }
    for (const row of await this.attendance.listLeanStatusMarks(employeeIds, from, to)) {
      const marks = byEmployee.get(row.employeeId) ?? new Map<string, AttendanceStatus>();
      marks.set(row.date, row.status);
      byEmployee.set(row.employeeId, marks);
    }
    return byEmployee;
  }

  // Refuses a future date, and refuses manual mark/unmark after the unmarked grace window for that calendar day.
  private requireEditableDate(date: string): void {
    const today = this.calendar.today();
    if (date > today) {
      throw new InvalidInputError([{ field: "date", message: "date must not be in the future" }]);
    }
    const graceDay = this.editGraceDay();
    if (isPastUnmarkedEditDeadline(date, today, graceDay)) {
      throw new ConflictError(
        `Attendance for ${date} is locked after ${unmarkedEditDeadline(date, graceDay)}. Unmarked catch-up is only allowed through the ${graceDay} of the following month`,
      );
    }
  }

  // Active employees may be marked on any editable date. A leaver needs canEditFormer and a date inside their employment.
  private async requireAttendanceRecordable(employeeId: string, date: string, canEditFormer: boolean): Promise<void> {
    await this.employees.requireNotCeoOperational(employeeId, CEO_WORKFORCE_MESSAGES.noAttendance);
    const employee = await this.employees.get(employeeId);
    if (!hasLeft(employee)) {
      return;
    }
    if (!canEditFormer) {
      throw new PermissionDeniedError("The attendance of an employee who has left can be changed only with attendance.read_former");
    }
    const history = (await this.employees.statusHistoryFor([employeeId])).get(employeeId) ?? [];
    if (!isEmployedOn(employmentIntervals(employee.joiningDate, history), date)) {
      throw new ConflictError(`The employee was not employed on ${date}, so that day's attendance cannot be changed`);
    }
  }

  // Resolves the employee from employee code and/or email. At least one is required; both must name the same person when both are sent.
  private async resolveDeviceEmployee(command: DevicePunchCommand): Promise<EmployeeView> {
    const code = command.employeeCode?.trim();
    const email = command.email?.trim();
    if (!code && !email) {
      throw new InvalidInputError([
        { field: "employeeCode", message: "Provide employeeCode or email" },
        { field: "email", message: "Provide employeeCode or email" },
      ]);
    }
    if (code && email) {
      const byCode = await this.employees.getByEmployeeCode(code);
      const byEmail = await this.employees.getByEmail(email);
      if (byCode.id !== byEmail.id) {
        throw new InvalidInputError([{ field: "email", message: "employeeCode and email do not refer to the same employee" }]);
      }
      return byCode;
    }
    return code ? this.employees.getByEmployeeCode(code) : this.employees.getByEmail(email!);
  }

  // `from` must not follow `to`, and the range stays within a year.
  private checkRange(from: string, to: string): void {
    const days = daysBetween(from, to);
    if (days < 0) {
      throw new InvalidInputError([{ field: "from", message: "from must not be after to" }]);
    }
    if (days + 1 > ATTENDANCE_RULES.maxRangeDays) {
      throw new InvalidInputError([{ field: "from", message: `from and to must span at most ${ATTENDANCE_RULES.maxRangeDays} days` }]);
    }
  }
}

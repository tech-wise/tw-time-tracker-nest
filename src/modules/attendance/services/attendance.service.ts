// Purpose: Run the attendance use cases: mark, remove, read one employee's days, read one day for everyone, and apply a device punch. Employees who have left are left out of the day view, closed to changes, and readable only with attendance.read_former.
// Boundary: Looks employees up through EmployeesService, never their tables. Decides the default dates and the range limit. Device cutoffs come from attendanceConfig. Does not know HTTP or SQL.
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { addDays, daysBetween, eachExpectedWorkingDay, instantInZone, minutesInZone, todayIn } from "../../../common/calendar";
import { attendanceConfig } from "../../../config/attendance.config";
import { EmployeesService } from "../../employees/services/employees.service";
import { HolidaysService } from "../../holidays/services/holidays.service";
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
  AttendanceStatus,
  AttendanceStatusOption,
  AttendanceSummary,
  DailyAttendancePage,
  DailyAttendanceQuery,
  DevicePunchCommand,
  DevicePunchResult,
  EmployeeAttendance,
  MarkAttendanceCommand,
  UnmarkedAttendancePage,
  UnmarkedAttendanceQuery,
  UpdateAttendanceCommentCommand,
} from "../types";
import { ATTENDANCE_RULES } from "../../../config/attendance.rules";
import { labelFor, statusOptions } from "./attendance-labels";
import { deriveDeviceStatus } from "./device-status";
import { defaultUnmarkedRange, isPastUnmarkedEditDeadline, unmarkedEditDeadline } from "./unmarked-lock";

const OFFICE_START = "09:00";
const OFFICE_END = "18:00";

// True when the employee has resigned or been terminated.
function hasLeft(employee: EmployeeView): boolean {
  return (LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus);
}

// Non-leave marks default to office hours. Leave (and ATTENDANCE_WITHOUT_TIMES exceptions) store no times unless both were sent.
function manualTimes(
  command: MarkAttendanceCommand,
  timeZone: string,
  options: { allowEmptyTimes?: boolean } = {},
): { checkInAt: Date | null; checkOutAt: Date | null } {
  const start = command.checkInTime?.trim() ?? "";
  const end = command.checkOutTime?.trim() ?? "";
  if (!start && !end) {
    if (command.status === "LEAVE" || options.allowEmptyTimes) return { checkInAt: null, checkOutAt: null };
    return { checkInAt: instantInZone(command.date, OFFICE_START, timeZone), checkOutAt: instantInZone(command.date, OFFICE_END, timeZone) };
  }
  if (!start || !end) {
    throw new InvalidInputError([{ field: start ? "checkOutTime" : "checkInTime", message: "Enter both check-in and check-out times, or leave both empty." }]);
  }
  if (end <= start) {
    throw new InvalidInputError([{ field: "checkOutTime", message: "Check-out must be later than check-in." }]);
  }
  return { checkInAt: instantInZone(command.date, start, timeZone), checkOutAt: instantInZone(command.date, end, timeZone) };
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
  ) {}

  // Every status with its label, for a picker.
  statuses(): AttendanceStatusOption[] {
    return statusOptions();
  }

  // Admin MANUAL mark: stores the status as sent. Late / early / min-duration cutoffs are not applied (those are DEVICE-only).
  // Omitted times become 09:00–18:00, except leave or an active ATTENDANCE_WITHOUT_TIMES exception (null times). Marking the same day again replaces the earlier mark.
  // Dates past the unmarked grace window (through the 2nd of the following month) cannot be marked or changed.
  async mark(command: MarkAttendanceCommand): Promise<AttendanceEntry> {
    await this.requireAttendanceRecordable(command.employeeId, command.date, command.status);
    this.requireEditableDate(command.date);
    const allowEmptyTimes =
      command.status === "LEAVE" ||
      (await this.employees.hasActiveException(command.employeeId, "ATTENDANCE_WITHOUT_TIMES", command.date));
    const times = manualTimes(command, this.config.timeZone, { allowEmptyTimes });
    return entry(await this.attendance.upsert({ ...command, checkInAt: times.checkInAt, checkOutAt: times.checkOutAt }));
  }

  // Removes the mark so the day reads as unmarked. Throws NotFoundError when the day had none. Comments cascade with the row.
  async unmark(employeeId: string, date: string): Promise<void> {
    await this.requireAttendanceRecordable(employeeId, date, null);
    this.requireEditableDate(date);
    if (!(await this.attendance.remove(employeeId, date))) {
      throw new NotFoundError("Attendance record");
    }
  }

  // Admin/CEO comments on an existing attendance day. The mark must already exist.
  async addComment(command: AddAttendanceCommentCommand): Promise<AttendanceCommentView> {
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

  // Updates the comment body. Throws NotFoundError when the comment id is unknown.
  async updateComment(command: UpdateAttendanceCommentCommand): Promise<AttendanceCommentView> {
    const existing = await this.attendance.findCommentById(command.commentId);
    if (!existing) {
      throw new NotFoundError("Attendance comment");
    }
    return this.attendance.updateComment(command);
  }

  // Removes one comment. Throws NotFoundError when the id is unknown.
  async removeComment(commentId: string): Promise<void> {
    if (!(await this.attendance.removeComment(commentId))) {
      throw new NotFoundError("Attendance comment");
    }
  }

  private async requireRecordId(employeeId: string, date: string): Promise<string> {
    const id = await this.attendance.findRecordId(employeeId, date);
    if (!id) {
      throw new NotFoundError("Attendance record");
    }
    return id;
  }

  // Biometric DEVICE punch: first of the company day is check-in; second is check-out.
  // Status is derived from ATTENDANCE_RULES (late / early / min duration). Admin MANUAL marking does not use these rules.
  async punch(command: DevicePunchCommand): Promise<DevicePunchResult> {
    const employee = await this.resolveDeviceEmployee(command);
    if (hasLeft(employee)) {
      throw new ConflictError("The employee has left, so their attendance is closed. Change the employee status first to reopen it");
    }
    const date = todayIn(this.config.timeZone, command.punchedAt);
    if (await this.employees.hasActiveException(employee.id, "SKIP_PAYROLL", date)) {
      throw new ConflictError("This employee is excluded from payroll and attendance, so punches are not recorded");
    }
    if (await this.employees.hasActiveException(employee.id, "NO_ATTENDANCE", date)) {
      throw new ConflictError("Attendance is leave-only for this employee; device punches are not recorded");
    }
    const existing = await this.attendance.findOnDate(employee.id, date);
    const punchMinutes = minutesInZone(command.punchedAt, this.config.timeZone);
    const rules = {
      lateAfterMinutes: this.config.lateAfterMinutes,
      earlyLeaveBeforeMinutes: this.config.earlyLeaveBeforeMinutes,
      minDurationMinutes: this.config.minDurationMinutes,
    };

    if (!existing?.checkInAt) {
      const status = deriveDeviceStatus(punchMinutes, null, rules);
      const record = await this.attendance.writeDevicePunch({
        employeeId: employee.id,
        date,
        status,
        checkInAt: command.punchedAt,
        checkOutAt: null,
      });
      return { punch: "IN", attendance: entry(record) };
    }

    if (existing.checkOutAt) {
      throw new ConflictError("This employee already has check-in and check-out for today");
    }

    const checkInAt = new Date(existing.checkInAt);
    const checkInMinutes = minutesInZone(checkInAt, this.config.timeZone);
    const status = deriveDeviceStatus(checkInMinutes, punchMinutes, rules);
    const record = await this.attendance.writeDevicePunch({
      employeeId: employee.id,
      date,
      status,
      checkInAt,
      checkOutAt: command.punchedAt,
    });
    return { punch: "OUT", attendance: entry(record) };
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
  async onDate(query: DailyAttendanceQuery): Promise<DailyAttendancePage> {
    const date = query.date ?? this.calendar.today();
    // SKIP_PAYROLL staff are omitted from attendance boards entirely. NO_ATTENDANCE staff stay visible for leave-only marking.
    const skipped = await this.employees.employeeIdsWithExceptionOverlapping("SKIP_PAYROLL", date, date);
    const page = await this.employees.list({
      page: query.page,
      pageSize: query.pageSize,
      departmentId: query.departmentId,
      departmentIds: query.departmentIds,
      employeeIds: query.employeeIds,
      search: query.search,
      excludeEmploymentStatuses: LEFT_STATUSES,
    });
    const visible = page.items.filter((employee) => !skipped.has(employee.id));
    const records = await this.attendance.listOnDate(
      visible.map((employee) => employee.id),
      date,
    );
    const byEmployee = new Map(records.map((record) => [record.employeeId, entry(record)]));
    const statusFilter = query.statuses && query.statuses.length > 0 ? new Set(query.statuses) : null;
    const items = visible
      .map((employee) => ({
        employee: {
          id: employee.id,
          employeeId: employee.employeeId,
          firstName: employee.firstName,
          lastName: employee.lastName,
          designation: employee.designation,
          department: employee.department,
        },
        attendance: byEmployee.get(employee.id) ?? null,
      }))
      .filter((row) => {
        if (!statusFilter) {
          return true;
        }
        return row.attendance !== null && statusFilter.has(row.attendance.status);
      });
    return {
      date,
      items,
      page: page.page,
      pageSize: page.pageSize,
      total: statusFilter ? items.length : Math.max(0, page.total - skipped.size),
    };
  }

  // Paginated marked attendance rows. Leavers and SKIP_PAYROLL staff are excluded. NO_ATTENDANCE staff appear for LEAVE marks only.
  async listLog(query: AttendanceLogQuery): Promise<AttendanceLogPage> {
    this.checkRange(query.from, query.to);
    const excluded = await this.employees.employeeIdsWithExceptionOverlapping("SKIP_PAYROLL", query.from, query.to);
    const leaveOnly = await this.employees.employeeIdsWithExceptionOverlapping("NO_ATTENDANCE", query.from, query.to);
    const result = await this.attendance.listLog({
      ...query,
      excludeEmploymentStatuses: LEFT_STATUSES,
      excludeEmployeeIds: [...excluded],
    });
    const items = result.items
      .filter((item) => !(leaveOnly.has(item.employee.id) && item.record.status !== "LEAVE"))
      .map((item) => ({
        employee: item.employee,
        attendance: entry(item.record),
      }));
    return {
      from: query.from,
      to: query.to,
      items,
      page: query.page,
      pageSize: query.pageSize,
      total: leaveOnly.size === 0 ? result.total : items.length,
    };
  }

  // Expected working days in range with no attendance row, for employed (non-leaver) staff.
  // Defaults: current month start..today; while still on/before the grace day of a new month, includes the previous month (e.g. Dec visible through 2 Jan).
  // Dates past the edit deadline are omitted (locked). Weekends and company holidays are excluded.
  async listUnmarked(query: UnmarkedAttendanceQuery): Promise<UnmarkedAttendancePage> {
    const today = this.calendar.today();
    const defaults = defaultUnmarkedRange(today);
    const end = query.to ?? defaults.to;
    const start = query.from ?? defaults.from;
    this.checkRange(start, end);
    const holidaySet = await this.holidays.holidaySetInRange(start, end);
    const weekdays = eachExpectedWorkingDay(start, end, holidaySet).filter(
      (day) => !isPastUnmarkedEditDeadline(day, today),
    );
    const skipPayroll = await this.employees.employeeIdsWithExceptionOverlapping("SKIP_PAYROLL", start, end);
    const noAttendance = await this.employees.employeeIdsWithExceptionOverlapping("NO_ATTENDANCE", start, end);
    const page = await this.employees.list({
      page: query.page,
      pageSize: query.pageSize,
      departmentIds: query.departmentIds,
      employeeIds: query.employeeIds,
      excludeEmploymentStatuses: LEFT_STATUSES,
    });
    const items = [];
    for (const employee of page.items) {
      // Excluded from payroll or leave-only staff are not chased for unmarked presence days.
      if (skipPayroll.has(employee.id) || noAttendance.has(employee.id)) {
        continue;
      }
      const marked = new Set((await this.attendance.listForEmployee(employee.id, start, end)).map((row) => row.date));
      const unmarkedDates = weekdays.filter((day) => day >= employee.joiningDate && !marked.has(day));
      if (unmarkedDates.length === 0) {
        continue;
      }
      items.push({
        employee: {
          id: employee.id,
          employeeId: employee.employeeId,
          firstName: employee.firstName,
          lastName: employee.lastName,
          designation: employee.designation,
          department: employee.department,
        },
        unmarkedDates,
      });
    }
    return { from: start, to: end, items, page: page.page, pageSize: page.pageSize, total: items.length };
  }

  // Refuses manual mark/unmark after the unmarked grace window for that calendar day.
  private requireEditableDate(date: string): void {
    const today = this.calendar.today();
    if (isPastUnmarkedEditDeadline(date, today)) {
      throw new ConflictError(
        `Attendance for ${date} is locked after ${unmarkedEditDeadline(date)}. Unmarked catch-up is only allowed through the ${ATTENDANCE_RULES.unmarkedEditGraceDay} of the following month`,
      );
    }
  }

  // Refuses a change to the attendance of an employee who has resigned or been terminated.
  private async requireActive(employeeId: string): Promise<void> {
    if (hasLeft(await this.employees.get(employeeId))) {
      throw new ConflictError("The employee has left, so their attendance is closed. Change the employee status first to reopen it");
    }
  }

  // SKIP_PAYROLL: no attendance at all. NO_ATTENDANCE: only LEAVE may be marked (status null = unmark, still allowed).
  private async requireAttendanceRecordable(
    employeeId: string,
    date: string,
    status: AttendanceStatus | null,
  ): Promise<void> {
    await this.requireActive(employeeId);
    if (await this.employees.hasActiveException(employeeId, "SKIP_PAYROLL", date)) {
      throw new ConflictError("This employee is excluded from payroll and attendance, so attendance is not recorded");
    }
    if (await this.employees.hasActiveException(employeeId, "NO_ATTENDANCE", date)) {
      if (status !== null && status !== "LEAVE") {
        throw new ConflictError("Only leave may be recorded for this employee (no attendance required)");
      }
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

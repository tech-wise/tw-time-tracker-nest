// Purpose: Run the attendance use cases: mark, remove, read one employee's days, and read one day for everyone. Employees who have left are left out of the day view, closed to changes, and readable only with attendance.read_former.
// Boundary: Looks employees up through EmployeesService, never their tables. Decides the default dates and the range limit. Does not know HTTP or SQL.
import { Injectable } from "@nestjs/common";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { addDays, daysBetween } from "../../../common/calendar";
import { EmployeesService } from "../../employees/services/employees.service";
import { EmployeeView, LEFT_STATUSES } from "../../employees/types";
import { CompanyCalendar } from "../../../common/company-calendar";
import { AttendanceRepository } from "../repositories/attendance.repository";
import {
  ATTENDANCE_STATUSES,
  AttendanceEntry,
  AttendanceRecordView,
  AttendanceStatusOption,
  AttendanceSummary,
  DailyAttendancePage,
  DailyAttendanceQuery,
  EmployeeAttendance,
  MarkAttendanceCommand,
} from "../types";
import { labelFor, statusOptions } from "./attendance-labels";

const DEFAULT_RANGE_DAYS = 30;
const MAX_RANGE_DAYS = 366;

// True when the employee has resigned or been terminated.
function hasLeft(employee: EmployeeView): boolean {
  return (LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus);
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
  ) {}

  // Every status with its label, for a picker.
  statuses(): AttendanceStatusOption[] {
    return statusOptions();
  }

  // Sets the day's status for the employee. Marking the same day again replaces the earlier mark. Attendance of a leaver is closed.
  async mark(command: MarkAttendanceCommand): Promise<AttendanceEntry> {
    await this.requireActive(command.employeeId);
    return entry(await this.attendance.upsert(command));
  }

  // Removes the mark so the day reads as unmarked. Throws NotFoundError when the day had none.
  async unmark(employeeId: string, date: string): Promise<void> {
    await this.requireActive(employeeId);
    if (!(await this.attendance.remove(employeeId, date))) {
      throw new NotFoundError("Attendance record");
    }
  }

  // The employee's marked days from `from` to `to`, both included. Defaults to the 31 days ending today.
  // A leaver's days are readable only when canReadFormer is true.
  async forEmployee(employeeId: string, canReadFormer: boolean, from?: string, to?: string): Promise<EmployeeAttendance> {
    const employee = await this.employees.get(employeeId);
    if (hasLeft(employee) && !canReadFormer) {
      throw new PermissionDeniedError("The attendance of an employee who has left can be read only with attendance.read_former");
    }
    const end = to ?? this.calendar.today();
    const start = from ?? addDays(end, -DEFAULT_RANGE_DAYS);
    this.checkRange(start, end);
    const records = await this.attendance.listForEmployee(employeeId, start, end);
    return { employeeId, from: start, to: end, items: records.map(entry), summary: summarize(records) };
  }

  // One page of employees with their mark for the date, or null where nothing is marked. Defaults to today.
  async onDate(query: DailyAttendanceQuery): Promise<DailyAttendancePage> {
    const date = query.date ?? this.calendar.today();
    const page = await this.employees.list({ page: query.page, pageSize: query.pageSize, departmentId: query.departmentId, search: query.search, excludeEmploymentStatuses: LEFT_STATUSES });
    const records = await this.attendance.listOnDate(page.items.map((employee) => employee.id), date);
    const byEmployee = new Map(records.map((record) => [record.employeeId, entry(record)]));
    const items = page.items.map((employee) => ({
      employee: { id: employee.id, employeeId: employee.employeeId, firstName: employee.firstName, lastName: employee.lastName, designation: employee.designation, department: employee.department },
      attendance: byEmployee.get(employee.id) ?? null,
    }));
    return { date, items, page: page.page, pageSize: page.pageSize, total: page.total };
  }

  // Refuses a change to the attendance of an employee who has resigned or been terminated.
  private async requireActive(employeeId: string): Promise<void> {
    if (hasLeft(await this.employees.get(employeeId))) {
      throw new ConflictError("The employee has left, so their attendance is closed. Change the employee status first to reopen it");
    }
  }

  // `from` must not follow `to`, and the range stays within a year.
  private checkRange(from: string, to: string): void {
    const days = daysBetween(from, to);
    if (days < 0) {
      throw new InvalidInputError([{ field: "from", message: "from must not be after to" }]);
    }
    if (days + 1 > MAX_RANGE_DAYS) {
      throw new InvalidInputError([{ field: "from", message: `from and to must span at most ${MAX_RANGE_DAYS} days` }]);
    }
  }
}

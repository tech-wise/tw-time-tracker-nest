// Purpose: Run the employee use cases: list, read, create, change, delete, and the status history.
// Boundary: Creates no user account. Decides when a delete or a status change is refused. Does not close a leaver's user account. Does not know HTTP or SQL.
import { Injectable } from "@nestjs/common";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { EmployeesRepository } from "../repositories/employees.repository";
import { ChangeStatusCommand, CreateEmployeeCommand, EmployeePage, EmployeeQuery, EmployeeStatusChange, EmployeeView, UpdateEmployeeCommand } from "../types";

@Injectable()
export class EmployeesService {
  constructor(
    private readonly employees: EmployeesRepository,
    private readonly calendar: CompanyCalendar,
  ) {}

  // One page of employees with the filters applied.
  list(query: EmployeeQuery): Promise<EmployeePage> {
    return this.employees.list(query);
  }

  // Throws NotFoundError for an unknown id.
  async get(id: string): Promise<EmployeeView> {
    const employee = await this.employees.findById(id);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    return employee;
  }

  // Looks up by business employee id (code). Throws NotFoundError when unknown.
  async getByEmployeeCode(employeeId: string): Promise<EmployeeView> {
    const employee = await this.employees.findByEmployeeCode(employeeId);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    return employee;
  }

  // Looks up by email. Throws NotFoundError when unknown.
  async getByEmail(email: string): Promise<EmployeeView> {
    const employee = await this.employees.findByEmail(email);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    return employee;
  }

  // The employee starts with no user account and one history row. The department must exist.
  async create(command: CreateEmployeeCommand, actorId: string | null): Promise<EmployeeView> {
    await this.requireDepartment(command.departmentId);
    return this.employees.create(command, actorId);
  }

  // An empty change returns the employee as it is.
  async update(id: string, command: UpdateEmployeeCommand): Promise<EmployeeView> {
    const current = await this.get(id);
    if (Object.values(command).every((value) => value === undefined)) {
      return current;
    }
    if (command.departmentId !== undefined) {
      await this.requireDepartment(command.departmentId);
    }
    if (command.joiningDate !== undefined) {
      await this.requireJoiningDateBeforeLaterChanges(id, command.joiningDate);
    }
    return this.employees.update(id, command);
  }

  // The status history of one employee, oldest first. Throws NotFoundError for an unknown id.
  async statusHistory(id: string): Promise<EmployeeStatusChange[]> {
    await this.get(id);
    return this.employees.listStatusHistory(id);
  }

  // Moves the employee to a new status as of a date (default today). The date cannot be in the future,
  // before the joining date, or before the previous change. The same status twice is refused.
  async changeStatus(id: string, command: ChangeStatusCommand, actorId: string | null): Promise<EmployeeStatusChange> {
    const employee = await this.get(id);
    if (command.status === employee.employmentStatus) {
      throw new ConflictError(`The employee already has the status ${command.status}`);
    }
    const effectiveDate = command.effectiveDate ?? this.calendar.today();
    if (effectiveDate > this.calendar.today()) {
      throw new InvalidInputError([{ field: "effectiveDate", message: "effectiveDate must not be in the future" }]);
    }
    if (effectiveDate < employee.joiningDate) {
      throw new InvalidInputError([{ field: "effectiveDate", message: `effectiveDate must not be before the joining date ${employee.joiningDate}` }]);
    }
    const history = await this.employees.listStatusHistory(id);
    const latest = history[history.length - 1];
    if (latest && effectiveDate < latest.effectiveDate) {
      throw new InvalidInputError([{ field: "effectiveDate", message: `effectiveDate must not be before the previous change on ${latest.effectiveDate}` }]);
    }
    return this.employees.recordStatusChange({
      employeeId: id,
      fromStatus: employee.employmentStatus,
      status: command.status,
      effectiveDate,
      reason: command.reason ?? null,
      changedById: actorId,
    });
  }

  // An employee with a user account stays. Deactivate the account instead.
  async remove(id: string): Promise<void> {
    const employee = await this.get(id);
    if (employee.userId) {
      throw new ConflictError("Employee has a user account and cannot be deleted");
    }
    await this.employees.remove(id);
  }

  // The joining date is the opening row's date, so it cannot move past the second row.
  private async requireJoiningDateBeforeLaterChanges(id: string, joiningDate: string): Promise<void> {
    const history = await this.employees.listStatusHistory(id);
    const second = history[1];
    if (second && joiningDate > second.effectiveDate) {
      throw new InvalidInputError([{ field: "joiningDate", message: `joiningDate must not be after the first status change on ${second.effectiveDate}` }]);
    }
  }

  // Raises a validation error on departmentId when the department is unknown.
  private async requireDepartment(departmentId: string): Promise<void> {
    if (!(await this.employees.departmentExists(departmentId))) {
      throw new InvalidInputError([{ field: "departmentId", message: "departmentId does not match a department" }]);
    }
  }
}

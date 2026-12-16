// Purpose: Run the employee use cases: list, read, create (with login), change, delete, status history, and optional avatars.
// Boundary: Creating an employee also creates a linked user (same email), emails a temporary password, and sets mustChangePassword.
// Avatars live on disk keyed by employee id — the employees table is not changed. Does not know HTTP or SQL.
import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { EMPLOYEES_RULES } from "../../../config/employees.rules";
import { accountWelcomeEmail, PublicLinks } from "../../../mail/transactional-email";
import { Mailer, PasswordHasher } from "../../auth/adapters/ports";
import { DiskAvatarStorage } from "../adapters/avatar-storage";
import { EmployeesRepository } from "../repositories/employees.repository";
import {
  AvatarFile,
  ChangeStatusCommand,
  CreateEmployeeCommand,
  EmployeePage,
  EmployeeQuery,
  EmployeeStatusChange,
  EmployeeView,
  UpdateEmployeeCommand,
} from "../types";

@Injectable()
export class EmployeesService {
  constructor(
    private readonly employees: EmployeesRepository,
    private readonly calendar: CompanyCalendar,
    private readonly passwords: PasswordHasher,
    private readonly mail: Mailer,
    private readonly links: PublicLinks,
    private readonly avatars: DiskAvatarStorage,
  ) {}

  // One page of employees with the filters applied.
  async list(query: EmployeeQuery): Promise<EmployeePage> {
    const page = await this.employees.list(query);
    return { ...page, items: page.items.map((item) => this.withAvatar(item)) };
  }

  // Throws NotFoundError for an unknown id.
  async get(id: string): Promise<EmployeeView> {
    const employee = await this.employees.findById(id);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    return this.withAvatar(employee);
  }

  // Looks up by business employee id (code). Throws NotFoundError when unknown.
  async getByEmployeeCode(employeeId: string): Promise<EmployeeView> {
    const employee = await this.employees.findByEmployeeCode(employeeId);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    return this.withAvatar(employee);
  }

  // Looks up by email. Throws NotFoundError when unknown.
  async getByEmail(email: string): Promise<EmployeeView> {
    const employee = await this.employees.findByEmail(email);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    return this.withAvatar(employee);
  }

  // Creates the employee and a linked login for the same email. isAdmin true → ADMINISTRATOR, otherwise EMPLOYEE (CEO is never assigned here).
  // Optional avatar is stored on disk after the row exists. Emails a temporary password; first login must change it.
  async create(command: CreateEmployeeCommand, actorId: string | null, avatar?: AvatarFile | null): Promise<EmployeeView> {
    await this.requireDepartment(command.departmentId);
    const roleId = await this.requireLoginRole(command.isAdmin);
    const { isAdmin: _isAdmin, ...profile } = command;
    const plainPassword = generateTemporaryPassword();
    const employee = await this.employees.createWithAccount(
      { ...profile, roleId, passwordHash: await this.passwords.hash(plainPassword) },
      actorId,
    );
    if (avatar) {
      await this.avatars.save(employee.id, avatar);
    }
    await this.mail.send({
      to: employee.email,
      ...accountWelcomeEmail({ firstName: employee.firstName, temporaryPassword: plainPassword, loginUrl: this.links.loginPage() }),
    });
    return this.withAvatar(employee);
  }

  // An empty change returns the employee as it is. Optional avatar replaces any previous file.
  async update(id: string, command: UpdateEmployeeCommand, avatar?: AvatarFile | null): Promise<EmployeeView> {
    const current = await this.get(id);
    const hasFields = Object.values(command).some((value) => value !== undefined);
    if (!hasFields && !avatar) {
      return current;
    }
    if (command.departmentId !== undefined) {
      await this.requireDepartment(command.departmentId);
    }
    if (command.joiningDate !== undefined) {
      await this.requireJoiningDateBeforeLaterChanges(id, command.joiningDate);
    }
    const employee = hasFields ? await this.employees.update(id, command) : current;
    if (avatar) {
      await this.avatars.save(id, avatar);
    }
    return this.withAvatar(employee);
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

  // An employee with a user account stays. Deactivate the account instead. Removes any avatar file.
  async remove(id: string): Promise<void> {
    const employee = await this.get(id);
    if (employee.userId) {
      throw new ConflictError("Employee has a user account and cannot be deleted");
    }
    await this.employees.remove(id);
    await this.avatars.remove(id);
  }

  // Bytes and content type for GET /employees/{id}/avatar. Throws NotFoundError when the employee or file is missing.
  async readAvatar(id: string): Promise<{ buffer: Buffer; mimeType: string }> {
    await this.get(id);
    const file = await this.avatars.read(id);
    if (!file) {
      throw new NotFoundError("Employee avatar");
    }
    return file;
  }

  private withAvatar(employee: EmployeeView): EmployeeView {
    return {
      ...employee,
      avatarUrl: this.avatars.exists(employee.id) ? this.avatars.publicPath(employee.id) : null,
    };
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

  // Resolves ADMINISTRATOR or EMPLOYEE. CEO cannot be chosen from employee create.
  private async requireLoginRole(isAdmin: boolean): Promise<string> {
    const slug = isAdmin ? EMPLOYEES_RULES.administratorRoleSlug : EMPLOYEES_RULES.employeeRoleSlug;
    const roleId = await this.employees.findRoleIdBySlug(slug);
    if (!roleId) {
      throw new InvalidInputError([{ field: "isAdmin", message: `The ${slug} role is missing. Run the seed.` }]);
    }
    return roleId;
  }
}

// Readable temporary password for the welcome email (16 url-safe characters).
function generateTemporaryPassword(): string {
  return randomBytes(12).toString("base64url");
}

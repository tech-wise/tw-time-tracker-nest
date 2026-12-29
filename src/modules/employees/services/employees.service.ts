// Purpose: Run the employee use cases: list, read, create (optional admin login), change, delete, status history, and optional avatars.
// Boundary: isAdmin true creates a linked ADMINISTRATOR user (same email), emails a temporary password, and sets mustChangePassword.
// isAdmin false creates an employee only (no login). Every user is an employee; not every employee is a user.
// Avatars are stored by employee id, on disk locally and in PostgreSQL on Vercel. The employees table is not changed. Does not know HTTP or SQL.
import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { eachDay } from "../../../common/calendar";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { EMPLOYEES_RULES } from "../../../config/employees.rules";
import { nextEmployeeCode } from "../employee-code";
import { CEO_WORKFORCE_MESSAGES, ROLES_RULES } from "../../../config/roles.rules";
import { accountWelcomeEmail, PublicLinks } from "../../../mail/transactional-email";
import { Mailer, PasswordHasher } from "../../auth/adapters/ports";
import { AvatarStorage } from "../adapters/avatar-storage";
import { EmployeesRepository } from "../repositories/employees.repository";
import {
  AvatarFile,
  ChangeStatusCommand,
  CreateEmployeeCommand,
  CreateEmployeeExceptionCommand,
  EMPLOYEE_EXCEPTION_TYPES,
  EmployeeExceptionType,
  EmployeeExceptionView,
  EmployeePage,
  EmployeeQuery,
  EmployeeStatusChange,
  EmployeeView,
  LEFT_STATUSES,
  UpdateEmployeeCommand,
  UpdateEmployeeExceptionCommand,
} from "../types";

function rangesOverlap(aStart: string, aEnd: string | null, bStart: string, bEnd: string | null): boolean {
  if (aEnd !== null && aEnd < bStart) return false;
  if (bEnd !== null && bEnd < aStart) return false;
  return true;
}

function isActiveOn(exception: EmployeeExceptionView, date: string): boolean {
  return exception.startsOn <= date && (exception.endsOn === null || exception.endsOn >= date);
}

@Injectable()
export class EmployeesService {
  constructor(
    private readonly employees: EmployeesRepository,
    private readonly calendar: CompanyCalendar,
    private readonly passwords: PasswordHasher,
    private readonly mail: Mailer,
    private readonly links: PublicLinks,
    private readonly avatars: AvatarStorage,
  ) {}

  // One page of employees with the filters applied.
  // CEO employee rows (linked login role slug CEO) are always excluded for every viewer, including CEO.
  async list(query: EmployeeQuery): Promise<EmployeePage> {
    const excludeRoleSlugs = [...new Set([...(query.excludeRoleSlugs ?? []), ROLES_RULES.ceoRoleSlug])];
    const page = await this.employees.list({ ...query, excludeRoleSlugs });
    const avatarUrls = await this.avatars.publicPaths(page.items.map((item) => item.id));
    return { ...page, items: page.items.map((item) => this.withAvatarUrl(item, avatarUrls.get(item.id) ?? null)) };
  }

  // True when this employee row is the CEO login (excluded from payroll and workforce lists).
  async isCeo(employeeId: string): Promise<boolean> {
    return this.employees.hasLoginRole(employeeId, ROLES_RULES.ceoRoleSlug);
  }

  // Attendance, salary ops, status, and exceptions are closed for the CEO employee row.
  async requireNotCeoOperational(employeeId: string, message: string): Promise<void> {
    if (await this.isCeo(employeeId)) {
      throw new ConflictError(message);
    }
  }

  // Non-CEO viewers get NotFound for CEO employees (do not reveal that the row exists).
  // Omit viewerRoleSlug for trusted internal callers that must resolve the CEO row.
  private async assertCeoVisible(employeeId: string, viewerRoleSlug?: string): Promise<void> {
    if (viewerRoleSlug === undefined) {
      return;
    }
    if ((await this.isCeo(employeeId)) && viewerRoleSlug !== ROLES_RULES.ceoRoleSlug) {
      throw new NotFoundError("Employee");
    }
  }

  // Throws NotFoundError for an unknown id (or a CEO row hidden from this viewer).
  async get(id: string, viewerRoleSlug?: string): Promise<EmployeeView> {
    const employee = await this.employees.findById(id);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    await this.assertCeoVisible(id, viewerRoleSlug);
    return this.withAvatar(employee);
  }

  // Suggests the next business id for a new employee: department code + YY + MM + next department number.
  async suggestEmployeeId(departmentId: string, joiningDate: string): Promise<{ employeeId: string }> {
    this.requireJoiningDateNotFuture(joiningDate);
    const departmentCode = await this.employees.findDepartmentCode(departmentId);
    if (!departmentCode) {
      throw new InvalidInputError([{ field: "departmentId", message: "departmentId does not match a department" }]);
    }
    try {
      return { employeeId: nextEmployeeCode(departmentCode, joiningDate, await this.employees.listEmployeeCodes()) };
    } catch {
      throw new InvalidInputError([{ field: "employeeId", message: "The generated employee id is longer than 20 characters" }]);
    }
  }

  // Looks up by business employee id (code). Throws NotFoundError when unknown.
  async getByEmployeeCode(employeeId: string, viewerRoleSlug?: string): Promise<EmployeeView> {
    const employee = await this.employees.findByEmployeeCode(employeeId);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    await this.assertCeoVisible(employee.id, viewerRoleSlug);
    return this.withAvatar(employee);
  }

  // Looks up by the number used on the attendance machine. Null when unknown.
  findByEmployeeNumber(employeeNumber: number): Promise<EmployeeView | null> {
    return this.employees.findByEmployeeNumber(employeeNumber);
  }

  // The employee linked to this login. Throws NotFoundError when the user has no employee row.
  async getByUserId(userId: string): Promise<EmployeeView> {
    const employee = await this.employees.findByUserId(userId);
    if (!employee) {
      throw new NotFoundError("Employee");
    }
    return this.withAvatar(employee);
  }

  // Account-settings self-service: replace the signed-in user's own avatar. Avatar is required here.
  async updateOwnAvatar(userId: string, avatar: AvatarFile): Promise<EmployeeView> {
    const employee = await this.getByUserId(userId);
    await this.avatars.save(employee.id, avatar);
    return this.withAvatar(employee);
  }

  // Account-settings self-service: remove the signed-in user's own avatar.
  async removeOwnAvatar(userId: string): Promise<EmployeeView> {
    const employee = await this.getByUserId(userId);
    await this.avatars.remove(employee.id);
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

  // Creates an employee. isAdmin true → also creates an ADMINISTRATOR login (email + temp password); false → employee only (no user).
  // CEO is never assigned here. Optional avatar is stored after the row exists. Every user is an employee; not every employee is a user.
  async create(command: CreateEmployeeCommand, actorId: string | null, avatar?: AvatarFile | null): Promise<EmployeeView> {
    await this.requireDepartment(command.departmentId);
    this.requireJoiningDateNotFuture(command.joiningDate);
    const { isAdmin, ...profile } = command;

    if (!isAdmin) {
      const employee = await this.employees.create(profile, actorId);
      if (avatar) {
        await this.avatars.save(employee.id, avatar);
      }
      return await this.withAvatar(employee);
    }

    const roleId = await this.requireAdministratorRole();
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
    return await this.withAvatar(employee);
  }

  // An empty change returns the employee as it is. Optional avatar replaces any previous file.
  // CEO employee profiles are editable only by a caller whose login role is CEO.
  async update(
    id: string,
    command: UpdateEmployeeCommand,
    avatar?: AvatarFile | null,
    actorRoleSlug?: string,
  ): Promise<EmployeeView> {
    const current = await this.get(id, actorRoleSlug);
    if (await this.isCeo(id) && actorRoleSlug !== ROLES_RULES.ceoRoleSlug) {
      throw new PermissionDeniedError(CEO_WORKFORCE_MESSAGES.profileViewOnly);
    }
    const hasFields = Object.values(command).some((value) => value !== undefined);
    if (!hasFields && !avatar) {
      return current;
    }
    if (command.departmentId !== undefined) {
      await this.requireDepartment(command.departmentId);
    }
    if (command.joiningDate !== undefined) {
      this.requireJoiningDateNotFuture(command.joiningDate);
      await this.requireJoiningDateBeforeLaterChanges(id, command.joiningDate);
    }
    const employee = hasFields ? await this.employees.update(id, command) : current;
    if (avatar) {
      await this.avatars.save(id, avatar);
    }
    return this.withAvatar(employee);
  }

  // The status history of one employee, oldest first. Throws NotFoundError for an unknown id.
  async statusHistory(id: string, viewerRoleSlug?: string): Promise<EmployeeStatusChange[]> {
    await this.get(id, viewerRoleSlug);
    return this.employees.listStatusHistory(id);
  }

  // Bulk status history for payroll and similar batch use cases. Missing ids simply omit a key.
  async statusHistoryFor(employeeIds: string[]): Promise<Map<string, EmployeeStatusChange[]>> {
    const grouped = new Map<string, EmployeeStatusChange[]>();
    if (employeeIds.length === 0) {
      return grouped;
    }
    for (const row of await this.employees.listStatusHistoryForEmployees(employeeIds)) {
      const list = grouped.get(row.employeeId) ?? [];
      list.push(row);
      grouped.set(row.employeeId, list);
    }
    return grouped;
  }

  // Moves the employee to a new status as of a date (default today). The date cannot be in the future,
  // before the joining date, or before the previous change. The same status twice is refused.
  async changeStatus(
    id: string,
    command: ChangeStatusCommand,
    actorId: string | null,
    viewerRoleSlug?: string,
  ): Promise<EmployeeStatusChange> {
    const employee = await this.get(id, viewerRoleSlug);
    await this.requireNotCeoOperational(id, CEO_WORKFORCE_MESSAGES.noStatus);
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
    const change = await this.employees.recordStatusChange({
      employeeId: id,
      fromStatus: employee.employmentStatus,
      status: command.status,
      effectiveDate,
      reason: command.reason ?? null,
      changedById: actorId,
    });
    const wasLeft = (LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus);
    const nowLeft = (LEFT_STATUSES as readonly string[]).includes(command.status);
    if (nowLeft && !wasLeft) {
      await this.employees.setLinkedAccountActive(id, false, new Date());
    } else if (wasLeft && !nowLeft) {
      await this.employees.setLinkedAccountActive(id, true, new Date());
    }
    return change;
  }

  // An employee with a user account stays. Deactivate the account instead. Removes any avatar file.
  async remove(id: string, viewerRoleSlug?: string): Promise<void> {
    const employee = await this.get(id, viewerRoleSlug);
    if (employee.userId) {
      throw new ConflictError("Employee has a user account and cannot be deleted");
    }
    await this.employees.remove(id);
    await this.avatars.remove(id);
  }

  // Bytes and content type for GET /employees/{id}/avatar. Throws NotFoundError when the employee or file is missing.
  async readAvatar(id: string, viewerRoleSlug?: string): Promise<{ buffer: Buffer; mimeType: string }> {
    await this.get(id, viewerRoleSlug);
    const file = await this.avatars.read(id);
    if (!file) {
      throw new NotFoundError("Employee avatar");
    }
    return file;
  }

  // Newest start first. Rows of a type that is no longer supported are left out.
  async listExceptions(employeeId: string, viewerRoleSlug?: string): Promise<EmployeeExceptionView[]> {
    await this.get(employeeId, viewerRoleSlug);
    return (await this.employees.listExceptions(employeeId)).filter((row) => EMPLOYEE_EXCEPTION_TYPES.includes(row.type));
  }

  // Permanent when endsOn is omitted/null; temporary when endsOn is set. Same type cannot overlap an existing row.
  async createException(
    employeeId: string,
    input: Omit<CreateEmployeeExceptionCommand, "employeeId" | "createdById">,
    actorId: string | null,
    viewerRoleSlug?: string,
  ): Promise<EmployeeExceptionView> {
    await this.get(employeeId, viewerRoleSlug);
    await this.requireNotCeoOperational(employeeId, CEO_WORKFORCE_MESSAGES.noExceptions);
    const endsOn = input.endsOn ?? null;
    this.requireExceptionRange(input.startsOn, endsOn);
    await this.requireNoOverlap(employeeId, input.type, input.startsOn, endsOn, null);
    return this.employees.createException({
      employeeId,
      type: input.type,
      startsOn: input.startsOn,
      endsOn,
      note: input.note ?? null,
      createdById: actorId,
    });
  }

  async updateException(
    employeeId: string,
    exceptionId: string,
    command: UpdateEmployeeExceptionCommand,
    viewerRoleSlug?: string,
  ): Promise<EmployeeExceptionView> {
    await this.get(employeeId, viewerRoleSlug);
    await this.requireNotCeoOperational(employeeId, CEO_WORKFORCE_MESSAGES.noExceptions);
    const current = await this.requireExceptionForEmployee(employeeId, exceptionId);
    const startsOn = command.startsOn ?? current.startsOn;
    const endsOn = command.endsOn !== undefined ? command.endsOn : current.endsOn;
    this.requireExceptionRange(startsOn, endsOn);
    await this.requireNoOverlap(employeeId, current.type, startsOn, endsOn, exceptionId);
    return this.employees.updateException(exceptionId, {
      ...(command.startsOn !== undefined ? { startsOn: command.startsOn } : {}),
      ...(command.endsOn !== undefined ? { endsOn: command.endsOn } : {}),
      ...(command.note !== undefined ? { note: command.note } : {}),
    });
  }

  async removeException(employeeId: string, exceptionId: string, viewerRoleSlug?: string): Promise<void> {
    await this.get(employeeId, viewerRoleSlug);
    await this.requireNotCeoOperational(employeeId, CEO_WORKFORCE_MESSAGES.noExceptions);
    await this.requireExceptionForEmployee(employeeId, exceptionId);
    await this.employees.removeException(exceptionId);
  }

  // True when the employee has an active exception of this type on the given date.
  async hasActiveException(employeeId: string, type: EmployeeExceptionType, date: string): Promise<boolean> {
    const rows = await this.employees.listExceptions(employeeId);
    return rows.some((row) => row.type === type && isActiveOn(row, date));
  }

  // Employee ids with an exception of this type overlapping [from, to].
  async employeeIdsWithExceptionOverlapping(type: EmployeeExceptionType, from: string, to: string): Promise<Set<string>> {
    const rows = await this.employees.listExceptionsOverlapping(type, from, to);
    return new Set(rows.map((row) => row.employeeId));
  }

  // Each employee's days in [from, to] covered by an exception of this type. Employees without one are absent.
  async exceptionDaysByEmployee(type: EmployeeExceptionType, from: string, to: string): Promise<Map<string, Set<string>>> {
    const byEmployee = new Map<string, Set<string>>();
    for (const row of await this.employees.listExceptionsOverlapping(type, from, to)) {
      const days = byEmployee.get(row.employeeId) ?? new Set<string>();
      for (const day of eachDay(row.startsOn > from ? row.startsOn : from, row.endsOn !== null && row.endsOn < to ? row.endsOn : to)) {
        days.add(day);
      }
      byEmployee.set(row.employeeId, days);
    }
    return byEmployee;
  }

  private requireExceptionRange(startsOn: string, endsOn: string | null): void {
    if (endsOn !== null && endsOn < startsOn) {
      throw new InvalidInputError([{ field: "endsOn", message: "endsOn must be on or after startsOn" }]);
    }
  }

  private async requireNoOverlap(
    employeeId: string,
    type: EmployeeExceptionType,
    startsOn: string,
    endsOn: string | null,
    excludeId: string | null,
  ): Promise<void> {
    const existing = await this.employees.listExceptions(employeeId);
    const clash = existing.find(
      (row) => row.id !== excludeId && row.type === type && rangesOverlap(row.startsOn, row.endsOn, startsOn, endsOn),
    );
    if (clash) {
      throw new ConflictError(
        `An overlapping ${type} exception already exists (${clash.startsOn}${clash.endsOn ? ` – ${clash.endsOn}` : " onward"})`,
      );
    }
  }

  private async requireExceptionForEmployee(employeeId: string, exceptionId: string): Promise<EmployeeExceptionView> {
    const row = await this.employees.findException(exceptionId);
    if (!row || row.employeeId !== employeeId) {
      throw new NotFoundError("Employee exception");
    }
    return row;
  }

  private async withAvatar(employee: EmployeeView): Promise<EmployeeView> {
    return this.withAvatarUrl(employee, await this.avatars.publicPath(employee.id));
  }

  private withAvatarUrl(employee: EmployeeView, avatarUrl: string | null): EmployeeView {
    return { ...employee, avatarUrl };
  }

  // Joining today is allowed. A later calendar day is refused so the roster cannot start in the future.
  private requireJoiningDateNotFuture(joiningDate: string): void {
    if (joiningDate > this.calendar.today()) {
      throw new InvalidInputError([{ field: "joiningDate", message: "joiningDate must not be in the future" }]);
    }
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

  // Resolves ADMINISTRATOR. CEO cannot be chosen from employee create.
  private async requireAdministratorRole(): Promise<string> {
    const slug = EMPLOYEES_RULES.administratorRoleSlug;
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

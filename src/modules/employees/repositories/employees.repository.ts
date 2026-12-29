// Purpose: List the database operations employee services may call.
// Boundary: No SQL. PrismaEmployeesRepository is the only implementation. Input shapes live in types/.
import {
  CreateEmployeeExceptionCommand,
  CreateEmployeeWithAccountCommand,
  EmployeeExceptionType,
  EmployeeExceptionView,
  EmployeePage,
  EmployeeQuery,
  EmployeeStatusChange,
  EmployeeView,
  RecordStatusChangeCommand,
  UpdateEmployeeCommand,
  UpdateEmployeeExceptionCommand,
} from "../types";

export abstract class EmployeesRepository {
  abstract list(query: EmployeeQuery): Promise<EmployeePage>;
  abstract findById(id: string): Promise<EmployeeView | null>;
  // True when the employee has a login whose role slug matches.
  abstract hasLoginRole(employeeId: string, roleSlug: string): Promise<boolean>;
  // Null when no employee is linked to this user account.
  abstract findByUserId(userId: string): Promise<EmployeeView | null>;
  // Null when the business employee id is unknown. Match is case-insensitive.
  abstract findByEmployeeCode(employeeId: string): Promise<EmployeeView | null>;
  // Null when no employee has this number.
  abstract findByEmployeeNumber(employeeNumber: number): Promise<EmployeeView | null>;
  // Null when the email is unknown. Match is case-insensitive.
  abstract findByEmail(email: string): Promise<EmployeeView | null>;
  abstract departmentExists(id: string): Promise<boolean>;
  // Null when no department has this id.
  abstract findDepartmentCode(id: string): Promise<string | null>;
  // Every business employee id, including leavers and the CEO row.
  abstract listEmployeeCodes(): Promise<string[]>;
  // Null when no role has this slug.
  abstract findRoleIdBySlug(slug: string): Promise<string | null>;
  // Employee only (no login). actorId is the signed-in user, or null for the seed.
  abstract create(input: Omit<CreateEmployeeWithAccountCommand, "roleId" | "passwordHash">, actorId: string | null): Promise<EmployeeView>;
  // Stores the user (mustChangePassword), employee, and opening status row together. actorId is the signed-in user, or null for the seed.
  abstract createWithAccount(input: CreateEmployeeWithAccountCommand, actorId: string | null): Promise<EmployeeView>;
  abstract update(id: string, input: UpdateEmployeeCommand): Promise<EmployeeView>;
  abstract remove(id: string): Promise<void>;
  // Oldest first.
  abstract listStatusHistory(employeeId: string): Promise<EmployeeStatusChange[]>;
  // Status history for many employees, oldest first per employee (empty ids → empty result).
  abstract listStatusHistoryForEmployees(employeeIds: string[]): Promise<EmployeeStatusChange[]>;
  // Writes the new status on the employee and one history row in one transaction.
  abstract recordStatusChange(command: RecordStatusChangeCommand): Promise<EmployeeStatusChange>;
  // Linked login only. Deactivating revokes refresh tokens and trusted devices. No-op when the employee has no user.
  abstract setLinkedAccountActive(employeeId: string, active: boolean, now: Date): Promise<void>;
  // Newest start first.
  abstract listExceptions(employeeId: string): Promise<EmployeeExceptionView[]>;
  abstract findException(id: string): Promise<EmployeeExceptionView | null>;
  abstract createException(command: CreateEmployeeExceptionCommand): Promise<EmployeeExceptionView>;
  abstract updateException(id: string, command: UpdateEmployeeExceptionCommand): Promise<EmployeeExceptionView>;
  abstract removeException(id: string): Promise<void>;
  // Exceptions of one type that overlap [from, to] (inclusive). endsOn null means open-ended.
  abstract listExceptionsOverlapping(
    type: EmployeeExceptionType,
    from: string,
    to: string,
  ): Promise<EmployeeExceptionView[]>;
}

// Purpose: Persist employees in PostgreSQL.
// Boundary: Turns a duplicate id or email into ConflictError and a missing row into NotFoundError. An email change also writes the linked user's email in the same transaction. A status change and its history row are written together.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { isForeignKeyViolation, isRecordMissing, isUniqueViolation } from "../../../database/prisma-errors";
import { PrismaService } from "../../../database/prisma.service";
import {
  CreateEmployeeWithAccountCommand,
  EmployeePage,
  EmployeeQuery,
  EmployeeStatusChange,
  EmployeeView,
  EmploymentStatus,
  RecordStatusChangeCommand,
  UpdateEmployeeCommand,
} from "../types";
import { EmployeesRepository } from "./employees.repository";

const withDepartment = { department: { select: { id: true, code: true, name: true } } } satisfies Prisma.EmployeeInclude;

type EmployeeRow = Prisma.EmployeeGetPayload<{ include: typeof withDepartment }>;

function employeeView(row: EmployeeRow): EmployeeView {
  return {
    id: row.id,
    employeeId: row.employeeId,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    phoneNumber: row.phoneNumber,
    designation: row.designation,
    joiningDate: fromDbDate(row.joiningDate),
    employmentStatus: row.employmentStatus as EmploymentStatus,
    department: row.department,
    userId: row.userId,
    // Filled by EmployeesService from disk storage.
    avatarUrl: null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function statusChangeView(row: Prisma.EmployeeStatusChangeGetPayload<object>): EmployeeStatusChange {
  return {
    id: row.id,
    employeeId: row.employeeId,
    fromStatus: row.fromStatus as EmploymentStatus | null,
    status: row.status as EmploymentStatus,
    effectiveDate: fromDbDate(row.effectiveDate),
    reason: row.reason,
    changedById: row.changedById,
    createdAt: row.createdAt.toISOString(),
  };
}

// Every search word must appear in the id, the name, or the email.
function listFilter(query: EmployeeQuery): Prisma.EmployeeWhereInput {
  const words = (query.search ?? "").split(/\s+/).filter((word) => word.length > 0);
  return {
    ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    ...(query.employmentStatus || query.excludeEmploymentStatuses
      ? { employmentStatus: { ...(query.employmentStatus ? { equals: query.employmentStatus } : {}), ...(query.excludeEmploymentStatuses ? { notIn: [...query.excludeEmploymentStatuses] } : {}) } }
      : {}),
    AND: words.map((word) => ({
      OR: [
        { employeeId: { contains: word, mode: "insensitive" as const } },
        { firstName: { contains: word, mode: "insensitive" as const } },
        { lastName: { contains: word, mode: "insensitive" as const } },
        { email: { contains: word, mode: "insensitive" as const } },
      ],
    })),
  };
}

@Injectable()
export class PrismaEmployeesRepository extends EmployeesRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  // Ordered by business id, one page at a time.
  async list(query: EmployeeQuery): Promise<EmployeePage> {
    const where = listFilter(query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.employee.findMany({
        where,
        include: withDepartment,
        orderBy: { employeeId: "asc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.employee.count({ where }),
    ]);
    return { items: rows.map(employeeView), page: query.page, pageSize: query.pageSize, total };
  }

  // Null when the id is unknown.
  async findById(id: string): Promise<EmployeeView | null> {
    const row = await this.prisma.employee.findUnique({ where: { id }, include: withDepartment });
    return row ? employeeView(row) : null;
  }

  // Null when no employee row is linked to this login.
  async findByUserId(userId: string): Promise<EmployeeView | null> {
    const row = await this.prisma.employee.findUnique({ where: { userId }, include: withDepartment });
    return row ? employeeView(row) : null;
  }

  // Null when the business employee id is unknown.
  async findByEmployeeCode(employeeId: string): Promise<EmployeeView | null> {
    const row = await this.prisma.employee.findFirst({
      where: { employeeId: { equals: employeeId, mode: "insensitive" } },
      include: withDepartment,
    });
    return row ? employeeView(row) : null;
  }

  // Null when the email is unknown.
  async findByEmail(email: string): Promise<EmployeeView | null> {
    const row = await this.prisma.employee.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      include: withDepartment,
    });
    return row ? employeeView(row) : null;
  }

  // True when a department has this id.
  async departmentExists(id: string): Promise<boolean> {
    return (await this.prisma.department.count({ where: { id } })) > 0;
  }

  // Null when no role has this slug.
  async findRoleIdBySlug(slug: string): Promise<string | null> {
    const row = await this.prisma.role.findUnique({ where: { slug }, select: { id: true } });
    return row?.id ?? null;
  }

  // Creates an employee without a login. A duplicate employee id or email becomes ConflictError.
  async create(input: Omit<CreateEmployeeWithAccountCommand, "roleId" | "passwordHash">, actorId: string | null): Promise<EmployeeView> {
    try {
      const joiningDate = toDbDate(input.joiningDate);
      const row = await this.prisma.employee.create({
        data: {
          departmentId: input.departmentId,
          employeeId: input.employeeId,
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          phoneNumber: input.phoneNumber ?? null,
          designation: input.designation ?? null,
          joiningDate,
          employmentStatus: input.employmentStatus,
          statusHistory: { create: { fromStatus: null, status: input.employmentStatus, effectiveDate: joiningDate, reason: "Opening status", changedById: actorId } },
        },
        include: withDepartment,
      });
      return employeeView(row);
    } catch (error) {
      throw this.translate(error);
    }
  }

  // Creates the login and employee together. A duplicate employee id or email (on either table) becomes ConflictError.
  async createWithAccount(input: CreateEmployeeWithAccountCommand, actorId: string | null): Promise<EmployeeView> {
    try {
      const joiningDate = toDbDate(input.joiningDate);
      const user = await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          roleId: input.roleId,
          mustChangePassword: true,
          employee: {
            create: {
              departmentId: input.departmentId,
              employeeId: input.employeeId,
              firstName: input.firstName,
              lastName: input.lastName,
              email: input.email,
              phoneNumber: input.phoneNumber ?? null,
              designation: input.designation ?? null,
              joiningDate,
              employmentStatus: input.employmentStatus,
              statusHistory: { create: { fromStatus: null, status: input.employmentStatus, effectiveDate: joiningDate, reason: "Opening status", changedById: actorId } },
            },
          },
        },
        include: { employee: { include: withDepartment } },
      });
      if (!user.employee) {
        throw new Error("Employee row was not created with the user");
      }
      return employeeView(user.employee);
    } catch (error) {
      throw this.translate(error);
    }
  }

  // The linked user, when there is one, keeps the same email as the employee.
  async update(id: string, input: UpdateEmployeeCommand): Promise<EmployeeView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const joiningDate = input.joiningDate ? toDbDate(input.joiningDate) : undefined;
        const row = await tx.employee.update({ where: { id }, data: { ...input, joiningDate }, include: withDepartment });
        if (joiningDate) {
          await tx.employeeStatusChange.updateMany({ where: { employeeId: id, fromStatus: null }, data: { effectiveDate: joiningDate } });
        }
        if (input.email !== undefined && row.userId) {
          await tx.user.update({ where: { id: row.userId }, data: { email: input.email } });
        }
        return employeeView(row);
      });
    } catch (error) {
      throw this.translate(error);
    }
  }

  // A missing row becomes NotFoundError.
  async remove(id: string): Promise<void> {
    try {
      await this.prisma.employee.delete({ where: { id } });
    } catch (error) {
      throw this.translate(error);
    }
  }

  // Oldest effective date first, ties in the order they were written.
  async listStatusHistory(employeeId: string): Promise<EmployeeStatusChange[]> {
    const rows = await this.prisma.employeeStatusChange.findMany({ where: { employeeId }, orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }] });
    return rows.map(statusChangeView);
  }

  // The update matches only while the employee still has fromStatus, so a second change made at the same moment gets ConflictError.
  async recordStatusChange(command: RecordStatusChangeCommand): Promise<EmployeeStatusChange> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.employee.updateMany({ where: { id: command.employeeId, employmentStatus: command.fromStatus }, data: { employmentStatus: command.status } });
      if (updated.count === 0) {
        throw new ConflictError("The employee status changed in the meantime. Read it again and retry");
      }
      const row = await tx.employeeStatusChange.create({
        data: {
          employeeId: command.employeeId,
          fromStatus: command.fromStatus,
          status: command.status,
          effectiveDate: toDbDate(command.effectiveDate),
          reason: command.reason,
          changedById: command.changedById,
        },
      });
      return statusChangeView(row);
    });
  }

  // Maps Prisma failures to domain errors and passes everything else through.
  private translate(error: unknown): unknown {
    if (isUniqueViolation(error)) {
      return new ConflictError("An employee or user with this employee id or email already exists");
    }
    if (isForeignKeyViolation(error)) {
      return new ConflictError("Employee has attendance, salary, or payslip records and cannot be deleted");
    }
    if (isRecordMissing(error)) {
      return new NotFoundError("Employee");
    }
    return error;
  }
}

// Purpose: Persist employees in PostgreSQL.
// Boundary: Turns a duplicate id or email into ConflictError and a missing row into NotFoundError.
// Login link is by email (User.email → Employee.email). Emergency contact is 1:1. Status change and history are written together.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { isForeignKeyViolation, isRecordMissing, isUniqueViolation } from "../../../database/prisma-errors";
import { PrismaService } from "../../../database/prisma.service";
import {
  CreateEmployeeExceptionCommand,
  CreateEmployeeWithAccountCommand,
  EmergencyContactInput,
  EmployeeExceptionType,
  EmployeeExceptionView,
  EmployeePage,
  EmployeeQuery,
  EmployeeStatusChange,
  EmployeeView,
  EmploymentStatus,
  RecordStatusChangeCommand,
  UpdateEmployeeCommand,
  UpdateEmployeeExceptionCommand,
} from "../types";
import { EmployeesRepository } from "./employees.repository";

const withRelations = {
  department: { select: { id: true, code: true, name: true } },
  user: { select: { id: true } },
  emergencyContact: true,
} satisfies Prisma.EmployeeInclude;

type EmployeeRow = Prisma.EmployeeGetPayload<{ include: typeof withRelations }>;

function employeeView(row: EmployeeRow): EmployeeView {
  const contact = row.emergencyContact;
  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeNumber: row.employeeNumber,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    phoneNumber: row.phoneNumber,
    designation: row.designation,
    joiningDate: fromDbDate(row.joiningDate),
    employmentStatus: row.employmentStatus as EmploymentStatus,
    department: row.department,
    userId: row.user?.id ?? null,
    emergencyContact: contact
      ? {
          firstName: contact.firstName,
          lastName: contact.lastName,
          phoneNumber: contact.phoneNumber,
          contactEmployeeCode: contact.contactEmployeeCode,
          relationship: contact.relationship,
        }
      : null,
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

function exceptionView(row: Prisma.EmployeeExceptionGetPayload<object>): EmployeeExceptionView {
  return {
    id: row.id,
    employeeId: row.employeeId,
    type: row.type as EmployeeExceptionType,
    startsOn: fromDbDate(row.startsOn),
    endsOn: row.endsOn ? fromDbDate(row.endsOn) : null,
    note: row.note,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function emergencyCreate(contact: EmergencyContactInput) {
  return {
    firstName: contact.firstName ?? null,
    lastName: contact.lastName ?? null,
    phoneNumber: contact.phoneNumber,
    contactEmployeeCode: contact.contactEmployeeCode ?? null,
    relationship: contact.relationship ?? null,
  };
}

function listOrderBy(query: EmployeeQuery): Prisma.EmployeeOrderByWithRelationInput[] {
  const dir = query.sortDir === "desc" ? "desc" : "asc";
  switch (query.sortBy) {
    case "name":
      return [{ firstName: dir }, { lastName: dir }, { employeeId: "asc" }];
    case "department":
      return [{ department: { name: dir } }, { employeeId: "asc" }];
    case "designation":
      return [{ designation: dir }, { employeeId: "asc" }];
    case "status":
      return [{ employmentStatus: dir }, { employeeId: "asc" }];
    case "login":
      return [{ user: { email: dir } }, { employeeId: "asc" }];
    case "employeeId":
      return [{ employeeId: dir }];
    default:
      return [{ employeeId: "asc" }];
  }
}

function listFilter(query: EmployeeQuery): Prisma.EmployeeWhereInput {
  const words = (query.search ?? "").split(/\s+/).filter((word) => word.length > 0);
  const departmentIds = [
    ...(query.departmentIds ?? []),
    ...(query.departmentId ? [query.departmentId] : []),
  ];
  const uniqueDepartments = [...new Set(departmentIds)];
  const excludeRoles = query.excludeRoleSlugs?.filter((slug) => slug.length > 0) ?? [];
  return {
    ...(uniqueDepartments.length === 1 ? { departmentId: uniqueDepartments[0] } : {}),
    ...(uniqueDepartments.length > 1 ? { departmentId: { in: uniqueDepartments } } : {}),
    ...(query.employeeIds && query.employeeIds.length > 0 ? { id: { in: query.employeeIds } } : {}),
    ...(query.employmentStatus || query.excludeEmploymentStatuses
      ? {
          employmentStatus: {
            ...(query.employmentStatus ? { equals: query.employmentStatus } : {}),
            ...(query.excludeEmploymentStatuses ? { notIn: [...query.excludeEmploymentStatuses] } : {}),
          },
        }
      : {}),
    ...(excludeRoles.length > 0
      ? {
          NOT: {
            user: { is: { role: { slug: { in: [...excludeRoles] } } } },
          },
        }
      : {}),
    AND: words.map((word) => ({
      OR: [
        { employeeId: { contains: word, mode: "insensitive" as const } },
        { firstName: { contains: word, mode: "insensitive" as const } },
        { lastName: { contains: word, mode: "insensitive" as const } },
      ],
    })),
  };
}

@Injectable()
export class PrismaEmployeesRepository extends EmployeesRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(query: EmployeeQuery): Promise<EmployeePage> {
    const where = listFilter(query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.employee.findMany({
        where,
        include: withRelations,
        orderBy: listOrderBy(query),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.employee.count({ where }),
    ]);
    return { items: rows.map(employeeView), page: query.page, pageSize: query.pageSize, total };
  }

  async findById(id: string): Promise<EmployeeView | null> {
    const row = await this.prisma.employee.findUnique({ where: { id }, include: withRelations });
    return row ? employeeView(row) : null;
  }

  async hasLoginRole(employeeId: string, roleSlug: string): Promise<boolean> {
    const row = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { user: { select: { role: { select: { slug: true } } } } },
    });
    return row?.user?.role.slug === roleSlug;
  }

  // Resolves the employee linked to this login via matching email.
  async findByUserId(userId: string): Promise<EmployeeView | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { employee: { include: withRelations } },
    });
    return user?.employee ? employeeView(user.employee) : null;
  }

  async findByEmployeeCode(employeeId: string): Promise<EmployeeView | null> {
    const row = await this.prisma.employee.findFirst({
      where: { employeeId: { equals: employeeId, mode: "insensitive" } },
      include: withRelations,
    });
    return row ? employeeView(row) : null;
  }

  async findByEmployeeNumber(employeeNumber: number): Promise<EmployeeView | null> {
    const row = await this.prisma.employee.findUnique({ where: { employeeNumber }, include: withRelations });
    return row ? employeeView(row) : null;
  }

  async findByEmail(email: string): Promise<EmployeeView | null> {
    const row = await this.prisma.employee.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      include: withRelations,
    });
    return row ? employeeView(row) : null;
  }

  async departmentExists(id: string): Promise<boolean> {
    return (await this.prisma.department.count({ where: { id } })) > 0;
  }

  async findDepartmentCode(id: string): Promise<string | null> {
    const row = await this.prisma.department.findUnique({ where: { id }, select: { code: true } });
    return row?.code ?? null;
  }

  async listEmployeeCodes(): Promise<string[]> {
    const rows = await this.prisma.employee.findMany({ select: { employeeId: true } });
    return rows.map((row) => row.employeeId);
  }

  async findRoleIdBySlug(slug: string): Promise<string | null> {
    const row = await this.prisma.role.findUnique({ where: { slug }, select: { id: true } });
    return row?.id ?? null;
  }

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
          designation: input.designation,
          joiningDate,
          employmentStatus: input.employmentStatus,
          statusHistory: { create: { fromStatus: null, status: input.employmentStatus, effectiveDate: joiningDate, reason: "Opening status", changedById: actorId } },
          ...(input.emergencyContact ? { emergencyContact: { create: emergencyCreate(input.emergencyContact) } } : {}),
        },
        include: withRelations,
      });
      return employeeView(row);
    } catch (error) {
      throw this.translate(error);
    }
  }

  // Creates the employee first, then the login sharing the same email (User.email FK → Employee.email).
  async createWithAccount(input: CreateEmployeeWithAccountCommand, actorId: string | null): Promise<EmployeeView> {
    try {
      const joiningDate = toDbDate(input.joiningDate);
      const row = await this.prisma.$transaction(async (tx) => {
        const employee = await tx.employee.create({
          data: {
            departmentId: input.departmentId,
            employeeId: input.employeeId,
            firstName: input.firstName,
            lastName: input.lastName,
            email: input.email,
            phoneNumber: input.phoneNumber ?? null,
            designation: input.designation,
            joiningDate,
            employmentStatus: input.employmentStatus,
            statusHistory: { create: { fromStatus: null, status: input.employmentStatus, effectiveDate: joiningDate, reason: "Opening status", changedById: actorId } },
            ...(input.emergencyContact ? { emergencyContact: { create: emergencyCreate(input.emergencyContact) } } : {}),
          },
        });
        await tx.user.create({
          data: {
            email: employee.email,
            passwordHash: input.passwordHash,
            roleId: input.roleId,
            mustChangePassword: true,
          },
        });
        return tx.employee.findUniqueOrThrow({ where: { id: employee.id }, include: withRelations });
      });
      return employeeView(row);
    } catch (error) {
      throw this.translate(error);
    }
  }

  // Email changes cascade to the linked User via the FK ON UPDATE CASCADE.
  async update(id: string, input: UpdateEmployeeCommand): Promise<EmployeeView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { emergencyContact, ...profile } = input;
        const joiningDate = profile.joiningDate ? toDbDate(profile.joiningDate) : undefined;
        const data: Prisma.EmployeeUpdateInput = {
          ...(profile.firstName !== undefined ? { firstName: profile.firstName } : {}),
          ...(profile.lastName !== undefined ? { lastName: profile.lastName } : {}),
          ...(profile.email !== undefined ? { email: profile.email } : {}),
          ...(profile.phoneNumber !== undefined ? { phoneNumber: profile.phoneNumber } : {}),
          ...(profile.designation !== undefined ? { designation: profile.designation } : {}),
          ...(profile.departmentId !== undefined ? { department: { connect: { id: profile.departmentId } } } : {}),
          ...(joiningDate !== undefined ? { joiningDate } : {}),
        };
        if (Object.keys(data).length > 0) {
          await tx.employee.update({ where: { id }, data });
        }
        if (joiningDate) {
          await tx.employeeStatusChange.updateMany({ where: { employeeId: id, fromStatus: null }, data: { effectiveDate: joiningDate } });
        }
        if (emergencyContact === null) {
          await tx.employeeEmergencyContact.deleteMany({ where: { employeeId: id } });
        } else if (emergencyContact !== undefined) {
          await tx.employeeEmergencyContact.upsert({
            where: { employeeId: id },
            create: { employeeId: id, ...emergencyCreate(emergencyContact) },
            update: emergencyCreate(emergencyContact),
          });
        }
        const refreshed = await tx.employee.findUniqueOrThrow({ where: { id }, include: withRelations });
        return employeeView(refreshed);
      });
    } catch (error) {
      throw this.translate(error);
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await this.prisma.employee.delete({ where: { id } });
    } catch (error) {
      throw this.translate(error);
    }
  }

  async listStatusHistory(employeeId: string): Promise<EmployeeStatusChange[]> {
    const rows = await this.prisma.employeeStatusChange.findMany({ where: { employeeId }, orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }] });
    return rows.map(statusChangeView);
  }

  async listStatusHistoryForEmployees(employeeIds: string[]): Promise<EmployeeStatusChange[]> {
    if (employeeIds.length === 0) {
      return [];
    }
    const rows = await this.prisma.employeeStatusChange.findMany({
      where: { employeeId: { in: employeeIds } },
      orderBy: [{ employeeId: "asc" }, { effectiveDate: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(statusChangeView);
  }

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

  async setLinkedAccountActive(employeeId: string, active: boolean, now: Date): Promise<void> {
    const employee = await this.prisma.employee.findUnique({ where: { id: employeeId }, select: { email: true } });
    if (!employee) {
      return;
    }
    const user = await this.prisma.user.findUnique({ where: { email: employee.email }, select: { id: true } });
    if (!user) {
      return;
    }
    if (active) {
      await this.prisma.user.update({ where: { id: user.id }, data: { isActive: true } });
      return;
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { isActive: false } }),
      this.prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } }),
      this.prisma.trustedDevice.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } }),
    ]);
  }

  async listExceptions(employeeId: string): Promise<EmployeeExceptionView[]> {
    const rows = await this.prisma.employeeException.findMany({
      where: { employeeId },
      orderBy: [{ startsOn: "desc" }, { createdAt: "desc" }],
    });
    return rows.map(exceptionView);
  }

  async findException(id: string): Promise<EmployeeExceptionView | null> {
    const row = await this.prisma.employeeException.findUnique({ where: { id } });
    return row ? exceptionView(row) : null;
  }

  async createException(command: CreateEmployeeExceptionCommand): Promise<EmployeeExceptionView> {
    const row = await this.prisma.employeeException.create({
      data: {
        employeeId: command.employeeId,
        type: command.type,
        startsOn: toDbDate(command.startsOn),
        endsOn: command.endsOn ? toDbDate(command.endsOn) : null,
        note: command.note ?? null,
        createdById: command.createdById,
      },
    });
    return exceptionView(row);
  }

  async updateException(id: string, command: UpdateEmployeeExceptionCommand): Promise<EmployeeExceptionView> {
    try {
      const row = await this.prisma.employeeException.update({
        where: { id },
        data: {
          ...(command.startsOn !== undefined ? { startsOn: toDbDate(command.startsOn) } : {}),
          ...(command.endsOn !== undefined ? { endsOn: command.endsOn ? toDbDate(command.endsOn) : null } : {}),
          ...(command.note !== undefined ? { note: command.note } : {}),
        },
      });
      return exceptionView(row);
    } catch (error) {
      if (isRecordMissing(error)) {
        throw new NotFoundError("Employee exception");
      }
      throw error;
    }
  }

  async removeException(id: string): Promise<void> {
    try {
      await this.prisma.employeeException.delete({ where: { id } });
    } catch (error) {
      if (isRecordMissing(error)) {
        throw new NotFoundError("Employee exception");
      }
      throw error;
    }
  }

  async listExceptionsOverlapping(
    type: EmployeeExceptionType,
    from: string,
    to: string,
  ): Promise<EmployeeExceptionView[]> {
    const rows = await this.prisma.employeeException.findMany({
      where: {
        type,
        startsOn: { lte: toDbDate(to) },
        OR: [{ endsOn: null }, { endsOn: { gte: toDbDate(from) } }],
      },
      orderBy: [{ startsOn: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(exceptionView);
  }

  private translate(error: unknown): unknown {
    if (isUniqueViolation(error)) {
      return new ConflictError("An employee or user with this employee id or email already exists");
    }
    if (isForeignKeyViolation(error)) {
      return new ConflictError("Employee has attendance, salary, payslip, or login records and cannot be deleted");
    }
    if (isRecordMissing(error)) {
      return new NotFoundError("Employee");
    }
    return error;
  }
}

// Purpose: Persist departments in PostgreSQL.
// Boundary: Turns a duplicate code or name into ConflictError and a missing row into NotFoundError. Does not decide whether a delete is allowed.
import { Injectable } from "@nestjs/common";
import { Department } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { isRecordMissing, isUniqueViolation } from "../../../database/prisma-errors";
import { PrismaService } from "../../../database/prisma.service";
import { CreateDepartmentCommand, DepartmentView, UpdateDepartmentCommand } from "../types";
import { DepartmentsRepository } from "./departments.repository";

function departmentView(row: Department): DepartmentView {
  return { id: row.id, code: row.code, name: row.name, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

@Injectable()
export class PrismaDepartmentsRepository extends DepartmentsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  // Ordered by code so the list is stable.
  async list(): Promise<DepartmentView[]> {
    const rows = await this.prisma.department.findMany({ orderBy: { code: "asc" } });
    return rows.map(departmentView);
  }

  // Null when the id is unknown.
  async findById(id: string): Promise<DepartmentView | null> {
    const row = await this.prisma.department.findUnique({ where: { id } });
    return row ? departmentView(row) : null;
  }

  // A duplicate code or name becomes ConflictError.
  async create(input: CreateDepartmentCommand): Promise<DepartmentView> {
    try {
      return departmentView(await this.prisma.department.create({ data: input }));
    } catch (error) {
      throw this.translate(error);
    }
  }

  // A missing row becomes NotFoundError.
  async update(id: string, input: UpdateDepartmentCommand): Promise<DepartmentView> {
    try {
      return departmentView(await this.prisma.department.update({ where: { id }, data: input }));
    } catch (error) {
      throw this.translate(error);
    }
  }

  // Deletes the row. The service has already checked for employees.
  async remove(id: string): Promise<void> {
    try {
      await this.prisma.department.delete({ where: { id } });
    } catch (error) {
      throw this.translate(error);
    }
  }

  // Employees that belong to the department.
  countEmployees(id: string): Promise<number> {
    return this.prisma.employee.count({ where: { departmentId: id } });
  }

  // Maps Prisma failures to domain errors and passes everything else through.
  private translate(error: unknown): unknown {
    if (isUniqueViolation(error)) {
      return new ConflictError("A department with this code or name already exists");
    }
    if (isRecordMissing(error)) {
      return new NotFoundError("Department");
    }
    return error;
  }
}

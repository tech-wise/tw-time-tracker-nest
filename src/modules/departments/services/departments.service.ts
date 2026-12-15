// Purpose: Run the department use cases: list, read, create, change, and delete.
// Boundary: Decides when a delete is refused. Does not know HTTP or SQL.
import { Injectable } from "@nestjs/common";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { DepartmentsRepository } from "../repositories/departments.repository";
import { CreateDepartmentCommand, DepartmentView, UpdateDepartmentCommand } from "../types";

@Injectable()
export class DepartmentsService {
  constructor(private readonly departments: DepartmentsRepository) {}

  // Every department, ordered by code.
  list(): Promise<DepartmentView[]> {
    return this.departments.list();
  }

  // Throws NotFoundError for an unknown id.
  async get(id: string): Promise<DepartmentView> {
    const department = await this.departments.findById(id);
    if (!department) {
      throw new NotFoundError("Department");
    }
    return department;
  }

  // A duplicate code or name raises ConflictError from the repository.
  create(command: CreateDepartmentCommand): Promise<DepartmentView> {
    return this.departments.create(command);
  }

  // An empty change returns the department as it is.
  async update(id: string, command: UpdateDepartmentCommand): Promise<DepartmentView> {
    const current = await this.get(id);
    if (command.code === undefined && command.name === undefined) {
      return current;
    }
    return this.departments.update(id, command);
  }

  // A department that still has employees stays.
  async remove(id: string): Promise<void> {
    await this.get(id);
    if ((await this.departments.countEmployees(id)) > 0) {
      throw new ConflictError("Department still has employees. Move them first.");
    }
    await this.departments.remove(id);
  }
}

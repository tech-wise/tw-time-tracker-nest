// Purpose: Shared in-memory department fakes for DepartmentsService specs.
// Boundary: Stands in for PostgreSQL. No HTTP.
import { DepartmentsRepository } from "../repositories/departments.repository";
import { CreateDepartmentCommand, DepartmentView, UpdateDepartmentCommand } from "../types";

export const engineering: DepartmentView = { id: "d1", code: "TE", name: "Engineering", createdAt: "2026-12-15T00:00:00.000Z", updatedAt: "2026-12-15T00:00:00.000Z" };

export class FakeDepartmentsRepository extends DepartmentsRepository {
  removed: string[] = [];
  updates: UpdateDepartmentCommand[] = [];

  constructor(private readonly employees: number) {
    super();
  }

  async list(): Promise<DepartmentView[]> {
    return [engineering];
  }
  async findById(id: string): Promise<DepartmentView | null> {
    return id === engineering.id ? engineering : null;
  }
  async create(input: CreateDepartmentCommand): Promise<DepartmentView> {
    return { ...engineering, ...input };
  }
  async update(_id: string, input: UpdateDepartmentCommand): Promise<DepartmentView> {
    this.updates.push(input);
    return { ...engineering, ...input };
  }
  async remove(id: string): Promise<void> {
    this.removed.push(id);
  }
  async countEmployees(): Promise<number> {
    return this.employees;
  }
}

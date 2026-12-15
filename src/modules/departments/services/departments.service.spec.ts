// Purpose: Cover the department rules: a department with employees stays, and an unknown id is reported.
// Boundary: An in-memory repository stands in for PostgreSQL. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { DepartmentsRepository } from "../repositories/departments.repository";
import { CreateDepartmentCommand, DepartmentView, UpdateDepartmentCommand } from "../types";
import { DepartmentsService } from "./departments.service";

const engineering: DepartmentView = { id: "d1", code: "TE", name: "Engineering", createdAt: "2026-12-15T00:00:00.000Z", updatedAt: "2026-12-15T00:00:00.000Z" };

class FakeDepartmentsRepository extends DepartmentsRepository {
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

describe("DepartmentsService", () => {
  it("refuses to delete a department that still has employees", async () => {
    const repository = new FakeDepartmentsRepository(3);
    await assert.rejects(new DepartmentsService(repository).remove("d1"), ConflictError);
    assert.deepEqual(repository.removed, []);
  });

  it("deletes an empty department and reports an unknown id", async () => {
    const repository = new FakeDepartmentsRepository(0);
    await new DepartmentsService(repository).remove("d1");
    assert.deepEqual(repository.removed, ["d1"]);
    await assert.rejects(new DepartmentsService(repository).get("missing"), NotFoundError);
  });

  it("returns the department unchanged for an empty update", async () => {
    const repository = new FakeDepartmentsRepository(0);
    assert.deepEqual(await new DepartmentsService(repository).update("d1", {}), engineering);
    assert.deepEqual(repository.updates, []);
  });
});

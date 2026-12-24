// Purpose: Cover the department rules: a department with employees stays, and an unknown id is reported.
// Boundary: An in-memory repository stands in for PostgreSQL. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { DepartmentsService } from "./departments.service";
import { engineering, FakeDepartmentsRepository } from "./departments-test-support";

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

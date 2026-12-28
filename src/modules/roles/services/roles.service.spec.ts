// Purpose: Cover the role rules: system roles stay, roles with users stay, unknown permissions are refused, CEO keeps role/permission access, and one active user keeps permissions.assign.
// Boundary: An in-memory repository stands in for PostgreSQL. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { RolesService } from "./roles.service";
import { ceoLocked, FakeRolesRepository, role } from "./roles-test-support";

describe("RolesService.remove", () => {
  it("refuses a system role", async () => {
    const repository = new FakeRolesRepository([role("ceo", true, [])]);
    await assert.rejects(new RolesService(repository).remove("ceo"), ConflictError);
    assert.deepEqual(repository.removed, []);
  });

  it("refuses a role that users still hold", async () => {
    const repository = new FakeRolesRepository([role("auditor", false, [])], { auditor: 2 });
    await assert.rejects(new RolesService(repository).remove("auditor"), ConflictError);
  });

  it("deletes an unused custom role and reports an unknown id", async () => {
    const repository = new FakeRolesRepository([role("auditor", false, [])]);
    await new RolesService(repository).remove("auditor");
    assert.deepEqual(repository.removed, ["auditor"]);
    await assert.rejects(new RolesService(repository).remove("missing"), NotFoundError);
  });
});

describe("RolesService.replacePermissions", () => {
  it("stores the ids of the given slugs once each", async () => {
    const repository = new FakeRolesRepository([role("auditor", false, [])]);
    await new RolesService(repository).replacePermissions("auditor", ["roles.read", "employees.read", "roles.read"]);
    assert.deepEqual(repository.replaced, { roleId: "auditor", permissionIds: ["id-roles.read", "id-employees.read"] });
  });

  it("refuses an unknown slug and stores nothing", async () => {
    const repository = new FakeRolesRepository([role("auditor", false, [])]);
    await assert.rejects(new RolesService(repository).replacePermissions("auditor", ["employees.read", "nope.read"]), InvalidInputError);
    assert.equal(repository.replaced, null);
  });

  it("refuses to strip role or permission view/manage from the CEO role", async () => {
    const repository = new FakeRolesRepository([role("ceo", true, ceoLocked)], {}, 1);
    await assert.rejects(new RolesService(repository).replacePermissions("ceo", ["roles.read", "employees.read"]), ConflictError);
    assert.equal(repository.replaced, null);
  });

  it("allows updating CEO permissions when the locked set stays", async () => {
    const repository = new FakeRolesRepository([role("ceo", true, ceoLocked)], {}, 0);
    await new RolesService(repository).replacePermissions("ceo", [...ceoLocked, "employees.read"]);
    assert.deepEqual(repository.replaced?.permissionIds.sort(), [
      "id-employees.read",
      "id-permissions.assign",
      "id-permissions.read",
      "id-roles.manage",
      "id-roles.read",
      "id-salary.manage",
      "id-salary.read",
    ]);
  });

  it("refuses to grant salary permissions to a non-CEO role", async () => {
    for (const slug of ["salary.read", "salary.manage"]) {
      const repository = new FakeRolesRepository([role("admin", true, [])], {}, 1);
      await assert.rejects(new RolesService(repository).replacePermissions("admin", ["employees.read", slug]), ConflictError);
      assert.equal(repository.replaced, null);
    }
  });

  it("refuses to remove salary permissions from the CEO role", async () => {
    for (const slug of ["salary.read", "salary.manage"]) {
      const repository = new FakeRolesRepository([role("ceo", true, ceoLocked)], {}, 1);
      await assert.rejects(new RolesService(repository).replacePermissions("ceo", ceoLocked.filter((held) => held !== slug)), ConflictError);
      assert.equal(repository.replaced, null);
    }
  });

  it("refuses to remove permissions.assign when no other active user holds it", async () => {
    const repository = new FakeRolesRepository([role("admin", true, ["permissions.assign"])], {}, 0);
    await assert.rejects(new RolesService(repository).replacePermissions("admin", ["roles.read"]), ConflictError);
    assert.equal(repository.replaced, null);
  });

  it("allows removing permissions.assign from a non-CEO role when another active user keeps it, and when the role keeps it", async () => {
    const shared = new FakeRolesRepository([role("admin", true, ["permissions.assign"])], {}, 1);
    await new RolesService(shared).replacePermissions("admin", ["roles.read"]);
    assert.notEqual(shared.replaced, null);

    const kept = new FakeRolesRepository([role("admin", true, ["permissions.assign"])], {}, 0);
    await new RolesService(kept).replacePermissions("admin", ["permissions.assign", "roles.read"]);
    assert.notEqual(kept.replaced, null);
  });
});

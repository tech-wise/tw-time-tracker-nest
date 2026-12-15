// Purpose: Cover the role rules: system roles stay, roles with users stay, unknown permissions are refused, and one active user keeps permissions.assign.
// Boundary: An in-memory repository stands in for PostgreSQL. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { RolesRepository } from "../repositories/roles.repository";
import { CreateRoleCommand, PermissionRecord, RoleDetail, RoleView, UpdateRoleCommand } from "../types";
import { RolesService } from "./roles.service";

const permissions: PermissionRecord[] = ["employees.read", "permissions.assign", "roles.read"].map((slug) => ({ id: `id-${slug}`, slug, description: slug }));

function role(id: string, isSystem: boolean, held: string[]): RoleDetail {
  return {
    id,
    slug: id.toUpperCase(),
    name: id,
    description: null,
    isSystem,
    createdAt: "2026-12-15T00:00:00.000Z",
    updatedAt: "2026-12-15T00:00:00.000Z",
    permissions: permissions.filter((permission) => held.includes(permission.slug)),
  };
}

class FakeRolesRepository extends RolesRepository {
  removed: string[] = [];
  replaced: { roleId: string; permissionIds: string[] } | null = null;

  constructor(
    private readonly rows: RoleDetail[],
    private readonly users: Record<string, number> = {},
    private readonly otherAssigners = 0,
  ) {
    super();
  }

  async listRoles(): Promise<RoleView[]> {
    return this.rows;
  }
  async findRole(id: string): Promise<RoleDetail | null> {
    return this.rows.find((row) => row.id === id) ?? null;
  }
  async createRole(input: CreateRoleCommand): Promise<RoleDetail> {
    return { ...role(input.slug.toLowerCase(), false, []), slug: input.slug, name: input.name };
  }
  async updateRole(id: string, input: UpdateRoleCommand): Promise<RoleDetail> {
    return { ...(await this.findRole(id))!, ...input } as RoleDetail;
  }
  async removeRole(id: string): Promise<void> {
    this.removed.push(id);
  }
  async countUsers(roleId: string): Promise<number> {
    return this.users[roleId] ?? 0;
  }
  async listPermissions(): Promise<PermissionRecord[]> {
    return permissions;
  }
  async replacePermissions(roleId: string, permissionIds: string[]): Promise<void> {
    this.replaced = { roleId, permissionIds };
  }
  async countActiveHolders(): Promise<number> {
    return this.otherAssigners;
  }
}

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

  it("refuses to remove permissions.assign when no other active user holds it", async () => {
    const repository = new FakeRolesRepository([role("ceo", true, ["permissions.assign"])], {}, 0);
    await assert.rejects(new RolesService(repository).replacePermissions("ceo", ["roles.read"]), ConflictError);
    assert.equal(repository.replaced, null);
  });

  it("allows removing permissions.assign when another active user keeps it, and when the role keeps it", async () => {
    const shared = new FakeRolesRepository([role("ceo", true, ["permissions.assign"])], {}, 1);
    await new RolesService(shared).replacePermissions("ceo", ["roles.read"]);
    assert.notEqual(shared.replaced, null);

    const kept = new FakeRolesRepository([role("ceo", true, ["permissions.assign"])], {}, 0);
    await new RolesService(kept).replacePermissions("ceo", ["permissions.assign", "roles.read"]);
    assert.notEqual(kept.replaced, null);
  });
});

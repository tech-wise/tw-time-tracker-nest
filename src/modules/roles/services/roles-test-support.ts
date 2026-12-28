// Purpose: Shared in-memory role fakes for RolesService specs.
// Boundary: Stands in for PostgreSQL. No HTTP.
import { ROLES_RULES } from "../../../config/roles.rules";
import { RolesRepository } from "../repositories/roles.repository";
import { CreateRoleCommand, PermissionRecord, RoleDetail, RoleView, UpdateRoleCommand } from "../types";

export const permissions: PermissionRecord[] = [
  "employees.read",
  "permissions.assign",
  "permissions.read",
  "roles.manage",
  "roles.read",
  "salary.manage",
  "salary.read",
].map((slug) => ({ id: `id-${slug}`, slug, description: slug }));

export const ceoLocked = [...ROLES_RULES.ceoLockedPermissionSlugs];

export function role(id: string, isSystem: boolean, held: string[]): RoleDetail {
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

export class FakeRolesRepository extends RolesRepository {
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

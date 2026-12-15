// Purpose: List the database operations role and permission services may call.
// Boundary: No SQL. PrismaRolesRepository is the only implementation. Input shapes live in types/.
import { CreateRoleCommand, PermissionRecord, RoleDetail, RoleView, UpdateRoleCommand } from "../types";

export abstract class RolesRepository {
  abstract listRoles(): Promise<RoleView[]>;
  abstract findRole(id: string): Promise<RoleDetail | null>;
  abstract createRole(input: CreateRoleCommand): Promise<RoleDetail>;
  abstract updateRole(id: string, input: UpdateRoleCommand): Promise<RoleDetail>;
  abstract removeRole(id: string): Promise<void>;
  abstract countUsers(roleId: string): Promise<number>;
  abstract listPermissions(): Promise<PermissionRecord[]>;
  abstract replacePermissions(roleId: string, permissionIds: string[]): Promise<void>;
  abstract countActiveHolders(permissionSlug: string, excludingRoleId: string): Promise<number>;
}

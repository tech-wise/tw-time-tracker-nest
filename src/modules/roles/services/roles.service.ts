// Purpose: Run the role and permission use cases: list, read, create, rename, delete, and assign permissions.
// Boundary: Decides which changes are refused. Does not know HTTP or SQL. A change applies on the next request because the guard reads permissions from the database.
import { Injectable } from "@nestjs/common";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { ROLES_RULES } from "../../../config/roles.rules";
import { RolesRepository } from "../repositories/roles.repository";
import { CreateRoleCommand, PermissionRecord, RoleDetail, RoleView, UpdateRoleCommand } from "../types";

const ASSIGN_PERMISSION = "permissions.assign";

@Injectable()
export class RolesService {
  constructor(private readonly roles: RolesRepository) {}

  // Every role, system roles first.
  list(): Promise<RoleView[]> {
    return this.roles.listRoles();
  }

  // Throws NotFoundError for an unknown id.
  async get(id: string): Promise<RoleDetail> {
    const role = await this.roles.findRole(id);
    if (!role) {
      throw new NotFoundError("Role");
    }
    return role;
  }

  // A new role starts with no permissions. A duplicate slug raises ConflictError.
  create(command: CreateRoleCommand): Promise<RoleDetail> {
    return this.roles.createRole(command);
  }

  // The slug is fixed. An empty change returns the role as it is.
  async update(id: string, command: UpdateRoleCommand): Promise<RoleDetail> {
    const current = await this.get(id);
    if (command.name === undefined && command.description === undefined) {
      return current;
    }
    return this.roles.updateRole(id, command);
  }

  // System roles and roles that still have users stay.
  async remove(id: string): Promise<void> {
    const role = await this.get(id);
    if (role.isSystem) {
      throw new ConflictError("System roles cannot be deleted");
    }
    if ((await this.roles.countUsers(id)) > 0) {
      throw new ConflictError("Role still has users. Move them first.");
    }
    await this.roles.removeRole(id);
  }

  // Every permission, ordered by slug.
  listPermissions(): Promise<PermissionRecord[]> {
    return this.roles.listPermissions();
  }

  // Replaces the whole permission set of a role with the given slugs, each stored once.
  async replacePermissions(id: string, slugs: string[]): Promise<RoleDetail> {
    const role = await this.get(id);
    const known = new Map((await this.roles.listPermissions()).map((permission) => [permission.slug, permission]));
    const wanted = [...new Set(slugs)];
    const unknown = wanted.filter((slug) => !known.has(slug));
    if (unknown.length > 0) {
      throw new InvalidInputError(unknown.map((slug) => ({ field: "permissions", message: `Unknown permission ${slug}` })));
    }
    this.keepCeoRoleAccess(role, wanted);
    this.keepCeoOnlyPermissions(role, wanted);
    await this.keepOneAssigner(role, wanted);
    await this.roles.replacePermissions(id, wanted.map((slug) => known.get(slug)!.id));
    return this.get(id);
  }

  // The CEO role must always keep its locked permissions. Other roles are unaffected.
  private keepCeoRoleAccess(role: RoleDetail, wanted: string[]): void {
    if (role.slug !== ROLES_RULES.ceoRoleSlug) {
      return;
    }
    const missing = ROLES_RULES.ceoLockedPermissionSlugs.filter((slug) => !wanted.includes(slug));
    if (missing.length > 0) {
      throw new ConflictError(`The ${ROLES_RULES.ceoRoleSlug} role must keep ${missing.join(", ")}`);
    }
  }

  // Salary permissions belong to the CEO role alone.
  private keepCeoOnlyPermissions(role: RoleDetail, wanted: string[]): void {
    if (role.slug === ROLES_RULES.ceoRoleSlug) {
      return;
    }
    const refused = ROLES_RULES.ceoOnlyPermissionSlugs.filter((slug) => wanted.includes(slug));
    if (refused.length > 0) {
      throw new ConflictError(`Only the ${ROLES_RULES.ceoRoleSlug} role can hold ${refused.join(", ")}`);
    }
  }

  // Removing permissions.assign from a role is refused when no other active user would still hold it.
  private async keepOneAssigner(role: RoleDetail, wanted: string[]): Promise<void> {
    const holdsNow = role.permissions.some((permission) => permission.slug === ASSIGN_PERMISSION);
    if (!holdsNow || wanted.includes(ASSIGN_PERMISSION)) {
      return;
    }
    if ((await this.roles.countActiveHolders(ASSIGN_PERMISSION, role.id)) === 0) {
      throw new ConflictError(`At least one active user must keep ${ASSIGN_PERMISSION}`);
    }
  }
}

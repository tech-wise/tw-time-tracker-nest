// Purpose: Persist roles, permissions, and their links in PostgreSQL.
// Boundary: Turns a duplicate slug into ConflictError and a missing row into NotFoundError. Does not decide which changes are allowed.
import { Injectable } from "@nestjs/common";
import { Permission, Prisma, Role } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { isRecordMissing, isUniqueViolation } from "../../../database/prisma-errors";
import { PrismaService } from "../../../database/prisma.service";
import { CreateRoleCommand, PermissionRecord, RoleDetail, RoleView, UpdateRoleCommand } from "../types";
import { RolesRepository } from "./roles.repository";

const detailInclude = { rolePermissions: { include: { permission: true } } } satisfies Prisma.RoleInclude;

type RoleWithPermissions = Prisma.RoleGetPayload<{ include: typeof detailInclude }>;

function roleView(row: Role): RoleView {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    isSystem: row.isSystem,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function permissionRecord(row: Permission): PermissionRecord {
  return { id: row.id, slug: row.slug, description: row.description };
}

function roleDetail(row: RoleWithPermissions): RoleDetail {
  const permissions = row.rolePermissions.map((link) => permissionRecord(link.permission)).sort((left, right) => left.slug.localeCompare(right.slug));
  return { ...roleView(row), permissions };
}

@Injectable()
export class PrismaRolesRepository extends RolesRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  // System roles first, then by slug.
  async listRoles(): Promise<RoleView[]> {
    const rows = await this.prisma.role.findMany({ orderBy: [{ isSystem: "desc" }, { slug: "asc" }] });
    return rows.map(roleView);
  }

  // Null when the id is unknown.
  async findRole(id: string): Promise<RoleDetail | null> {
    const row = await this.prisma.role.findUnique({ where: { id }, include: detailInclude });
    return row ? roleDetail(row) : null;
  }

  // A duplicate slug becomes ConflictError.
  async createRole(input: CreateRoleCommand): Promise<RoleDetail> {
    try {
      return roleDetail(await this.prisma.role.create({ data: input, include: detailInclude }));
    } catch (error) {
      throw this.translate(error);
    }
  }

  // A missing row becomes NotFoundError.
  async updateRole(id: string, input: UpdateRoleCommand): Promise<RoleDetail> {
    try {
      return roleDetail(await this.prisma.role.update({ where: { id }, data: input, include: detailInclude }));
    } catch (error) {
      throw this.translate(error);
    }
  }

  // The role's permission links go with it.
  async removeRole(id: string): Promise<void> {
    try {
      await this.prisma.role.delete({ where: { id } });
    } catch (error) {
      throw this.translate(error);
    }
  }

  // Users that hold the role.
  countUsers(roleId: string): Promise<number> {
    return this.prisma.user.count({ where: { roleId } });
  }

  // Every permission, ordered by slug.
  async listPermissions(): Promise<PermissionRecord[]> {
    const rows = await this.prisma.permission.findMany({ orderBy: { slug: "asc" } });
    return rows.map(permissionRecord);
  }

  // One transaction, so a reader never sees a half-replaced set.
  async replacePermissions(roleId: string, permissionIds: string[]): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId } }),
      this.prisma.rolePermission.createMany({ data: permissionIds.map((permissionId) => ({ roleId, permissionId })) }),
      this.prisma.role.update({ where: { id: roleId }, data: { updatedAt: new Date() } }),
    ]);
  }

  // Counts users who can sign in and whose role, other than the excluded one, holds the permission.
  countActiveHolders(permissionSlug: string, excludingRoleId: string): Promise<number> {
    return this.prisma.user.count({
      where: {
        isActive: true,
        blockedAt: null,
        roleId: { not: excludingRoleId },
        role: { rolePermissions: { some: { permission: { slug: permissionSlug } } } },
      },
    });
  }

  // Maps Prisma failures to domain errors and passes everything else through.
  private translate(error: unknown): unknown {
    if (isUniqueViolation(error)) {
      return new ConflictError("A role with this slug already exists");
    }
    if (isRecordMissing(error)) {
      return new NotFoundError("Role");
    }
    return error;
  }
}

// Purpose: Grant permissions to the seeded roles.
// Boundary: CEO gets every permission. Administrator does not get salary. Employee gets none. Existing links are not removed.
import { PrismaClient } from "@prisma/client";
import { permissions } from "./permissions.seeder";

const administratorPermissions = [
  "departments.read",
  "departments.manage",
  "employees.read",
  "employees.manage",
  "attendance.read",
  "attendance.manage",
  "exceptions.read",
  "exceptions.manage",
  "roles.read",
  "permissions.read",
];

const rolePermissions: ReadonlyArray<{ roleSlug: string; permissionSlugs: readonly string[] }> = [
  { roleSlug: "CEO", permissionSlugs: permissions.map((permission) => permission.slug) },
  { roleSlug: "ADMINISTRATOR", permissionSlugs: administratorPermissions },
  { roleSlug: "EMPLOYEE", permissionSlugs: [] },
];

export async function seedRolePermissions(prisma: PrismaClient): Promise<void> {
  for (const grant of rolePermissions) {
    const role = await prisma.role.findUnique({ where: { slug: grant.roleSlug } });
    if (!role) {
      throw new Error(`Missing role ${grant.roleSlug}`);
    }
    for (const permissionSlug of grant.permissionSlugs) {
      const permission = await prisma.permission.findUnique({ where: { slug: permissionSlug } });
      if (!permission) {
        throw new Error(`Missing permission ${permissionSlug}`);
      }
      const existing = await prisma.rolePermission.findUnique({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      });
      if (existing) {
        continue;
      }
      await prisma.rolePermission.create({
        data: { roleId: role.id, permissionId: permission.id },
      });
      console.log(`granted ${permissionSlug} to ${grant.roleSlug}`);
    }
  }
}

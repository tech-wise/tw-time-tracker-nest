// Purpose: Insert CEO, ADMINISTRATOR, and EMPLOYEE.
// Boundary: Matches on slug. Existing rows are not updated. These roles are marked system roles.
import { PrismaClient } from "@prisma/client";

export const roles: ReadonlyArray<{ slug: string; name: string }> = [
  { slug: "CEO", name: "Chief Executive Officer" },
  { slug: "ADMINISTRATOR", name: "Administrator" },
  { slug: "EMPLOYEE", name: "Employee" },
];

export async function seedRoles(prisma: PrismaClient): Promise<void> {
  for (const role of roles) {
    const existing = await prisma.role.findUnique({ where: { slug: role.slug } });
    if (existing) {
      continue;
    }
    await prisma.role.create({
      data: { slug: role.slug, name: role.name, isSystem: true },
    });
    console.log(`inserted role ${role.slug}`);
  }
}

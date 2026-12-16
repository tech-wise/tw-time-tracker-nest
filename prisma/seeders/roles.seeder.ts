// Purpose: Insert CEO and ADMINISTRATOR system roles.
// Boundary: Matches on slug. Existing rows are not updated. EMPLOYEE is not seeded for now.
import { PrismaClient } from "@prisma/client";

export const roles: ReadonlyArray<{ slug: string; name: string }> = [
  { slug: "CEO", name: "Chief Executive Officer" },
  { slug: "ADMINISTRATOR", name: "Administrator" },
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

// Purpose: Insert the department codes used by employees.
// Boundary: Matches on code. Does not move employees when a code already exists.
import { PrismaClient } from "@prisma/client";

export const departments: ReadonlyArray<{ code: string; name: string }> = [
  { code: "TW", name: "Executive" },
  { code: "TA", name: "Administration" },
  { code: "TM", name: "Marketing & Communication" },
  { code: "TE", name: "Engineering" },
  { code: "TQ", name: "Quality Assurance" },
  { code: "TD", name: "Design and Creative" },
  { code: "TC", name: "Consulting" },
];

export async function seedDepartments(prisma: PrismaClient): Promise<void> {
  for (const department of departments) {
    const existing = await prisma.department.findUnique({ where: { code: department.code } });
    if (existing) {
      continue;
    }
    await prisma.department.create({ data: department });
    console.log(`inserted department ${department.code}`);
  }
}

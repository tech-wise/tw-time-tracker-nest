// Purpose: No default exceptions are seeded. ATTENDANCE_WITHOUT_TIMES is added per employee in the UI when needed.
// Boundary: Kept as a no-op so seed.ts order stays stable.
import { PrismaClient } from "@prisma/client";

export async function seedEmployeeExceptions(_prisma: PrismaClient): Promise<void> {
  // Intentionally empty — only ATTENDANCE_WITHOUT_TIMES is supported, and it is not seeded.
}

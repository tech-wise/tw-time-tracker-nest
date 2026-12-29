// Purpose: No default exceptions are seeded. They are added per employee when needed.
// Boundary: Kept as a no-op so seed.ts order stays stable.
import { PrismaClient } from "@prisma/client";

export async function seedEmployeeExceptions(_prisma: PrismaClient): Promise<void> {
  // Intentionally empty.
}

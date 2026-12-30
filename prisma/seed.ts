// Purpose: Insert development rows that are not already present.
// Boundary: A second run does not update or delete existing rows. Salaries are not seeded. Order is permissions, roles, links, departments, users, then attendance.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { seedAttendance } from "./seeders/attendance.seeder";
import { seedDepartments } from "./seeders/departments.seeder";
import { seedEmployeeExceptions } from "./seeders/employee-exceptions.seeder";
import { seedPermissions } from "./seeders/permissions.seeder";
import { seedRolePermissions } from "./seeders/role-permissions.seeder";
import { seedRoles } from "./seeders/roles.seeder";
import { seedHolidays } from "./seeders/holidays.seeder";
import { seedMachineAttendanceRules } from "./seeders/machine-attendance-rules.seeder";
import { seedUsers } from "./seeders/users.seeder";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

async function main(): Promise<void> {
  await seedPermissions(prisma);
  await seedRoles(prisma);
  await seedRolePermissions(prisma);
  await seedMachineAttendanceRules(prisma);
  await seedDepartments(prisma);
  await seedUsers(prisma);
  await seedEmployeeExceptions(prisma);
  await seedAttendance(prisma);
  await seedHolidays(prisma);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

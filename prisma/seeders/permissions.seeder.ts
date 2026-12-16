// Purpose: Insert permission slugs and their display names.
// Boundary: Matches on slug and skips rows that exist. Salary permissions are granted to the CEO role only.
import { PrismaClient } from "@prisma/client";

export const permissions: ReadonlyArray<{ slug: string; description: string }> = [
  { slug: "departments.read", description: "View departments" },
  { slug: "departments.manage", description: "Create and edit departments" },
  { slug: "employees.read", description: "View employees" },
  {
    slug: "employees.manage",
    description: "Create and edit employees, assign a department, and deactivate their accounts",
  },
  { slug: "attendance.read", description: "View attendance" },
  { slug: "attendance.manage", description: "Mark, change, and remove an employee's attendance, and add comments on attendance records" },
  { slug: "attendance.read_former", description: "View the attendance of employees who have resigned or been terminated" },
  {
    slug: "exceptions.read",
    description:
      "View attendance exceptions: missing checkout, manual attendance, attendance correction, and scan-exempt entry",
  },
  {
    slug: "exceptions.manage",
    description:
      "Approve or reject those exceptions, and record attendance for a senior who is exempt from biometric scanning",
  },
  { slug: "salary.read", description: "View salary rates and payslips" },
  { slug: "salary.manage", description: "Set and update salary. CEO only" },
  { slug: "roles.read", description: "View roles" },
  { slug: "roles.manage", description: "Create and edit roles" },
  { slug: "permissions.read", description: "View permissions" },
  { slug: "permissions.assign", description: "Assign permissions to roles" },
];

export async function seedPermissions(prisma: PrismaClient): Promise<void> {
  for (const permission of permissions) {
    const existing = await prisma.permission.findUnique({ where: { slug: permission.slug } });
    if (existing) {
      continue;
    }
    await prisma.permission.create({ data: permission });
    console.log(`inserted permission ${permission.slug}`);
  }
}

// Purpose: Insert the development users, their employee rows, and each employee's status history.
// Boundary: Matches on email. An existing user is not updated, including the password. mustChangePassword stays at the database default.
import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import { toDbDate } from "../../src/common/calendar";

type EmploymentStatus = "PERMANENT" | "CONTRACT" | "PROBATION" | "TERMINATED" | "RESIGNED";

export const accounts: ReadonlyArray<{
  email: string;
  password: string;
  roleSlug: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  designation: string;
  joiningDate: string;
  employmentStatus: EmploymentStatus;
  // Oldest first, ending with employmentStatus. Without it the history is one opening row.
  statusHistory?: ReadonlyArray<{ status: EmploymentStatus; effectiveDate: string; reason: string }>;
  departmentCode: string;
}> = [
  {
    email: "faisal.nisar@tw.local",
    password: "Dev-CEO-Pass-1",
    roleSlug: "CEO",
    employeeId: "TE2501001",
    firstName: "Faisal",
    lastName: "Nisar",
    phoneNumber: "+923001110001",
    designation: "Chief Executive Officer",
    joiningDate: "2025-01-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TEX",
  },
  {
    email: "admin@tw.local",
    password: "Dev-Admin-Pass-1",
    roleSlug: "ADMINISTRATOR",
    employeeId: "TE2501002",
    firstName: "Hamza",
    lastName: "Raza",
    phoneNumber: "+923001110002",
    designation: "Office Administrator",
    joiningDate: "2025-01-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TA",
  },
  {
    email: "amina.shah@tw.local",
    password: "Dev-User-Pass-1",
    roleSlug: "EMPLOYEE",
    employeeId: "TE2501003",
    firstName: "Amina",
    lastName: "Shah",
    phoneNumber: "+923001110003",
    designation: "Software Engineer",
    joiningDate: "2025-01-15",
    employmentStatus: "PERMANENT",
    statusHistory: [{ status: "PROBATION", effectiveDate: "2025-01-15", reason: "Opening status" }, { status: "PERMANENT", effectiveDate: "2025-04-15", reason: "Probation completed" }],
    departmentCode: "TE",
  },
  {
    email: "bilal.ahmed@tw.local",
    password: "Dev-User-Pass-1",
    roleSlug: "EMPLOYEE",
    employeeId: "TE2501004",
    firstName: "Bilal",
    lastName: "Ahmed",
    phoneNumber: "+923001110004",
    designation: "QA Engineer",
    joiningDate: "2025-02-03",
    employmentStatus: "PERMANENT",
    statusHistory: [{ status: "PROBATION", effectiveDate: "2025-02-03", reason: "Opening status" }, { status: "PERMANENT", effectiveDate: "2025-05-05", reason: "Probation completed" }],
    departmentCode: "TQ",
  },
  {
    email: "hira.malik@tw.local",
    password: "Dev-User-Pass-1",
    roleSlug: "EMPLOYEE",
    employeeId: "TE2501005",
    firstName: "Hira",
    lastName: "Malik",
    phoneNumber: "+923001110005",
    designation: "UI Designer",
    joiningDate: "2025-06-02",
    employmentStatus: "CONTRACT",
    departmentCode: "TD",
  },
  {
    email: "usman.tariq@tw.local",
    password: "Dev-User-Pass-1",
    roleSlug: "EMPLOYEE",
    employeeId: "TE2501006",
    firstName: "Usman",
    lastName: "Tariq",
    phoneNumber: "+923001110006",
    designation: "Marketing Executive",
    joiningDate: "2026-10-01",
    employmentStatus: "PROBATION",
    departmentCode: "MKT",
  },
  {
    email: "nadia.iqbal@tw.local",
    password: "Dev-User-Pass-1",
    roleSlug: "EMPLOYEE",
    employeeId: "TE2501007",
    firstName: "Nadia",
    lastName: "Iqbal",
    phoneNumber: "+923001110007",
    designation: "Senior Software Engineer",
    joiningDate: "2025-09-01",
    employmentStatus: "CONTRACT",
    departmentCode: "TE",
  },
];

// The rows written with a new employee: the listed history, or one opening row.
function statusHistoryRows(account: (typeof accounts)[number]): { fromStatus: string | null; status: string; effectiveDate: Date; reason: string }[] {
  const steps = account.statusHistory ?? [{ status: account.employmentStatus, effectiveDate: account.joiningDate, reason: "Opening status" }];
  return steps.map((step, index) => ({ fromStatus: index === 0 ? null : steps[index - 1].status, status: step.status, effectiveDate: toDbDate(step.effectiveDate), reason: step.reason }));
}

export async function seedUsers(prisma: PrismaClient): Promise<void> {
  for (const account of accounts) {
    const role = await prisma.role.findUnique({ where: { slug: account.roleSlug } });
    const department = await prisma.department.findUnique({ where: { code: account.departmentCode } });
    if (!role || !department) {
      throw new Error(`Missing role or department for ${account.email}`);
    }

    const existingUser = await prisma.user.findUnique({ where: { email: account.email } });
    if (!existingUser) {
      const passwordHash = await argon2.hash(account.password, { type: argon2.argon2id });
      await prisma.user.create({
        data: {
          email: account.email,
          passwordHash,
          roleId: role.id,
          employee: {
            create: {
              departmentId: department.id,
              employeeId: account.employeeId,
              firstName: account.firstName,
              lastName: account.lastName,
              email: account.email,
              phoneNumber: account.phoneNumber,
              designation: account.designation,
              joiningDate: toDbDate(account.joiningDate),
              employmentStatus: account.employmentStatus,
              statusHistory: { create: statusHistoryRows(account) },
            },
          },
        },
      });
      console.log(`inserted user ${account.email}`);
      continue;
    }

    const existingEmployee = await prisma.employee.findFirst({
      where: {
        OR: [{ userId: existingUser.id }, { email: account.email }, { employeeId: account.employeeId }],
      },
    });
    if (existingEmployee) {
      continue;
    }

    await prisma.employee.create({
      data: {
        userId: existingUser.id,
        departmentId: department.id,
        employeeId: account.employeeId,
        firstName: account.firstName,
        lastName: account.lastName,
        email: account.email,
        phoneNumber: account.phoneNumber,
        designation: account.designation,
        joiningDate: toDbDate(account.joiningDate),
        employmentStatus: account.employmentStatus,
        statusHistory: { create: statusHistoryRows(account) },
      },
    });
    console.log(`inserted employee ${account.employeeId}`);
  }
}

// Purpose: Insert development CEO/admin logins (each with an employee row) and plain employees without logins.
// Boundary: Matches on email / employeeId. Existing rows are not updated. Every user has an employee; not every employee has a user.
import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import { toDbDate } from "../../src/common/calendar";

type EmploymentStatus = "PERMANENT" | "CONTRACT" | "PROBATION" | "TERMINATED" | "RESIGNED";

type EmployeeSeed = {
  email: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  designation: string;
  joiningDate: string;
  employmentStatus: EmploymentStatus;
  statusHistory?: ReadonlyArray<{ status: EmploymentStatus; effectiveDate: string; reason: string }>;
  departmentCode: string;
};

type UserSeed = EmployeeSeed & {
  password: string;
  roleSlug: "CEO" | "ADMINISTRATOR";
};

// Logins for now: CEO and Administrator only.
export const loginAccounts: ReadonlyArray<UserSeed> = [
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
];

// Employees without a user account (no EMPLOYEE role for now).
export const employeesWithoutLogin: ReadonlyArray<EmployeeSeed> = [
  {
    email: "amina.shah@tw.local",
    employeeId: "TE2501003",
    firstName: "Amina",
    lastName: "Shah",
    phoneNumber: "+923001110003",
    designation: "Software Engineer",
    joiningDate: "2025-01-15",
    employmentStatus: "PERMANENT",
    statusHistory: [
      { status: "PROBATION", effectiveDate: "2025-01-15", reason: "Opening status" },
      { status: "PERMANENT", effectiveDate: "2025-04-15", reason: "Probation completed" },
    ],
    departmentCode: "TE",
  },
  {
    email: "bilal.ahmed@tw.local",
    employeeId: "TE2501004",
    firstName: "Bilal",
    lastName: "Ahmed",
    phoneNumber: "+923001110004",
    designation: "QA Engineer",
    joiningDate: "2025-02-03",
    employmentStatus: "PERMANENT",
    statusHistory: [
      { status: "PROBATION", effectiveDate: "2025-02-03", reason: "Opening status" },
      { status: "PERMANENT", effectiveDate: "2025-05-05", reason: "Probation completed" },
    ],
    departmentCode: "TQ",
  },
  {
    email: "hira.malik@tw.local",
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

// All seeded employee profiles (with and without login) for attendance/salary seeders.
export const accounts: ReadonlyArray<EmployeeSeed> = [...loginAccounts, ...employeesWithoutLogin];

function statusHistoryRows(account: EmployeeSeed): { fromStatus: string | null; status: string; effectiveDate: Date; reason: string }[] {
  const steps = account.statusHistory ?? [{ status: account.employmentStatus, effectiveDate: account.joiningDate, reason: "Opening status" }];
  return steps.map((step, index) => ({
    fromStatus: index === 0 ? null : steps[index - 1]!.status,
    status: step.status,
    effectiveDate: toDbDate(step.effectiveDate),
    reason: step.reason,
  }));
}

function employeeCreateData(account: EmployeeSeed, departmentId: string, userId?: string) {
  return {
    ...(userId ? { userId } : {}),
    departmentId,
    employeeId: account.employeeId,
    firstName: account.firstName,
    lastName: account.lastName,
    email: account.email,
    phoneNumber: account.phoneNumber,
    designation: account.designation,
    joiningDate: toDbDate(account.joiningDate),
    employmentStatus: account.employmentStatus,
    statusHistory: { create: statusHistoryRows(account) },
  };
}

export async function seedUsers(prisma: PrismaClient): Promise<void> {
  for (const account of loginAccounts) {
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
          employee: { create: employeeCreateData(account, department.id) },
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
      data: employeeCreateData(account, department.id, existingUser.id),
    });
    console.log(`inserted employee ${account.employeeId}`);
  }

  for (const account of employeesWithoutLogin) {
    const department = await prisma.department.findUnique({ where: { code: account.departmentCode } });
    if (!department) {
      throw new Error(`Missing department for ${account.employeeId}`);
    }
    const existing = await prisma.employee.findFirst({
      where: { OR: [{ email: account.email }, { employeeId: account.employeeId }] },
    });
    if (existing) {
      continue;
    }
    await prisma.employee.create({
      data: employeeCreateData(account, department.id),
    });
    console.log(`inserted employee ${account.employeeId} (no login)`);
  }
}

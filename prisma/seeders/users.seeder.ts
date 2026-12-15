// Purpose: Insert the development users and their employee rows.
// Boundary: Matches on email. An existing user is not updated, including the password. mustChangePassword stays at the database default.
import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";

const accounts: ReadonlyArray<{
  email: string;
  password: string;
  roleSlug: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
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
    departmentCode: "TE",
  },
];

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
      },
    });
    console.log(`inserted employee ${account.employeeId}`);
  }
}

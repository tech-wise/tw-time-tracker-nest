// Purpose: Insert the company roster from the employee seed sheet, plus CEO and administrator logins.
// Boundary: Matches on email / employeeId. Existing rows are not updated. Every user has an employee (same email); not every employee has a user.
import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import { toDbDate } from "../../src/common/calendar";

type EmploymentStatus = "PERMANENT" | "CONTRACT" | "PROBATION" | "TERMINATED" | "RESIGNED";

type EmployeeSeed = {
  email: string;
  employeeId: string;
  /** Machine user ID on the attendance device; stable across re-seed (skipped rows are not updated). */
  employeeNumber: number;
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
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

export const loginAccounts: ReadonlyArray<UserSeed> = [
  {
    email: "faisal@technologywisdom.com",
    password: "TechnologyWisdom@123",
    roleSlug: "CEO",
    employeeId: "TW0200001",
    employeeNumber: 1,
    firstName: "M Faisal",
    lastName: "Nisar",
    phoneNumber: "+923335171931",
    designation: "Chief Executive",
    joiningDate: "2002-01-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TW",
  },
  {
    email: "admin@technologywisdom.com",
    password: "Admin@123456",
    roleSlug: "ADMINISTRATOR",
    employeeId: "TA2306001",
    employeeNumber: 2,
    firstName: "Zohaib",
    lastName: "Hussain",
    phoneNumber: "+923111375877",
    designation: "Admin & Operations Officer",
    joiningDate: "2023-06-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TA",
  },
];

export const employeesWithoutLogin: ReadonlyArray<EmployeeSeed> = [
  {
    email: "hafiz.kamran@technologywisdom.com",
    employeeId: "TE1301001",
    employeeNumber: 3,
    firstName: "Hafiz",
    lastName: "Kamran",
    phoneNumber: "+923234222045",
    designation: "Head of Engineering",
    joiningDate: "2013-04-23",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "shehroz@technologywisdom.com",
    employeeId: "TE2101002",
    employeeNumber: 4,
    firstName: "Syed Shehroz",
    lastName: "Sohail",
    phoneNumber: "+923234358258",
    designation: "Technical Lead",
    joiningDate: "2021-07-26",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "khuramafzal@gmail.com",
    employeeId: "TE0401003",
    employeeNumber: 5,
    firstName: "Khurram",
    lastName: "Afzal",
    phoneNumber: "+923335400781",
    designation: "Lead AI Engineer",
    joiningDate: "2025-06-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "usamakhalid@technologywisdom.com",
    employeeId: "TE2201004",
    employeeNumber: 6,
    firstName: "Usama",
    lastName: "Khalid",
    phoneNumber: "+923150220276",
    designation: "Lead Software Engineer",
    joiningDate: "2022-04-05",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "shoaibnadeem643@gmail.com",
    employeeId: "TE2101005",
    employeeNumber: 7,
    firstName: "M Shoaib",
    lastName: "Nadeem",
    phoneNumber: "+923097324720",
    designation: "Senior Software Engineer",
    joiningDate: "2021-11-09",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "hussainmirza@technologywisdom.com",
    employeeId: "TE2301006",
    employeeNumber: 8,
    firstName: "Hussain",
    lastName: "Mirza",
    phoneNumber: "+923054078860",
    designation: "Software Engineer",
    joiningDate: "2023-11-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "abdulllahdilshad@technologywisdom.com",
    employeeId: "TE2501007",
    employeeNumber: 9,
    firstName: "Abdullah",
    lastName: "Dilshad",
    phoneNumber: "+923265841571",
    designation: "Junior Software Engineer",
    joiningDate: "2025-04-29",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "sameer@technologywisdom.com",
    employeeId: "TE2301008",
    employeeNumber: 10,
    firstName: "Zain",
    lastName: "Ul Abdin",
    phoneNumber: "+923296107554",
    designation: "Full-Stack Engineer",
    joiningDate: "2023-05-20",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "saad@technologywisdom.com",
    employeeId: "TE2501009",
    employeeNumber: 11,
    firstName: "Saad",
    lastName: "Ali",
    phoneNumber: "+923225549819",
    designation: "Full-Stack Engineer",
    joiningDate: "2025-07-17",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "umerfarooq.web.dev@gmail.com",
    employeeId: "TE2501010",
    employeeNumber: 12,
    firstName: "M Umer",
    lastName: "Farooq",
    phoneNumber: "+923054079045",
    designation: "Full-Stack Engineer",
    joiningDate: "2025-08-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TE",
  },
  {
    email: "usmamameen@technologywisdom.com",
    employeeId: "TD1402001",
    employeeNumber: 13,
    firstName: "Usman",
    lastName: "Ameen",
    phoneNumber: "+923111477477",
    designation: "Head of Design",
    joiningDate: "2014-01-30",
    employmentStatus: "PERMANENT",
    departmentCode: "TD",
  },
  {
    email: "bilalali@technologywisdom.com",
    employeeId: "TD1202002",
    employeeNumber: 14,
    firstName: "Bilal",
    lastName: "Ali",
    phoneNumber: "+923144994549",
    designation: "Senior UI/UX Designer",
    joiningDate: "2012-01-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TD",
  },
  {
    email: "muhammad.aftab@technologywisdom.com",
    employeeId: "TD1402003",
    employeeNumber: 15,
    firstName: "Aftab",
    lastName: "Imtiaz",
    phoneNumber: "+923364034470",
    designation: "Senior UI/UX Designer",
    joiningDate: "2014-07-10",
    employmentStatus: "PERMANENT",
    departmentCode: "TD",
  },
  {
    email: "haiderirshad@technologywisdom.com",
    employeeId: "TD2402004",
    employeeNumber: 16,
    firstName: "Haider",
    lastName: "Irshad",
    phoneNumber: "+923184264923",
    designation: "UI/UX Designer",
    joiningDate: "2024-02-26",
    employmentStatus: "PERMANENT",
    departmentCode: "TD",
  },
  {
    email: "ismailnadeem@technologywisdom.com",
    employeeId: "TD2402005",
    employeeNumber: 17,
    firstName: "Ismail",
    lastName: "Nadeem",
    phoneNumber: "+923231430337",
    designation: "UI/UX Designer",
    joiningDate: "2024-03-06",
    employmentStatus: "PERMANENT",
    departmentCode: "TD",
  },
  {
    email: "nabeela@technologywisdom.com",
    employeeId: "TD2402006",
    employeeNumber: 18,
    firstName: "Nabeela",
    lastName: "Syed",
    phoneNumber: "+923334395854",
    designation: "Visual Designer",
    joiningDate: "2024-02-09",
    employmentStatus: "PERMANENT",
    departmentCode: "TD",
  },
  {
    email: "nazish@technologywisdom.com",
    employeeId: "TD2402007",
    employeeNumber: 19,
    firstName: "Nazish",
    lastName: "Mansha",
    phoneNumber: "+923133765021",
    designation: "Visual Designer",
    joiningDate: "2024-06-03",
    employmentStatus: "PERMANENT",
    departmentCode: "TD",
  },
  {
    email: "muhammadasad@technologywisdom.com",
    employeeId: "TD2402008",
    employeeNumber: 20,
    firstName: "Muhammad",
    lastName: "Asad",
    phoneNumber: "+923176015537",
    designation: "Visual Designer",
    joiningDate: "2024-09-13",
    employmentStatus: "PERMANENT",
    departmentCode: "TD",
  },
  {
    email: "imran@technologwisdom.com",
    employeeId: "TM1403001",
    employeeNumber: 21,
    firstName: "Imran",
    lastName: "Shafi",
    phoneNumber: "+923336223008",
    designation: "Head of Marketing & Communications",
    joiningDate: "2022-08-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TM",
  },
  {
    email: "bilalzaheer@technologywisdom.com",
    employeeId: "TM2403002",
    employeeNumber: 22,
    firstName: "Bilal",
    lastName: "Zaheer",
    phoneNumber: "+923046116021",
    designation: "Senior SEO Specialist",
    joiningDate: "2024-03-25",
    employmentStatus: "PERMANENT",
    departmentCode: "TM",
  },
  {
    email: "kashafmaheer11@gmail.com",
    employeeId: "TM2503003",
    employeeNumber: 23,
    firstName: "Kashaf",
    lastName: "Maheer",
    phoneNumber: "+923374868689",
    designation: "SEO Specialist",
    joiningDate: "2025-03-01",
    employmentStatus: "PERMANENT",
    departmentCode: "TM",
  },
  {
    email: "fatima@technologywisdom.com",
    employeeId: "TQ2304001",
    employeeNumber: 24,
    firstName: "Fatima",
    lastName: "Zahid",
    phoneNumber: "+923116382122",
    designation: "Technical Content & Communications Expert",
    joiningDate: "2023-09-11",
    employmentStatus: "PERMANENT",
    departmentCode: "TQ",
  },
  {
    email: "khadijaismail@technologywisdom.com",
    employeeId: "TQ2504002",
    employeeNumber: 25,
    firstName: "Khadija Muhammad",
    lastName: "Ismail",
    phoneNumber: "+923433354651",
    designation: "Senior SQA Engineer",
    joiningDate: "2025-05-05",
    employmentStatus: "PERMANENT",
    departmentCode: "TQ",
  },
  {
    email: "alizafar@technologywisdom.com",
    employeeId: "TQ2504003",
    employeeNumber: 26,
    firstName: "Ali",
    lastName: "Zafar",
    phoneNumber: "+923342221093",
    designation: "SQA Engineer",
    joiningDate: "2025-08-11",
    employmentStatus: "PERMANENT",
    departmentCode: "TQ",
  },
  {
    email: "hamidhassanr@gmail.com",
    employeeId: "TC2505001",
    employeeNumber: 27,
    firstName: "Hamid",
    lastName: "Hassan",
    phoneNumber: "+923334359701",
    designation: "Lead ISO Consultant",
    joiningDate: "2025-03-01",
    employmentStatus: "CONTRACT",
    departmentCode: "TC",
  },
  {
    email: "notavailable@test.com",
    employeeId: "TA1206002",
    employeeNumber: 28,
    firstName: "Muhammad",
    lastName: "Ramzan",
    phoneNumber: "+923005312699",
    designation: "Office Operations Assistant",
    joiningDate: "2012-05-22",
    employmentStatus: "PERMANENT",
    departmentCode: "TA",
  },
  {
    email: "alibhattialibhatti605@gmail.com",
    employeeId: "TA1206003",
    employeeNumber: 29,
    firstName: "Muhammad",
    lastName: "Zaman",
    phoneNumber: "+923054364498",
    designation: "Office Operations Assistant",
    joiningDate: "2026-11-16",
    employmentStatus: "PERMANENT",
    departmentCode: "TA",
  },
];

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

function employeeCreateData(account: EmployeeSeed, departmentId: string) {
  return {
    departmentId,
    employeeId: account.employeeId,
    employeeNumber: account.employeeNumber,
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

    const existingEmployee = await prisma.employee.findFirst({
      where: { OR: [{ email: account.email }, { employeeId: account.employeeId }] },
    });
    const existingUser = await prisma.user.findUnique({ where: { email: account.email } });
    if (existingEmployee && existingUser) {
      continue;
    }

    if (!existingEmployee) {
      const passwordHash = await argon2.hash(account.password, { type: argon2.argon2id });
      await prisma.employee.create({
        data: {
          ...employeeCreateData(account, department.id),
          user: {
            create: {
              passwordHash,
              roleId: role.id,
            },
          },
        },
      });
      console.log(`inserted user ${account.email}`);
      continue;
    }

    if (!existingUser) {
      const passwordHash = await argon2.hash(account.password, { type: argon2.argon2id });
      await prisma.user.create({
        data: {
          email: existingEmployee.email,
          passwordHash,
          roleId: role.id,
        },
      });
      console.log(`inserted login for ${account.email}`);
    }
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

  // Keep the autoincrement sequence ahead of explicitly seeded numbers (and any manual rows).
  await prisma.$executeRaw`
    SELECT setval(
      '"employees_employee_number_seq"',
      COALESCE((SELECT MAX("employee_number") FROM "employees"), 0) + 1,
      false
    )
  `;
}

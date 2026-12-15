// Purpose: Insert one development salary rate per seeded employee, starting on the joining date and set by the CEO account.
// Boundary: Insert-only. An employee that already has any rate keeps its history untouched. No payroll periods are seeded: create them with POST /payroll-periods.
import { PrismaClient } from "@prisma/client";
import { toDbDate } from "../../src/common/calendar";
import { accounts } from "./users.seeder";

const CURRENCY_CODE = "PKR";

const monthlyAmounts: Readonly<Record<string, string>> = {
  TE2501001: "500000.00",
  TE2501002: "120000.00",
  TE2501003: "150000.00",
  TE2501004: "110000.00",
  TE2501005: "90000.00",
  TE2501006: "70000.00",
  TE2501007: "200000.00",
};

export async function seedSalaryRates(prisma: PrismaClient): Promise<void> {
  const ceo = await prisma.user.findFirst({ where: { role: { slug: "CEO" } }, orderBy: { createdAt: "asc" } });
  if (!ceo) {
    throw new Error("Missing a CEO user to set the salary rates");
  }
  let inserted = 0;
  for (const account of accounts) {
    const amount = monthlyAmounts[account.employeeId];
    const employee = await prisma.employee.findUnique({ where: { employeeId: account.employeeId } });
    if (!amount || !employee) {
      continue;
    }
    if ((await prisma.salaryRate.count({ where: { employeeId: employee.id } })) > 0) {
      continue;
    }
    await prisma.salaryRate.create({
      data: { employeeId: employee.id, amount, currencyCode: CURRENCY_CODE, effectiveFrom: toDbDate(account.joiningDate), setByUserId: ceo.id },
    });
    inserted += 1;
  }
  console.log(`inserted ${inserted} salary rates`);
}

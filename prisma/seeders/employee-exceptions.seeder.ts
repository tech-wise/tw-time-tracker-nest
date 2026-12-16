// Purpose: Seed permanent SKIP_PAYROLL for the CEO (Faisal Nisar) so payroll does not calculate a payslip.
// Boundary: Matches on employee email. Existing exception rows are not updated.
import { PrismaClient } from "@prisma/client";
import { toDbDate } from "../../src/common/calendar";

export async function seedEmployeeExceptions(prisma: PrismaClient): Promise<void> {
  const ceo = await prisma.employee.findUnique({ where: { email: "faisal.nisar@tw.local" } });
  if (!ceo) {
    return;
  }
  const existing = await prisma.employeeException.findFirst({
    where: { employeeId: ceo.id, type: "SKIP_PAYROLL", endsOn: null },
  });
  if (existing) {
    return;
  }
  await prisma.employeeException.create({
    data: {
      employeeId: ceo.id,
      type: "SKIP_PAYROLL",
      startsOn: toDbDate("2025-01-01"),
      endsOn: null,
      note: "CEO — salary handled outside payroll",
      createdById: null,
    },
  });
}

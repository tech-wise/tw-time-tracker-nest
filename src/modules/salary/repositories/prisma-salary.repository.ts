// Purpose: Persist salary rates, payroll periods, and payslips in PostgreSQL.
// Boundary: Turns a unique violation into ConflictError and a missing row into NotFoundError. Amounts leave as two-decimal strings. Reads the employee's name for payslips and joins nothing else.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate, addDays } from "../../../common/calendar";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { isRecordMissing, isUniqueViolation } from "../../../database/prisma-errors";
import { PrismaService } from "../../../database/prisma.service";
import { NewPayslip, NewSalaryRate, PayrollPeriodView, PayrollStatus, PayslipView, SalaryRateView } from "../types";
import { SalaryRepository } from "./salary.repository";

const withPayslipCount = { _count: { select: { payslips: true } } } satisfies Prisma.PayrollPeriodInclude;
const withPayslipOwners = {
  employee: { select: { id: true, employeeId: true, firstName: true, lastName: true } },
  period: { select: { year: true, month: true } },
} satisfies Prisma.PayslipInclude;

type PeriodRow = Prisma.PayrollPeriodGetPayload<{ include: typeof withPayslipCount }>;
type PayslipRow = Prisma.PayslipGetPayload<{ include: typeof withPayslipOwners }>;

function rateView(row: Prisma.SalaryRateGetPayload<object>): SalaryRateView {
  return {
    id: row.id,
    employeeId: row.employeeId,
    amount: row.amount.toFixed(2),
    currencyCode: row.currencyCode,
    effectiveFrom: fromDbDate(row.effectiveFrom),
    effectiveTo: row.effectiveTo ? fromDbDate(row.effectiveTo) : null,
    setByUserId: row.setByUserId,
    createdAt: row.createdAt.toISOString(),
  };
}

function periodView(row: PeriodRow): PayrollPeriodView {
  return {
    id: row.id,
    year: row.year,
    month: row.month,
    status: row.status as PayrollStatus,
    payslipCount: row._count.payslips,
    finalizedAt: row.finalizedAt ? row.finalizedAt.toISOString() : null,
    finalizedById: row.finalizedById,
    createdAt: row.createdAt.toISOString(),
  };
}

function payslipView(row: PayslipRow): PayslipView {
  return {
    id: row.id,
    employee: row.employee,
    payrollPeriodId: row.payrollPeriodId,
    year: row.period.year,
    month: row.period.month,
    salaryRateId: row.salaryRateId,
    baseAmount: row.baseAmount.toFixed(2),
    currencyCode: row.currencyCode,
    workingDays: row.workingDays.toNumber(),
    payableDays: row.payableDays.toNumber(),
    unpaidDays: row.unpaidDays.toNumber(),
    extraDays: row.extraDays.toNumber(),
    netAmount: row.netAmount.toFixed(2),
    calculatedAt: row.calculatedAt.toISOString(),
  };
}

function payslipData(periodId: string, calculatedAt: Date, payslip: NewPayslip): Prisma.PayslipCreateManyInput {
  return { ...payslip, payrollPeriodId: periodId, calculatedAt };
}

@Injectable()
export class PrismaSalaryRepository extends SalaryRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  // Newest start date first.
  async listRates(employeeId: string): Promise<SalaryRateView[]> {
    const rows = await this.prisma.salaryRate.findMany({ where: { employeeId }, orderBy: { effectiveFrom: "desc" } });
    return rows.map(rateView);
  }

  // The partial unique index allows at most one such row per employee.
  async findOpenRate(employeeId: string): Promise<SalaryRateView | null> {
    const row = await this.prisma.salaryRate.findFirst({ where: { employeeId, effectiveTo: null } });
    return row ? rateView(row) : null;
  }

  // Two writers racing to open a rate hit the unique index, and the loser gets ConflictError.
  async replaceRate(input: NewSalaryRate): Promise<SalaryRateView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.salaryRate.updateMany({
          where: { employeeId: input.employeeId, effectiveTo: null },
          data: { effectiveTo: toDbDate(addDays(input.effectiveFrom, -1)) },
        });
        const row = await tx.salaryRate.create({
          data: {
            employeeId: input.employeeId,
            amount: input.amount,
            currencyCode: input.currencyCode,
            effectiveFrom: toDbDate(input.effectiveFrom),
            setByUserId: input.setByUserId,
          },
        });
        return rateView(row);
      });
    } catch (error) {
      throw this.translate(error);
    }
  }

  // Started on or before the date, and not ended before it.
  async findRatesOn(employeeIds: string[], date: string): Promise<SalaryRateView[]> {
    const day = toDbDate(date);
    const rows = await this.prisma.salaryRate.findMany({
      where: { employeeId: { in: employeeIds }, effectiveFrom: { lte: day }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: day } }] },
    });
    return rows.map(rateView);
  }

  async listPeriods(): Promise<PayrollPeriodView[]> {
    const rows = await this.prisma.payrollPeriod.findMany({ include: withPayslipCount, orderBy: [{ year: "desc" }, { month: "desc" }] });
    return rows.map(periodView);
  }

  async findPeriod(id: string): Promise<PayrollPeriodView | null> {
    const row = await this.prisma.payrollPeriod.findUnique({ where: { id }, include: withPayslipCount });
    return row ? periodView(row) : null;
  }

  async findPeriodByMonth(year: number, month: number): Promise<PayrollPeriodView | null> {
    const row = await this.prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } }, include: withPayslipCount });
    return row ? periodView(row) : null;
  }

  // A second period for the same month hits the unique key and becomes ConflictError.
  async createPeriod(year: number, month: number, payslips: NewPayslip[], calculatedAt: Date): Promise<PayrollPeriodView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const period = await tx.payrollPeriod.create({ data: { year, month } });
        await tx.payslip.createMany({ data: payslips.map((payslip) => payslipData(period.id, calculatedAt, payslip)) });
        return periodView(await tx.payrollPeriod.findUniqueOrThrow({ where: { id: period.id }, include: withPayslipCount }));
      });
    } catch (error) {
      throw this.translate(error);
    }
  }

  // The status is read inside the transaction, so a period finalized a moment ago is not overwritten.
  async replacePayslips(periodId: string, payslips: NewPayslip[], calculatedAt: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const period = await tx.payrollPeriod.findUnique({ where: { id: periodId } });
      if (!period) {
        throw new NotFoundError("Payroll period");
      }
      if (period.status !== "DRAFT") {
        throw new ConflictError("The payroll period is finalized and cannot be recalculated");
      }
      await tx.payslip.deleteMany({ where: { payrollPeriodId: periodId } });
      await tx.payslip.createMany({ data: payslips.map((payslip) => payslipData(periodId, calculatedAt, payslip)) });
    });
  }

  async upsertPayslip(periodId: string, payslip: NewPayslip, calculatedAt: Date): Promise<PayslipView> {
    return this.prisma.$transaction(async (tx) => {
      const period = await tx.payrollPeriod.findUnique({ where: { id: periodId } });
      if (!period) {
        throw new NotFoundError("Payroll period");
      }
      if (period.status !== "DRAFT") {
        throw new ConflictError("The payroll period is finalized and cannot be recalculated");
      }
      await tx.payslip.deleteMany({ where: { payrollPeriodId: periodId, employeeId: payslip.employeeId } });
      const created = await tx.payslip.create({ data: payslipData(periodId, calculatedAt, payslip), include: withPayslipOwners });
      return payslipView(created);
    });
  }

  // The update matches only a DRAFT, so two finalize calls cannot both succeed.
  async finalizePeriod(periodId: string, userId: string, finalizedAt: Date): Promise<PayrollPeriodView> {
    const updated = await this.prisma.payrollPeriod.updateMany({
      where: { id: periodId, status: "DRAFT" },
      data: { status: "FINALIZED", finalizedAt, finalizedById: userId },
    });
    if (updated.count === 0) {
      throw new ConflictError("The payroll period is already finalized");
    }
    return periodView(await this.prisma.payrollPeriod.findUniqueOrThrow({ where: { id: periodId }, include: withPayslipCount }));
  }

  async listPayslips(periodId: string): Promise<PayslipView[]> {
    const rows = await this.prisma.payslip.findMany({ where: { payrollPeriodId: periodId }, include: withPayslipOwners, orderBy: { employee: { employeeId: "asc" } } });
    return rows.map(payslipView);
  }

  async listPayslipsForEmployee(employeeId: string): Promise<PayslipView[]> {
    const rows = await this.prisma.payslip.findMany({ where: { employeeId }, include: withPayslipOwners, orderBy: [{ period: { year: "desc" } }, { period: { month: "desc" } }] });
    return rows.map(payslipView);
  }

  async findPayslip(periodId: string, employeeId: string): Promise<PayslipView | null> {
    const row = await this.prisma.payslip.findUnique({
      where: { employeeId_payrollPeriodId: { employeeId, payrollPeriodId: periodId } },
      include: withPayslipOwners,
    });
    return row ? payslipView(row) : null;
  }

  // Maps Prisma failures to domain errors and passes everything else through.
  private translate(error: unknown): unknown {
    if (isUniqueViolation(error)) {
      return new ConflictError("The record already exists or changed at the same moment. Read it again and retry");
    }
    if (isRecordMissing(error)) {
      return new NotFoundError("Record");
    }
    return error;
  }
}

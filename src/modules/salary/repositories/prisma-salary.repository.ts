// Purpose: Persist salary rates, payroll periods, and payslips in PostgreSQL.
// Boundary: Turns a unique violation into ConflictError and a missing row into NotFoundError. Amounts leave as two-decimal strings. Reads the employee's name for payslips and joins nothing else.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate, addDays } from "../../../common/calendar";
import { ConflictError, NotFoundError } from "../../../common/domain-errors";
import { isRecordMissing, isUniqueViolation } from "../../../database/prisma-errors";
import { PrismaService } from "../../../database/prisma.service";
import { CheckedCalculation, FullCalculation, NewPayslip, NewSalaryRate, PayrollPeriodView, PayrollStatus, PayslipView, SalaryRateView, SkippedEmployee, SkipReason } from "../types";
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

// Locks the period row until the transaction ends, so recalculation, single payslips, and finalizing run one at a time.
async function lockPeriod(tx: Prisma.TransactionClient, periodId: string): Promise<{ status: string; fingerprint: string | null }> {
  const rows = await tx.$queryRaw<{ status: string; fingerprint: string | null }[]>`
    SELECT "status", "calculation_fingerprint" AS "fingerprint" FROM "payroll_periods" WHERE "id" = ${periodId}::uuid FOR UPDATE
  `;
  const row = rows[0];
  if (!row) {
    throw new NotFoundError("Payroll period");
  }
  return row;
}

async function lockDraft(tx: Prisma.TransactionClient, periodId: string): Promise<void> {
  if ((await lockPeriod(tx, periodId)).status !== "DRAFT") {
    throw new ConflictError("The payroll period is finalized and cannot be recalculated");
  }
}

async function writeSkipped(tx: Prisma.TransactionClient, periodId: string, full: FullCalculation): Promise<void> {
  await tx.payrollSkippedEmployee.deleteMany({ where: { payrollPeriodId: periodId } });
  await tx.payrollSkippedEmployee.createMany({
    data: full.skipped.map((entry) => ({ payrollPeriodId: periodId, employeeId: entry.employeeId, reason: entry.reason })),
  });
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
  async createPeriod(year: number, month: number, payslips: NewPayslip[], calculatedAt: Date, full?: FullCalculation): Promise<PayrollPeriodView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const period = await tx.payrollPeriod.create({ data: { year, month, calculationFingerprint: full?.fingerprint ?? null } });
        await tx.payslip.createMany({ data: payslips.map((payslip) => payslipData(period.id, calculatedAt, payslip)) });
        if (full) {
          await writeSkipped(tx, period.id, full);
        }
        return periodView(await tx.payrollPeriod.findUniqueOrThrow({ where: { id: period.id }, include: withPayslipCount }));
      });
    } catch (error) {
      throw this.translate(error);
    }
  }

  async replacePayslips(periodId: string, payslips: NewPayslip[], calculatedAt: Date, full: FullCalculation): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await lockDraft(tx, periodId);
        await tx.payslip.deleteMany({ where: { payrollPeriodId: periodId } });
        await tx.payslip.createMany({ data: payslips.map((payslip) => payslipData(periodId, calculatedAt, payslip)) });
        await writeSkipped(tx, periodId, full);
        await tx.payrollPeriod.update({ where: { id: periodId }, data: { calculationFingerprint: full.fingerprint } });
      });
    } catch (error) {
      throw this.translate(error);
    }
  }

  async upsertPayslip(periodId: string, payslip: NewPayslip, calculatedAt: Date): Promise<PayslipView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockDraft(tx, periodId);
        await tx.payslip.deleteMany({ where: { payrollPeriodId: periodId, employeeId: payslip.employeeId } });
        await tx.payrollSkippedEmployee.deleteMany({ where: { payrollPeriodId: periodId, employeeId: payslip.employeeId } });
        const created = await tx.payslip.create({ data: payslipData(periodId, calculatedAt, payslip), include: withPayslipOwners });
        return payslipView(created);
      });
    } catch (error) {
      throw this.translate(error);
    }
  }

  async findCalculationFingerprint(periodId: string): Promise<string | null> {
    const row = await this.prisma.payrollPeriod.findUnique({ where: { id: periodId }, select: { calculationFingerprint: true } });
    return row?.calculationFingerprint ?? null;
  }

  async finalizePeriod(periodId: string, userId: string, finalizedAt: Date, checked: CheckedCalculation): Promise<PayrollPeriodView> {
    return this.prisma.$transaction(async (tx) => {
      const period = await lockPeriod(tx, periodId);
      if (period.status !== "DRAFT") {
        throw new ConflictError("The payroll period is already finalized");
      }
      const payslips = await tx.payslip.findMany({ where: { payrollPeriodId: periodId }, select: { id: true } });
      const expected = new Set(checked.payslipIds);
      const samePayslips = payslips.length === expected.size && payslips.every((payslip) => expected.has(payslip.id));
      if (period.fingerprint !== checked.fingerprint || !samePayslips) {
        throw new ConflictError("The payroll period changed while it was being finalized. Review it and try again");
      }
      const updated = await tx.payrollPeriod.update({
        where: { id: periodId },
        data: { status: "FINALIZED", finalizedAt, finalizedById: userId },
        include: withPayslipCount,
      });
      return periodView(updated);
    });
  }

  async listSkipped(periodId: string): Promise<SkippedEmployee[]> {
    const rows = await this.prisma.payrollSkippedEmployee.findMany({
      where: { payrollPeriodId: periodId },
      include: { employee: { select: { id: true, employeeId: true, firstName: true, lastName: true } } },
      orderBy: { employee: { employeeId: "asc" } },
    });
    return rows.map((row) => ({ employee: row.employee, reason: row.reason as SkipReason }));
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

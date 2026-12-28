import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { PrismaService } from "../../../database/prisma.service";
import { CompanyHolidayView, UpsertHolidayCommand } from "../types/holiday.types";
import { finalizedMonthError, HolidaysRepository } from "./holidays.repository";

type HolidayRow = {
  id: string;
  date: Date;
  name: string;
  createdAt: Date;
  updatedAt: Date;
};

function view(row: HolidayRow): CompanyHolidayView {
  return {
    id: row.id,
    date: fromDbDate(row.date),
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function monthOf(date: string): { year: number; month: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

// Shares the period row lock until the write commits, so the month cannot be finalized in between.
async function requireOpenPayrollMonth(tx: Prisma.TransactionClient, date: string): Promise<void> {
  const { year, month } = monthOf(date);
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT "status" FROM "payroll_periods" WHERE "year" = ${year} AND "month" = ${month} FOR SHARE
  `;
  if (rows[0]?.status === "FINALIZED") {
    throw finalizedMonthError(date);
  }
}

@Injectable()
export class PrismaHolidaysRepository extends HolidaysRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async isPayrollMonthFinalized(date: string): Promise<boolean> {
    const period = await this.prisma.payrollPeriod.findUnique({ where: { year_month: monthOf(date) }, select: { status: true } });
    return period?.status === "FINALIZED";
  }

  async listInRange(from: string, to: string): Promise<CompanyHolidayView[]> {
    const rows = await this.prisma.companyHoliday.findMany({
      where: { date: { gte: toDbDate(from), lte: toDbDate(to) } },
      orderBy: { date: "asc" },
    });
    return rows.map(view);
  }

  async findByDate(date: string): Promise<CompanyHolidayView | null> {
    const row = await this.prisma.companyHoliday.findUnique({ where: { date: toDbDate(date) } });
    return row ? view(row) : null;
  }

  async upsert(command: UpsertHolidayCommand): Promise<{ holiday: CompanyHolidayView; created: boolean }> {
    const date = toDbDate(command.date);
    return this.prisma.$transaction(async (tx) => {
      await requireOpenPayrollMonth(tx, command.date);
      const existing = await tx.companyHoliday.findUnique({ where: { date } });
      const row = await tx.companyHoliday.upsert({
        where: { date },
        create: { date, name: command.name },
        update: { name: command.name },
      });
      return { holiday: view(row), created: existing === null };
    });
  }

  async deleteByDate(date: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await requireOpenPayrollMonth(tx, date);
      const result = await tx.companyHoliday.deleteMany({ where: { date: toDbDate(date) } });
      return result.count > 0;
    });
  }
}

import { Injectable } from "@nestjs/common";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { PrismaService } from "../../../database/prisma.service";
import { CompanyHolidayView, UpsertHolidayCommand } from "../types/holiday.types";
import { HolidaysRepository } from "./holidays.repository";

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

@Injectable()
export class PrismaHolidaysRepository extends HolidaysRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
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
    const existing = await this.prisma.companyHoliday.findUnique({ where: { date } });
    const row = await this.prisma.companyHoliday.upsert({
      where: { date },
      create: { date, name: command.name },
      update: { name: command.name },
    });
    return { holiday: view(row), created: existing === null };
  }

  async deleteByDate(date: string): Promise<boolean> {
    const result = await this.prisma.companyHoliday.deleteMany({ where: { date: toDbDate(date) } });
    return result.count > 0;
  }
}

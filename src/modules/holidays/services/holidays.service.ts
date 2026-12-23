// Purpose: Company holiday calendar for expected working days and Extra Day detection.
// Boundary: CRUD + range lookups as a Set of YYYY-MM-DD. Does not know attendance or payroll.
import { Injectable } from "@nestjs/common";
import { isRealDate } from "../../../common/calendar";
import { InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { HolidaysRepository } from "../repositories/holidays.repository";
import { CompanyHolidayView, UpsertHolidayCommand } from "../types/holiday.types";

@Injectable()
export class HolidaysService {
  constructor(private readonly holidays: HolidaysRepository) {}

  listInRange(from: string, to: string): Promise<CompanyHolidayView[]> {
    return this.holidays.listInRange(from, to);
  }

  async holidaySetInRange(from: string, to: string): Promise<ReadonlySet<string>> {
    const rows = await this.holidays.listInRange(from, to);
    return new Set(rows.map((row) => row.date));
  }

  upsert(command: UpsertHolidayCommand): Promise<{ holiday: CompanyHolidayView; created: boolean }> {
    return this.holidays.upsert({ date: command.date, name: command.name.trim() });
  }

  async remove(date: string): Promise<void> {
    if (!isRealDate(date)) {
      throw new InvalidInputError([{ field: "date", message: "date must be a real date written as YYYY-MM-DD" }]);
    }
    const deleted = await this.holidays.deleteByDate(date);
    if (!deleted) {
      throw new NotFoundError("Holiday");
    }
  }
}

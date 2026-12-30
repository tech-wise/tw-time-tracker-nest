// Purpose: Company holiday calendar for expected working days and Extra Day detection.
// Boundary: CRUD + range lookups as a Set of YYYY-MM-DD. Edits follow the attendance edit deadline and are refused in a finalized payroll month. Future holidays are allowed.
import { Injectable } from "@nestjs/common";
import { MachineAttendanceRulesService } from "../../attendance/services/machine-attendance-rules.service";
import { isRealDate } from "../../../common/calendar";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { isPastUnmarkedEditDeadline, unmarkedEditDeadline } from "../../attendance/services/unmarked-lock";
import { finalizedMonthError, HolidaysRepository } from "../repositories/holidays.repository";
import { CompanyHolidayView, UpsertHolidayCommand } from "../types/holiday.types";

@Injectable()
export class HolidaysService {
  constructor(
    private readonly holidays: HolidaysRepository,
    private readonly calendar: CompanyCalendar,
    private readonly machineRules: MachineAttendanceRulesService,
  ) {}

  listInRange(from: string, to: string): Promise<CompanyHolidayView[]> {
    return this.holidays.listInRange(from, to);
  }

  async holidaySetInRange(from: string, to: string): Promise<ReadonlySet<string>> {
    const rows = await this.holidays.listInRange(from, to);
    return new Set(rows.map((row) => row.date));
  }

  async upsert(command: UpsertHolidayCommand): Promise<{ holiday: CompanyHolidayView; created: boolean }> {
    await this.requireEditable(command.date);
    return this.holidays.upsert({ date: command.date, name: command.name.trim() });
  }

  async remove(date: string): Promise<void> {
    if (!isRealDate(date)) {
      throw new InvalidInputError([{ field: "date", message: "date must be a real date written as YYYY-MM-DD" }]);
    }
    await this.requireEditable(date);
    const deleted = await this.holidays.deleteByDate(date);
    if (!deleted) {
      throw new NotFoundError("Holiday");
    }
  }

  private async requireEditable(date: string): Promise<void> {
    const graceDay = this.machineRules.get().editDeadlineDay;
    if (isPastUnmarkedEditDeadline(date, this.calendar.today(), graceDay)) {
      throw new ConflictError(`Holidays for ${date.slice(0, 7)} are locked after ${unmarkedEditDeadline(date, graceDay)}`);
    }
    if (await this.holidays.isPayrollMonthFinalized(date)) {
      throw finalizedMonthError(date);
    }
  }
}

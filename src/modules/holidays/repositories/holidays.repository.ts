import { ConflictError } from "../../../common/domain-errors";
import { UpsertHolidayCommand, CompanyHolidayView } from "../types/holiday.types";

export function finalizedMonthError(date: string): ConflictError {
  return new ConflictError(`Payroll for ${date.slice(0, 7)} is finalized, so its holidays cannot be changed`);
}

export abstract class HolidaysRepository {
  // True when the payroll period of the date's month is FINALIZED.
  abstract isPayrollMonthFinalized(date: string): Promise<boolean>;
  abstract listInRange(from: string, to: string): Promise<CompanyHolidayView[]>;
  abstract findByDate(date: string): Promise<CompanyHolidayView | null>;
  // Writes raise ConflictError when the date's payroll month is finalized.
  abstract upsert(command: UpsertHolidayCommand): Promise<{ holiday: CompanyHolidayView; created: boolean }>;
  abstract deleteByDate(date: string): Promise<boolean>;
}

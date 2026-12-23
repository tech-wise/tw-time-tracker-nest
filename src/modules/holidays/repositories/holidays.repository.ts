import { UpsertHolidayCommand, CompanyHolidayView } from "../types/holiday.types";

export abstract class HolidaysRepository {
  abstract listInRange(from: string, to: string): Promise<CompanyHolidayView[]>;
  abstract findByDate(date: string): Promise<CompanyHolidayView | null>;
  abstract upsert(command: UpsertHolidayCommand): Promise<{ holiday: CompanyHolidayView; created: boolean }>;
  abstract deleteByDate(date: string): Promise<boolean>;
}

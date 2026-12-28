// Purpose: List the database operations the salary services may call.
// Boundary: No SQL. PrismaSalaryRepository is the only implementation. Input shapes live in types/.
import { CheckedCalculation, FullCalculation, NewPayslip, NewSalaryRate, PayrollPeriodView, PayslipView, SalaryRateView, SkippedEmployee } from "../types";

export abstract class SalaryRepository {
  // Every rate of the employee, newest first.
  abstract listRates(employeeId: string): Promise<SalaryRateView[]>;
  // The rate with no end date, or null.
  abstract findOpenRate(employeeId: string): Promise<SalaryRateView | null>;
  // Closes the open rate the day before the new one starts and inserts the new rate, in one transaction.
  abstract replaceRate(input: NewSalaryRate): Promise<SalaryRateView>;
  // The rate in effect on the date for each of the employees. Employees without one are absent from the result.
  abstract findRatesOn(employeeIds: string[], date: string): Promise<SalaryRateView[]>;

  // Newest month first, each with its payslip count.
  abstract listPeriods(): Promise<PayrollPeriodView[]>;
  abstract findPeriod(id: string): Promise<PayrollPeriodView | null>;
  abstract findPeriodByMonth(year: number, month: number): Promise<PayrollPeriodView | null>;
  // Stores a new DRAFT period with its payslips in one transaction. Without `full`, the period has had no full calculation.
  abstract createPeriod(year: number, month: number, payslips: NewPayslip[], calculatedAt: Date, full?: FullCalculation): Promise<PayrollPeriodView>;
  // Replaces every payslip of a DRAFT period. A period that is no longer a DRAFT raises ConflictError.
  abstract replacePayslips(periodId: string, payslips: NewPayslip[], calculatedAt: Date, full: FullCalculation): Promise<void>;
  // Inserts or replaces one employee's payslip on a DRAFT period. A finalized period raises ConflictError.
  abstract upsertPayslip(periodId: string, payslip: NewPayslip, calculatedAt: Date): Promise<PayslipView>;
  // The fingerprint of the last full calculation, or null when none has run.
  abstract findCalculationFingerprint(periodId: string): Promise<string | null>;
  // Marks a DRAFT period FINALIZED. Raises ConflictError when it is not a DRAFT or no longer holds the checked calculation.
  abstract finalizePeriod(periodId: string, userId: string, finalizedAt: Date, checked: CheckedCalculation): Promise<PayrollPeriodView>;
  // Ordered by the business employee id.
  abstract listSkipped(periodId: string): Promise<SkippedEmployee[]>;
  // Ordered by the business employee id.
  abstract listPayslips(periodId: string): Promise<PayslipView[]>;
  // Newest month first.
  abstract listPayslipsForEmployee(employeeId: string): Promise<PayslipView[]>;
  // Null when that employee has no payslip in the period.
  abstract findPayslip(periodId: string, employeeId: string): Promise<PayslipView | null>;
}

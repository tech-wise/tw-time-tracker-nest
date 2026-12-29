// Purpose: Summarize the inputs of a full payroll calculation so finalizing can tell whether they changed.
// Boundary: Pure. Only data the period uses goes in, in a fixed order. Dates are YYYY-MM-DD strings.
import { createHash } from "node:crypto";
import { addDays, isNonWorkingDay } from "../../../common/calendar";
import { AttendanceStatus } from "../../attendance/types";
import { EmploymentInterval } from "../../employees/employment-intervals";
import { NewPayslip, PayslipView, SalaryRateView } from "../types";

export type FingerprintEmployee = {
  employeeId: string;
  employment: readonly EmploymentInterval[];
  rate: Pick<SalaryRateView, "id" | "amount" | "currencyCode"> | undefined;
  marks: ReadonlyMap<string, AttendanceStatus>;
  optionalDays: ReadonlySet<string>;
  excluded: boolean;
};

export type FingerprintInput = {
  // The window of days the calculation reads, including the sandwich padding.
  from: string;
  to: string;
  holidays: ReadonlySet<string>;
  employees: readonly FingerprintEmployee[];
};

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Employment outside the window does not affect the period, so it is cut off.
function clip(employment: readonly EmploymentInterval[], from: string, to: string): [string, string][] {
  const end = addDays(to, 1);
  return employment
    .filter((interval) => interval.from <= to && (interval.until === null || interval.until > from))
    .map((interval) => [interval.from < from ? from : interval.from, interval.until === null || interval.until > end ? end : interval.until]);
}

// Only unmarked working days use the exception. The key is absent without any, so fingerprints stored before it existed stay valid.
function usedOptionalDays(employee: FingerprintEmployee, holidays: ReadonlySet<string>): { optionalDays?: string[] } {
  const days = [...employee.optionalDays].filter((day) => !employee.marks.has(day) && !isNonWorkingDay(day, holidays));
  return employee.rate && days.length > 0 ? { optionalDays: days.sort(byText) } : {};
}

export function payrollFingerprint(input: FingerprintInput): string {
  const employees = [...input.employees]
    .sort((a, b) => byText(a.employeeId, b.employeeId))
    .map((employee) => {
      const { employeeId } = employee;
      const employment = clip(employee.employment, input.from, input.to);
      // An excluded employee's rate and attendance are not used.
      if (employee.excluded) {
        return { employeeId, employment, excluded: true };
      }
      return {
        employeeId,
        employment,
        rate: employee.rate ? [employee.rate.id, employee.rate.amount, employee.rate.currencyCode] : null,
        // A skipped employee's attendance is not used.
        marks: employee.rate ? [...employee.marks].sort((a, b) => byText(a[0], b[0])) : [],
        ...usedOptionalDays(employee, input.holidays),
      };
    });
  const summary = JSON.stringify({ holidays: [...input.holidays].sort(byText), employees });
  return createHash("sha256").update(summary).digest("hex");
}

function payslipKey(payslip: NewPayslip): string {
  return JSON.stringify([
    payslip.employeeId,
    payslip.salaryRateId,
    payslip.baseAmount,
    payslip.currencyCode,
    payslip.workingDays,
    payslip.payableDays,
    payslip.unpaidDays,
    payslip.extraDays,
    payslip.netAmount,
  ]);
}

// True when the stored payslips hold the same figures as a fresh calculation.
export function samePayslips(stored: readonly PayslipView[], fresh: readonly NewPayslip[]): boolean {
  if (stored.length !== fresh.length) {
    return false;
  }
  const left = stored.map((payslip) => payslipKey({ ...payslip, employeeId: payslip.employee.id })).sort(byText);
  const right = fresh.map(payslipKey).sort(byText);
  return left.every((key, index) => key === right[index]);
}

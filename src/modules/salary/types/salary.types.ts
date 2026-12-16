// Purpose: Declare the salary shapes: rates with history, payroll periods, payslips, the pay policy, and the commands that change them.
// Boundary: No Prisma models and no HTTP types. Money travels as a decimal string with two places ("50000.00"), never as a float. Dates are YYYY-MM-DD strings.
import { SALARY_RULES } from "../../../config/salary.rules";
import { AttendanceStatus } from "../../attendance/types";

export const PAYROLL_STATUSES = ["DRAFT", "FINALIZED"] as const;

export type PayrollStatus = (typeof PAYROLL_STATUSES)[number];

export const DEFAULT_CURRENCY = SALARY_RULES.defaultCurrency;

export type SalaryRateView = {
  id: string;
  employeeId: string;
  amount: string;
  currencyCode: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  setByUserId: string;
  createdAt: string;
};

// `current` is the rate in effect today. `items` holds every rate, newest first, including one that starts in the future.
export type SalaryRateHistory = {
  current: SalaryRateView | null;
  items: SalaryRateView[];
};

export type SetSalaryRateCommand = {
  amount: string;
  currencyCode?: string;
  effectiveFrom?: string;
};

export type NewSalaryRate = {
  employeeId: string;
  amount: string;
  currencyCode: string;
  effectiveFrom: string;
  setByUserId: string;
};

export type PayrollPeriodView = {
  id: string;
  year: number;
  month: number;
  status: PayrollStatus;
  payslipCount: number;
  finalizedAt: string | null;
  finalizedById: string | null;
  createdAt: string;
};

export type PayslipEmployee = {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
};

export type PayslipView = {
  id: string;
  employee: PayslipEmployee;
  payrollPeriodId: string;
  year: number;
  month: number;
  salaryRateId: string;
  baseAmount: string;
  currencyCode: string;
  workingDays: number;
  payableDays: number;
  unpaidDays: number;
  netAmount: string;
  calculatedAt: string;
};

export type NewPayslip = {
  employeeId: string;
  salaryRateId: string;
  baseAmount: string;
  currencyCode: string;
  workingDays: number;
  payableDays: number;
  unpaidDays: number;
  netAmount: string;
};

export const SKIP_REASONS = ["NO_SALARY_RATE", "EXCLUDED_FROM_PAYROLL"] as const;

export type SkipReason = (typeof SKIP_REASONS)[number];

export type SkippedEmployee = {
  employee: PayslipEmployee;
  reason: SkipReason;
};

export type PayrollPeriodDetail = {
  period: PayrollPeriodView;
  items: PayslipView[];
};

// What creating or recalculating a period returns: the period, its payslips, and the employees that got none.
export type PayrollRun = PayrollPeriodDetail & {
  skipped: SkippedEmployee[];
};

// Perfect-attendance bonus days added when the month has ended, the employee worked the whole month, and there were no leaves or half days.
export type PayPolicy = {
  perfectAttendanceBonusDays: number;
};

export type PayInput = {
  year: number;
  month: number;
  baseCents: number;
  employedFrom: string;
  // The first day the employee is no longer employed, or null while still employed.
  employedUntil: string | null;
  marks: ReadonlyMap<string, AttendanceStatus>;
  today: string;
  policy: PayPolicy;
  // leaveOnly (NO_ATTENDANCE): ignore unmarked/half; only LEAVE deducts (first free); bonus if no leave.
  mode?: "standard" | "leaveOnly";
};

export type PayResult = {
  workingDays: number;
  payableDays: number;
  unpaidDays: number;
  netCents: number;
};

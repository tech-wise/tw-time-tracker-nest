// Purpose: Declare the salary shapes: rates with history, payroll periods, payslips, the pay policy, and the commands that change them.
// Boundary: No Prisma models and no HTTP types. Money travels as a decimal string with two places ("50000.00"), never as a float. Dates are YYYY-MM-DD strings.
import { SALARY_RULES } from "../../../config/salary.rules";
import { AttendanceStatus } from "../../attendance/types";
import { EmploymentInterval } from "../../employees/employment-intervals";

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
  /** Work marks on weekends/holidays that added payable days. */
  extraDays: number;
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
  extraDays: number;
  netAmount: string;
};

export const SKIP_REASONS = ["NO_SALARY_RATE", "EXCLUDED_FROM_PAYROLL"] as const;

export type SkipReason = (typeof SKIP_REASONS)[number];

export type SkippedEmployee = {
  employee: PayslipEmployee;
  reason: SkipReason;
};

// The period, its payslips, and the employees the last full calculation left out.
export type PayrollPeriodDetail = {
  period: PayrollPeriodView;
  items: PayslipView[];
  skipped: SkippedEmployee[];
};

export type PayrollRun = PayrollPeriodDetail;

// What a full calculation stores beside its payslips.
export type FullCalculation = {
  fingerprint: string;
  skipped: { employeeId: string; reason: SkipReason }[];
};

// What finalizing checked. The period is frozen only while it still holds exactly this.
export type CheckedCalculation = {
  fingerprint: string;
  payslipIds: string[];
};

// Perfect-attendance bonus + Extra Day pay multipliers from company policy.
export type PayPolicy = {
  perfectAttendanceBonusDays: number;
  /** Payable days added per Extra Day (work on weekend/holiday). Default 1. */
  extraDayPayDays: number;
};

export type PayInput = {
  year: number;
  month: number;
  baseCents: number;
  // Spans of employment from the status history. Only days inside a span are paid.
  employment: readonly EmploymentInterval[];
  marks: ReadonlyMap<string, AttendanceStatus>;
  today: string;
  policy: PayPolicy;
  // leaveOnly: ignore unmarked/half; only LEAVE deducts (first free); bonus if no leave. Payroll always uses standard
  // (unmarked weekdays on or before today deduct a full day). Sandwich weekend leave still deducts in both modes.
  // Marks should include the Friday before and Monday after the month so a boundary weekend can sandwich.
  mode?: "standard" | "leaveOnly";
  // Days on which the employee need not be marked (ATTENDANCE_WITHOUT_TIMES). An unmarked one deducts nothing, but still blocks the bonus.
  optionalDays?: ReadonlySet<string>;
  /** Company holiday dates (YYYY-MM-DD) in the month — excluded from base working days. */
  holidays?: ReadonlySet<string>;
};

export type PayResult = {
  workingDays: number;
  payableDays: number;
  unpaidDays: number;
  /** Count of Extra Days (work marks on weekends/holidays while employed). */
  extraDays: number;
  netCents: number;
};

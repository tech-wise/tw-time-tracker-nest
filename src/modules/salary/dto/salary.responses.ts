// Purpose: Show salary success bodies in OpenAPI.
// Boundary: Documentation only. The live JSON wraps these objects under data.
import { ApiProperty } from "@nestjs/swagger";
import {
  PAYROLL_STATUSES,
  PayrollPeriodDetail,
  PayrollPeriodView,
  PayrollRun,
  PayrollStatus,
  PayslipEmployee,
  PayslipView,
  SKIP_REASONS,
  SalaryRateHistory,
  SalaryRateView,
  SkipReason,
  SkippedEmployee,
} from "../types";

export class SalaryRateResponse implements SalaryRateView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid", description: "The employee's internal id." })
  employeeId!: string;

  @ApiProperty({ example: "150000.00", description: "Monthly salary, a decimal string with two places." })
  amount!: string;

  @ApiProperty({ example: "PKR" })
  currencyCode!: string;

  @ApiProperty({ example: "2025-01-15", description: "First day this amount applies." })
  effectiveFrom!: string;

  @ApiProperty({ nullable: true, type: String, example: null, description: "Last day this amount applied. Null on the open rate." })
  effectiveTo!: string | null;

  @ApiProperty({ format: "uuid", description: "The user who saved the rate." })
  setByUserId!: string;

  @ApiProperty({ example: "2026-12-15T11:40:00.000Z" })
  createdAt!: string;
}

export class SalaryRateHistoryResponse implements SalaryRateHistory {
  @ApiProperty({ type: SalaryRateResponse, nullable: true, description: "The rate in effect today, or null when none applies." })
  current!: SalaryRateResponse | null;

  @ApiProperty({ type: [SalaryRateResponse], description: "Every rate, newest first, including one that starts in the future." })
  items!: SalaryRateResponse[];
}

export class PayrollPeriodResponse implements PayrollPeriodView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: 2026 })
  year!: number;

  @ApiProperty({ example: 11 })
  month!: number;

  @ApiProperty({ enum: PAYROLL_STATUSES, example: "DRAFT" })
  status!: PayrollStatus;

  @ApiProperty({ example: 7 })
  payslipCount!: number;

  @ApiProperty({ nullable: true, type: String, example: null })
  finalizedAt!: string | null;

  @ApiProperty({ format: "uuid", nullable: true, type: String, example: null })
  finalizedById!: string | null;

  @ApiProperty({ example: "2026-12-15T11:40:00.000Z" })
  createdAt!: string;
}

export class PayrollPeriodListResponse {
  @ApiProperty({ type: [PayrollPeriodResponse], description: "Newest month first." })
  items!: PayrollPeriodResponse[];
}

export class PayslipEmployeeResponse implements PayslipEmployee {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "TE2501003", description: "The business employee id." })
  employeeId!: string;

  @ApiProperty({ example: "Amina" })
  firstName!: string;

  @ApiProperty({ example: "Shah" })
  lastName!: string;
}

export class PayslipResponse implements PayslipView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ type: PayslipEmployeeResponse })
  employee!: PayslipEmployeeResponse;

  @ApiProperty({ format: "uuid" })
  payrollPeriodId!: string;

  @ApiProperty({ example: 2026 })
  year!: number;

  @ApiProperty({ example: 11 })
  month!: number;

  @ApiProperty({ format: "uuid", description: "The salary rate used." })
  salaryRateId!: string;

  @ApiProperty({ example: "150000.00", description: "The monthly rate copied at calculation time." })
  baseAmount!: string;

  @ApiProperty({ example: "PKR" })
  currencyCode!: string;

  @ApiProperty({ example: 21, description: "Expected working days of the month (Mon–Fri excluding company holidays)." })
  workingDays!: number;

  @ApiProperty({
    example: 20.5,
    description:
      "Employed expected days minus leave/half-day deductions (including sandwich weekend leave when Friday and Monday are both LEAVE), plus perfect-attendance bonus (full with zero half days, half with exactly one half day) and Extra Day pay after eligible marks.",
  })
  payableDays!: number;

  @ApiProperty({ example: 0.5, description: "workingDays minus payableDays. Can be negative when the perfect-attendance bonus or Extra Days apply." })
  unpaidDays!: number;

  @ApiProperty({ example: 1, description: "Count of Extra Days (work marks on weekends or company holidays) included in payableDays." })
  extraDays!: number;

  @ApiProperty({ example: "146428.57", description: "baseAmount * payableDays / workingDays, rounded to the nearest cent." })
  netAmount!: string;

  @ApiProperty({ example: "2026-12-15T11:40:00.000Z" })
  calculatedAt!: string;
}

export class PayslipListResponse {
  @ApiProperty({ type: [PayslipResponse] })
  items!: PayslipResponse[];
}

export class SkippedEmployeeResponse implements SkippedEmployee {
  @ApiProperty({ type: PayslipEmployeeResponse })
  employee!: PayslipEmployeeResponse;

  @ApiProperty({ enum: SKIP_REASONS, example: "NO_SALARY_RATE" })
  reason!: SkipReason;
}

export class PayrollPeriodDetailResponse implements PayrollPeriodDetail {
  @ApiProperty({ type: PayrollPeriodResponse })
  period!: PayrollPeriodResponse;

  @ApiProperty({ type: [PayslipResponse], description: "Ordered by employee id." })
  items!: PayslipResponse[];

  @ApiProperty({ type: [SkippedEmployeeResponse], description: "Employed employees the last full calculation left out: NO_SALARY_RATE when no rate applies, EXCLUDED_FROM_PAYROLL when a SALARY_OUTSIDE_SYSTEM exception touches the month." })
  skipped!: SkippedEmployeeResponse[];
}

export class PayrollRunResponse implements PayrollRun {
  @ApiProperty({ type: PayrollPeriodResponse })
  period!: PayrollPeriodResponse;

  @ApiProperty({ type: [PayslipResponse], description: "Ordered by employee id." })
  items!: PayslipResponse[];

  @ApiProperty({ type: [SkippedEmployeeResponse], description: "Employed employees that got no payslip: NO_SALARY_RATE when no rate applies, EXCLUDED_FROM_PAYROLL when a SALARY_OUTSIDE_SYSTEM exception touches the month." })
  skipped!: SkippedEmployeeResponse[];
}

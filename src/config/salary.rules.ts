// Purpose: Hold salary and payroll product rules that change with company policy, not with the deployment environment.
// Boundary: Change here and deploy. Currency codes on individual rates can still override the default.
export const SALARY_RULES = {
  // Default currency when a rate is set without one.
  defaultCurrency: "PKR",
  // Extra payable days when the month has ended and the employee worked the whole month with no leaves/unmarked days.
  // Zero half days → full bonus; exactly one HALF_ONSITE/HALF_WFH → half bonus; two or more half days → no bonus. Mid-month runs get 0.
  perfectAttendanceBonusDays: 1,
  // Payable days added per Extra Day (work mark on a weekend or company holiday).
  extraDayPayDays: 1,
  // How many employees payroll loads per page when calculating a period.
  payrollEmployeePageSize: 100,
} satisfies {
  defaultCurrency: string;
  perfectAttendanceBonusDays: number;
  extraDayPayDays: number;
  payrollEmployeePageSize: number;
};

export const DEFAULT_PAY_POLICY = {
  perfectAttendanceBonusDays: SALARY_RULES.perfectAttendanceBonusDays,
  extraDayPayDays: SALARY_RULES.extraDayPayDays,
};

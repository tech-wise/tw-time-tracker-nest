// Purpose: Work out one employee's working days, payable days, unpaid days, and net amount for one month.
// Boundary: Pure. Reads no database and no clock: today and the attendance marks come in.
// Pay starts from full employed weekdays, deducts leave (1 day) and half days (0.5). Unmarked weekdays do not deduct.
// A +1 day perfect-attendance bonus applies only when the month has ended, the employee worked the whole month, and there were no leaves or half days.
import { eachDay, isWeekend, monthRange } from "../../../common/calendar";
import { DEFAULT_PAY_POLICY } from "../../../config/salary.rules";
import { AttendanceStatus } from "../../attendance/types";
import { PayInput, PayPolicy, PayResult } from "../types";

export { DEFAULT_PAY_POLICY };

// Deduction in halves of a day (2 = full day unpaid, 1 = half day unpaid, 0 = no deduction).
function deductionHalves(status: AttendanceStatus | undefined): number {
  switch (status) {
    case "LEAVE":
      return 2;
    case "HALF_DAY":
    case "HALF_DAY_WORK_FROM_HOME":
    case "HALF_DAY_ON_SITE":
      return 1;
    default:
      return 0;
  }
}

function isHalfDay(status: AttendanceStatus | undefined): boolean {
  return status === "HALF_DAY" || status === "HALF_DAY_WORK_FROM_HOME" || status === "HALF_DAY_ON_SITE";
}

// Rounds a whole-number fraction to the nearest whole number, halves upward, with no float division.
function roundedQuotient(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

// The divisor is every Monday to Friday of the month (no public-holiday table yet; weekend marks are ignored).
// Days before the joining date or from the leaving date on are unpaid. Perfect-attendance bonus only when monthComplete and fully employed with no leave/half day.
export function calculatePay(input: PayInput): PayResult {
  const { first, last } = monthRange(input.year, input.month);
  const monthComplete = input.today > last;
  let workingDays = 0;
  let employedWeekdays = 0;
  let deductedHalves = 0;
  let hadLeaveOrHalf = false;
  for (const day of eachDay(first, last)) {
    if (isWeekend(day)) {
      continue;
    }
    workingDays += 1;
    const employed = day >= input.employedFrom && (input.employedUntil === null || day < input.employedUntil);
    if (!employed) {
      continue;
    }
    employedWeekdays += 1;
    const status = input.marks.get(day);
    const deduction = deductionHalves(status);
    deductedHalves += deduction;
    if (status === "LEAVE" || isHalfDay(status)) {
      hadLeaveOrHalf = true;
    }
  }

  const fullyEmployed = input.employedFrom <= first && (input.employedUntil === null || input.employedUntil > last);
  const bonusDays = monthComplete && fullyEmployed && !hadLeaveOrHalf ? input.policy.perfectAttendanceBonusDays : 0;
  const payableHalves = employedWeekdays * 2 - deductedHalves + bonusDays * 2;
  const payableDays = payableHalves / 2;
  const unpaidDays = workingDays - payableDays;
  const netCents = workingDays === 0 ? 0 : roundedQuotient(input.baseCents * payableHalves, workingDays * 2);
  return { workingDays, payableDays, unpaidDays, netCents };
}

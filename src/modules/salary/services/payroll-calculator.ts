// Purpose: Work out one employee's working days, payable days, unpaid days, and net amount for one month.
// Boundary: Pure. Reads no database and no clock: today and the attendance marks come in. The rules still open for the user's decision are the PayPolicy and the comments marked "Open".
import { eachDay, isWeekend, monthRange } from "../../../common/calendar";
import { AttendanceStatus } from "../../attendance/types";
import { PayInput, PayPolicy, PayResult } from "../types";

export const DEFAULT_PAY_POLICY: PayPolicy = { leaveIsPaid: true };

// Pay for one day, in halves of a day (2 = full day, 1 = half day, 0 = unpaid).
// Open: a half day pays half, an unmarked working day up to today is an absence and pays nothing, and LEAVE follows the policy.
function dayHalves(status: AttendanceStatus | undefined, policy: PayPolicy): number {
  switch (status) {
    case "PRESENT":
    case "WORK_FROM_HOME":
      return 2;
    case "HALF_DAY":
    case "HALF_DAY_WORK_FROM_HOME":
    case "HALF_DAY_ON_SITE":
      return 1;
    case "LEAVE":
      return policy.leaveIsPaid ? 2 : 0;
    default:
      return 0;
  }
}

// Rounds a whole-number fraction to the nearest whole number, halves upward, with no float division.
function roundedQuotient(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

// The divisor is every Monday to Friday of the month (Open: no public-holiday table yet, and weekend marks are ignored).
// Days before the joining date or from the leaving date on are unpaid. Working days after today count as payable until they are marked.
export function calculatePay(input: PayInput): PayResult {
  const { first, last } = monthRange(input.year, input.month);
  let workingDays = 0;
  let halves = 0;
  for (const day of eachDay(first, last)) {
    if (isWeekend(day)) {
      continue;
    }
    workingDays += 1;
    const employed = day >= input.employedFrom && (input.employedUntil === null || day < input.employedUntil);
    if (!employed) {
      continue;
    }
    halves += day > input.today ? 2 : dayHalves(input.marks.get(day), input.policy);
  }
  const payableDays = halves / 2;
  const netCents = workingDays === 0 ? 0 : roundedQuotient(input.baseCents * halves, workingDays * 2);
  return { workingDays, payableDays, unpaidDays: workingDays - payableDays, netCents };
}

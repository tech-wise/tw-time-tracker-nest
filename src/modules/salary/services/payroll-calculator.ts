// Purpose: Work out one employee's working days, payable days, unpaid days, and net amount for one month.
// Boundary: Pure. Reads no database and no clock: today, holidays, and the attendance marks come in.
// Standard: unmarked expected working days do not deduct. First LEAVE in the month is free; later LEAVEs deduct 1 day. Half on-site / half WFH deduct 0.5.
// Perfect-attendance bonus only when the month ended, fully employed, zero LEAVE, zero unmarked expected days, and zero half-day statuses.
// Extra Day: each work mark on a weekend or company holiday (while employed) adds policy.extraDayPayDays to payable.
// leaveOnly: only LEAVE deducts (first free); unmarked/half ignored; bonus when month ended, fully employed, and zero LEAVE. Kept for calculator tests; payroll always uses standard.
import { eachDay, isNonWorkingDay, monthRange } from "../../../common/calendar";
import { DEFAULT_PAY_POLICY } from "../../../config/salary.rules";
import { AttendanceStatus } from "../../attendance/types";
import { isExtraDayWorkStatus } from "../../attendance/services/extra-day";
import { PayInput, PayPolicy, PayResult } from "../types";

export { DEFAULT_PAY_POLICY };

// Deduction in halves of a day (2 = full day unpaid, 1 = half day unpaid, 0 = no deduction).
// `leaveIndex` is 0 for the first LEAVE in the month (free), then 1, 2, …
function deductionHalves(status: AttendanceStatus | undefined, leaveIndex: number, leaveOnly: boolean): number {
  switch (status) {
    case "LEAVE":
      return leaveIndex === 0 ? 0 : 2;
    case "HALF_ONSITE":
    case "HALF_WFH":
      return leaveOnly ? 0 : 1;
    case "FULL_ONSITE":
    case "FULL_WFH":
    case "HALF_ONSITE_HALF_WFH":
    default:
      return 0;
  }
}

function isHalfDay(status: AttendanceStatus | undefined): boolean {
  return status === "HALF_ONSITE" || status === "HALF_WFH";
}

// Rounds a whole-number fraction to the nearest whole number, halves upward, with no float division.
function roundedQuotient(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

export function calculatePay(input: PayInput): PayResult {
  const leaveOnly = input.mode === "leaveOnly";
  const holidays = input.holidays ?? new Set<string>();
  const { first, last } = monthRange(input.year, input.month);
  const monthComplete = input.today > last;
  let workingDays = 0;
  let employedWeekdays = 0;
  let deductedHalves = 0;
  let leaveCount = 0;
  let hadLeave = false;
  let hadHalfDay = false;
  let hadUnmarked = false;
  let extraDays = 0;

  for (const day of eachDay(first, last)) {
    const employed = day >= input.employedFrom && (input.employedUntil === null || day < input.employedUntil);
    if (isNonWorkingDay(day, holidays)) {
      if (employed) {
        const status = input.marks.get(day);
        if (status !== undefined && isExtraDayWorkStatus(status)) {
          extraDays += 1;
        }
      }
      continue;
    }
    workingDays += 1;
    if (!employed) {
      continue;
    }
    employedWeekdays += 1;
    const status = input.marks.get(day);
    if (status === undefined) {
      if (!leaveOnly) {
        hadUnmarked = true;
      }
      continue;
    }
    const leaveIndex = status === "LEAVE" ? leaveCount : -1;
    if (status === "LEAVE") {
      leaveCount += 1;
      hadLeave = true;
    }
    if (!leaveOnly && isHalfDay(status)) {
      hadHalfDay = true;
    }
    deductedHalves += deductionHalves(status, leaveIndex, leaveOnly);
  }

  const fullyEmployed = input.employedFrom <= first && (input.employedUntil === null || input.employedUntil > last);
  const bonusEligible = leaveOnly
    ? monthComplete && fullyEmployed && !hadLeave
    : monthComplete && fullyEmployed && !hadLeave && !hadUnmarked && !hadHalfDay;
  const bonusDays = bonusEligible ? input.policy.perfectAttendanceBonusDays : 0;
  const extraPayDays = extraDays * input.policy.extraDayPayDays;
  const payableHalves = employedWeekdays * 2 - deductedHalves + bonusDays * 2 + extraPayDays * 2;
  const payableDays = payableHalves / 2;
  const unpaidDays = workingDays - payableDays;
  const netCents = workingDays === 0 ? 0 : roundedQuotient(input.baseCents * payableHalves, workingDays * 2);
  return { workingDays, payableDays, unpaidDays, extraDays, netCents };
}

export type { PayPolicy };

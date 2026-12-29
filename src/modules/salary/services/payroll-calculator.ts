// Purpose: Work out one employee's working days, payable days, unpaid days, and net amount for one month.
// Boundary: Pure. Reads no database and no clock: today, holidays, and the attendance marks come in.
// Standard: unmarked expected working days on or before today deduct 1 full day. First LEAVE in the month is free; later LEAVEs deduct 1 day. Half on-site / half WFH deduct 0.5.
// optionalDays: an unmarked day in this set counts as present and deducts nothing. It is still unmarked for the bonus. Marks on these days follow the normal rules.
// Future unmarked days (after today) in an open month do not deduct yet.
// Sandwich leave: Friday LEAVE plus Monday LEAVE, both while employed, counts the Saturday and Sunday between them as LEAVE for deduction.
// Total deductions never exceed the employed working days.
// Perfect-attendance bonus when the month ended, fully employed, zero LEAVE, and zero unmarked expected days:
//   0 half days → full bonus; exactly 1 half day → half bonus; 2+ half days → no bonus.
// Extra Day: each work mark on a weekend or company holiday (while employed) adds policy.extraDayPayDays to payable.
// leaveOnly: only LEAVE deducts (first free); unmarked/half ignored; bonus when month ended, fully employed, and zero LEAVE. Kept for calculator tests; payroll always uses standard.
import { addDays, eachDay, isNonWorkingDay, isWeekend, mondayOffset, monthRange } from "../../../common/calendar";
import { DEFAULT_PAY_POLICY } from "../../../config/salary.rules";
import { AttendanceStatus } from "../../attendance/types";
import { isExtraDayWorkStatus } from "../../attendance/services/extra-day";
import { EmploymentInterval, isEmployedOn, isEmployedThroughout } from "../../employees/employment-intervals";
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

// Saturday/Sunday between a Friday LEAVE and the following Monday LEAVE. Marks may sit outside the payroll month,
// but both Friday and Monday must be employed days.
function isSandwichWeekendLeave(
  day: string,
  marks: ReadonlyMap<string, AttendanceStatus>,
  employment: readonly EmploymentInterval[],
): boolean {
  if (!isWeekend(day)) {
    return false;
  }
  const friday = addDays(day, 4 - mondayOffset(day));
  const monday = addDays(friday, 3);
  return (
    marks.get(friday) === "LEAVE" &&
    marks.get(monday) === "LEAVE" &&
    isEmployedOn(employment, friday) &&
    isEmployedOn(employment, monday)
  );
}

// Full bonus with zero half days; half bonus with exactly one; none otherwise (leave/unmarked/open month also block).
function attendanceBonusDays(input: {
  leaveOnly: boolean;
  monthComplete: boolean;
  fullyEmployed: boolean;
  hadLeave: boolean;
  hadUnmarked: boolean;
  halfDayCount: number;
  fullBonusDays: number;
}): number {
  if (!input.monthComplete || !input.fullyEmployed || input.hadLeave) {
    return 0;
  }
  if (input.leaveOnly) {
    return input.fullBonusDays;
  }
  if (input.hadUnmarked || input.halfDayCount > 1) {
    return 0;
  }
  if (input.halfDayCount === 1) {
    return input.fullBonusDays / 2;
  }
  return input.fullBonusDays;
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
  let halfDayCount = 0;
  let hadUnmarked = false;
  let extraDays = 0;

  for (const day of eachDay(first, last)) {
    const employed = isEmployedOn(input.employment, day);
    if (isNonWorkingDay(day, holidays)) {
      if (employed) {
        const status = input.marks.get(day);
        if (status !== undefined && isExtraDayWorkStatus(status)) {
          extraDays += 1;
        } else if (isSandwichWeekendLeave(day, input.marks, input.employment)) {
          const leaveIndex = leaveCount;
          leaveCount += 1;
          hadLeave = true;
          deductedHalves += deductionHalves("LEAVE", leaveIndex, leaveOnly);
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
        // Past/today unmarked absences are unpaid; days after today wait until they arrive (or the month ends).
        if (day <= input.today && !input.optionalDays?.has(day)) {
          deductedHalves += 2;
        }
      }
      continue;
    }
    const leaveIndex = status === "LEAVE" ? leaveCount : -1;
    if (status === "LEAVE") {
      leaveCount += 1;
      hadLeave = true;
    }
    if (!leaveOnly && isHalfDay(status)) {
      halfDayCount += 1;
    }
    deductedHalves += deductionHalves(status, leaveIndex, leaveOnly);
  }

  const fullyEmployed = isEmployedThroughout(input.employment, first, last);
  const bonusDays = attendanceBonusDays({
    leaveOnly,
    monthComplete,
    fullyEmployed,
    hadLeave,
    hadUnmarked,
    halfDayCount,
    fullBonusDays: input.policy.perfectAttendanceBonusDays,
  });
  const extraPayDays = extraDays * input.policy.extraDayPayDays;
  // Sandwich weekends can deduct more than the employed working days in a short span, so pay is floored at zero.
  const cappedDeductedHalves = Math.min(deductedHalves, employedWeekdays * 2);
  const payableHalves = employedWeekdays * 2 - cappedDeductedHalves + bonusDays * 2 + extraPayDays * 2;
  const payableDays = payableHalves / 2;
  const unpaidDays = workingDays - payableDays;
  const netCents = workingDays === 0 ? 0 : roundedQuotient(input.baseCents * payableHalves, workingDays * 2);
  return { workingDays, payableDays, unpaidDays, extraDays, netCents };
}

export type { PayPolicy };

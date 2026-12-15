// Purpose: Cover the pay arithmetic: full pay, absences, half days, leave, mid-month joining and leaving, future days, weekend marks, and rounding.
// Boundary: Pure function. November 2026 has 21 Monday-to-Friday days (2 to 30 November). No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eachDay, isWeekend } from "../../../common/calendar";
import { AttendanceStatus } from "../../attendance/types";
import { PayInput } from "../types";
import { DEFAULT_PAY_POLICY, calculatePay } from "./payroll-calculator";

const WEEKDAYS = eachDay("2026-11-01", "2026-11-30").filter((day) => !isWeekend(day));

function marksFor(days: string[], status: AttendanceStatus): Map<string, AttendanceStatus> {
  return new Map(days.map((day) => [day, status]));
}

function input(overrides: Partial<PayInput>): PayInput {
  return {
    year: 2026,
    month: 11,
    baseCents: 2_100_000,
    employedFrom: "2025-01-01",
    employedUntil: null,
    marks: marksFor(WEEKDAYS, "PRESENT"),
    today: "2026-12-15",
    policy: DEFAULT_PAY_POLICY,
    ...overrides,
  };
}

describe("calculatePay", () => {
  it("pays the full month when every working day is present", () => {
    assert.deepEqual(calculatePay(input({})), { workingDays: 21, payableDays: 21, unpaidDays: 0, netCents: 2_100_000 });
  });

  it("counts work from home as a payable day", () => {
    const result = calculatePay(input({ marks: marksFor(WEEKDAYS, "WORK_FROM_HOME") }));
    assert.equal(result.netCents, 2_100_000);
  });

  it("removes an unmarked working day as an absence", () => {
    const marks = marksFor(WEEKDAYS.slice(1), "PRESENT");
    assert.deepEqual(calculatePay(input({ marks })), { workingDays: 21, payableDays: 20, unpaidDays: 1, netCents: 2_000_000 });
  });

  it("pays half for each kind of half day", () => {
    const marks = marksFor(WEEKDAYS, "PRESENT");
    marks.set(WEEKDAYS[0]!, "HALF_DAY");
    marks.set(WEEKDAYS[1]!, "HALF_DAY_WORK_FROM_HOME");
    marks.set(WEEKDAYS[2]!, "HALF_DAY_ON_SITE");
    assert.deepEqual(calculatePay(input({ marks })), { workingDays: 21, payableDays: 19.5, unpaidDays: 1.5, netCents: 1_950_000 });
  });

  it("follows the policy for leave", () => {
    const marks = marksFor(WEEKDAYS, "PRESENT");
    marks.set(WEEKDAYS[0]!, "LEAVE");
    assert.equal(calculatePay(input({ marks })).payableDays, 21);
    assert.equal(calculatePay(input({ marks, policy: { leaveIsPaid: false } })).payableDays, 20);
  });

  it("leaves out the days before the joining date", () => {
    const result = calculatePay(input({ employedFrom: "2026-11-16" }));
    assert.deepEqual(result, { workingDays: 21, payableDays: 11, unpaidDays: 10, netCents: 1_100_000 });
  });

  it("leaves out the leaving day and every day after it", () => {
    const result = calculatePay(input({ employedUntil: "2026-11-10" }));
    assert.equal(result.payableDays, 6);
  });

  it("counts unmarked working days after today as payable", () => {
    const marks = marksFor(WEEKDAYS.filter((day) => day <= "2026-11-10"), "PRESENT");
    const result = calculatePay(input({ marks, today: "2026-11-10" }));
    assert.equal(result.payableDays, 21);
  });

  it("ignores marks on a weekend", () => {
    const marks = marksFor(WEEKDAYS, "PRESENT");
    marks.set("2026-11-07", "PRESENT");
    marks.set("2026-11-08", "PRESENT");
    assert.equal(calculatePay(input({ marks })).payableDays, 21);
  });

  it("rounds to the nearest cent, halves upward", () => {
    const marks = new Map<string, AttendanceStatus>([[WEEKDAYS[0]!, "PRESENT"]]);
    assert.equal(calculatePay(input({ baseCents: 100_000, marks })).netCents, 4762);
    assert.equal(calculatePay(input({ baseCents: 105, marks: new Map([[WEEKDAYS[0]!, "HALF_DAY"]]) })).netCents, 3);
  });

  it("pays nothing when the employee was not employed in the month", () => {
    assert.equal(calculatePay(input({ employedFrom: "2026-12-01" })).netCents, 0);
  });
});

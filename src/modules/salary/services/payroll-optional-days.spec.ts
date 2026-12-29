// Purpose: Cover pay on days where an ATTENDANCE_WITHOUT_TIMES exception makes attendance optional: full and partial months, leave, half days, the bonus, and finalizing.
// Boundary: The pure calculator and PayrollService with in-memory fakes. November 2026 has 21 working days; today is 2026-12-15. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eachDay } from "../../../common/calendar";
import { ConflictError } from "../../../common/domain-errors";
import { AttendanceStatus } from "../../attendance/types";
import { calculatePay } from "./payroll-calculator";
import { input, marksFor, WEEKDAYS } from "./payroll-calculator-test-support";
import { NOVEMBER_WEEKDAYS, setup, UNMARKED } from "./payroll-test-support";

const wholeMonth = new Set(eachDay("2026-11-01", "2026-11-30"));
const fromMidMonth = new Set(eachDay("2026-11-16", "2026-11-30"));
const none = new Map<string, AttendanceStatus>();
const payable = (marks: Map<string, AttendanceStatus>, optionalDays?: Set<string>, today?: string) =>
  calculatePay(input({ marks, optionalDays, ...(today ? { today } : {}) })).payableDays;

describe("calculatePay with optional attendance days", () => {
  it("pays every working day of a fully covered month with no marks", () => {
    assert.deepEqual(calculatePay(input({ marks: none, optionalDays: wholeMonth })), {
      workingDays: 21,
      payableDays: 21,
      unpaidDays: 0,
      extraDays: 0,
      netCents: 2_100_000,
    });
  });

  it("deducts unmarked days only outside the covered part of the month", () => {
    // 10 working days before 16 November stay unpaid; the 11 covered ones are paid.
    assert.deepEqual(calculatePay(input({ marks: none, optionalDays: fromMidMonth })), {
      workingDays: 21,
      payableDays: 11,
      unpaidDays: 10,
      extraDays: 0,
      netCents: 1_100_000,
    });
    const oneDay = new Set(["2026-11-10"]);
    assert.equal(payable(none, oneDay), 1);
  });

  it("deducts nothing for covered days mid-month either", () => {
    assert.equal(payable(none, wholeMonth, "2026-11-15"), 21);
    assert.equal(payable(none, undefined, "2026-11-15"), 11);
  });

  it("keeps the first leave free and deducts each later one", () => {
    assert.equal(payable(marksFor(["2026-11-03"], "LEAVE"), wholeMonth), 21);
    assert.equal(payable(marksFor(["2026-11-03", "2026-11-04", "2026-11-05"], "LEAVE"), wholeMonth), 19);
  });

  it("counts leaves across the whole month when only part of it is covered", () => {
    const marks = marksFor(WEEKDAYS.filter((day) => day < "2026-11-16"), "FULL_ONSITE");
    marks.set("2026-11-03", "LEAVE");
    marks.set("2026-11-18", "LEAVE");
    assert.equal(payable(marks, fromMidMonth), 20);
  });

  it("still counts the weekend between a Friday and a Monday leave", () => {
    assert.equal(payable(marksFor(["2026-11-06", "2026-11-09"], "LEAVE"), wholeMonth), 18);
  });

  it("deducts half for each half day", () => {
    assert.equal(payable(marksFor(["2026-11-03"], "HALF_ONSITE"), wholeMonth), 20.5);
    assert.equal(payable(marksFor(["2026-11-03", "2026-11-04"], "HALF_WFH"), wholeMonth), 20);
  });

  it("keeps the bonus rules: every working day marked, no leave", () => {
    const oneMissing = marksFor(WEEKDAYS.slice(1), "FULL_ONSITE");
    assert.equal(payable(marksFor(WEEKDAYS, "FULL_ONSITE"), wholeMonth), 22);
    assert.equal(payable(oneMissing, wholeMonth), 21);
    assert.equal(payable(oneMissing), 20);
  });

  it("changes nothing when every working day is marked", () => {
    const marks = marksFor(WEEKDAYS, "FULL_WFH");
    marks.set("2026-11-03", "LEAVE");
    marks.set("2026-11-04", "LEAVE");
    marks.set("2026-11-05", "HALF_ONSITE");
    marks.set("2026-11-07", "FULL_ONSITE");
    assert.deepEqual(calculatePay(input({ marks, optionalDays: wholeMonth })), calculatePay(input({ marks })));
  });
});

describe("PayrollService with ATTENDANCE_WITHOUT_TIMES", () => {
  function unmarkedNovember() {
    const context = setup();
    for (const id of ["a", "b"]) {
      for (const day of NOVEMBER_WEEKDAYS) {
        context.marks.set(`${id}:${day}`, UNMARKED);
      }
    }
    return context;
  }
  const days = (context: ReturnType<typeof setup>, id: string) => context.repository.payslips.find((payslip) => payslip.employeeId === id)?.payableDays;

  it("applies the exception only to the covered employee, for the month and for one payslip", async () => {
    const context = unmarkedNovember();
    context.exceptionDays.set("a", wholeMonth);
    await context.service.createPeriod(2026, 11);
    assert.deepEqual([days(context, "a"), days(context, "b"), days(context, "d")], [21, 0, 6]);
    assert.equal((await context.service.generateEmployeePayslip("a", 2026, 11)).payableDays, 21);
    assert.equal((await context.service.generateEmployeePayslip("b", 2026, 11)).payableDays, 0);
  });

  it("pays only the covered days of a partly covered month", async () => {
    const context = unmarkedNovember();
    context.exceptionDays.set("a", fromMidMonth);
    await context.service.createPeriod(2026, 11);
    assert.equal(days(context, "a"), 11);
    assert.equal((await context.service.generateEmployeePayslip("a", 2026, 11)).payableDays, 11);
  });

  it("refuses to finalize after the exception changed, until recalculated", async () => {
    const context = unmarkedNovember();
    const { period } = await context.service.createPeriod(2026, 11);
    context.exceptionDays.set("a", wholeMonth);
    await assert.rejects(context.service.finalize(period.id, "u1"), (error: unknown) => error instanceof ConflictError && /Recalculate/.test(error.message));
    await context.service.recalculate(period.id);
    assert.equal((await context.service.finalize(period.id, "u1")).period.status, "FINALIZED");
  });

  it("still finalizes when the exception covers only marked days", async () => {
    const context = setup();
    const { period } = await context.service.createPeriod(2026, 11);
    context.exceptionDays.set("a", wholeMonth);
    assert.equal((await context.service.finalize(period.id, "u1")).period.status, "FINALIZED");
  });
});

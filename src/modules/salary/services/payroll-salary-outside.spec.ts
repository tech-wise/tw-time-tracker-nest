// Purpose: Cover SALARY_OUTSIDE_SYSTEM in payroll: skipped months, the refused single payslip, recalculation before finalizing, and unchanged colleagues.
// Boundary: PayrollService with in-memory fakes. Employee "a" has a rate and full attendance; today is 2026-12-15. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError } from "../../../common/domain-errors";
import { setup } from "./payroll-test-support";

const asksToRecalculate = (error: unknown) => error instanceof ConflictError && /Recalculate/.test(error.message);
const saysOutside = (error: unknown) => error instanceof ConflictError && /handled outside the system/.test(error.message);

describe("PayrollService with SALARY_OUTSIDE_SYSTEM", () => {
  it("skips the employee although they have a rate, and pays everyone else as before", async () => {
    const plain = setup();
    await plain.service.createPeriod(2026, 11);
    const { service, repository, salaryOutside } = setup();
    salaryOutside.set("a", { startsOn: "2026-01-01", endsOn: null });
    const run = await service.createPeriod(2026, 11);
    assert.deepEqual(run.skipped.map((entry) => [entry.employee.employeeId, entry.reason]), [["TEa", "EXCLUDED_FROM_PAYROLL"]]);
    assert.deepEqual(repository.payslips, plain.repository.payslips.filter((payslip) => payslip.employeeId !== "a"));
    assert.deepEqual((await service.getPeriod(run.period.id)).skipped.map((entry) => entry.reason), ["EXCLUDED_FROM_PAYROLL"]);
  });

  it("reports the exclusion rather than a missing rate", async () => {
    const { service, repository, salaryOutside } = setup();
    repository.rates = repository.rates.filter((rate) => rate.employeeId !== "a");
    salaryOutside.set("a", { startsOn: "2026-01-01", endsOn: null });
    assert.deepEqual((await service.createPeriod(2026, 11)).skipped.map((entry) => entry.reason), ["EXCLUDED_FROM_PAYROLL"]);
  });

  it("skips every month the dates touch, even by one day, and no other month", async () => {
    for (const [startsOn, endsOn, skipped] of [
      ["2026-11-30", null, true],
      ["2026-10-01", "2026-11-01", true],
      ["2026-11-10", "2026-11-12", true],
      ["2026-12-01", null, false],
      ["2026-10-01", "2026-10-31", false],
    ] as const) {
      const { service, repository, salaryOutside } = setup();
      salaryOutside.set("a", { startsOn, endsOn });
      await service.createPeriod(2026, 11);
      assert.equal(repository.payslips.some((payslip) => payslip.employeeId === "a"), !skipped, `${startsOn} to ${endsOn}`);
    }
  });

  it("refuses a single payslip for a touched month and leaves no period behind", async () => {
    const { service, repository, salaryOutside } = setup();
    salaryOutside.set("a", { startsOn: "2026-11-30", endsOn: null });
    await assert.rejects(service.generateEmployeePayslip("a", 2026, 11), saysOutside);
    assert.deepEqual(repository.periods, []);
    assert.equal((await service.generateEmployeePayslip("a", 2026, 10)).month, 10);
    assert.equal((await service.generateEmployeePayslip("b", 2026, 11)).payableDays, 21);
  });

  it("needs a recalculation before finalizing after it was added or removed, also without a rate", async () => {
    for (const hasRate of [true, false]) {
      for (const change of ["added", "removed"]) {
        const { service, repository, salaryOutside } = setup();
        if (!hasRate) repository.rates = repository.rates.filter((rate) => rate.employeeId !== "a");
        const exception = { startsOn: "2026-11-15", endsOn: null };
        if (change === "removed") salaryOutside.set("a", exception);
        const { period } = await service.createPeriod(2026, 11);
        if (change === "added") salaryOutside.set("a", exception);
        else salaryOutside.delete("a");
        await assert.rejects(service.finalize(period.id, "u1"), asksToRecalculate);
        await service.recalculate(period.id);
        assert.equal((await service.finalize(period.id, "u1")).period.status, "FINALIZED");
      }
    }
  });

  it("does not disturb a draft when the dates miss the month, or a finalized month", async () => {
    const { service, repository, salaryOutside } = setup();
    const { period } = await service.createPeriod(2026, 11);
    salaryOutside.set("a", { startsOn: "2026-12-01", endsOn: null });
    await service.finalize(period.id, "u1");
    const paid = [...repository.payslips];
    salaryOutside.set("a", { startsOn: "2026-11-01", endsOn: null });
    await assert.rejects(service.recalculate(period.id), ConflictError);
    await assert.rejects(service.finalize(period.id, "u1"), ConflictError);
    assert.deepEqual(repository.payslips, paid);
  });
});

// Purpose: Cover the payroll flow: which employees get a payslip, the rate used, skipped employees, the month limits, recalculation, and finalizing.
// Boundary: In-memory repository, stub employees and attendance services, and a fixed calendar stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { markLoads, setup } from "./payroll-test-support";

describe("PayrollService.createPeriod", () => {
  it("calculates a payslip for each employee employed in the month that has a rate", async () => {
    const { service, repository } = setup();
    markLoads.length = 0;
    const run = await service.createPeriod(2026, 11);
    assert.deepEqual(markLoads, [{ from: "2026-10-29", to: "2026-12-03" }]);
    assert.deepEqual(repository.payslips.map((payslip) => payslip.employeeId), ["a", "b", "d"]);
    const byEmployee = new Map(repository.payslips.map((payslip) => [payslip.employeeId, payslip]));
    assert.equal(byEmployee.get("a")?.netAmount, "22000.00");
    assert.equal(byEmployee.get("a")?.payableDays, 22);
    // First LEAVE in the month is free; bonus is still skipped.
    assert.equal(byEmployee.get("b")?.payableDays, 21);
    assert.equal(byEmployee.get("b")?.netAmount, "21000.00");
    assert.equal(byEmployee.get("d")?.payableDays, 6);
    assert.equal(run.period.status, "DRAFT");
    assert.deepEqual(repository.asked, ["2026-11-30"]);
  });

  it("leaves out an employee who joined after the month and reports one without a rate", async () => {
    const { service, repository } = setup();
    repository.rates = repository.rates.filter((candidate) => candidate.employeeId !== "b");
    const run = await service.createPeriod(2026, 11);
    assert.deepEqual(run.skipped.map((skipped) => [skipped.employee.employeeId, skipped.reason]), [["TEb", "NO_SALARY_RATE"]]);
    assert.equal(repository.payslips.some((payslip) => payslip.employeeId === "c"), false);
  });

  it("leaves out an employee who left before the month began", async () => {
    const { service, repository } = setup();
    await service.createPeriod(2026, 12);
    assert.equal(repository.payslips.some((payslip) => payslip.employeeId === "d"), false);
  });

  it("refuses a month after the current one and a month that already exists", async () => {
    const { service } = setup();
    await assert.rejects(service.createPeriod(2027, 1), InvalidInputError);
    await service.createPeriod(2026, 12);
    await assert.rejects(service.createPeriod(2026, 12), ConflictError);
  });
});

describe("PayrollService.recalculate and finalize", () => {
  it("recalculates a draft and refuses a finalized period", async () => {
    const { service, repository } = setup();
    const { period } = await service.createPeriod(2026, 11);
    repository.payslips = [];
    await service.recalculate(period.id);
    assert.equal(repository.payslips.length, 3);
    await service.finalize(period.id, "u1");
    await assert.rejects(service.recalculate(period.id), ConflictError);
    await assert.rejects(service.finalize(period.id, "u1"), ConflictError);
  });

  it("refuses to finalize a month that has not ended", async () => {
    const { service } = setup();
    const { period } = await service.createPeriod(2026, 12);
    await assert.rejects(service.finalize(period.id, "u1"), ConflictError);
  });

  it("reports an unknown period", async () => {
    const { service } = setup();
    await assert.rejects(service.getPeriod("nope"), NotFoundError);
    await assert.rejects(service.recalculate("nope"), NotFoundError);
    await assert.rejects(service.finalize("nope", "u1"), NotFoundError);
  });
});

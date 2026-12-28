// Purpose: Cover the payroll flow: which employees get a payslip, the rate used, skipped employees, the month limits, recalculation, and finalizing.
// Boundary: In-memory repository, stub employees and attendance services, and a fixed calendar stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { markLoads, rate, setup, statusChange } from "./payroll-test-support";

const asksToRecalculate = (error: unknown) => error instanceof ConflictError && /Recalculate/.test(error.message);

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

  it("refuses to finalize while any payslip was calculated on or before the month's last company day", async () => {
    const { service, repository } = setup();
    const { period } = await service.createPeriod(2026, 11);
    // 23:59 on 30 November in Asia/Karachi.
    repository.calculatedAt.set("b", "2026-11-30T18:59:00.000Z");
    await assert.rejects(service.finalize(period.id, "u1"), (error: unknown) => error instanceof ConflictError && /Recalculate/.test(error.message));
    assert.equal(repository.periods[0]!.status, "DRAFT");

    // 00:00 on 1 December in Asia/Karachi, although still 30 November in UTC.
    repository.calculatedAt.set("b", "2026-11-30T19:00:00.000Z");
    const finalized = await service.finalize(period.id, "u1");
    assert.equal(finalized.period.status, "FINALIZED");
  });

  it("finalizes a stale draft after it is recalculated", async () => {
    const { service, repository } = setup();
    const { period } = await service.createPeriod(2026, 11);
    repository.calculatedAt.set("a", "2026-11-15T06:00:00.000Z");
    await assert.rejects(service.finalize(period.id, "u1"), ConflictError);
    await service.recalculate(period.id);
    assert.equal((await service.finalize(period.id, "u1")).period.status, "FINALIZED");
  });

  it("reports an unknown period", async () => {
    const { service } = setup();
    await assert.rejects(service.getPeriod("nope"), NotFoundError);
    await assert.rejects(service.recalculate("nope"), NotFoundError);
    await assert.rejects(service.finalize("nope", "u1"), NotFoundError);
  });
});

describe("PayrollService finalize safeguards", () => {
  it("refuses to finalize a draft that has no recorded full calculation", async () => {
    const { service, repository } = setup();
    const { period } = await service.createPeriod(2026, 11);
    repository.fingerprint = null;
    await assert.rejects(service.finalize(period.id, "u1"), asksToRecalculate);
    assert.equal(repository.periods[0]!.status, "DRAFT");
  });

  const changes: [string, (context: ReturnType<typeof setup>) => void][] = [
    ["attendance", ({ marks }) => marks.set("a:2026-11-04", "LEAVE")],
    ["attendance on the padded sandwich days", ({ marks }) => marks.set("a:2026-12-01", "LEAVE")],
    ["holidays", ({ holidayDates }) => holidayDates.add("2026-11-09")],
    ["salary rates", ({ repository }) => (repository.rates[0] = rate("a", "30000.00"))],
    ["employment status", ({ roster }) => roster.histories.get("a")!.push(statusChange("a", "PERMANENT", "RESIGNED", "2026-11-20"))],
    ["the set of employed employees", ({ roster }) => (roster.people.find((person) => person.id === "c")!.joiningDate = "2026-11-01")],
  ];
  for (const [name, change] of changes) {
    it(`refuses to finalize after ${name} changed, until recalculated`, async () => {
      const context = setup();
      const { period } = await context.service.createPeriod(2026, 11);
      change(context);
      await assert.rejects(context.service.finalize(period.id, "u1"), asksToRecalculate);
      assert.equal(context.repository.periods[0]!.status, "DRAFT");
      await context.service.recalculate(period.id);
      assert.equal((await context.service.finalize(period.id, "u1")).period.status, "FINALIZED");
    });
  }

  it("ignores changes the period does not use", async () => {
    const { service, repository, roster, marks } = setup();
    repository.rates = repository.rates.filter((candidate) => candidate.employeeId !== "b");
    const { period } = await service.createPeriod(2026, 11);
    marks.set("b:2026-11-04", "LEAVE");
    roster.histories.get("a")!.push(statusChange("a", "PERMANENT", "RESIGNED", "2026-12-10"));
    assert.equal((await service.finalize(period.id, "u1")).period.status, "FINALIZED");
  });

  it("refuses to finalize a single payslip regenerated from inputs that were later undone", async () => {
    const { service, marks } = setup();
    const { period } = await service.createPeriod(2026, 11);
    marks.set("a:2026-11-04", "LEAVE");
    await service.generateEmployeePayslip("a", 2026, 11);
    marks.delete("a:2026-11-04");
    await assert.rejects(service.finalize(period.id, "u1"), asksToRecalculate);
  });

  it("keeps skipped employees with the period for reading and finalizing", async () => {
    const { service, repository } = setup();
    repository.rates = repository.rates.filter((candidate) => candidate.employeeId !== "b");
    const { period } = await service.createPeriod(2026, 11);
    const detail = await service.getPeriod(period.id);
    assert.deepEqual(detail.skipped.map((entry) => [entry.employee.employeeId, entry.reason]), [["TEb", "NO_SALARY_RATE"]]);
    const finalized = await service.finalize(period.id, "u1");
    assert.deepEqual(finalized.skipped.map((entry) => entry.employee.employeeId), ["TEb"]);
  });
});

describe("PayrollService employment history", () => {
  it("does not pay the gap before a rehire and skips months spent away", async () => {
    const { service, repository, roster } = setup();
    roster.histories.get("a")!.push(
      statusChange("a", "PERMANENT", "RESIGNED", "2026-10-01"),
      statusChange("a", "RESIGNED", "PERMANENT", "2026-11-16"),
    );
    await service.createPeriod(2026, 10);
    assert.equal(repository.payslips.some((payslip) => payslip.employeeId === "a"), false);
    await assert.rejects(service.generateEmployeePayslip("a", 2026, 10), ConflictError);

    await service.createPeriod(2026, 11);
    assert.equal(repository.payslips.find((payslip) => payslip.employeeId === "a")?.payableDays, 11);
  });

  it("keeps the original leaving day when RESIGNED changes to TERMINATED", async () => {
    const { service, repository, roster } = setup();
    roster.people.find((person) => person.id === "d")!.employmentStatus = "TERMINATED";
    roster.histories.get("d")!.push(statusChange("d", "RESIGNED", "TERMINATED", "2026-11-20"));
    await service.createPeriod(2026, 11);
    assert.equal(repository.payslips.find((payslip) => payslip.employeeId === "d")?.payableDays, 6);
    assert.equal((await service.generateEmployeePayslip("d", 2026, 11)).payableDays, 6);
  });
});

describe("PayrollService.generateEmployeePayslip", () => {
  it("leaves no period behind when the employee cannot be paid", async () => {
    const { service, repository } = setup();
    await assert.rejects(service.generateEmployeePayslip("c", 2026, 11), ConflictError);
    await assert.rejects(service.generateEmployeePayslip("d", 2026, 12), ConflictError);
    await assert.rejects(service.generateEmployeePayslip("c", 2026, 12), ConflictError);
    assert.deepEqual(repository.periods, []);
    const run = await service.createPeriod(2026, 11);
    assert.equal(run.period.status, "DRAFT");
  });

  it("creates the month with the payslip, then replaces it on the same draft", async () => {
    const { service, repository } = setup();
    const created = await service.generateEmployeePayslip("a", 2026, 11);
    assert.equal(repository.periods.length, 1);
    assert.equal(created.payrollPeriodId, repository.periods[0]!.id);
    assert.equal(created.netAmount, "22000.00");
    const replaced = await service.generateEmployeePayslip("a", 2026, 11);
    assert.equal(replaced.payrollPeriodId, created.payrollPeriodId);
    assert.equal(repository.payslips.length, 1);

    await assert.rejects(service.finalize(created.payrollPeriodId, "u1"), asksToRecalculate);
    await service.recalculate(created.payrollPeriodId);
    await service.finalize(created.payrollPeriodId, "u1");
    await assert.rejects(service.generateEmployeePayslip("a", 2026, 11), ConflictError);
  });
});

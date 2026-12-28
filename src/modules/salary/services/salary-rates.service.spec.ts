// Purpose: Cover the salary rate rules: a change keeps the old rate as history, the start date must move forward, and the same salary is refused.
// Boundary: An in-memory repository, a stub employees service, and a fixed calendar stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { EmployeesService } from "../../employees/services/employees.service";
import { SalaryRatesService } from "./salary-rates.service";
import { FakeSalaryRepository, FixedCalendar, setup } from "./salary-rates-test-support";

describe("SalaryRatesService.set", () => {
  it("opens the first rate today in the default currency", async () => {
    const { service } = setup();
    const rate = await service.set("e1", { amount: "150000" }, "u1");
    assert.deepEqual([rate.amount, rate.currencyCode, rate.effectiveFrom, rate.effectiveTo, rate.setByUserId], ["150000.00", "PKR", "2026-12-15", null, "u1"]);
  });

  it("keeps the current rate's currency when an update leaves currencyCode out", async () => {
    const { service } = setup();
    await service.set("e1", { amount: "2000", currencyCode: "USD", effectiveFrom: "2026-01-01" }, "u1");
    const updated = await service.set("e1", { amount: "2500", effectiveFrom: "2026-06-01" }, "u1");
    assert.equal(updated.currencyCode, "USD");
    await assert.rejects(service.set("e1", { amount: "2500", effectiveFrom: "2026-07-01" }, "u1"), ConflictError);
    const switched = await service.set("e1", { amount: "700000", currencyCode: "PKR", effectiveFrom: "2026-08-01" }, "u1");
    assert.equal(switched.currencyCode, "PKR");
  });

  it("keeps the old rate as history when the salary changes", async () => {
    const { service } = setup();
    await service.set("e1", { amount: "150000", effectiveFrom: "2026-01-01" }, "u1");
    await service.set("e1", { amount: "175000.50", effectiveFrom: "2026-12-01" }, "u1");
    const history = await service.history("e1");
    assert.deepEqual(history.items.map((rate) => [rate.amount, rate.effectiveFrom, rate.effectiveTo]), [
      ["175000.50", "2026-12-01", null],
      ["150000.00", "2026-01-01", "2026-11-30"],
    ]);
    assert.equal(history.current?.amount, "175000.50");
  });

  it("schedules a future change and keeps the earlier rate current until then", async () => {
    const { service } = setup();
    await service.set("e1", { amount: "150000", effectiveFrom: "2026-01-01" }, "u1");
    await service.set("e1", { amount: "180000", effectiveFrom: "2027-01-01" }, "u1");
    const history = await service.history("e1");
    assert.equal(history.items[0]?.amount, "180000.00");
    assert.equal(history.current?.amount, "150000.00");
  });

  it("refuses a start date that is not after the open rate's start", async () => {
    const { service, repository } = setup();
    await service.set("e1", { amount: "150000", effectiveFrom: "2026-06-01" }, "u1");
    await assert.rejects(service.set("e1", { amount: "160000", effectiveFrom: "2026-06-01" }, "u1"), InvalidInputError);
    await assert.rejects(service.set("e1", { amount: "160000", effectiveFrom: "2026-05-01" }, "u1"), InvalidInputError);
    assert.equal(repository.rates.length, 1);
  });

  it("refuses the same amount and currency again, and a zero or malformed amount", async () => {
    const { service } = setup();
    await service.set("e1", { amount: "150000", effectiveFrom: "2026-01-01" }, "u1");
    await assert.rejects(service.set("e1", { amount: "150000.00", effectiveFrom: "2026-06-01" }, "u1"), ConflictError);
    await assert.rejects(service.set("e1", { amount: "0" }, "u1"), InvalidInputError);
    await assert.rejects(service.set("e1", { amount: "12.345" }, "u1"), InvalidInputError);
    await service.set("e1", { amount: "150000", currencyCode: "USD", effectiveFrom: "2026-06-01" }, "u1");
  });

  it("reports an unknown employee", async () => {
    const { service } = setup();
    await assert.rejects(service.set("nope", { amount: "1" }, "u1"), NotFoundError);
    await assert.rejects(service.history("nope"), NotFoundError);
  });

  it("has no current rate for an employee without one", async () => {
    const history = await setup().service.history("e1");
    assert.deepEqual(history, { current: null, items: [] });
  });

  it("refuses salary history for the CEO employee", async () => {
    const ceoEmployees = {
      get: async (id: string) => {
        if (id !== "ceo1") {
          throw new NotFoundError("Employee");
        }
        return { id };
      },
      requireNotCeoOperational: async (id: string, message: string) => {
        if (id === "ceo1") {
          throw new ConflictError(message);
        }
      },
    } as unknown as EmployeesService;
    const service = new SalaryRatesService(new FakeSalaryRepository(), ceoEmployees, new FixedCalendar());
    await assert.rejects(service.history("ceo1"), ConflictError);
    await assert.rejects(service.set("ceo1", { amount: "150000" }, "u1"), ConflictError);
  });
});

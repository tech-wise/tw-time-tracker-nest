// Purpose: Cover the salary rate rules: a change keeps the old rate as history, the start date must move forward, and the same salary is refused.
// Boundary: An in-memory repository, a stub employees service, and a fixed calendar stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays } from "../../../common/calendar";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { EmployeesService } from "../../employees/services/employees.service";
import { SalaryRepository } from "../repositories/salary.repository";
import { NewSalaryRate, SalaryRateView } from "../types";
import { SalaryRatesService } from "./salary-rates.service";

class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }
}

const employees = {
  get: async (id: string) => {
    if (id !== "e1") {
      throw new NotFoundError("Employee");
    }
    return { id };
  },
  requireNotCeoOperational: async () => undefined,
} as unknown as EmployeesService;

class FakeSalaryRepository extends SalaryRepository {
  rates: SalaryRateView[] = [];

  async listRates(employeeId: string): Promise<SalaryRateView[]> {
    return this.rates.filter((rate) => rate.employeeId === employeeId).sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom));
  }
  async findOpenRate(employeeId: string): Promise<SalaryRateView | null> {
    return this.rates.find((rate) => rate.employeeId === employeeId && rate.effectiveTo === null) ?? null;
  }
  async replaceRate(input: NewSalaryRate): Promise<SalaryRateView> {
    for (const rate of this.rates) {
      if (rate.employeeId === input.employeeId && rate.effectiveTo === null) {
        rate.effectiveTo = addDays(input.effectiveFrom, -1);
      }
    }
    const created: SalaryRateView = { id: `r${this.rates.length + 1}`, ...input, effectiveTo: null, createdAt: "2026-12-15T00:00:00.000Z" };
    this.rates.push(created);
    return created;
  }
  async findRatesOn(): Promise<SalaryRateView[]> {
    return [];
  }
  async listPeriods(): Promise<never[]> {
    return [];
  }
  async findPeriod(): Promise<null> {
    return null;
  }
  async findPeriodByMonth(): Promise<null> {
    return null;
  }
  async createPeriod(): Promise<never> {
    throw new Error("not used");
  }
  async replacePayslips(): Promise<void> {}
  async upsertPayslip(): Promise<never> {
    throw new Error("not used");
  }
  async finalizePeriod(): Promise<never> {
    throw new Error("not used");
  }
  async listPayslips(): Promise<never[]> {
    return [];
  }
  async listPayslipsForEmployee(): Promise<never[]> {
    return [];
  }
  async findPayslip(): Promise<null> {
    return null;
  }
}

function setup(): { service: SalaryRatesService; repository: FakeSalaryRepository } {
  const repository = new FakeSalaryRepository();
  return { service: new SalaryRatesService(repository, employees, new FixedCalendar()), repository };
}

describe("SalaryRatesService.set", () => {
  it("opens the first rate today in the default currency", async () => {
    const { service } = setup();
    const rate = await service.set("e1", { amount: "150000" }, "u1");
    assert.deepEqual([rate.amount, rate.currencyCode, rate.effectiveFrom, rate.effectiveTo, rate.setByUserId], ["150000.00", "PKR", "2026-12-15", null, "u1"]);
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

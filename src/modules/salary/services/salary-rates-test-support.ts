// Purpose: Shared in-memory salary-rate fakes for SalaryRatesService specs.
// Boundary: Stands in for PostgreSQL, EmployeesService, and the clock. No HTTP.
import { addDays } from "../../../common/calendar";
import { CompanyCalendar } from "../../../common/company-calendar";
import { NotFoundError } from "../../../common/domain-errors";
import { EmployeesService } from "../../employees/services/employees.service";
import { SalaryRepository } from "../repositories/salary.repository";
import { NewSalaryRate, SalaryRateView } from "../types";
import { SalaryRatesService } from "./salary-rates.service";

export class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }

  dateOf(instant: Date): string {
    return instant.toISOString().slice(0, 10);
  }
}

export const employees = {
  get: async (id: string) => {
    if (id !== "e1") {
      throw new NotFoundError("Employee");
    }
    return { id };
  },
  requireNotCeoOperational: async () => undefined,
} as unknown as EmployeesService;

export class FakeSalaryRepository extends SalaryRepository {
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
  async findCalculationFingerprint(): Promise<null> {
    return null;
  }
  async listSkipped(): Promise<never[]> {
    return [];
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

export function setup(): { service: SalaryRatesService; repository: FakeSalaryRepository } {
  const repository = new FakeSalaryRepository();
  return { service: new SalaryRatesService(repository, employees, new FixedCalendar()), repository };
}

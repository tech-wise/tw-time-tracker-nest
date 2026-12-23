// Purpose: Cover the payroll flow: which employees get a payslip, the rate used, skipped employees, the month limits, recalculation, and finalizing.
// Boundary: In-memory repository, stub employees and attendance services, and a fixed calendar stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { eachDay, isWeekend } from "../../../common/calendar";
import { AttendanceService } from "../../attendance/services/attendance.service";
import { EmployeesService } from "../../employees/services/employees.service";
import { EmployeeStatusChange, EmployeeView } from "../../employees/types";
import { SalaryRepository } from "../repositories/salary.repository";
import { NewPayslip, NewSalaryRate, PayrollPeriodView, PayslipView, SalaryRateView } from "../types";
import { PayrollService } from "./payroll.service";

class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }
}

function employee(id: string, joiningDate: string, status: EmployeeView["employmentStatus"] = "PERMANENT"): EmployeeView {
  return {
    id,
    employeeId: `TE${id}`,
    firstName: `First${id}`,
    lastName: "Last",
    email: `${id}@tw.local`,
    phoneNumber: null,
    designation: "Software Engineer",
    joiningDate,
    employmentStatus: status,
    department: { id: "d1", code: "TE", name: "Engineering" },
    userId: null,
    emergencyContact: null,
    avatarUrl: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const people = [employee("a", "2025-01-01"), employee("b", "2025-01-01"), employee("c", "2026-12-01"), employee("d", "2025-01-01", "RESIGNED")];

const employees = {
  get: async (id: string) => {
    const found = people.find((person) => person.id === id);
    if (!found) {
      throw new NotFoundError("Employee");
    }
    return found;
  },
  list: async (query: { page: number; pageSize: number }) => ({ items: people, page: query.page, pageSize: query.pageSize, total: people.length }),
  isCeo: async () => false,
  statusHistory: async (id: string): Promise<EmployeeStatusChange[]> => [
    { id: "h", employeeId: id, fromStatus: "PERMANENT", status: "RESIGNED", effectiveDate: "2026-11-10", reason: null, changedById: null, createdAt: "" },
  ],
  statusHistoryFor: async (ids: string[]): Promise<Map<string, EmployeeStatusChange[]>> => {
    const map = new Map<string, EmployeeStatusChange[]>();
    for (const id of ids) {
      map.set(id, [
        { id: "h", employeeId: id, fromStatus: "PERMANENT", status: "RESIGNED", effectiveDate: "2026-11-10", reason: null, changedById: null, createdAt: "" },
      ]);
    }
    return map;
  },
  hasActiveException: async () => false,
  employeeIdsWithExceptionOverlapping: async () => new Set<string>(),
} as unknown as EmployeesService;

const NOVEMBER_WEEKDAYS = eachDay("2026-11-01", "2026-11-30").filter((day) => !isWeekend(day));

const markLoads: Array<{ from: string; to: string }> = [];

const attendance = {
  forEmployee: async (id: string, canReadFormer: boolean, from: string, to: string) => {
    assert.equal(canReadFormer, true);
    const days = eachDay(from, to).filter((day) => !isWeekend(day));
    return {
      employeeId: id,
      from,
      to,
      items: days.map((date) => ({ date, status: id === "b" && date === NOVEMBER_WEEKDAYS[0] ? "LEAVE" : "FULL_ONSITE" })),
      summary: {},
    };
  },
  marksByEmployee: async (ids: string[], from: string, to: string) => {
    markLoads.push({ from, to });
    const days = eachDay(from, to).filter((day) => !isWeekend(day));
    const byEmployee = new Map<string, Map<string, string>>();
    for (const id of ids) {
      byEmployee.set(
        id,
        new Map(days.map((date) => [date, id === "b" && date === NOVEMBER_WEEKDAYS[0] ? "LEAVE" : "FULL_ONSITE"])),
      );
    }
    return byEmployee;
  },
} as unknown as AttendanceService;

function rate(employeeId: string, amount: string): SalaryRateView {
  return { id: `rate-${employeeId}`, employeeId, amount, currencyCode: "PKR", effectiveFrom: "2025-01-01", effectiveTo: null, setByUserId: "u1", createdAt: "" };
}

class FakeSalaryRepository extends SalaryRepository {
  rates = [rate("a", "21000.00"), rate("b", "21000.00"), rate("d", "21000.00")];
  periods: PayrollPeriodView[] = [];
  payslips: NewPayslip[] = [];
  asked: string[] = [];

  async listRates(): Promise<SalaryRateView[]> {
    return [];
  }
  async findOpenRate(): Promise<SalaryRateView | null> {
    return null;
  }
  async replaceRate(input: NewSalaryRate): Promise<SalaryRateView> {
    return { ...rate(input.employeeId, input.amount) };
  }
  async findRatesOn(ids: string[], date: string): Promise<SalaryRateView[]> {
    this.asked.push(date);
    return this.rates.filter((candidate) => ids.includes(candidate.employeeId));
  }
  async listPeriods(): Promise<PayrollPeriodView[]> {
    return this.periods;
  }
  async findPeriod(id: string): Promise<PayrollPeriodView | null> {
    return this.periods.find((period) => period.id === id) ?? null;
  }
  async findPeriodByMonth(year: number, month: number): Promise<PayrollPeriodView | null> {
    return this.periods.find((period) => period.year === year && period.month === month) ?? null;
  }
  async createPeriod(year: number, month: number, payslips: NewPayslip[]): Promise<PayrollPeriodView> {
    this.payslips = payslips;
    const period: PayrollPeriodView = { id: `p${this.periods.length + 1}`, year, month, status: "DRAFT", payslipCount: payslips.length, finalizedAt: null, finalizedById: null, createdAt: "" };
    this.periods.push(period);
    return period;
  }
  async replacePayslips(_id: string, payslips: NewPayslip[]): Promise<void> {
    this.payslips = payslips;
  }
  async upsertPayslip(periodId: string, payslip: NewPayslip): Promise<PayslipView> {
    this.payslips = this.payslips.filter((row) => row.employeeId !== payslip.employeeId).concat(payslip);
    const period = this.periods.find((candidate) => candidate.id === periodId)!;
    return {
      id: `slip-${payslip.employeeId}`,
      employee: { id: payslip.employeeId, employeeId: `TE${payslip.employeeId}`, firstName: "First", lastName: "Last" },
      payrollPeriodId: periodId,
      year: period.year,
      month: period.month,
      salaryRateId: payslip.salaryRateId,
      baseAmount: payslip.baseAmount,
      currencyCode: payslip.currencyCode,
      workingDays: payslip.workingDays,
      payableDays: payslip.payableDays,
      unpaidDays: payslip.unpaidDays,
      extraDays: payslip.extraDays,
      netAmount: payslip.netAmount,
      calculatedAt: "2026-12-15T00:00:00.000Z",
    };
  }
  async finalizePeriod(id: string, userId: string): Promise<PayrollPeriodView> {
    const period = this.periods.find((candidate) => candidate.id === id)!;
    period.status = "FINALIZED";
    period.finalizedById = userId;
    return period;
  }
  async listPayslips(): Promise<PayslipView[]> {
    return [];
  }
  async listPayslipsForEmployee(): Promise<PayslipView[]> {
    return [];
  }
  async findPayslip(): Promise<PayslipView | null> {
    return null;
  }
}

function setup(): { service: PayrollService; repository: FakeSalaryRepository } {
  const repository = new FakeSalaryRepository();
  const holidays = {
    holidaySetInRange: async () => new Set<string>(),
    listInRange: async () => [],
    listMarksInRange: async () => [],
    upsert: async () => {
      throw new Error("not used");
    },
    remove: async () => undefined,
  };
  return {
    service: new PayrollService(repository, employees, attendance, new FixedCalendar(), holidays as never),
    repository,
  };
}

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

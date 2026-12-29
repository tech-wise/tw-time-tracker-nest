// Purpose: Shared in-memory payroll fakes for PayrollService specs.
// Boundary: Stands in for PostgreSQL, employees, attendance, holidays, and the clock. No HTTP.
import assert from "node:assert/strict";
import { CompanyCalendar, ConfiguredCompanyCalendar } from "../../../common/company-calendar";
import { NotFoundError } from "../../../common/domain-errors";
import { eachDay, isWeekend } from "../../../common/calendar";
import { AttendanceService } from "../../attendance/services/attendance.service";
import { EmployeesService } from "../../employees/services/employees.service";
import { EmployeeStatusChange, EmployeeView, EmploymentStatus } from "../../employees/types";
import { SalaryRepository } from "../repositories/salary.repository";
import { CheckedCalculation, FullCalculation, NewPayslip, NewSalaryRate, PayrollPeriodView, PayslipView, SalaryRateView, SkippedEmployee } from "../types";
import { PayrollService } from "./payroll.service";

export class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }

  dateOf(instant: Date): string {
    return new ConfiguredCompanyCalendar("Asia/Karachi").dateOf(instant);
  }
}

export function employee(id: string, joiningDate: string, status: EmployeeView["employmentStatus"] = "PERMANENT"): EmployeeView {
  return {
    id,
    employeeId: `TE${id}`,
    employeeNumber: 1,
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

export function statusChange(employeeId: string, fromStatus: EmploymentStatus | null, status: EmploymentStatus, effectiveDate: string): EmployeeStatusChange {
  return { id: `h-${employeeId}-${effectiveDate}`, employeeId, fromStatus, status, effectiveDate, reason: null, changedById: null, createdAt: "" };
}

export type Roster = {
  people: EmployeeView[];
  histories: Map<string, EmployeeStatusChange[]>;
};

function roster(): Roster {
  const people = [employee("a", "2025-01-01"), employee("b", "2025-01-01"), employee("c", "2026-12-01"), employee("d", "2025-01-01", "RESIGNED")];
  const histories = new Map(people.map((person) => [person.id, [statusChange(person.id, null, "PERMANENT", person.joiningDate)]]));
  histories.get("d")!.push(statusChange("d", "PERMANENT", "RESIGNED", "2026-11-10"));
  return { people, histories };
}

// SALARY_OUTSIDE_SYSTEM dates by employee id.
type SalaryOutside = Map<string, { startsOn: string; endsOn: string | null }>;

function employeesOf({ people, histories }: Roster, exceptionDays: Map<string, Set<string>>, salaryOutside: SalaryOutside): EmployeesService {
  return {
    get: async (id: string) => {
      const found = people.find((person) => person.id === id);
      if (!found) {
        throw new NotFoundError("Employee");
      }
      return found;
    },
    list: async (query: { page: number; pageSize: number }) => ({ items: people, page: query.page, pageSize: query.pageSize, total: people.length }),
    isCeo: async () => false,
    statusHistoryFor: async (ids: string[]): Promise<Map<string, EmployeeStatusChange[]>> => {
      const map = new Map<string, EmployeeStatusChange[]>();
      for (const id of ids) {
        const rows = histories.get(id);
        if (rows) {
          map.set(id, rows);
        }
      }
      return map;
    },
    hasActiveException: async () => false,
    employeeIdsWithExceptionOverlapping: async (type: string, from: string, to: string) =>
      new Set(
        [...salaryOutside]
          .filter(([, row]) => type === "SALARY_OUTSIDE_SYSTEM" && row.startsOn <= to && (row.endsOn === null || row.endsOn >= from))
          .map(([id]) => id),
      ),
    exceptionDaysByEmployee: async (_type: string, from: string, to: string) =>
      new Map([...exceptionDays].map(([id, days]) => [id, new Set([...days].filter((day) => day >= from && day <= to))])),
  } as unknown as EmployeesService;
}

// Set as a mark to leave that day without one.
export const UNMARKED = "UNMARKED";

export const NOVEMBER_WEEKDAYS = eachDay("2026-11-01", "2026-11-30").filter((day) => !isWeekend(day));

export const markLoads: Array<{ from: string; to: string }> = [];

function attendanceOf(overrides: Map<string, string>): AttendanceService {
  return {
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
        new Map(
          days
            .map((date): [string, string] => [date, overrides.get(`${id}:${date}`) ?? (id === "b" && date === NOVEMBER_WEEKDAYS[0] ? "LEAVE" : "FULL_ONSITE")])
            .filter(([, status]) => status !== UNMARKED),
        ),
      );
    }
    return byEmployee;
  },
} as unknown as AttendanceService;
}

export function rate(employeeId: string, amount: string): SalaryRateView {
  return { id: `rate-${employeeId}`, employeeId, amount, currencyCode: "PKR", effectiveFrom: "2025-01-01", effectiveTo: null, setByUserId: "u1", createdAt: "" };
}

export class FakeSalaryRepository extends SalaryRepository {
  rates = [rate("a", "21000.00"), rate("b", "21000.00"), rate("d", "21000.00")];
  periods: PayrollPeriodView[] = [];
  payslips: NewPayslip[] = [];
  asked: string[] = [];
  calculatedAt = new Map<string, string>();
  fingerprint: string | null = null;
  skipped: FullCalculation["skipped"] = [];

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
  async createPeriod(year: number, month: number, payslips: NewPayslip[], _calculatedAt: Date, full?: FullCalculation): Promise<PayrollPeriodView> {
    this.payslips = payslips;
    this.fingerprint = full?.fingerprint ?? null;
    this.skipped = full?.skipped ?? [];
    const period: PayrollPeriodView = { id: `p${this.periods.length + 1}`, year, month, status: "DRAFT", payslipCount: payslips.length, finalizedAt: null, finalizedById: null, createdAt: "" };
    this.periods.push(period);
    return period;
  }
  async replacePayslips(_id: string, payslips: NewPayslip[], _calculatedAt: Date, full: FullCalculation): Promise<void> {
    this.payslips = payslips;
    this.fingerprint = full.fingerprint;
    this.skipped = full.skipped;
    this.calculatedAt.clear();
  }
  async upsertPayslip(periodId: string, payslip: NewPayslip): Promise<PayslipView> {
    this.payslips = this.payslips.filter((row) => row.employeeId !== payslip.employeeId).concat(payslip);
    this.skipped = this.skipped.filter((row) => row.employeeId !== payslip.employeeId);
    return this.view(periodId, payslip);
  }
  private view(periodId: string, payslip: NewPayslip): PayslipView {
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
      calculatedAt: this.calculatedAt.get(payslip.employeeId) ?? "2026-12-15T00:00:00.000Z",
    };
  }
  async findCalculationFingerprint(): Promise<string | null> {
    return this.fingerprint;
  }
  async listSkipped(): Promise<SkippedEmployee[]> {
    return this.skipped.map((row) => ({
      employee: { id: row.employeeId, employeeId: `TE${row.employeeId}`, firstName: "First", lastName: "Last" },
      reason: row.reason,
    }));
  }
  async finalizePeriod(id: string, userId: string, _finalizedAt: Date, checked: CheckedCalculation): Promise<PayrollPeriodView> {
    assert.equal(checked.fingerprint, this.fingerprint);
    const period = this.periods.find((candidate) => candidate.id === id)!;
    period.status = "FINALIZED";
    period.finalizedById = userId;
    return period;
  }
  async listPayslips(periodId: string): Promise<PayslipView[]> {
    return this.payslips.map((payslip) => this.view(periodId, payslip));
  }
  async listPayslipsForEmployee(): Promise<PayslipView[]> {
    return [];
  }
  async findPayslip(periodId: string, employeeId: string): Promise<PayslipView | null> {
    const found = this.payslips.find((payslip) => payslip.employeeId === employeeId);
    return found ? this.view(periodId, found) : null;
  }
}

export function setup(): {
  service: PayrollService;
  repository: FakeSalaryRepository;
  roster: Roster;
  // Keyed "employeeId:YYYY-MM-DD".
  marks: Map<string, string>;
  holidayDates: Set<string>;
  // Days covered by ATTENDANCE_WITHOUT_TIMES, by employee id.
  exceptionDays: Map<string, Set<string>>;
  salaryOutside: SalaryOutside;
} {
  const repository = new FakeSalaryRepository();
  const staff = roster();
  const marks = new Map<string, string>();
  const holidayDates = new Set<string>();
  const exceptionDays = new Map<string, Set<string>>();
  const salaryOutside: SalaryOutside = new Map();
  const holidays = {
    holidaySetInRange: async () => new Set(holidayDates),
    listInRange: async () => [],
    listMarksInRange: async () => [],
    upsert: async () => {
      throw new Error("not used");
    },
    remove: async () => undefined,
  };
  return {
    service: new PayrollService(repository, employeesOf(staff, exceptionDays, salaryOutside), attendanceOf(marks), new FixedCalendar(), holidays as never),
    repository,
    roster: staff,
    marks,
    holidayDates,
    exceptionDays,
    salaryOutside,
  };
}

// Purpose: Run the payroll use cases: create a month with its payslips, recalculate a draft, finalize it, generate one employee payslip anytime (including mid-month), and read periods and payslips.
// Boundary: Reads employees through EmployeesService and attendance through AttendanceService. The arithmetic is in payroll-calculator.ts. A finalized period is never changed. Does not know HTTP or SQL.
import { Injectable } from "@nestjs/common";
import { addDays, monthRange } from "../../../common/calendar";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { AttendanceService } from "../../attendance/services/attendance.service";
import { AttendanceStatus } from "../../attendance/types";
import { EmployeesService } from "../../employees/services/employees.service";
import { HolidaysService } from "../../holidays/services/holidays.service";
import { EmployeeView, LEFT_STATUSES } from "../../employees/types";
import { SalaryRepository } from "../repositories/salary.repository";
import { NewPayslip, PayrollPeriodDetail, PayrollPeriodView, PayrollRun, PayslipView, SkippedEmployee } from "../types";
import { DEFAULT_PAY_POLICY, SALARY_RULES } from "../../../config/salary.rules";
import { formatMoney, parseMoney } from "./money";
import { calculatePay } from "./payroll-calculator";

const CEO_EXCLUDED = "The CEO is not included in payroll";

type Calculation = { payslips: NewPayslip[]; skipped: SkippedEmployee[] };

@Injectable()
export class PayrollService {
  constructor(
    private readonly salary: SalaryRepository,
    private readonly employees: EmployeesService,
    private readonly attendance: AttendanceService,
    private readonly calendar: CompanyCalendar,
    private readonly holidays: HolidaysService,
  ) {}

  // Newest month first.
  listPeriods(): Promise<PayrollPeriodView[]> {
    return this.salary.listPeriods();
  }

  // The period and its payslips. Throws NotFoundError for an unknown id.
  async getPeriod(id: string): Promise<PayrollPeriodDetail> {
    const period = await this.requirePeriod(id);
    return { period, items: await this.salary.listPayslips(id) };
  }

  // Payslips of one employee, newest month first. Throws NotFoundError for an unknown employee.
  async employeePayslips(employeeId: string, viewerRoleSlug?: string): Promise<PayslipView[]> {
    await this.requirePayrollEmployee(employeeId, viewerRoleSlug);
    return this.salary.listPayslipsForEmployee(employeeId);
  }

  // Calculates a DRAFT period for the month. The month must not be after the current one, and each month exists once. Mid-month is allowed; the perfect-attendance bonus applies only after the month ends.
  async createPeriod(year: number, month: number): Promise<PayrollRun> {
    this.requireMonthNotAfterToday(year, month);
    if (await this.salary.findPeriodByMonth(year, month)) {
      throw new ConflictError(`A payroll period for ${year}-${String(month).padStart(2, "0")} already exists`);
    }
    const calculation = await this.calculate(year, month);
    const period = await this.salary.createPeriod(year, month, calculation.payslips, new Date());
    return { period, items: await this.salary.listPayslips(period.id), skipped: calculation.skipped };
  }

  // Calculates the payslips again from the current rates and attendance. Only a DRAFT can be recalculated.
  async recalculate(id: string): Promise<PayrollRun> {
    const period = await this.requirePeriod(id);
    if (period.status !== "DRAFT") {
      throw new ConflictError("The payroll period is finalized and cannot be recalculated");
    }
    const calculation = await this.calculate(period.year, period.month);
    await this.salary.replacePayslips(id, calculation.payslips, new Date());
    return { period: await this.requirePeriod(id), items: await this.salary.listPayslips(id), skipped: calculation.skipped };
  }

  // Creates the month's DRAFT period when missing, then writes or replaces that one employee's payslip. Works mid-month and for mid-month leavers.
  async generateEmployeePayslip(employeeId: string, year: number, month: number): Promise<PayslipView> {
    this.requireMonthNotAfterToday(year, month);
    const employee = await this.requirePayrollEmployee(employeeId);
    let period = await this.salary.findPeriodByMonth(year, month);
    if (!period) {
      period = await this.salary.createPeriod(year, month, [], new Date());
    } else if (period.status !== "DRAFT") {
      throw new ConflictError("The payroll period is finalized and cannot be recalculated");
    }
    const payslip = await this.calculateOne(employee, year, month);
    if (!payslip) {
      throw new ConflictError("The employee has no salary rate for this month");
    }
    return this.salary.upsertPayslip(period.id, payslip, new Date());
  }

  // Freezes a DRAFT whose month has ended. The payslips stay as last calculated, so recalculate first when attendance changed.
  async finalize(id: string, userId: string): Promise<PayrollPeriodDetail> {
    const period = await this.requirePeriod(id);
    if (period.status !== "DRAFT") {
      throw new ConflictError("The payroll period is already finalized");
    }
    if (this.calendar.today() <= monthRange(period.year, period.month).last) {
      throw new ConflictError("The month has not ended yet, so its payroll cannot be finalized");
    }
    const finalized = await this.salary.finalizePeriod(id, userId, new Date());
    return { period: finalized, items: await this.salary.listPayslips(id) };
  }

  // Raises a validation error when the month is later than the current month.
  private requireMonthNotAfterToday(year: number, month: number): void {
    const [todayYear, todayMonth] = this.calendar.today().split("-").map(Number);
    if (year * 12 + month > todayYear! * 12 + todayMonth!) {
      throw new InvalidInputError([{ field: "month", message: "year and month must not be after the current month" }]);
    }
  }

  private async requirePeriod(id: string): Promise<PayrollPeriodView> {
    const period = await this.salary.findPeriod(id);
    if (!period) {
      throw new NotFoundError("Payroll period");
    }
    return period;
  }

  private async requirePayrollEmployee(employeeId: string, viewerRoleSlug?: string): Promise<EmployeeView> {
    const employee = await this.employees.get(employeeId, viewerRoleSlug);
    if (await this.employees.isCeo(employeeId)) {
      throw new ConflictError(CEO_EXCLUDED);
    }
    return employee;
  }

  // One payslip per employed employee that has a rate for the month. The rate is the one in effect on the month's last day.
  private async calculate(year: number, month: number): Promise<Calculation> {
    const { first, last } = monthRange(year, month);
    const holidaySet = await this.holidays.holidaySetInRange(first, last);
    const employed = await this.employedDuring(first, last);
    const employeeIds = employed.map((entry) => entry.employee.id);
    const rates = new Map((await this.salary.findRatesOn(employeeIds, last)).map((rate) => [rate.employeeId, rate]));
    const marksByEmployee = await this.attendance.marksByEmployee(
      employeeIds,
      addDays(first, -SALARY_RULES.sandwichMarkPadDays),
      addDays(last, SALARY_RULES.sandwichMarkPadDays),
    );
    const payslips: NewPayslip[] = [];
    const skipped: SkippedEmployee[] = [];
    for (const { employee, employedUntil } of employed) {
      const rate = rates.get(employee.id);
      const owner = { id: employee.id, employeeId: employee.employeeId, firstName: employee.firstName, lastName: employee.lastName };
      const baseCents = rate ? parseMoney(rate.amount) : null;
      if (!rate || baseCents === null) {
        skipped.push({ employee: owner, reason: "NO_SALARY_RATE" });
        continue;
      }
      const marks = marksByEmployee.get(employee.id) ?? new Map<string, AttendanceStatus>();
      const result = calculatePay({
        year,
        month,
        baseCents,
        employedFrom: employee.joiningDate,
        employedUntil,
        marks,
        today: this.calendar.today(),
        policy: DEFAULT_PAY_POLICY,
        mode: "standard",
        holidays: holidaySet,
      });
      payslips.push({
        employeeId: employee.id,
        salaryRateId: rate.id,
        baseAmount: rate.amount,
        currencyCode: rate.currencyCode,
        workingDays: result.workingDays,
        payableDays: result.payableDays,
        unpaidDays: result.unpaidDays,
        extraDays: result.extraDays,
        netAmount: formatMoney(result.netCents),
      });
    }
    return { payslips, skipped };
  }

  // Null when the employee was not employed in the month or has no rate.
  private async calculateOne(employee: EmployeeView, year: number, month: number): Promise<NewPayslip | null> {
    const { first, last } = monthRange(year, month);
    if (employee.joiningDate > last) {
      throw new ConflictError("The employee had not joined by the end of this month");
    }
    const history = (LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus)
      ? ((await this.employees.statusHistoryFor([employee.id])).get(employee.id) ?? [])
      : [];
    const employedUntil = this.leavingDay(employee, history);
    if (employedUntil !== null && employedUntil <= first) {
      throw new ConflictError("The employee had already left before this month");
    }
    const rate = (await this.salary.findRatesOn([employee.id], last))[0];
    const baseCents = rate ? parseMoney(rate.amount) : null;
    if (!rate || baseCents === null) {
      return null;
    }
    const marks =
      (await this.attendance.marksByEmployee(
        [employee.id],
        addDays(first, -SALARY_RULES.sandwichMarkPadDays),
        addDays(last, SALARY_RULES.sandwichMarkPadDays),
      )).get(employee.id) ?? new Map<string, AttendanceStatus>();
    const holidaySet = await this.holidays.holidaySetInRange(first, last);
    const result = calculatePay({
      year,
      month,
      baseCents,
      employedFrom: employee.joiningDate,
      employedUntil,
      marks,
      today: this.calendar.today(),
      policy: DEFAULT_PAY_POLICY,
      mode: "standard",
      holidays: holidaySet,
    });
    return {
      employeeId: employee.id,
      salaryRateId: rate.id,
      baseAmount: rate.amount,
      currencyCode: rate.currencyCode,
      workingDays: result.workingDays,
      payableDays: result.payableDays,
      unpaidDays: result.unpaidDays,
      extraDays: result.extraDays,
      netAmount: formatMoney(result.netCents),
    };
  }

  // Employees who joined by the month's last day and had not left before its first day, with the day they left, if they did.
  private async employedDuring(first: string, last: string): Promise<{ employee: EmployeeView; employedUntil: string | null }[]> {
    const candidates = (await this.allEmployees()).filter((employee) => employee.joiningDate <= last);
    const leftIds = candidates
      .filter((employee) => (LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus))
      .map((employee) => employee.id);
    const histories = await this.employees.statusHistoryFor(leftIds);
    const employed: { employee: EmployeeView; employedUntil: string | null }[] = [];
    for (const employee of candidates) {
      const employedUntil = this.leavingDay(employee, histories.get(employee.id) ?? []);
      if (employedUntil !== null && employedUntil <= first) {
        continue;
      }
      employed.push({ employee, employedUntil });
    }
    return employed;
  }

  // The effective date of the leaving status, which is the first day the employee is no longer employed. Null while employed.
  private leavingDay(employee: EmployeeView, history: { effectiveDate: string }[]): string | null {
    if (!(LEFT_STATUSES as readonly string[]).includes(employee.employmentStatus)) {
      return null;
    }
    return history[history.length - 1]?.effectiveDate ?? null;
  }

  private async allEmployees(): Promise<EmployeeView[]> {
    const all: EmployeeView[] = [];
    for (let page = 1; ; page += 1) {
      const result = await this.employees.list({ page, pageSize: SALARY_RULES.payrollEmployeePageSize });
      all.push(...result.items);
      if (all.length >= result.total || result.items.length === 0) {
        return all;
      }
    }
  }
}

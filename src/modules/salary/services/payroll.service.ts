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
import { EmploymentInterval, employmentIntervals, isEmployedDuring } from "../../employees/employment-intervals";
import { EmployeeView } from "../../employees/types";
import { SalaryRepository } from "../repositories/salary.repository";
import { FullCalculation, NewPayslip, PayrollPeriodDetail, PayrollPeriodView, PayrollRun, PayslipView, SkippedEmployee } from "../types";
import { DEFAULT_PAY_POLICY, SALARY_RULES } from "../../../config/salary.rules";
import { formatMoney, parseMoney } from "./money";
import { calculatePay } from "./payroll-calculator";
import { FingerprintEmployee, payrollFingerprint, samePayslips } from "./payroll-fingerprint";

const CEO_EXCLUDED = "The CEO is not included in payroll";
const SALARY_OUTSIDE_SYSTEM = "This employee's salary is handled outside the system for this month, so no payslip can be generated";

type Calculation = { payslips: NewPayslip[]; skipped: SkippedEmployee[]; fingerprint: string };

function fullCalculation(calculation: Calculation): FullCalculation {
  return {
    fingerprint: calculation.fingerprint,
    skipped: calculation.skipped.map((entry) => ({ employeeId: entry.employee.id, reason: entry.reason })),
  };
}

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

  // The period, its payslips, and the employees skipped by its last full calculation. Throws NotFoundError for an unknown id.
  async getPeriod(id: string): Promise<PayrollPeriodDetail> {
    const period = await this.requirePeriod(id);
    return { period, items: await this.salary.listPayslips(id), skipped: await this.salary.listSkipped(id) };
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
    const period = await this.salary.createPeriod(year, month, calculation.payslips, new Date(), fullCalculation(calculation));
    return { period, items: await this.salary.listPayslips(period.id), skipped: calculation.skipped };
  }

  // Calculates the payslips again from the current rates and attendance. Only a DRAFT can be recalculated.
  async recalculate(id: string): Promise<PayrollRun> {
    const period = await this.requirePeriod(id);
    if (period.status !== "DRAFT") {
      throw new ConflictError("The payroll period is finalized and cannot be recalculated");
    }
    const calculation = await this.calculate(period.year, period.month);
    await this.salary.replacePayslips(id, calculation.payslips, new Date(), fullCalculation(calculation));
    return { period: await this.requirePeriod(id), items: await this.salary.listPayslips(id), skipped: calculation.skipped };
  }

  // Writes or replaces that one employee's payslip. A missing month is created as a DRAFT together with the payslip, only after the calculation succeeds. Works mid-month and for mid-month leavers.
  async generateEmployeePayslip(employeeId: string, year: number, month: number): Promise<PayslipView> {
    this.requireMonthNotAfterToday(year, month);
    const employee = await this.requirePayrollEmployee(employeeId);
    const period = await this.salary.findPeriodByMonth(year, month);
    if (period && period.status !== "DRAFT") {
      throw new ConflictError("The payroll period is finalized and cannot be recalculated");
    }
    const payslip = await this.calculateOne(employee, year, month);
    if (!payslip) {
      throw new ConflictError("The employee has no salary rate for this month");
    }
    if (period) {
      return this.salary.upsertPayslip(period.id, payslip, new Date());
    }
    const created = await this.salary.createPeriod(year, month, [payslip], new Date());
    const stored = await this.salary.findPayslip(created.id, employee.id);
    if (!stored) {
      throw new NotFoundError("Payslip");
    }
    return stored;
  }

  // Freezes a DRAFT whose month has ended, whose payslips were all calculated after that month, and whose full calculation still matches its inputs. The payslips stay as last calculated.
  async finalize(id: string, userId: string): Promise<PayrollPeriodDetail> {
    const period = await this.requirePeriod(id);
    if (period.status !== "DRAFT") {
      throw new ConflictError("The payroll period is already finalized");
    }
    const { last } = monthRange(period.year, period.month);
    if (this.calendar.today() <= last) {
      throw new ConflictError("The month has not ended yet, so its payroll cannot be finalized");
    }
    const payslips = await this.salary.listPayslips(id);
    if (payslips.some((payslip) => this.calendar.dateOf(new Date(payslip.calculatedAt)) <= last)) {
      throw new ConflictError("Some payslips were calculated before the month ended. Recalculate the payroll period before finalizing it");
    }
    const fingerprint = await this.salary.findCalculationFingerprint(id);
    if (fingerprint === null) {
      throw new ConflictError("The payroll period has not had a full calculation. Recalculate the payroll period before finalizing it");
    }
    const current = await this.calculate(period.year, period.month);
    if (current.fingerprint !== fingerprint || !samePayslips(payslips, current.payslips)) {
      throw new ConflictError(
        "Attendance, employee exceptions, holidays, salary rates, or employment status changed after the last calculation. Recalculate the payroll period before finalizing it",
      );
    }
    const finalized = await this.salary.finalizePeriod(id, userId, new Date(), { fingerprint, payslipIds: payslips.map((payslip) => payslip.id) });
    return { period: finalized, items: await this.salary.listPayslips(id), skipped: await this.salary.listSkipped(id) };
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
  // A SALARY_OUTSIDE_SYSTEM exception that touches the month leaves the employee out, also when they have a rate.
  private async calculate(year: number, month: number): Promise<Calculation> {
    const { first, last } = monthRange(year, month);
    const holidaySet = await this.holidays.holidaySetInRange(first, last);
    const employed = await this.employedDuring(first, last);
    const employeeIds = employed.map((entry) => entry.employee.id);
    const rates = new Map((await this.salary.findRatesOn(employeeIds, last)).map((rate) => [rate.employeeId, rate]));
    const marksFrom = addDays(first, -SALARY_RULES.sandwichMarkPadDays);
    const marksTo = addDays(last, SALARY_RULES.sandwichMarkPadDays);
    const marksByEmployee = await this.attendance.marksByEmployee(employeeIds, marksFrom, marksTo);
    const optionalDaysByEmployee = await this.employees.exceptionDaysByEmployee("ATTENDANCE_WITHOUT_TIMES", first, last);
    const excludedIds = await this.employees.employeeIdsWithExceptionOverlapping("SALARY_OUTSIDE_SYSTEM", first, last);
    const payslips: NewPayslip[] = [];
    const skipped: SkippedEmployee[] = [];
    const inputs: FingerprintEmployee[] = [];
    for (const { employee, employment } of employed) {
      const rate = rates.get(employee.id);
      const marks = marksByEmployee.get(employee.id) ?? new Map<string, AttendanceStatus>();
      const optionalDays = optionalDaysByEmployee.get(employee.id) ?? new Set<string>();
      const excluded = excludedIds.has(employee.id);
      inputs.push({ employeeId: employee.id, employment, rate, marks, optionalDays, excluded });
      const owner = { id: employee.id, employeeId: employee.employeeId, firstName: employee.firstName, lastName: employee.lastName };
      if (excluded) {
        skipped.push({ employee: owner, reason: "EXCLUDED_FROM_PAYROLL" });
        continue;
      }
      const baseCents = rate ? parseMoney(rate.amount) : null;
      if (!rate || baseCents === null) {
        skipped.push({ employee: owner, reason: "NO_SALARY_RATE" });
        continue;
      }
      const result = calculatePay({
        year,
        month,
        baseCents,
        employment,
        marks,
        today: this.calendar.today(),
        policy: DEFAULT_PAY_POLICY,
        mode: "standard",
        optionalDays,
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
    return { payslips, skipped, fingerprint: payrollFingerprint({ from: marksFrom, to: marksTo, holidays: holidaySet, employees: inputs }) };
  }

  // Null when the employee was not employed in the month or has no rate.
  private async calculateOne(employee: EmployeeView, year: number, month: number): Promise<NewPayslip | null> {
    const { first, last } = monthRange(year, month);
    if (employee.joiningDate > last) {
      throw new ConflictError("The employee had not joined by the end of this month");
    }
    const history = (await this.employees.statusHistoryFor([employee.id])).get(employee.id) ?? [];
    const employment = employmentIntervals(employee.joiningDate, history);
    if (!isEmployedDuring(employment, first, last)) {
      throw new ConflictError("The employee was not employed during this month");
    }
    if ((await this.employees.employeeIdsWithExceptionOverlapping("SALARY_OUTSIDE_SYSTEM", first, last)).has(employee.id)) {
      throw new ConflictError(SALARY_OUTSIDE_SYSTEM);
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
    const optionalDays = (await this.employees.exceptionDaysByEmployee("ATTENDANCE_WITHOUT_TIMES", first, last)).get(employee.id);
    const result = calculatePay({
      year,
      month,
      baseCents,
      employment,
      marks,
      today: this.calendar.today(),
      policy: DEFAULT_PAY_POLICY,
      mode: "standard",
      optionalDays,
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

  // Employees employed on at least one day of the month, with their employment spans.
  private async employedDuring(first: string, last: string): Promise<{ employee: EmployeeView; employment: EmploymentInterval[] }[]> {
    const candidates = (await this.allEmployees()).filter((employee) => employee.joiningDate <= last);
    const histories = await this.employees.statusHistoryFor(candidates.map((employee) => employee.id));
    const employed: { employee: EmployeeView; employment: EmploymentInterval[] }[] = [];
    for (const employee of candidates) {
      const employment = employmentIntervals(employee.joiningDate, histories.get(employee.id) ?? []);
      if (isEmployedDuring(employment, first, last)) {
        employed.push({ employee, employment });
      }
    }
    return employed;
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

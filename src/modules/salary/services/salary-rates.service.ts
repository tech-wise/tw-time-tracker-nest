// Purpose: Run the salary rate use cases: set a new rate, which keeps the old one as history, and read the history.
// Boundary: Looks employees up through EmployeesService. Never overwrites a stored rate: a change closes the open row and adds a new one. Does not know HTTP or SQL.
import { Injectable } from "@nestjs/common";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError } from "../../../common/domain-errors";
import { CEO_WORKFORCE_MESSAGES } from "../../../config/roles.rules";
import { EmployeesService } from "../../employees/services/employees.service";
import { SalaryRepository } from "../repositories/salary.repository";
import { DEFAULT_CURRENCY, SalaryRateHistory, SalaryRateView, SetSalaryRateCommand } from "../types";
import { formatMoney, parseMoney } from "./money";

@Injectable()
export class SalaryRatesService {
  constructor(
    private readonly salary: SalaryRepository,
    private readonly employees: EmployeesService,
    private readonly calendar: CompanyCalendar,
  ) {}

  // Every rate, newest first, and the one in effect today. Throws NotFoundError for an unknown employee.
  // CEO salary is managed outside payroll, so the CEO row is refused here the same way a rate change is refused.
  async history(employeeId: string, viewerRoleSlug?: string): Promise<SalaryRateHistory> {
    await this.employees.get(employeeId, viewerRoleSlug);
    await this.employees.requireNotCeoOperational(employeeId, CEO_WORKFORCE_MESSAGES.noSalary);
    const items = await this.salary.listRates(employeeId);
    const today = this.calendar.today();
    const current = items.find((rate) => rate.effectiveFrom <= today && (rate.effectiveTo === null || rate.effectiveTo >= today)) ?? null;
    return { current, items };
  }

  // The new rate starts on effectiveFrom (default today) and the open rate ends the day before.
  // The start must be after the open rate's start, so earlier rows are never rewritten. The same amount and currency again is refused.
  // Without a currency, a change keeps the open rate's currency and a first rate uses the default.
  async set(employeeId: string, command: SetSalaryRateCommand, setByUserId: string, viewerRoleSlug?: string): Promise<SalaryRateView> {
    await this.employees.get(employeeId, viewerRoleSlug);
    await this.employees.requireNotCeoOperational(employeeId, CEO_WORKFORCE_MESSAGES.noSalary);
    const cents = parseMoney(command.amount);
    if (cents === null || cents <= 0) {
      throw new InvalidInputError([{ field: "amount", message: "amount must be greater than 0, with at most 10 whole digits and 2 decimals" }]);
    }
    const amount = formatMoney(cents);
    const effectiveFrom = command.effectiveFrom ?? this.calendar.today();
    const open = await this.salary.findOpenRate(employeeId);
    const currencyCode = command.currencyCode ?? open?.currencyCode ?? DEFAULT_CURRENCY;
    if (open) {
      if (effectiveFrom <= open.effectiveFrom) {
        throw new InvalidInputError([{ field: "effectiveFrom", message: `effectiveFrom must be after the current rate's start date ${open.effectiveFrom}` }]);
      }
      if (open.amount === amount && open.currencyCode === currencyCode) {
        throw new ConflictError("The employee already has this salary");
      }
    }
    return this.salary.replaceRate({ employeeId, amount, currencyCode, effectiveFrom, setByUserId });
  }
}

// Purpose: Bind the salary services to their repository and expose the salary routes.
// Boundary: Employees come from EmployeesService and attendance from AttendanceService, never their repositories. Guards come from the auth module.
import { Module } from "@nestjs/common";
import { CompanyCalendarModule } from "../../common/company-calendar";
import { AttendanceModule } from "../attendance/attendance.module";
import { EmployeesModule } from "../employees/employees.module";
import { HolidaysModule } from "../holidays/holidays.module";
import { EmployeeSalaryController, PayrollPeriodsController } from "./controllers/salary.controllers";
import { PrismaSalaryRepository } from "./repositories/prisma-salary.repository";
import { SalaryRepository } from "./repositories/salary.repository";
import { PayrollService } from "./services/payroll.service";
import { SalaryRatesService } from "./services/salary-rates.service";

@Module({
  imports: [EmployeesModule, AttendanceModule, CompanyCalendarModule, HolidaysModule],
  controllers: [EmployeeSalaryController, PayrollPeriodsController],
  providers: [SalaryRatesService, PayrollService, { provide: SalaryRepository, useClass: PrismaSalaryRepository }],
})
export class SalaryModule {}

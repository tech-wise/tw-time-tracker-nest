// Purpose: Bind the attendance service to its repository and the company calendar module.
// Boundary: Employees come from EmployeesModule's service. AttendanceService is exported for the salary module. Guards come from the auth module.
import { Module } from "@nestjs/common";
import { CompanyCalendarModule } from "../../common/company-calendar";
import { EmployeesModule } from "../employees/employees.module";
import { AttendanceController, EmployeeAttendanceController } from "./controllers/attendance.controllers";
import { AttendanceRepository } from "./repositories/attendance.repository";
import { PrismaAttendanceRepository } from "./repositories/prisma-attendance.repository";
import { AttendanceService } from "./services/attendance.service";

@Module({
  imports: [EmployeesModule, CompanyCalendarModule],
  controllers: [AttendanceController, EmployeeAttendanceController],
  providers: [
    AttendanceService,
    { provide: AttendanceRepository, useClass: PrismaAttendanceRepository },
  ],
  exports: [AttendanceService],
})
export class AttendanceModule {}

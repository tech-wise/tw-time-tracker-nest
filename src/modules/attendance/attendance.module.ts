// Purpose: Bind the attendance service to its repository and the company calendar module.
// Boundary: Employees come from EmployeesModule's service. AttendanceService is exported for the salary module. Guards come from the auth module. The device webhook is public to sessions and secured by DEVICE_WEBHOOK_SECRET.
import { Module } from "@nestjs/common";
import { CompanyCalendarModule } from "../../common/company-calendar";
import { EmployeesModule } from "../employees/employees.module";
import { HolidaysModule } from "../holidays/holidays.module";
import { AttendanceController, EmployeeAttendanceController } from "./controllers/attendance.controllers";
import { DeviceWebhookController } from "./controllers/device-webhook.controller";
import { DeviceWebhookGuard } from "./guards/device-webhook.guard";
import { AttendanceRepository } from "./repositories/attendance.repository";
import { PrismaAttendanceRepository } from "./repositories/prisma-attendance.repository";
import { AttendanceService } from "./services/attendance.service";
import { DashboardService } from "./services/dashboard.service";

@Module({
  imports: [EmployeesModule, CompanyCalendarModule, HolidaysModule],
  controllers: [AttendanceController, EmployeeAttendanceController, DeviceWebhookController],
  providers: [
    AttendanceService,
    DashboardService,
    DeviceWebhookGuard,
    { provide: AttendanceRepository, useClass: PrismaAttendanceRepository },
  ],
  exports: [AttendanceService],
})
export class AttendanceModule {}

// Purpose: Bind the attendance service to its repository and the company calendar module.
// Boundary: Employees come from EmployeesModule's service. AttendanceService is exported for the salary module. Guards come from the auth module. The JSON webhook and the ZKTeco bridge use DEVICE_WEBHOOK_SECRET. The bridge also needs a serial in ZKTECO_DEVICE_SERIALS.
import { Module } from "@nestjs/common";
import { CompanyCalendarModule } from "../../common/company-calendar";
import { EmployeesModule } from "../employees/employees.module";
import { HolidaysModule } from "../holidays/holidays.module";
import { AttendanceController, EmployeeAttendanceController } from "./controllers/attendance.controllers";
import { MachineAttendanceRulesController } from "./controllers/machine-attendance-rules.controller";
import { DeviceWebhookController } from "./controllers/device-webhook.controller";
import { ZktecoPunchController } from "./controllers/zkteco-punch.controller";
import { DeviceWebhookGuard } from "./guards/device-webhook.guard";
import { AttendanceRepository } from "./repositories/attendance.repository";
import { PrismaAttendanceRepository } from "./repositories/prisma-attendance.repository";
import { AttendanceService } from "./services/attendance.service";
import { DashboardService } from "./services/dashboard.service";
import { ZktecoPunchService } from "./services/zkteco-punch.service";
import { MachineAttendanceRulesModule } from "./machine-attendance-rules.module";

@Module({
  imports: [EmployeesModule, CompanyCalendarModule, HolidaysModule, MachineAttendanceRulesModule],
  controllers: [
    AttendanceController,
    EmployeeAttendanceController,
    DeviceWebhookController,
    ZktecoPunchController,
    MachineAttendanceRulesController,
  ],
  providers: [
    AttendanceService,
    DashboardService,
    ZktecoPunchService,
    DeviceWebhookGuard,
    { provide: AttendanceRepository, useClass: PrismaAttendanceRepository },
  ],
  exports: [AttendanceService],
})
export class AttendanceModule {}

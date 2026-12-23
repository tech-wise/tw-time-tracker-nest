// Purpose: Bind the attendance service to its repository and the company calendar module.
// Boundary: Employees come from EmployeesModule's service. AttendanceService is exported for the salary module. Guards come from the auth module. The JSON webhook uses DEVICE_WEBHOOK_SECRET. The ZKTeco machine uses /iclock and ZKTECO_DEVICE_SERIALS.
import { Module } from "@nestjs/common";
import { CompanyCalendarModule } from "../../common/company-calendar";
import { EmployeesModule } from "../employees/employees.module";
import { HolidaysModule } from "../holidays/holidays.module";
import { AttendanceController, EmployeeAttendanceController } from "./controllers/attendance.controllers";
import { DeviceMapController } from "./controllers/device-map.controller";
import { DeviceWebhookController } from "./controllers/device-webhook.controller";
import { ZktecoAdmsController } from "./controllers/zkteco-adms.controller";
import { DeviceWebhookGuard } from "./guards/device-webhook.guard";
import { ZktecoDeviceGuard } from "./guards/zkteco-device.guard";
import { AttendanceRepository } from "./repositories/attendance.repository";
import { DeviceMapRepository } from "./repositories/device-map.repository";
import { PrismaAttendanceRepository } from "./repositories/prisma-attendance.repository";
import { PrismaDeviceMapRepository } from "./repositories/prisma-device-map.repository";
import { AttendanceService } from "./services/attendance.service";
import { DashboardService } from "./services/dashboard.service";
import { DeviceMapService } from "./services/device-map.service";
import { ZktecoAdmsService } from "./services/zkteco-adms.service";

@Module({
  imports: [EmployeesModule, CompanyCalendarModule, HolidaysModule],
  controllers: [
    AttendanceController,
    EmployeeAttendanceController,
    DeviceWebhookController,
    DeviceMapController,
    ZktecoAdmsController,
  ],
  providers: [
    AttendanceService,
    DashboardService,
    DeviceMapService,
    ZktecoAdmsService,
    DeviceWebhookGuard,
    ZktecoDeviceGuard,
    { provide: AttendanceRepository, useClass: PrismaAttendanceRepository },
    { provide: DeviceMapRepository, useClass: PrismaDeviceMapRepository },
  ],
  exports: [AttendanceService],
})
export class AttendanceModule {}

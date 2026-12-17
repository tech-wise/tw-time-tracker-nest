// Purpose: Compose the process-wide modules and the request id middleware.
// Boundary: Does not implement auth rules. The default rate limit is 100 requests a minute.
import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AttendanceModule } from "./modules/attendance/attendance.module";
import { AuthModule } from "./modules/auth/auth.module";
import { DepartmentsModule } from "./modules/departments/departments.module";
import { EmployeesModule } from "./modules/employees/employees.module";
import { HolidaysModule } from "./modules/holidays/holidays.module";
import { RolesModule } from "./modules/roles/roles.module";
import { SalaryModule } from "./modules/salary/salary.module";
import { UsersModule } from "./modules/users/users.module";
import { attendanceConfig } from "./config/attendance.config";
import { authConfig } from "./config/auth.config";
import { employeesConfig } from "./config/employees.config";
import { ResponseEnvelopeInterceptor } from "./common/response-envelope.interceptor";
import { RequestIdMiddleware } from "./common/request-context";
import { DatabaseModule } from "./database/database.module";
import { HealthController } from "./health/health.controller";
import { HttpMetricsInterceptor } from "./observability/http-metrics.interceptor";
import { ObservabilityModule } from "./observability/observability.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [authConfig, attendanceConfig, employeesConfig] }),
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 100 }] }),
    DatabaseModule,
    ObservabilityModule,
    AuthModule,
    DepartmentsModule,
    EmployeesModule,
    UsersModule,
    AttendanceModule,
    HolidaysModule,
    RolesModule,
    SalaryModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: HttpMetricsInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes("*");
  }
}

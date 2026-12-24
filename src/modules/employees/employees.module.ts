// Purpose: Bind the employees service to its repository and avatar storage, and share the service with other modules.
// Boundary: Guards come from the auth module. Password hashing and welcome mail come from AuthModule exports. Other modules call EmployeesService and never its repository.
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { CompanyCalendarModule } from "../../common/company-calendar";
import { employeesConfig } from "../../config/employees.config";
import { AuthModule } from "../auth/auth.module";
import { AvatarStorage, DiskAvatarStorage } from "./adapters/avatar-storage";
import { PostgresAvatarStorage } from "./adapters/postgres-avatar-storage";
import { EmployeesController } from "./controllers/employees.controller";
import { EmployeesRepository } from "./repositories/employees.repository";
import { PrismaEmployeesRepository } from "./repositories/prisma-employees.repository";
import { EmployeesService } from "./services/employees.service";

@Module({
  imports: [CompanyCalendarModule, AuthModule, ConfigModule.forFeature(employeesConfig)],
  controllers: [EmployeesController],
  providers: [
    EmployeesService,
    { provide: AvatarStorage, useClass: process.env.VERCEL === "1" ? PostgresAvatarStorage : DiskAvatarStorage },
    { provide: EmployeesRepository, useClass: PrismaEmployeesRepository },
  ],
  exports: [EmployeesService],
})
export class EmployeesModule {}

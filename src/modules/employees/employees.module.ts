// Purpose: Bind the employees service to its repository and share the service with other modules.
// Boundary: Guards come from the auth module. Password hashing and welcome mail come from AuthModule exports. Other modules call EmployeesService and never its repository.
import { Module } from "@nestjs/common";
import { CompanyCalendarModule } from "../../common/company-calendar";
import { AuthModule } from "../auth/auth.module";
import { EmployeesController } from "./controllers/employees.controller";
import { EmployeesRepository } from "./repositories/employees.repository";
import { PrismaEmployeesRepository } from "./repositories/prisma-employees.repository";
import { EmployeesService } from "./services/employees.service";

@Module({
  imports: [CompanyCalendarModule, AuthModule],
  controllers: [EmployeesController],
  providers: [EmployeesService, { provide: EmployeesRepository, useClass: PrismaEmployeesRepository }],
  exports: [EmployeesService],
})
export class EmployeesModule {}

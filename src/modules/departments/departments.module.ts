// Purpose: Bind the departments service to its repository.
// Boundary: Guards come from the auth module. This module declares only routes and providers.
import { Module } from "@nestjs/common";
import { DepartmentsController } from "./controllers/departments.controller";
import { DepartmentsRepository } from "./repositories/departments.repository";
import { PrismaDepartmentsRepository } from "./repositories/prisma-departments.repository";
import { DepartmentsService } from "./services/departments.service";

@Module({
  controllers: [DepartmentsController],
  providers: [DepartmentsService, { provide: DepartmentsRepository, useClass: PrismaDepartmentsRepository }],
})
export class DepartmentsModule {}

// Purpose: Bind the roles service to its repository.
// Boundary: Guards come from the auth module. This module declares only routes and providers.
import { Module } from "@nestjs/common";
import { PermissionsController, RolesController } from "./controllers/roles.controllers";
import { PrismaRolesRepository } from "./repositories/prisma-roles.repository";
import { RolesRepository } from "./repositories/roles.repository";
import { RolesService } from "./services/roles.service";

@Module({
  controllers: [RolesController, PermissionsController],
  providers: [RolesService, { provide: RolesRepository, useClass: PrismaRolesRepository }],
})
export class RolesModule {}

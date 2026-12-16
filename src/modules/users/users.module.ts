// Purpose: Account and profile routes for signed-in users.
// Boundary: Imports AuthModule for password change and EmployeesModule for the linked employee profile/avatar. Does not create employees.
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { EmployeesModule } from "../employees/employees.module";
import { CurrentPasswordController } from "./controllers/current-password.controller";
import { CurrentUserProfileController } from "./controllers/current-user-profile.controller";
import { UsersService } from "./services/users.service";

@Module({
  imports: [AuthModule, EmployeesModule],
  controllers: [CurrentUserProfileController, CurrentPasswordController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

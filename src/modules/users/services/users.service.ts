// Purpose: Account/profile use cases for the signed-in user (every user is an employee).
// Boundary: Delegates employee lookup and avatar storage to EmployeesService. Does not manage roles or create employees.
import { Injectable } from "@nestjs/common";
import { EmployeesService } from "../../employees/services/employees.service";
import { AvatarFile, EmployeeView } from "../../employees/types";

@Injectable()
export class UsersService {
  constructor(private readonly employees: EmployeesService) {}

  // Profile row for the login. Throws NotFoundError when the user has no employee (data invariant broken).
  getOwnProfile(userId: string): Promise<EmployeeView> {
    return this.employees.getByUserId(userId);
  }

  updateOwnAvatar(userId: string, avatar: AvatarFile): Promise<EmployeeView> {
    return this.employees.updateOwnAvatar(userId, avatar);
  }

  removeOwnAvatar(userId: string): Promise<EmployeeView> {
    return this.employees.removeOwnAvatar(userId);
  }

  readOwnAvatar(userId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    return this.getOwnProfile(userId).then((employee) => this.employees.readAvatar(employee.id));
  }
}

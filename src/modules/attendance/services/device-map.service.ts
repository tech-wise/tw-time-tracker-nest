// Purpose: Keep the mapping from a machine user number to a live employee.
// Boundary: Confirms the employee exists through EmployeesService. Does not receive punches.
import { Injectable } from "@nestjs/common";
import { NotFoundError } from "../../../common/domain-errors";
import { EmployeesService } from "../../employees/services/employees.service";
import { DeviceMapRepository } from "../repositories/device-map.repository";
import { DeviceEmployeeMapView, UpsertDeviceEmployeeMapCommand } from "../types";

@Injectable()
export class DeviceMapService {
  constructor(
    private readonly maps: DeviceMapRepository,
    private readonly employees: EmployeesService,
  ) {}

  // Every stored map.
  list(): Promise<DeviceEmployeeMapView[]> {
    return this.maps.list();
  }

  // Saves the map after confirming the employee exists. The same serial and user number move to the new employee.
  async upsert(command: UpsertDeviceEmployeeMapCommand): Promise<DeviceEmployeeMapView> {
    await this.employees.get(command.employeeId);
    return this.maps.upsert({
      deviceSerial: command.deviceSerial.trim(),
      deviceUserId: command.deviceUserId.trim(),
      employeeId: command.employeeId,
    });
  }

  // Removes one map. Throws when the id is unknown.
  async remove(id: string): Promise<void> {
    const removed = await this.maps.remove(id);
    if (!removed) {
      throw new NotFoundError("Device map");
    }
  }
}

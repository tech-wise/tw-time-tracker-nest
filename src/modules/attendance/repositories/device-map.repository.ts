// Purpose: Declare how device-to-employee maps are stored and read.
// Boundary: The Prisma implementation lives in prisma-device-map.repository.ts. Services decide which employee a map may name.
import { DeviceEmployeeMapView } from "../types";

export type DeviceMapWrite = {
  deviceSerial: string;
  deviceUserId: string;
  employeeId: string;
};

export abstract class DeviceMapRepository {
  // The map for this machine serial and user number, or null when none is stored.
  abstract find(deviceSerial: string, deviceUserId: string): Promise<DeviceEmployeeMapView | null>;
  // Every map, ordered by serial then user number.
  abstract list(): Promise<DeviceEmployeeMapView[]>;
  // Creates the map or points the same serial and user number at the given employee.
  abstract upsert(command: DeviceMapWrite): Promise<DeviceEmployeeMapView>;
  // True when a row was removed.
  abstract remove(id: string): Promise<boolean>;
}

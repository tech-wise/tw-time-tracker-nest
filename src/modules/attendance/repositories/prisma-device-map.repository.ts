// Purpose: Persist ZKTeco user-number maps in PostgreSQL.
// Boundary: Maps rows to views. Does not decide who may edit a map or which serials are allowed.
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { DeviceEmployeeMapView } from "../types";
import { DeviceMapRepository, DeviceMapWrite } from "./device-map.repository";

const withEmployee = { employee: { select: { employeeId: true } } } as const;

function view(row: {
  id: string;
  deviceSerial: string;
  deviceUserId: string;
  employeeId: string;
  createdAt: Date;
  updatedAt: Date;
  employee: { employeeId: string };
}): DeviceEmployeeMapView {
  return {
    id: row.id,
    deviceSerial: row.deviceSerial,
    deviceUserId: row.deviceUserId,
    employeeId: row.employeeId,
    employeeCode: row.employee.employeeId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrismaDeviceMapRepository extends DeviceMapRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async find(deviceSerial: string, deviceUserId: string): Promise<DeviceEmployeeMapView | null> {
    const row = await this.prisma.deviceEmployeeMap.findUnique({
      where: { deviceSerial_deviceUserId: { deviceSerial, deviceUserId } },
      include: withEmployee,
    });
    return row ? view(row) : null;
  }

  async list(): Promise<DeviceEmployeeMapView[]> {
    const rows = await this.prisma.deviceEmployeeMap.findMany({
      include: withEmployee,
      orderBy: [{ deviceSerial: "asc" }, { deviceUserId: "asc" }],
    });
    return rows.map(view);
  }

  async upsert(command: DeviceMapWrite): Promise<DeviceEmployeeMapView> {
    const row = await this.prisma.deviceEmployeeMap.upsert({
      where: { deviceSerial_deviceUserId: { deviceSerial: command.deviceSerial, deviceUserId: command.deviceUserId } },
      create: command,
      update: { employeeId: command.employeeId },
      include: withEmployee,
    });
    return view(row);
  }

  async remove(id: string): Promise<boolean> {
    const result = await this.prisma.deviceEmployeeMap.deleteMany({ where: { id } });
    return result.count > 0;
  }
}

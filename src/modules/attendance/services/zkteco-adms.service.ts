// Purpose: Turn a ZKTeco ADMS attendance upload into the existing device punch rules.
// Boundary: Replies are decided here as plain text. Unknown users, leavers, and a finished day are logged and acknowledged so the machine stops retrying.
import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { attendanceConfig } from "../../../config/attendance.config";
import { DeviceMapRepository } from "../repositories/device-map.repository";
import { AttendanceService } from "./attendance.service";
import { parseAttlog, sameSecond } from "./zkteco-attlog";

@Injectable()
export class ZktecoAdmsService {
  private readonly log = new Logger(ZktecoAdmsService.name);

  constructor(
    private readonly maps: DeviceMapRepository,
    private readonly attendance: AttendanceService,
    @Inject(attendanceConfig.KEY) private readonly config: ConfigType<typeof attendanceConfig>,
  ) {}

  // Options the machine reads on handshake. Stamp values tell it the server is ready for uploads.
  handshake(serial: string): string {
    return [
      `GET OPTION FROM: ${serial}`,
      "Stamp=9999",
      "OpStamp=9999",
      "ErrorDelay=60",
      "Delay=30",
      "TransTimes=00:00;14:05",
      "TransInterval=1",
      "TransFlag=TransData AttLog",
      "TimeZone=5",
      "Realtime=1",
      "Encrypt=0",
      "",
    ].join("\n");
  }

  // Applies each ATTLOG line. The reply is always plain text the machine accepts.
  async receiveAttlog(serial: string, body: string): Promise<string> {
    const lines = parseAttlog(body, this.config.timeZone);
    let accepted = 0;
    for (const line of lines) {
      const applied = await this.applyLine(serial, line.deviceUserId, line.punchedAt);
      if (applied) {
        accepted += 1;
      }
    }
    return `OK: ${accepted}`;
  }

  // True when this line created or completed a punch. A retry, a finished day, or an unknown user still returns false and is acknowledged by the caller.
  private async applyLine(serial: string, deviceUserId: string, punchedAt: Date): Promise<boolean> {
    const map = await this.maps.find(serial, deviceUserId);
    if (!map) {
      this.log.warn(`Unknown ZKTeco user ${deviceUserId} on ${serial}`);
      return false;
    }
    const existing = await this.attendance.markOn(map.employeeId, punchedAt);
    if (existing && (sameSecond(existing.checkInAt, punchedAt) || sameSecond(existing.checkOutAt, punchedAt))) {
      return false;
    }
    if (existing?.checkInAt && existing.checkOutAt) {
      this.log.warn(`ZKTeco punch ignored; ${map.employeeCode} already has check-in and check-out`);
      return false;
    }
    try {
      await this.attendance.punch({ employeeCode: map.employeeCode, punchedAt });
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : "punch failed";
      this.log.warn(`ZKTeco punch for ${map.employeeCode} was not stored: ${reason}`);
      return false;
    }
  }
}

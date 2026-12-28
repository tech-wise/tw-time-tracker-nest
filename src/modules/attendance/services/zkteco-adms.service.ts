// Purpose: Turn a ZKTeco ADMS attendance upload into the existing device punch rules.
// Boundary: Replies are decided here as plain text. Unknown users and punches refused by an attendance rule are logged and acknowledged so the machine stops retrying.
// A failure to store a punch is rethrown, so the machine gets ERROR and sends the upload again.
import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { attendanceConfig } from "../../../config/attendance.config";
import { DeviceMapRepository } from "../repositories/device-map.repository";
import { AttendanceService } from "./attendance.service";
import { parseAttlog, sameSecond } from "./zkteco-attlog";

// A refusal by an attendance rule. Retrying the same punch would be refused again.
function isRefusal(error: unknown): error is Error {
  return error instanceof ConflictError || error instanceof InvalidInputError || error instanceof NotFoundError || error instanceof PermissionDeniedError;
}

function describe(error: unknown): string {
  if (error instanceof InvalidInputError) {
    return error.details.map((detail) => detail.message).join("; ");
  }
  return error instanceof Error ? error.message : "punch failed";
}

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

  // Applies each ATTLOG line. The reply is plain text the machine accepts. Throws when a punch could not be stored.
  async receiveAttlog(serial: string, body: string): Promise<string> {
    const lines = parseAttlog(body, this.config.timeZone);
    let accepted = 0;
    for (const line of lines) {
      try {
        if (await this.applyLine(serial, line.deviceUserId, line.punchedAt)) {
          accepted += 1;
        }
      } catch (error) {
        this.log.error(`ZKTeco upload from ${serial} failed at user ${line.deviceUserId} (${line.punchedAt.toISOString()}): ${describe(error)}`);
        throw error;
      }
    }
    return `OK: ${accepted}`;
  }

  // True when this line created or completed a punch. A retry, a finished day, a refused punch, or an unknown user returns false and is acknowledged by the caller.
  private async applyLine(serial: string, deviceUserId: string, punchedAt: Date): Promise<boolean> {
    const map = await this.maps.find(serial, deviceUserId);
    if (!map) {
      // Failing the upload here would hold back every mapped punch behind it.
      this.log.warn(`Unknown ZKTeco user ${deviceUserId} on ${serial} at ${punchedAt.toISOString()}`);
      return false;
    }
    const existing = await this.attendance.markOn(map.employeeId, punchedAt);
    if (existing && (sameSecond(existing.checkInAt, punchedAt) || sameSecond(existing.checkOutAt, punchedAt))) {
      return false;
    }
    if (existing?.source === "MANUAL") {
      this.log.warn(`ZKTeco punch ignored; ${map.employeeCode} has a manual attendance mark on ${existing.date}`);
      return false;
    }
    if (existing?.checkInAt && existing.checkOutAt) {
      this.log.warn(`ZKTeco punch ignored; ${map.employeeCode} already has check-in and check-out`);
      return false;
    }
    try {
      const result = await this.attendance.punch({ employeeCode: map.employeeCode, punchedAt });
      if (result.punch === "IGNORED") {
        this.log.log(`ZKTeco repeat scan ignored for ${map.employeeCode} at ${punchedAt.toISOString()}`);
        return false;
      }
      return true;
    } catch (error) {
      if (!isRefusal(error)) {
        throw error;
      }
      this.log.warn(`ZKTeco punch for ${map.employeeCode} was refused: ${describe(error)}`);
      return false;
    }
  }
}

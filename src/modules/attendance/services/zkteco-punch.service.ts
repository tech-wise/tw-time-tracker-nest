// Purpose: Turn one ZKTeco punch sent by the office bridge into the existing device punch rules.
// Boundary: The machine user ID is the employee number. Unknown users and punches refused by an attendance rule are logged and reported as skipped so the bridge moves on.
// A failure to store a punch is rethrown, so the bridge sends the punch again.
import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { attendanceConfig } from "../../../config/attendance.config";
import { EmployeesService } from "../../employees/services/employees.service";
import { AttendanceService } from "./attendance.service";
import { ZktecoPunchCommand, ZktecoPunchResult } from "../types";
import { instantAtLocalDateTime, sameSecond } from "./zkteco-time";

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

const MAX_EMPLOYEE_NUMBER = 2_147_483_647;

// Leading zeros are ignored, so 0012 is employee 12. Null when the ID cannot be an employee number.
function parseEmployeeNumber(deviceUserId: string): number | null {
  if (!/^\d+$/.test(deviceUserId)) {
    return null;
  }
  const value = Number(deviceUserId);
  return value >= 1 && value <= MAX_EMPLOYEE_NUMBER ? value : null;
}

@Injectable()
export class ZktecoPunchService {
  private readonly log = new Logger(ZktecoPunchService.name);

  constructor(
    private readonly employees: EmployeesService,
    private readonly attendance: AttendanceService,
    @Inject(attendanceConfig.KEY) private readonly config: ConfigType<typeof attendanceConfig>,
  ) {}

  // Applies one punch. Throws when the serial is not allowed, the time is invalid, or the punch could not be stored.
  async receivePunch(command: ZktecoPunchCommand): Promise<ZktecoPunchResult> {
    if (!this.config.zktecoSerials.includes(command.deviceSerial)) {
      throw new PermissionDeniedError("Unknown attendance machine");
    }
    const [date, time] = command.punchedAt.split(" ");
    const punchedAt = instantAtLocalDateTime(date ?? "", time ?? "", this.config.timeZone);
    if (!punchedAt) {
      throw new InvalidInputError([{ field: "punchedAt", message: "punchedAt must be a real date and time as YYYY-MM-DD HH:MM:SS" }]);
    }
    try {
      return await this.applyPunch(command.deviceSerial, command.deviceUserId, punchedAt);
    } catch (error) {
      this.log.error(`ZKTeco punch from ${command.deviceSerial} failed at user ${command.deviceUserId} (${punchedAt.toISOString()}): ${describe(error)}`);
      throw error;
    }
  }

  // RECORDED when this punch opened or closed a session, or stored a day without times. A retry, a repeat scan, a refused punch, or an unknown user is reported as skipped.
  private async applyPunch(serial: string, deviceUserId: string, punchedAt: Date): Promise<ZktecoPunchResult> {
    const employeeNumber = parseEmployeeNumber(deviceUserId);
    const employee = employeeNumber === null ? null : await this.employees.findByEmployeeNumber(employeeNumber);
    if (!employee) {
      this.log.warn(`Unknown ZKTeco user ${deviceUserId} on ${serial} at ${punchedAt.toISOString()}`);
      return { outcome: "UNKNOWN_USER", reason: null };
    }
    const existing = await this.attendance.markOn(employee.id, punchedAt);
    if (existing && (sameSecond(existing.checkInAt, punchedAt) || sameSecond(existing.checkOutAt, punchedAt))) {
      return { outcome: "DUPLICATE", reason: null };
    }
    if (existing?.source === "MANUAL") {
      this.log.warn(`ZKTeco punch ignored; ${employee.employeeId} has a manual attendance mark on ${existing.date}`);
      return { outcome: "MANUAL_MARK", reason: null };
    }
    try {
      const result = await this.attendance.punch({ employeeCode: employee.employeeId, punchedAt });
      if (result.punch === "IGNORED") {
        this.log.log(`ZKTeco scan changed nothing for ${employee.employeeId} at ${punchedAt.toISOString()}`);
        return { outcome: "IGNORED", reason: null };
      }
      return { outcome: "RECORDED", reason: null };
    } catch (error) {
      if (!isRefusal(error)) {
        throw error;
      }
      const reason = describe(error);
      this.log.warn(`ZKTeco punch for ${employee.employeeId} was refused: ${reason}`);
      return { outcome: "REFUSED", reason };
    }
  }
}

// Purpose: Accept ADMS calls only from a ZKTeco serial listed in ZKTECO_DEVICE_SERIALS.
// Boundary: Reads the SN query value. Does not parse punches or look up employees. An empty allowlist rejects every serial.
import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import type { Request } from "express";
import { attendanceConfig } from "../../../config/attendance.config";

@Injectable()
export class ZktecoDeviceGuard implements CanActivate {
  constructor(@Inject(attendanceConfig.KEY) private readonly config: ConfigType<typeof attendanceConfig>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const serial = typeof request.query.SN === "string" ? request.query.SN.trim() : "";
    if (!serial || !this.config.zktecoSerials.includes(serial)) {
      throw new UnauthorizedException("Unknown attendance machine");
    }
    return true;
  }
}

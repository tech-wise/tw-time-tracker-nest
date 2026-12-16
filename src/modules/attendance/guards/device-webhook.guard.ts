// Purpose: Accept only device webhook calls that present the shared secret.
// Boundary: Compares x-device-secret to DEVICE_WEBHOOK_SECRET. Does not look up users or sessions.
import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { attendanceConfig } from "../../../config/attendance.config";

@Injectable()
export class DeviceWebhookGuard implements CanActivate {
  constructor(@Inject(attendanceConfig.KEY) private readonly config: ConfigType<typeof attendanceConfig>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.header("x-device-secret") ?? "";
    const expected = this.config.deviceWebhookSecret;
    const left = Buffer.from(provided);
    const right = Buffer.from(expected);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new UnauthorizedException("Invalid or missing device webhook secret");
    }
    return true;
  }
}

// Purpose: Speak ZKTeco ADMS on /iclock and return the plain text the machine expects.
// Boundary: Serial checks stay in ZktecoDeviceGuard. Punch rules stay in AttendanceService. Replies are not JSON.
import { Controller, Get, Header, HttpCode, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Request } from "express";
import { Public } from "../../auth/guards/auth.decorators";
import { ZktecoDeviceGuard } from "../guards/zkteco-device.guard";
import { ZktecoAdmsService } from "../services/zkteco-adms.service";

@ApiExcludeController()
@SkipThrottle()
@Public()
@UseGuards(ZktecoDeviceGuard)
@Controller("iclock")
export class ZktecoAdmsController {
  constructor(private readonly adms: ZktecoAdmsService) {}

  // Handshake. options=all returns the option block; any other GET is acknowledged.
  @Get("cdata")
  @Header("Content-Type", "text/plain")
  handshake(@Query("SN") serial: string, @Query("options") options?: string): string {
    if (options === "all") {
      return this.adms.handshake(serial);
    }
    return "OK";
  }

  // Attendance upload. table=ATTLOG carries the punch lines. Other tables are acknowledged.
  @Post("cdata")
  @HttpCode(200)
  @Header("Content-Type", "text/plain")
  async upload(@Query("SN") serial: string, @Query("table") table: string | undefined, @Req() request: Request): Promise<string> {
    if ((table ?? "").toUpperCase() !== "ATTLOG") {
      return "OK";
    }
    const body = typeof request.body === "string" ? request.body : "";
    return this.adms.receiveAttlog(serial, body);
  }

  // The machine polls for commands. This server sends none.
  @Get("getrequest")
  @Header("Content-Type", "text/plain")
  getRequest(): string {
    return "OK";
  }

  // Some firmware posts command results here.
  @Post("devicecmd")
  @HttpCode(200)
  @Header("Content-Type", "text/plain")
  deviceCmd(): string {
    return "OK";
  }

  @Get("ping")
  @Header("Content-Type", "text/plain")
  ping(): string {
    return "OK";
  }

  @Post("registry")
  @HttpCode(200)
  @Header("Content-Type", "text/plain")
  registry(): string {
    return "OK";
  }
}

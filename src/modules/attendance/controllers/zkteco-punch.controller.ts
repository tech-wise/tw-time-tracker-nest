// Purpose: Accept one ZKTeco punch from the office bridge that reads the machine.
// Boundary: Public to session auth; secured by x-device-secret. Punch rules stay in ZktecoPunchService.
import { Body, Controller, HttpCode, Post, UseGuards } from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ok, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { Public } from "../../auth/guards/auth.decorators";
import { ZktecoPunchResponse } from "../dto/attendance.responses";
import { ZktecoPunchDto } from "../dto/zkteco-punch.dto";
import { DeviceWebhookGuard } from "../guards/device-webhook.guard";
import { ZktecoPunchService } from "../services/zkteco-punch.service";
import { ZktecoPunchResult } from "../types";

@ApiTags("device")
@Public()
@UseGuards(DeviceWebhookGuard)
@ApiHeader({ name: "x-device-secret", required: true, description: "Shared secret from DEVICE_WEBHOOK_SECRET." })
@Controller("device/zkteco/punches")
export class ZktecoPunchController {
  constructor(private readonly zkteco: ZktecoPunchService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: "Record one ZKTeco punch by machine serial and employee number" })
  @ApiDataResponse(200, ZktecoPunchResponse, "What happened to the punch. Skipped punches are also 200.")
  @ApiErrorResponses([
    { status: 400, description: "The body is incomplete or punchedAt is not a real YYYY-MM-DD HH:MM:SS time." },
    { status: 401, description: "x-device-secret is missing or wrong." },
    { status: 403, description: "deviceSerial is not listed in ZKTECO_DEVICE_SERIALS." },
  ])
  async punch(@Body() body: ZktecoPunchDto): Promise<ControllerResult<ZktecoPunchResult>> {
    return ok(Messages.common.completed, await this.zkteco.receivePunch(body));
  }
}

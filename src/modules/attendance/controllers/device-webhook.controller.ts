// Purpose: Accept biometric device punches. Punches alternate between opening and closing a session.
// Boundary: Public to session auth; secured by x-device-secret. Applies no attendance rule beyond calling the service.
import { Body, Controller, Post, UseGuards } from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ok, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { Public } from "../../auth/guards/auth.decorators";
import { DevicePunchDto } from "../dto/device-punch.dto";
import { DevicePunchResponse } from "../dto/attendance.responses";
import { DeviceWebhookGuard } from "../guards/device-webhook.guard";
import { AttendanceService } from "../services/attendance.service";
import { DevicePunchResult } from "../types";

@ApiTags("device")
@Public()
@UseGuards(DeviceWebhookGuard)
@ApiHeader({ name: "x-device-secret", required: true, description: "Shared secret from DEVICE_WEBHOOK_SECRET." })
@Controller("device/punches")
export class DeviceWebhookController {
  constructor(private readonly attendance: AttendanceService) {}

  @Post()
  @ApiOperation({ summary: "Record a biometric punch (opens a session, or closes the open one)" })
  @ApiDataResponse(201, DevicePunchResponse, "The punch kind and the attendance mark after applying the device rules. On a day covered by an ATTENDANCE_WITHOUT_TIMES exception, the first punch stores FULL_ONSITE without times and later punches are IGNORED.")
  @ApiErrorResponses([
    { status: 400, description: "Neither employeeCode nor email was sent, they disagree, or punchedAt is not ISO-8601 or is on a future date." },
    { status: 401, description: "x-device-secret is missing or wrong." },
    { status: 404, description: "No employee matches the code or email." },
    { status: 409, description: "The employee has left, has a manual mark that day, or the day is past the attendance edit deadline." },
  ])
  async punch(@Body() body: DevicePunchDto): Promise<ControllerResult<DevicePunchResult>> {
    return ok(
      Messages.attendance.marked,
      await this.attendance.punch({
        employeeCode: body.employeeCode,
        email: body.email,
        punchedAt: body.punchedAt ? new Date(body.punchedAt) : new Date(),
      }),
    );
  }
}

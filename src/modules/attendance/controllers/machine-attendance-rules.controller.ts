import { Body, Controller, Get, Patch } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { crudUpdated, type ControllerResult } from "../../../common/api-response";
import { ApiDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { PatchMachineAttendanceRulesDto } from "../dto/machine-attendance-rules.dto";
import { MachineAttendanceRulesResponse } from "../dto/machine-attendance-rules.responses";
import { MachineAttendanceRulesService } from "../services/machine-attendance-rules.service";
import { MachineAttendanceRulesView } from "../types/machine-attendance-rules.types";

const signedIn = { status: 401, description: "The access cookie is missing or expired." };
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });

@ApiTags("attendance")
@ApiCookieAuth("tw_access")
@Controller("attendance/machine-rules")
export class MachineAttendanceRulesController {
  constructor(private readonly rules: MachineAttendanceRulesService) {}

  @Get()
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "Read machine attendance rules (device punches and dashboard late cutoff)" })
  @ApiDataResponse(200, MachineAttendanceRulesResponse, "Current rules from the database.")
  @ApiErrorResponses([signedIn, needsPermission("attendance.read")])
  get(): MachineAttendanceRulesView {
    return this.rules.get();
  }

  @Patch()
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Update machine attendance rules (CEO and administrators)" })
  @ApiDataResponse(200, MachineAttendanceRulesResponse, "Rules after update.")
  @ApiErrorResponses([{ status: 400, description: "A field failed validation." }, signedIn, needsPermission("attendance.manage")])
  async patch(@Body() body: PatchMachineAttendanceRulesDto): Promise<ControllerResult<MachineAttendanceRulesView>> {
    const updated = await this.rules.update(body);
    return crudUpdated(updated);
  }
}
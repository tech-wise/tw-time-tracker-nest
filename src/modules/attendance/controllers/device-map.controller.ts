// Purpose: Let attendance managers map a machine user number to an employee.
// Boundary: One service call per route. The machine itself does not call these routes.
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ok, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataListResponse, ApiDataResponse, ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { UpsertDeviceMapDto } from "../dto/device-map.dto";
import { DeviceMapResponse } from "../dto/attendance.responses";
import { DeviceMapService } from "../services/device-map.service";
import { DeviceEmployeeMapView } from "../types";

@ApiTags("device")
@ApiCookieAuth("tw_access")
@Controller("device/maps")
export class DeviceMapController {
  constructor(private readonly maps: DeviceMapService) {}

  @Get()
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "List machine user maps" })
  @ApiDataListResponse(200, DeviceMapResponse, "Every stored map from a machine user number to an employee.")
  @ApiErrorResponses([{ status: 401, description: "No live session." }, { status: 403, description: "Missing attendance.manage." }])
  async list(): Promise<ControllerResult<DeviceEmployeeMapView[]>> {
    return ok(Messages.common.completed, await this.maps.list());
  }

  @Put()
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Map a machine user number to an employee" })
  @ApiDataResponse(200, DeviceMapResponse, "The saved map. The same serial and user number replace the earlier employee.")
  @ApiErrorResponses([
    { status: 400, description: "The body is incomplete or the employee id is not a UUID." },
    { status: 401, description: "No live session." },
    { status: 403, description: "Missing attendance.manage." },
    { status: 404, description: "No employee has that id." },
  ])
  async upsert(@Body() body: UpsertDeviceMapDto): Promise<ControllerResult<DeviceEmployeeMapView>> {
    return ok(Messages.attendance.deviceMapSaved, await this.maps.upsert(body));
  }

  @Delete(":id")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Remove a machine user map" })
  @ApiEmptyDataResponse(200, "The map is removed.", Messages.attendance.deviceMapRemoved)
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID." },
    { status: 401, description: "No live session." },
    { status: 403, description: "Missing attendance.manage." },
    { status: 404, description: "No map has that id." },
  ])
  async remove(@Param("id", ParseUUIDPipe) id: string): Promise<ControllerResult<Record<string, never>>> {
    await this.maps.remove(id);
    return ok(Messages.attendance.deviceMapRemoved, {});
  }
}

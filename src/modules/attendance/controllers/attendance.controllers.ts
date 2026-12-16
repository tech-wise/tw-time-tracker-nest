// Purpose: Map attendance routes to one service call each.
// Boundary: Declares the permission each route needs and passes the signed-in user as the one who marked. Applies no attendance rule.
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put, Query, Req } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { crudDeleted, ok, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataListResponse, ApiDataResponse, ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { AuthenticatedRequest } from "../../auth/guards/request";
import { DailyAttendanceQueryDto, EmployeeAttendanceQueryDto, MarkAttendanceDto } from "../dto/attendance.dto";
import { AttendanceEntryResponse, AttendanceStatusOptionResponse, DailyAttendancePageResponse, EmployeeAttendanceResponse } from "../dto/attendance.responses";
import { AttendanceService } from "../services/attendance.service";
import { AttendanceEntry, AttendanceStatusOption, DailyAttendancePage, EmployeeAttendance } from "../types";
import { ParseIsoDatePipe } from "./iso-date.pipe";

const signedIn = { status: 401, description: "The access cookie is missing or expired." };
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });
const badInput = { status: 400, description: "An id is not a UUID, a date is not a real YYYY-MM-DD date, or a field failed validation." };
const leaver = { status: 409, description: "The employee has resigned or been terminated, so their attendance is closed." };
const noEmployee = { status: 404, description: "No employee has this id." };

@ApiTags("attendance")
@ApiCookieAuth("tw_access")
@Controller("attendance")
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get("statuses")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "List the attendance statuses with their labels" })
  @ApiDataListResponse(200, AttendanceStatusOptionResponse, "Every status code and the label to show for it.")
  @ApiErrorResponses([signedIn, needsPermission("attendance.read")])
  statuses(): AttendanceStatusOption[] {
    return this.attendance.statuses();
  }

  @Get()
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "Read one day of attendance for all employees" })
  @ApiDataResponse(200, DailyAttendancePageResponse, "One page of employees ordered by employee id, each with the mark for the date or null. Employees who have resigned or been terminated are not listed.")
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.read")])
  onDate(@Query() query: DailyAttendanceQueryDto): Promise<DailyAttendancePage> {
    return this.attendance.onDate(query);
  }
}

@ApiTags("attendance")
@ApiCookieAuth("tw_access")
@Controller("employees/:id/attendance")
export class EmployeeAttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get()
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "Read one employee's attendance over a date range" })
  @ApiDataResponse(200, EmployeeAttendanceResponse, "The marked days in the range, oldest first, and a count per status.")
  @ApiErrorResponses([
    badInput,
    signedIn,
    needsPermission("attendance.read"),
    noEmployee,
    { status: 403, description: "The employee has resigned or been terminated and the role lacks attendance.read_former." },
  ])
  forEmployee(@Param("id", ParseUUIDPipe) id: string, @Query() query: EmployeeAttendanceQueryDto, @Req() req: AuthenticatedRequest): Promise<EmployeeAttendance> {
    const canReadFormer = req.auth.user.permissions.some((permission) => permission.slug === "attendance.read_former");
    return this.attendance.forEmployee(id, canReadFormer, query.from, query.to);
  }

  @Put(":date")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Mark an employee's attendance for a date (admin MANUAL; biometric late/early/duration rules do not apply)" })
  @ApiDataResponse(200, AttendanceEntryResponse, "The mark after the change with the status you sent. Late/early/min-duration cutoffs apply only to device punches, not here. Marking the same date again replaces the earlier mark.")
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.manage"), noEmployee, leaver])
  async mark(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("date", new ParseIsoDatePipe()) date: string,
    @Body() body: MarkAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<AttendanceEntry>> {
    return ok(
      Messages.attendance.marked,
      await this.attendance.mark({ employeeId: id, date, status: body.status, note: body.note, markedById: req.auth.user.id }),
    );
  }

  @Delete(":date")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Remove an employee's mark for a date" })
  @ApiEmptyDataResponse(200, "The mark is removed and the date reads as unmarked.", Messages.common.deleted)
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.manage"), { status: 404, description: "No employee has this id, or the date has no mark." }, leaver])
  async unmark(@Param("id", ParseUUIDPipe) id: string, @Param("date", new ParseIsoDatePipe()) date: string): Promise<ControllerResult<Record<string, never>>> {
    await this.attendance.unmark(id, date);
    return crudDeleted();
  }
}

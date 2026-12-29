// Purpose: Map attendance routes to one service call each.
// Boundary: Declares the permission each route needs and passes the signed-in user as the one who marked. Applies no attendance rule.
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { crudDeleted, crudUpdated, ok, recordAdded, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataListResponse, ApiDataResponse, ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { AuthenticatedRequest } from "../../auth/guards/request";
import {
  AddAttendanceCommentDto,
  AttendanceLogQueryDto,
  BulkMarkAttendanceDto,
  DailyAttendanceQueryDto,
  DashboardCardEmployeesQueryDto,
  DashboardInsightEmployeesQueryDto,
  DashboardInsightsQueryDto,
  DashboardSummaryQueryDto,
  EmployeeAttendanceQueryDto,
  MarkAttendanceDto,
  UnmarkedAttendanceQueryDto,
  UpdateAttendanceCommentDto,
} from "../dto/attendance.dto";
import {
  AttendanceCommentListResponse,
  AttendanceCommentResponse,
  AttendanceEntryResponse,
  AttendanceLogPageResponse,
  AttendanceSessionListResponse,
  AttendanceStatusOptionResponse,
  BulkMarkAttendanceResponse,
  DailyAttendancePageResponse,
  DashboardCardEmployeesResponse,
  DashboardInsightEmployeesResponse,
  DashboardInsightsResponse,
  DashboardSummaryResponse,
  EmployeeAttendanceResponse,
  UnmarkedAttendancePageResponse,
} from "../dto/attendance.responses";
import { AttendanceService } from "../services/attendance.service";
import { DashboardService } from "../services/dashboard.service";
import {
  AttendanceCommentView,
  AttendanceEntry,
  AttendanceLogPage,
  AttendanceSessionView,
  AttendanceStatusOption,
  BulkMarkAttendanceResult,
  DailyAttendancePage,
  DashboardCardEmployees,
  DashboardInsightEmployees,
  DashboardInsights,
  DashboardSummary,
  EmployeeAttendance,
  UnmarkedAttendancePage,
} from "../types";
import { ParseIsoDatePipe } from "./iso-date.pipe";

const signedIn = { status: 401, description: "The access cookie is missing or expired." };
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });
const badInput = { status: 400, description: "An id is not a UUID, a date is not a real YYYY-MM-DD date, the date is in the future, or a field failed validation." };
const leaver = { status: 409, description: "The employee has resigned or been terminated and was not employed on this date." };
const formerEdit = { status: 403, description: "The employee has resigned or been terminated and the role lacks attendance.read_former." };

function canReadFormer(req: AuthenticatedRequest): boolean {
  return req.auth.user.permissions.some((permission) => permission.slug === "attendance.read_former");
}
const noEmployee = { status: 404, description: "No employee has this id." };

@ApiTags("attendance")
@ApiCookieAuth("tw_access")
@Controller("attendance")
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly dashboard: DashboardService,
  ) {}

  @Get("statuses")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "List the attendance statuses with their labels" })
  @ApiDataListResponse(200, AttendanceStatusOptionResponse, "Every status code and the label to show for it.")
  @ApiErrorResponses([signedIn, needsPermission("attendance.read")])
  statuses(): AttendanceStatusOption[] {
    return this.attendance.statuses();
  }

  @Get("dashboard/summary")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "Dashboard attendance card counts for a period or custom from/to" })
  @ApiDataResponse(200, DashboardSummaryResponse, "Mark-based card counts for the period. Coverage uses expected working days (weekends and holidays excluded). Extra days are weekend/holiday work marks. Overtime is presence beyond the 09:00–18:00 office span. Late arrivals are check-ins after 09:30. Late departures are check-outs after 18:00.")
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.read")])
  dashboardSummary(@Query() query: DashboardSummaryQueryDto): Promise<DashboardSummary> {
    return this.dashboard.summary(query.period, query.from, query.to);
  }

  @Get("dashboard/employees")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "One page of employees behind a dashboard attendance card" })
  @ApiDataResponse(200, DashboardCardEmployeesResponse, "One page of rows matching the card for the period, with page, pageSize, and total. Optional sortBy and sortDir order the full matching set before the page is cut.")
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.read")])
  dashboardEmployees(@Query() query: DashboardCardEmployeesQueryDto): Promise<DashboardCardEmployees> {
    return this.dashboard.cardEmployees(
      query.period,
      query.card,
      query.from,
      query.to,
      query.page,
      query.pageSize,
      query.sortBy,
      query.sortDir,
    );
  }

  @Get("dashboard/insights")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "Median arrival, departure, and office duration for a period or custom from/to" })
  @ApiDataResponse(200, DashboardInsightsResponse, "Period averages plus a series for graphs (daily, or weekly/monthly buckets for long ranges).")
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.read")])
  dashboardInsights(@Query() query: DashboardInsightsQueryDto): Promise<DashboardInsights> {
    return this.dashboard.insights(query.period, query.from, query.to);
  }

  @Get("dashboard/insights/employees")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "One page of per-employee averages for an insight metric" })
  @ApiDataResponse(200, DashboardInsightEmployeesResponse, "One page of employees with a value for arrival, departure, or duration, with page, pageSize, and total. Optional sortBy and sortDir order the full matching set before the page is cut.")
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.read")])
  dashboardInsightEmployees(@Query() query: DashboardInsightEmployeesQueryDto): Promise<DashboardInsightEmployees> {
    return this.dashboard.insightEmployees(
      query.period,
      query.metric,
      query.from,
      query.to,
      query.page,
      query.pageSize,
      query.sortBy,
      query.sortDir,
    );
  }

  @Get("unmarked")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "List employees with unmarked expected working days in a date range (Admin/CEO)" })
  @ApiDataResponse(
    200,
    UnmarkedAttendancePageResponse,
    "Employees who have at least one expected working day in range with no attendance row (weekends and company holidays excluded). Filter with departmentIds, employeeIds, and search. Defaults to the current month (or previous month through the 2nd of this month). Dates past the edit deadline are omitted. Mark via PUT /employees/{id}/attendance/{date} while still within grace.",
  )
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.manage")])
  listUnmarked(@Query() query: UnmarkedAttendanceQueryDto): Promise<UnmarkedAttendancePage> {
    return this.attendance.listUnmarked(query);
  }

  @Get("log")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "Paginated attendance log over a date range" })
  @ApiDataResponse(
    200,
    AttendanceLogPageResponse,
    "Marked attendance rows newest-first. Filter with departmentIds, employeeIds, statuses, and search. Leavers are excluded.",
  )
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.read")])
  listLog(@Query() query: AttendanceLogQueryDto): Promise<AttendanceLogPage> {
    return this.attendance.listLog(query);
  }

  @Get()
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "Read one day of attendance for all employees" })
  @ApiDataResponse(
    200,
    DailyAttendancePageResponse,
    "One page of employees ordered by employee id, each with the mark for the date or null. Filter with departmentIds, employeeIds, statuses (repeat or comma-separated). Leavers are excluded.",
  )
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.read")])
  onDate(@Query() query: DailyAttendanceQueryDto): Promise<DailyAttendancePage> {
    return this.attendance.onDate(query);
  }

  @Put("bulk")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Mark the same attendance status for many employees on one day" })
  @ApiDataResponse(
    200,
    BulkMarkAttendanceResponse,
    "Marked employees in items. Unknown, CEO, and leaver ids appear in skipped; other employees still succeed. Same date again replaces earlier marks.",
  )
  @ApiErrorResponses([
    badInput,
    signedIn,
    needsPermission("attendance.manage"),
    { status: 409, description: "The date is past the unmarked edit grace window." },
  ])
  async markMany(
    @Body() body: BulkMarkAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<BulkMarkAttendanceResult>> {
    return ok(
      Messages.attendance.bulkMarked,
      await this.attendance.markMany({
        date: body.date,
        employeeIds: body.employeeIds,
        status: body.status,
        note: body.note,
        checkInTime: body.checkInTime,
        checkOutTime: body.checkOutTime,
        markedById: req.auth.user.id,
      }),
    );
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
    return this.attendance.forEmployee(id, canReadFormer(req), query.from, query.to);
  }

  @Get(":date/sessions")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "List device check-in/check-out sessions for an employee on a date" })
  @ApiDataResponse(200, AttendanceSessionListResponse, "Sessions oldest first. Empty when the day has none.")
  @ApiErrorResponses([
    badInput,
    signedIn,
    needsPermission("attendance.read"),
    noEmployee,
    { status: 403, description: "The employee has resigned or been terminated and the role lacks attendance.read_former." },
  ])
  async listSessions(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("date", new ParseIsoDatePipe()) date: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ items: AttendanceSessionView[] }> {
    return { items: await this.attendance.listSessions(id, date, canReadFormer(req)) };
  }

  @Get(":date/comments")
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "List comments on an employee's attendance for a date" })
  @ApiDataResponse(200, AttendanceCommentListResponse, "Comments oldest first. The day must already have a mark.")
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.read"), noEmployee, { status: 404, description: "No mark for this employee and date." }])
  async listComments(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("date", new ParseIsoDatePipe()) date: string,
  ): Promise<{ items: AttendanceCommentView[] }> {
    return { items: await this.attendance.listComments(id, date) };
  }

  @Post(":date/comments")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Add a comment on an attendance day (Administrator or CEO only)" })
  @ApiDataResponse(201, AttendanceCommentResponse, "The new comment. The day must already have a mark.")
  @ApiErrorResponses([
    badInput,
    signedIn,
    needsPermission("attendance.manage"),
    { status: 403, description: "Only an administrator or the CEO can add a comment." },
    noEmployee,
    { status: 404, description: "No mark for this employee and date." },
  ])
  async addComment(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("date", new ParseIsoDatePipe()) date: string,
    @Body() body: AddAttendanceCommentDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<AttendanceCommentView>> {
    return recordAdded(
      await this.attendance.addComment({
        employeeId: id,
        date,
        body: body.body,
        authorId: req.auth.user.id,
        authorRoleSlug: req.auth.user.role.slug,
      }),
    );
  }

  @Patch(":date/comments/:commentId")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Update a comment on an attendance day" })
  @ApiDataResponse(200, AttendanceCommentResponse, "The comment after the change.")
  @ApiErrorResponses([
    badInput,
    signedIn,
    needsPermission("attendance.manage"),
    { status: 404, description: "No comment has this id on this employee's attendance for this date." },
  ])
  async updateComment(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("date", new ParseIsoDatePipe()) date: string,
    @Param("commentId", ParseUUIDPipe) commentId: string,
    @Body() body: UpdateAttendanceCommentDto,
  ): Promise<ControllerResult<AttendanceCommentView>> {
    return crudUpdated(await this.attendance.updateComment({ commentId, employeeId: id, date, body: body.body }));
  }

  @Delete(":date/comments/:commentId")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Delete a comment on an attendance day. Authors may delete their own comment only within 24 hours." })
  @ApiEmptyDataResponse(200, "The comment is deleted.", Messages.common.deleted)
  @ApiErrorResponses([
    badInput,
    signedIn,
    needsPermission("attendance.manage"),
    { status: 403, description: "The author can delete their own comment only within 24 hours." },
    { status: 404, description: "No comment has this id on this employee's attendance for this date." },
  ])
  async removeComment(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("date", new ParseIsoDatePipe()) date: string,
    @Param("commentId", ParseUUIDPipe) commentId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<Record<string, never>>> {
    await this.attendance.removeComment({ commentId, employeeId: id, date, actorId: req.auth.user.id });
    return crudDeleted();
  }

  @Put(":date")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Mark an employee's attendance for a date (admin MANUAL; biometric status rules do not apply)" })
  @ApiDataResponse(
    200,
    AttendanceEntryResponse,
    "The mark after the change. Optional checkInTime/checkOutTime (HH:MM); non-LEAVE defaults to office 09:00–18:00, or to no times (even when sent) while an ATTENDANCE_WITHOUT_TIMES exception covers the day. Status cutoffs apply only to device punches. Marking the same date again replaces the earlier mark. Device sessions on that day are kept unchanged.",
  )
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.manage"), noEmployee, formerEdit, leaver, { status: 409, description: "The date is past the unmarked edit grace window." }])
  async mark(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("date", new ParseIsoDatePipe()) date: string,
    @Body() body: MarkAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<AttendanceEntry>> {
    return ok(
      Messages.attendance.marked,
      await this.attendance.mark({
        employeeId: id,
        date,
        status: body.status,
        note: body.note,
        checkInTime: body.checkInTime,
        checkOutTime: body.checkOutTime,
        markedById: req.auth.user.id,
      }, canReadFormer(req)),
    );
  }

  @Delete(":date")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Remove an employee's mark for a date" })
  @ApiEmptyDataResponse(200, "The mark is removed and the date reads as unmarked. Comments and device sessions on that day are removed with it.", Messages.common.deleted)
  @ApiErrorResponses([badInput, signedIn, needsPermission("attendance.manage"), { status: 404, description: "No employee has this id, or the date has no mark." }, formerEdit, leaver, { status: 409, description: "The date is past the unmarked edit grace window." }])
  async unmark(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("date", new ParseIsoDatePipe()) date: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<Record<string, never>>> {
    await this.attendance.unmark(id, date, canReadFormer(req));
    return crudDeleted();
  }
}

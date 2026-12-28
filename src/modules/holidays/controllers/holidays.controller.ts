import { Body, Controller, Delete, Get, Param, Put, Query } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { crudCreated, crudDeleted, crudUpdated, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataListResponse, ApiDataResponse, ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { CompanyCalendar } from "../../../common/company-calendar";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { HolidayRangeQueryDto, UpsertHolidayDto } from "../dto/holidays.dto";
import { HolidayResponse } from "../dto/holidays.responses";
import { HolidaysService } from "../services/holidays.service";
import { CompanyHolidayView } from "../types/holiday.types";

const signedIn = [{ status: 401, description: "The access cookie is missing or expired." }];
const locked = { status: 409, description: "The date is past the attendance edit deadline, or its payroll month is finalized." };
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });

@ApiTags("holidays")
@ApiCookieAuth("tw_access")
@Controller("holidays")
export class HolidaysController {
  constructor(
    private readonly holidays: HolidaysService,
    private readonly calendar: CompanyCalendar,
  ) {}

  @Get()
  @RequirePermissions("attendance.read")
  @ApiOperation({ summary: "List company holidays in a date range (defaults to the current year)" })
  @ApiDataListResponse(200, HolidayResponse, "Holidays ordered by date.")
  @ApiErrorResponses([...signedIn, needsPermission("attendance.read")])
  list(@Query() query: HolidayRangeQueryDto): Promise<CompanyHolidayView[]> {
    const year = this.calendar.today().slice(0, 4);
    const from = query.from ?? `${year}-01-01`;
    const to = query.to ?? `${year}-12-31`;
    return this.holidays.listInRange(from, to);
  }

  @Put()
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Create or update a company holiday by date" })
  @ApiDataResponse(200, HolidayResponse, "The holiday after upsert. A new date returns the creation message; an existing date returns the update message.")
  @ApiErrorResponses([{ status: 400, description: "A field failed validation." }, ...signedIn, needsPermission("attendance.manage"), locked])
  async upsert(@Body() body: UpsertHolidayDto): Promise<ControllerResult<CompanyHolidayView>> {
    const result = await this.holidays.upsert(body);
    return result.created ? crudCreated(result.holiday) : crudUpdated(result.holiday);
  }

  @Delete(":date")
  @RequirePermissions("attendance.manage")
  @ApiOperation({ summary: "Remove a company holiday by date (YYYY-MM-DD)" })
  @ApiEmptyDataResponse(200, "The holiday is deleted.", Messages.common.deleted)
  @ApiErrorResponses([
    { status: 400, description: "The date is invalid." },
    ...signedIn,
    needsPermission("attendance.manage"),
    { status: 404, description: "No holiday on this date." },
    locked,
  ])
  async remove(@Param("date") date: string): Promise<ControllerResult<Record<string, never>>> {
    await this.holidays.remove(date);
    return crudDeleted();
  }
}

// Purpose: Map employee routes to one service call each.
// Boundary: Declares the permission each route needs. Creates no user account.
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiCookieAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ok, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { AuthenticatedRequest } from "../../auth/guards/request";
import { ChangeEmployeeStatusDto, CreateEmployeeDto, ListEmployeesQueryDto, UpdateEmployeeDto } from "../dto/employees.dto";
import { EmployeePageResponse, EmployeeResponse, EmployeeStatusChangeResponse, EmployeeStatusHistoryResponse } from "../dto/employees.responses";
import { EmployeesService } from "../services/employees.service";
import { EmployeePage, EmployeeStatusChange, EmployeeView } from "../types";

const signedIn = { status: 401, description: "The access cookie is missing or expired." };
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });
const badId = { status: 400, description: "The id is not a UUID." };
const noEmployee = { status: 404, description: "No employee has this id." };
const duplicate = { status: 409, description: "The employee id or the email is already used." };

@ApiTags("employees")
@ApiCookieAuth("tw_access")
@Controller("employees")
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermissions("employees.read")
  @ApiOperation({ summary: "List employees, one page at a time" })
  @ApiDataResponse(200, EmployeePageResponse, "Employees ordered by employee id, with the page and the total.")
  @ApiErrorResponses([{ status: 400, description: "A query value failed validation." }, signedIn, needsPermission("employees.read")])
  list(@Query() query: ListEmployeesQueryDto): Promise<EmployeePage> {
    return this.employees.list(query);
  }

  @Get(":id")
  @RequirePermissions("employees.read")
  @ApiOperation({ summary: "Read one employee" })
  @ApiDataResponse(200, EmployeeResponse, "The employee with its department.")
  @ApiErrorResponses([badId, signedIn, needsPermission("employees.read"), noEmployee])
  get(@Param("id", ParseUUIDPipe) id: string): Promise<EmployeeView> {
    return this.employees.get(id);
  }

  @Post()
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Create an employee without a user account" })
  @ApiDataResponse(201, EmployeeResponse, "The new employee. userId is null: no login exists yet.")
  @ApiErrorResponses([{ status: 400, description: "A field failed validation, or departmentId matches no department." }, signedIn, needsPermission("employees.manage"), duplicate])
  create(@Body() body: CreateEmployeeDto, @Req() req: AuthenticatedRequest): Promise<EmployeeView> {
    return this.employees.create(body, req.auth.user.id);
  }

  @Patch(":id")
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Change an employee, including the department and designation" })
  @ApiDataResponse(200, EmployeeResponse, "The employee after the change. The employee id cannot change. An empty body changes nothing.")
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID, a field failed validation, or departmentId matches no department." },
    signedIn,
    needsPermission("employees.manage"),
    noEmployee,
    duplicate,
  ])
  update(@Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateEmployeeDto): Promise<EmployeeView> {
    return this.employees.update(id, body);
  }

  @Get(":id/status-history")
  @RequirePermissions("employees.read")
  @ApiOperation({ summary: "Read the employment status history of one employee, oldest first" })
  @ApiDataResponse(200, EmployeeStatusHistoryResponse, "Every status the employee has had, starting with the opening row. The last item is the current status.")
  @ApiErrorResponses([badId, signedIn, needsPermission("employees.read"), noEmployee])
  statusHistory(@Param("id", ParseUUIDPipe) id: string): Promise<{ items: EmployeeStatusChange[] }> {
    return this.employees.statusHistory(id).then((items) => ({ items }));
  }

  @Post(":id/status")
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Change the employment status, for example PROBATION to PERMANENT, or to RESIGNED or TERMINATED" })
  @ApiDataResponse(201, EmployeeStatusChangeResponse, "The new history row. The employee now has this status.")
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID, or a field failed validation: the date is in the future, before the joining date, or before the previous change." },
    signedIn,
    needsPermission("employees.manage"),
    noEmployee,
    { status: 409, description: "The employee already has this status, or the status changed in the meantime." },
  ])
  async changeStatus(@Param("id", ParseUUIDPipe) id: string, @Body() body: ChangeEmployeeStatusDto, @Req() req: AuthenticatedRequest): Promise<ControllerResult<EmployeeStatusChange>> {
    return ok(Messages.common.updated, await this.employees.changeStatus(id, body, req.auth.user.id));
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Delete an employee that has no user account. Its status history goes with it" })
  @ApiNoContentResponse({ description: "The employee is deleted." })
  @ApiErrorResponses([badId, signedIn, needsPermission("employees.manage"), noEmployee, { status: 409, description: "The employee has a user account." }])
  remove(@Param("id", ParseUUIDPipe) id: string): Promise<void> {
    return this.employees.remove(id);
  }
}

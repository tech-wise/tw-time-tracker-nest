// Purpose: Map employee routes to one service call each.
// Boundary: Declares the permission each route needs. Optional avatar uploads use multipart; JSON create/update without a file still works.
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { crudDeleted, crudUpdated, recordAdded, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataResponse, ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { EMPLOYEES_RULES } from "../../../config/employees.rules";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { AuthenticatedRequest } from "../../auth/guards/request";
import {
  ChangeEmployeeStatusDto,
  CreateEmployeeDto,
  CreateEmployeeExceptionDto,
  ListEmployeesQueryDto,
  NextEmployeeIdQueryDto,
  UpdateEmployeeDto,
  UpdateEmployeeExceptionDto,
} from "../dto/employees.dto";
import {
  EmployeeExceptionListResponse,
  EmployeeExceptionResponse,
  EmployeePageResponse,
  EmployeeResponse,
  EmployeeStatusChangeResponse,
  EmployeeStatusHistoryResponse,
  NextEmployeeIdResponse,
} from "../dto/employees.responses";
import { EmployeesService } from "../services/employees.service";
import { AvatarFile, EmployeeExceptionView, EmployeePage, EmployeeStatusChange, EmployeeView } from "../types";

const signedIn = { status: 401, description: "The access cookie is missing or expired." };
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });
const badId = { status: 400, description: "The id is not a UUID." };
const noEmployee = { status: 404, description: "No employee has this id." };
const duplicate = { status: 409, description: "The employee id or the email is already used." };

const avatarUpload = FileInterceptor("avatar", {
  storage: memoryStorage(),
  limits: { fileSize: EMPLOYEES_RULES.avatarMaxBytes },
});

function toAvatarFile(file: Express.Multer.File | undefined): AvatarFile | null {
  if (!file) {
    return null;
  }
  return { buffer: file.buffer, mimeType: file.mimetype };
}

@ApiTags("employees")
@ApiCookieAuth("tw_access")
@Controller("employees")
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermissions("employees.read")
  @ApiOperation({ summary: "List employees, one page at a time" })
  @ApiDataResponse(200, EmployeePageResponse, "Employees ordered by employee id, with the page and the total. Employees whose linked login role is CEO are always excluded.")
  @ApiErrorResponses([{ status: 400, description: "A query value failed validation." }, signedIn, needsPermission("employees.read")])
  list(@Query() query: ListEmployeesQueryDto): Promise<EmployeePage> {
    return this.employees.list(query);
  }

  @Get("next-id")
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Suggest the next employee id for a department and joining date" })
  @ApiDataResponse(200, NextEmployeeIdResponse, "Department code + joining year + joining month + next number for that department code. The create form may still send a different id.")
  @ApiErrorResponses([{ status: 400, description: "departmentId or joiningDate failed validation, or departmentId matches no department." }, signedIn, needsPermission("employees.manage")])
  nextId(@Query() query: NextEmployeeIdQueryDto): Promise<{ employeeId: string }> {
    return this.employees.suggestEmployeeId(query.departmentId, query.joiningDate);
  }

  @Get(":id/avatar")
  @RequirePermissions("employees.read")
  @ApiOperation({ summary: "Download an employee's avatar image" })
  @ApiProduces("image/jpeg", "image/png", "image/webp")
  @ApiErrorResponses([badId, signedIn, needsPermission("employees.read"), noEmployee, { status: 404, description: "The employee has no avatar." }])
  async avatar(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: false }) res: Response,
  ): Promise<void> {
    const file = await this.employees.readAvatar(id, req.auth.user.role.slug);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-cache");
    res.send(file.buffer);
  }

  @Get(":id")
  @RequirePermissions("employees.read")
  @ApiOperation({ summary: "Read one employee" })
  @ApiDataResponse(200, EmployeeResponse, "The employee with its department. CEO employees are visible only to a CEO login.")
  @ApiErrorResponses([badId, signedIn, needsPermission("employees.read"), noEmployee])
  get(@Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<EmployeeView> {
    return this.employees.get(id, req.auth.user.role.slug);
  }

  @Post()
  @RequirePermissions("employees.manage")
  @UseInterceptors(avatarUpload)
  @ApiConsumes("application/json", "multipart/form-data")
  @ApiBody({
    description: "JSON body, or multipart/form-data with the same fields plus optional file field `avatar` (JPEG/PNG/WebP, max 2MB).",
    type: CreateEmployeeDto,
  })
  @ApiOperation({ summary: "Create an employee; optional ADMINISTRATOR login when isAdmin is true; optional avatar via multipart" })
  @ApiDataResponse(201, EmployeeResponse, "isAdmin true → employee with userId and emailed temporary password (ADMINISTRATOR). isAdmin false → employee only (userId null). Optional avatarUrl when a file was uploaded. CEO is not creatable here.")
  @ApiErrorResponses([
    { status: 400, description: "A field failed validation, departmentId matches no department, or the avatar is invalid." },
    signedIn,
    needsPermission("employees.manage"),
    duplicate,
  ])
  async create(
    @Body() body: CreateEmployeeDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<EmployeeView>> {
    return recordAdded(await this.employees.create({ ...body, isAdmin: body.isAdmin ?? false }, req.auth.user.id, toAvatarFile(file)));
  }

  @Patch(":id")
  @RequirePermissions("employees.manage")
  @UseInterceptors(avatarUpload)
  @ApiConsumes("application/json", "multipart/form-data")
  @ApiBody({
    description: "JSON body, or multipart/form-data with the same fields plus optional file field `avatar`.",
    type: UpdateEmployeeDto,
  })
  @ApiOperation({ summary: "Change an employee; optional avatar replace via multipart" })
  @ApiDataResponse(200, EmployeeResponse, "The employee after the change. The employee id cannot change. An empty body changes nothing. Sending avatar replaces the previous file. CEO profiles are editable only by a CEO login.")
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID, a field failed validation, departmentId matches no department, or the avatar is invalid." },
    signedIn,
    needsPermission("employees.manage"),
    { status: 403, description: "Only a CEO user can edit the CEO employee profile." },
    noEmployee,
    duplicate,
  ])
  async update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateEmployeeDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<EmployeeView>> {
    return crudUpdated(await this.employees.update(id, body, toAvatarFile(file), req.auth.user.role.slug));
  }

  @Get(":id/exceptions")
  @RequirePermissions("employees.read")
  @ApiOperation({ summary: "List exceptions for one employee" })
  @ApiDataResponse(200, EmployeeExceptionListResponse, "Newest start first. endsOn null means permanent.")
  @ApiErrorResponses([badId, signedIn, needsPermission("employees.read"), noEmployee])
  exceptions(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ items: EmployeeExceptionView[] }> {
    return this.employees.listExceptions(id, req.auth.user.role.slug).then((items) => ({ items }));
  }

  @Post(":id/exceptions")
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Add a permanent or temporary employee exception" })
  @ApiDataResponse(
    201,
    EmployeeExceptionResponse,
    "ATTENDANCE_WITHOUT_TIMES makes attendance optional and stores no check-in/out. SALARY_OUTSIDE_SYSTEM leaves the employee out of payroll. Omit endsOn for permanent.",
  )
  @ApiErrorResponses([
    { status: 400, description: "A field failed validation, or endsOn is before startsOn." },
    signedIn,
    needsPermission("employees.manage"),
    noEmployee,
    { status: 409, description: "An overlapping exception of the same type already exists, or the employee is the CEO." },
  ])
  async createException(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: CreateEmployeeExceptionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<EmployeeExceptionView>> {
    return recordAdded(await this.employees.createException(id, body, req.auth.user.id, req.auth.user.role.slug));
  }

  @Patch(":id/exceptions/:exceptionId")
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Change an employee exception date range or note" })
  @ApiDataResponse(200, EmployeeExceptionResponse, "The exception after the change.")
  @ApiErrorResponses([
    { status: 400, description: "A field failed validation, or endsOn is before startsOn." },
    signedIn,
    needsPermission("employees.manage"),
    noEmployee,
    { status: 404, description: "No exception has this id for the employee." },
    { status: 409, description: "An overlapping exception of the same type already exists, or the employee is the CEO." },
  ])
  async updateException(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("exceptionId", ParseUUIDPipe) exceptionId: string,
    @Body() body: UpdateEmployeeExceptionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<EmployeeExceptionView>> {
    return crudUpdated(await this.employees.updateException(id, exceptionId, body, req.auth.user.role.slug));
  }

  @Delete(":id/exceptions/:exceptionId")
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Remove an employee exception" })
  @ApiEmptyDataResponse(200, "The exception is deleted.", Messages.common.deleted)
  @ApiErrorResponses([
    badId,
    signedIn,
    needsPermission("employees.manage"),
    noEmployee,
    { status: 404, description: "No exception has this id for the employee." },
    { status: 409, description: "The employee is the CEO." },
  ])
  async removeException(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("exceptionId", ParseUUIDPipe) exceptionId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<Record<string, never>>> {
    await this.employees.removeException(id, exceptionId, req.auth.user.role.slug);
    return crudDeleted();
  }

  @Get(":id/status-history")
  @RequirePermissions("employees.read")
  @ApiOperation({ summary: "Read the employment status history of one employee, oldest first" })
  @ApiDataResponse(200, EmployeeStatusHistoryResponse, "Every status the employee has had, starting with the opening row. The last item is the current status.")
  @ApiErrorResponses([badId, signedIn, needsPermission("employees.read"), noEmployee])
  statusHistory(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ items: EmployeeStatusChange[] }> {
    return this.employees.statusHistory(id, req.auth.user.role.slug).then((items) => ({ items }));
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
    { status: 409, description: "The employee already has this status, the status changed in the meantime, or the employee is the CEO." },
  ])
  async changeStatus(@Param("id", ParseUUIDPipe) id: string, @Body() body: ChangeEmployeeStatusDto, @Req() req: AuthenticatedRequest): Promise<ControllerResult<EmployeeStatusChange>> {
    return crudUpdated(await this.employees.changeStatus(id, body, req.auth.user.id, req.auth.user.role.slug));
  }

  @Delete(":id")
  @RequirePermissions("employees.manage")
  @ApiOperation({ summary: "Delete an employee that has no user account. Its status history and avatar go with it" })
  @ApiEmptyDataResponse(200, "The employee is deleted.", Messages.common.deleted)
  @ApiErrorResponses([badId, signedIn, needsPermission("employees.manage"), noEmployee, { status: 409, description: "The employee has a user account." }])
  async remove(@Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<ControllerResult<Record<string, never>>> {
    await this.employees.remove(id, req.auth.user.role.slug);
    return crudDeleted();
  }
}
